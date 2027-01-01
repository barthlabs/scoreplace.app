// ── Bracket Logic & Computation ──
var _t = window._t || function(k) { return k; };

// A escolha explícita de sorteio prevalece sobre qualquer grupo salvo. Documentos
// anteriores à escolha conservam a leitura dos quartetos oficiais existentes.
window._officialOpeningGroups = function(t) {
  if (!t || t.fmt2?.eliminatoria?.openingGroupSource === 'draw') return null;
  var raw=t.officialGroupsByCategory || t.camisOfficialGroups;
  if (!raw) return null;
  return Object.fromEntries(Object.entries(raw).map(function(entry){
    return [entry[0],(entry[1]||[]).map(function(group){
      return Array.isArray(group) ? group.slice() : Array.isArray(group?.players) ? group.players.slice() : [];
    })];
  }));
};
window._hasFormedOpening = function(t) {
  if (!t) return false;
  var source = t.fmt2?.eliminatoria?.openingGroupSource;
  return source === 'formed' || (!source && !!window._officialOpeningGroups(t));
};
// Pré-condição de materialização sem escolha aleatória. O servidor repete esta
// verificação no documento fresco; a cópia do cliente serve só para agendar a ação.
window._autoStructuredOpeningEligible = function(t) {
  if (!t || t.status !== 'closed' || !t.fmt2 || !t.fmt2.eliminatoria || !Array.isArray(t.phases) ||
      t.editorDraftV1 || t.stagedDraw === true || t.teamCompetition?.enabled ||
      t.teamCompetition?.schedule?.enabled) return false;
  var opening=t.fmt2.eliminatoria;
  if (opening.openReiRainha !== true || opening.openingGroupSource !== 'formed' ||
      opening.openingMatchOrderMode === 'free' || t.fmt2.classifAtiva !== false ||
      !t.phases[1] || t.phases[1].kind !== 'elimination') return false;
  var categories=Array.isArray(t.combinedCategories) ? t.combinedCategories.map(String) : [];
  var order=t.phases[1].officialGroupBracketOrder;
  var cuts=opening.formationQualificationCategoryRules;
  var groups=t.officialGroupsByCategory || t.camisOfficialGroups;
  if (!categories.length || !Array.isArray(order) || order.length !== categories.length ||
      !categories.every(function(c) { return order.includes(c); }) ||
      !Array.isArray(cuts) || !groups) return false;
  return categories.every(function(category) {
    var rows=groups[category];
    return cuts.some(function(rule) { return rule.category === category && Number(rule.perGroup) === 2; }) &&
      Array.isArray(rows) && rows.length >= 2 && rows.length % 2 === 0 &&
      rows.every(function(row) {
        var names=Array.isArray(row) ? row : row && row.players;
        return Array.isArray(names) && names.length === 4 && names.every(function(name) {
          return typeof name === 'string' && !!name.trim();
        }) && new Set(names.map(function(name) { return name.trim().normalize('NFKC').toLowerCase(); })).size === 4;
      });
  });
};

// ── Nome de grupo por índice (canônico) ──
// 0→A … 25→Z, 26→A2, 27→B2 … 51→Z2, 52→A3 … Acima de 26 grupos cicla a letra e
// soma um número (A2, B2…), em vez de estourar pra '[', '\', ']' como fazia o
// String.fromCharCode(65+i) cru. Único ponto de verdade — todo nome de grupo
// (criação e fallback de render) usa este helper. Roda no cliente e no servidor
// (vendor) porque bracket-logic.js é o arquivo sincronizado pro autoDraw.
window._groupLetter = window._groupLetter || function (i) {
  i = (typeof i === 'number' && i >= 0) ? Math.floor(i) : 0;
  var tier = Math.floor(i / 26);
  return String.fromCharCode(65 + (i % 26)) + (tier === 0 ? '' : (tier + 1));
};

// A seta compara com a classificação imediatamente antes do último placar.
// Rodadas podem ter resultados lançados fora de ordem; comparar rodadas inteiras
// atribui movimentos errados aos atletas quando só um jogo acabou de entrar.
window._monarchStandingMovement = function (group, tournament, category, currentRows, completedRound, isFinished) {
  var games = Array.isArray(group && group.matches) ? group.matches : [];
  var finished = typeof isFinished === 'function' ? isFinished : function (game) {
    return !!(game && (game.resultAt || game.winner != null || game.wo));
  };
  if (typeof window._computeMonarchStandings !== 'function') return {};
  var resultTime = function (game) {
    var value = game && (game.resultAt || game.completedAt || game.updatedAt);
    if (typeof value === 'number') return value;
    if (value && typeof value.toMillis === 'function') return value.toMillis();
    if (value && Number.isFinite(Number(value.seconds))) return Number(value.seconds) * 1000;
    var parsed = value == null ? NaN : Date.parse(value);
    return Number.isFinite(parsed) ? parsed : NaN;
  };
  var results = games.map(function (game, index) {
    if (!finished(game)) return null;
    return { index: index, at: resultTime(game) };
  }).filter(Boolean);
  // Uma única partida concluída já pode mudar a ordem. Quando há horários,
  // usamos o placar mais recente; se estiverem ausentes/empatados, a ordem
  // persistida das partidas é a sequência operacional da série.
  if (!results.length) return {};
  results.sort(function (a, b) {
    var aTimed = Number.isFinite(a.at), bTimed = Number.isFinite(b.at);
    if (aTimed && bTimed && a.at !== b.at) return b.at - a.at;
    if (aTimed !== bTimed) return bTimed ? 1 : -1;
    return b.index - a.index;
  });
  var lastIndex = results[0].index;
  var previous = window._computeMonarchStandings(Object.assign({}, group, {
    matches: games.filter(function (game, index) { return index !== lastIndex; }),
    rounds: null, classifCongelada: null
  }), tournament, category) || [];
  var previousPosition = Object.create(null);
  var currentList = Array.isArray(currentRows) ? currentRows : [];
  var previousNames = Object.create(null), currentNames = Object.create(null);
  var nameKey = function (row) {
    return row && row.name ? 'name:' + String(row.name).trim().toLocaleLowerCase('pt-BR') : '';
  };
  var rowAliases = function (row) {
    var aliases = [];
    if (row && row.key) aliases.push('key:' + String(row.key));
    if (row && row.uid) aliases.push('uid:' + String(row.uid));
    if (row && row.manualParticipantId) aliases.push('manual:' + String(row.manualParticipantId));
    return aliases;
  };
  previous.forEach(function (row, index) {
    rowAliases(row).forEach(function (alias) {
      if (!previousPosition[alias]) previousPosition[alias] = index + 1;
    });
    var name = nameKey(row);
    if (name) previousNames[name] = (previousNames[name] || 0) + 1;
  });
  currentList.forEach(function (row) {
    var name = nameKey(row);
    if (name) currentNames[name] = (currentNames[name] || 0) + 1;
  });
  Object.keys(previousNames).forEach(function (name) {
    if (previousNames[name] === 1 && currentNames[name] === 1) {
      var priorRow = previous.find(function (row) { return nameKey(row) === name; });
      var priorIndex = previous.indexOf(priorRow);
      if (priorIndex >= 0) previousPosition[name] = priorIndex + 1;
    }
  });
  var movement = Object.create(null);
  currentList.forEach(function (row, index) {
    if (!row || !row.key) return;
    var aliases = rowAliases(row), name = nameKey(row);
    if (name && previousNames[name] === 1 && currentNames[name] === 1) aliases.push(name);
    var prior = aliases.map(function (alias) { return previousPosition[alias]; }).find(Boolean);
    if (prior) movement[row.key] = prior - (index + 1);
  });
  return movement;
};
window._monarchCompletedGroupRounds = function (games, isFinished) {
  games = Array.isArray(games) ? games : [];
  var rounds = Array.from(new Set(games.map(function (game) { return Number(game.round) || 0; }).filter(Boolean))).sort(function (a, b) { return a - b; });
  var perRound = rounds.length ? games.length / rounds.length : 0;
  if (!Number.isInteger(perRound) || perRound < 1) return 0;
  var completed = 0;
  for (var round = 1; round <= rounds.length; round++) {
    var slice = games.filter(function (game) { return Number(game.round) === round; });
    if (slice.length !== perRound || !slice.every(isFinished)) break;
    completed = round;
  }
  return completed;
};
window._standingMovementHtml = function (change) {
  var value = Number(change) || 0;
  if (!value) return '';
  var color = value > 0 ? '#4ade80' : '#f87171';
  var symbol = value > 0 ? '▲' : '▼';
  var title = value > 0 ? 'Subiu ' + value + ' posição(ões)' : 'Desceu ' + (-value) + ' posição(ões)';
  return '<span title="' + title + '" style="color:' + color + ';font-weight:800;white-space:nowrap;">' +
    symbol + (value < 0 ? -value : value) + '</span>';
};
window._standingMovementHeaderHtml = function () {
  return '<span title="Variação desde o placar anterior" style="white-space:nowrap;">' +
    '<span style="color:#4ade80;">▲</span><span style="color:#f87171;">▼</span></span>';
};

// Nome COMPLETO do grupo a partir do índice: "Grupo A2" (prefixo via i18n
// label.group). Único ponto que monta "Grupo " + letra — usar na CRIAÇÃO do
// grupo (onde o name é gravado).
window._groupName = window._groupName || function (i) {
  var lbl = (typeof _t === 'function') ? _t('label.group') : 'Grupo';
  return lbl + ' ' + window._groupLetter(i);
};

// Nome de EXIBIÇÃO de um grupo/subgrupo já existente: usa o `.name` gravado
// (que já é canônico, ex.: "Grupo A" ou "R1 Grupo A") TAL QUAL — NÃO re-prefixa
// "Grupo" (era isso que gerava "Grupo Grupo A" / "Grupo R1 Grupo A" nos renders).
// Cai pro _groupName(i) só quando não há name. Aceita objeto {name} ou string.
window._groupDisplayName = window._groupDisplayName || function (grp, i) {
  var nm = (grp == null) ? '' : (typeof grp === 'string' ? grp : (grp.name || ''));
  nm = (nm == null) ? '' : String(nm).trim();
  return nm ? nm : window._groupName(i);
};

// ── Monarch (Rei/Rainha) individual standings per group ──
// v4.1.70: recebe `t` + `category` → aplica PONTOS AVANÇADOS (advancedScoring) quando
// ligado, igual à Liga. Sem `t` (chamadas de teste/legado) mantém o comportamento antigo
// (ordena por vitórias). O `points` avançado, quando existe, é a métrica PRIMÁRIA de
// classificação — e a MESMA usada pela transição/pareamento por performance.
window._computeMonarchStandings = function(group, t, category) {
  if(t?.participantSlotReplacements) {
    if(!window.ScoreplaceParticipantSlots) throw new Error('Recarregue o aplicativo para ler a pontuação das substituições.');
    group=window.ScoreplaceParticipantSlots.projectStandings(group,t,category);
  }
  var stats = {};
  // Jogador X (ghost/convidado de W.O.) NÃO entra na classificação (pedido do dono):
  // ele só existe pra completar os jogos (chaves). O uid real — inclusive quem levou
  // W.O. — sempre aparece. Ghosts vêm de t.ligaGhosts (quando t disponível).
  var _ghostSet = (t && Array.isArray(t.ligaGhosts)) ? t.ligaGhosts : [];
  // Um slot ghost novo tem identidade própria (`ghostmon:*`). O nome só é fallback
  // para documentos legados, que ainda não tinham slot id. Assim até quatro
  // "Jogador X" no mesmo grupo permanecem quatro vagas distintas.
  var _isGhostMon = function (n, slotId) {
    return slotId ? String(slotId).indexOf('ghostmon:') === 0 : (n && _ghostSet.indexOf(n) !== -1);
  };
  // v4.4.117: CLASSIFICAÇÃO POR UID. A chave da tabela é o uid (quando conhecido) — dois
  // homônimos (Vivian × Vivi Hirata, ou 2 pessoas mesmo nome) NUNCA se somam na mesma linha.
  // Seed do elenco usa group.playersUids (gravado no sorteio); cada jogo usa team1Uids/
  // team2Uids. Sem uid (dados legados) → resolve por nome via _buildNameToUid; sem nem isso,
  // cai em 'name:'+nome (mesmo comportamento antigo). O nome exibido vem do elenco (não do
  // nome do jogo, que pode estar clobberado) — então mesmo com nome trocado a linha fica certa.
  var _n2uMon = (t && typeof window._buildNameToUid === 'function') ? window._buildNameToUid(t) : {};
  // v4.4.117: nome→uid derivado DOS PRÓPRIOS JOGOS (team1Uids/team2Uids). Garante que o SEED
  // do elenco e o loop dos jogos usem a MESMA fonte de uid — senão elenco por nome × jogo por
  // uid davam chaves diferentes e o jogo era pulado (0 vitórias). Ordem: uid explícito do slot
  // → uid pelos jogos → uid pelo perfil (_n2uMon) → sem uid (name:).
  var _matchN2u = {};
  (function () {
    var ms = (group.rounds && group.rounds[0]) ? group.rounds[0].matches : (group.matches || []);
    (ms || []).forEach(function (m) {
      if (!m) return;
      (m.team1 || []).forEach(function (nm, i) { var u = (m.team1Uids || [])[i]; if (nm && u && !_matchN2u[nm]) _matchN2u[nm] = u; });
      (m.team2 || []).forEach(function (nm, i) { var u = (m.team2Uids || [])[i]; if (nm && u && !_matchN2u[nm]) _matchN2u[nm] = u; });
    });
  })();
  // ⚠️ FONTE ÚNICA DO UID DA LINHA. Isto era DUAS resoluções e elas divergiam: a CHAVE
  // olhava 3 fontes (uid explícito → mapa dos JOGOS → mapa do elenco) e o CAMPO `uid`
  // olhava só 2 — faltava justamente `_matchN2u`, o mapa tirado dos jogos. O efeito é
  // silencioso e caro: a linha saía com `key: 'uid:XXX'` e `uid: null`, ou seja a tabela
  // SABIA quem era e não contava pra ninguém. Quem lê a linha depois (a transição de
  // fase monta os times com `m.uid`) recebia null, e a ELIMINATÓRIA inteira nascia só
  // com nome gravado — 98 de 98 jogos do Confra, medido. É a merda que o cânone do uid
  // existe pra impedir: trocar o nome do perfil depois deixaria a chave com o antigo.
  function _monUid(name, uid) { return uid || _matchN2u[name] || _n2uMon[name] || null; }
  function _monKey(name, uid, slotId) {
    if (_isGhostMon(name, slotId)) return 'ghost:' + slotId;
    if (!uid && String(slotId || '').startsWith('manual:')) return slotId;
    var u = _monUid(name, uid);
    return u ? ('uid:' + u) : ('name:' + name);
  }
  function _monEnsure(name, uid, slotId) {
    // ⭐ 2.0.52 — O FANTASMA OCUPA A VAGA NA TABELA, ZERADO. Ordem do dono (24/ago/2026,
    // G2 do Confra, com o print na mão): _"era para colocar o jogador x no 3o lugar
    // deixando a kallana em 4o e a adele em 5o"_. Antes o ghost era pulado no seed e a
    // vaga SUMIA da tabela — quem estava abaixo subia um degrau que não ganhou em quadra.
    // O que NÃO mudou: ghost segue sem PONTUAR (o crédito de jogo pula linha isGhost,
    // e o PA dele é 0) e fora do sorteio/avanço — só a VAGA fica visível, com zeros.
    if (_isGhostMon(name, slotId)) {
      var kg = slotId ? ('ghost:' + slotId) : ('name:' + name);
      if (!stats[kg]) stats[kg] = {
        key: kg, uid: null, name: name, isGhost: true,
        wins: 0, losses: 0, played: 0, pointsFor: 0, pointsAgainst: 0,
        setsWon: 0, setsLost: 0, gamesWon: 0, gamesLost: 0, tiebreaksWon: 0, tiebreaksLost: 0
      };
      return null;   // null preservado: quem chama pra CREDITAR jogo continua pulando
    }
    var k = _monKey(name, uid, slotId);
    var manualId = !uid && String(slotId || '').startsWith('manual:') ? slotId.slice(7) : null;
    var _u = manualId ? null : _monUid(name, uid);
    // O NOME DA LINHA SAI DO PERFIL, o rótulo é só reserva. O seed do elenco já fazia isso
    // (via _nomeVivoMon), mas quem entra por AQUI — uid conhecido só pelos jogos, ou seja
    // grupo sem `playersUids` — ficava com o rótulo GRAVADO no dia do sorteio. Medido no
    // navegador: perfil renomeado pra "Dani Bataglia" e a linha continuava "Fabi2401".
    // Como o `name` da linha é o que a transição de fase usa pra montar a dupla, o nome
    // velho vazava pra dentro dos confrontos da eliminatória.
    var _nm = (_u && typeof window !== 'undefined' && typeof window._displayNameForUid === 'function')
      ? (window._displayNameForUid(_u, name) || name) : name;
    if (!stats[k]) stats[k] = {
      key: k, uid: _u, name: _nm, ...(manualId ? {manualParticipantId:manualId} : {}),
      wins: 0, losses: 0, played: 0, pointsFor: 0, pointsAgainst: 0,
      setsWon: 0, setsLost: 0, gamesWon: 0, gamesLost: 0, tiebreaksWon: 0, tiebreaksLost: 0
    };
    return k;
  }
  // v1.7.79 — A TABELA NASCE DO UID, NÃO DO RÓTULO.
  // Antes o seed era `group.players.forEach(...)`: sem nome gravado, sem linha. MEDIDO
  // no Confra real apagando os rótulos e mantendo os uids — a classificação caía de
  // 157 linhas pra 4, enquanto os 31 grupos e os 97 cards de jogo seguiam inteiros.
  // Ou seja: o rótulo ainda MANDAVA aqui. Agora a lista sai da união posicional
  // (uid manda; o nome só entra onde NÃO há uid — fictício/legado), e o `name` da
  // linha é o nome VIVO do perfil. Ver [[project_uid_identity_canon_locked]].
  function _ladoPares(nomes, uids, slotIds) {
    var N = Array.isArray(nomes) ? nomes : [], U = Array.isArray(uids) ? uids : [], S = Array.isArray(slotIds) ? slotIds : [];
    var n = Math.max(N.length, U.length, S.length), out = [];
    for (var i = 0; i < n; i++) { if (N[i] || U[i] || S[i]) out.push({ name: N[i] || '', uid: U[i] || null, slotId: S[i] || null }); }
    return out;
  }
  function _nomeVivoMon(p) {
    if (p.uid && typeof window._displayNameForUid === 'function') {
      var v = window._displayNameForUid(p.uid, p.name || '');
      if (v) return v;
    }
    return p.name || '';
  }
  _ladoPares(group.players, group.playersUids, group.playersSlotIds).forEach(function (p) {
    _monEnsure(_nomeVivoMon(p), p.uid, p.slotId);
  });

  var matches = (group.rounds && group.rounds[0]) ? group.rounds[0].matches : (group.matches || []);
  // DEDUP por id: o mesmo jogo pode aparecer 2× no array do grupo (cópias stale da
  // substituição de W.O. / re-sorteio). Sem dedup, vitórias/games/saldo eram contados
  // em dobro — MESMO bug do _calcAdvancedPoints (por isso a coluna V divergia do PA).
  (function () {
    var _seen = {}, _out = [];
    (matches || []).forEach(function (m) {
      if (!m) return;
      var k = (m.id != null) ? String(m.id) : null;
      if (k != null) { if (_seen[k]) return; _seen[k] = 1; }
      _out.push(m);
    });
    matches = _out;
  })();
  matches.forEach(function(m) {
    if (!m.winner || !m.team1 || !m.team2) return;
    // pontos de tie-break do jogo (leitor único — ver standings-core.tiebreakPointsOfMatch)
    var _tbp = (typeof window._standingsTbPoints === 'function') ? window._standingsTbPoints(m) : { p1: 0, p2: 0 };
    var s1 = parseInt(m.scoreP1) || 0;
    var s2 = parseInt(m.scoreP2) || 0;
    var team1Won = window._matchWinnerSide(m) === 1;

    // GSM breakdown (sets/games/tiebreaks) — if sets[] recorded, aggregate per side
    var sw1 = 0, sw2 = 0, gw1 = 0, gw2 = 0, tb1 = 0, tb2 = 0;
    if (Array.isArray(m.sets) && m.sets.length > 0) {
      m.sets.forEach(function(st) {
        if (st.superTiebreak) return; // pontos do STB vivem em tbPoints, nunca em games/sets
        var g1 = parseInt(st.gamesP1) || 0;
        var g2 = parseInt(st.gamesP2) || 0;
        gw1 += g1; gw2 += g2;
        if (g1 > g2) sw1++; else if (g2 > g1) sw2++;
        if (st.tiebreak) {
          var tp1 = parseInt(st.tiebreak.pointsP1) || 0;
          var tp2 = parseInt(st.tiebreak.pointsP2) || 0;
          if (tp1 > tp2) tb1++; else if (tp2 > tp1) tb2++;
        }
      });
    }
    // Na pontuação simples configurada por saldo de games, o placar 6×4 é
    // diretamente a contagem de games quando o jogo não possui sets[] legado.
    if (!Array.isArray(m.sets) || !m.sets.length) {
      var phase = t && (t.phases || [])[Number(m.phaseIndex || 0)];
      var rule = (phase?.classification?.rotationCategoryRules || []).find(r => r.category === String(m.category || category || ''));
      var eight = phase?.kind === 'classification' && phase.classification?.partnerRotation === 'groups' &&
        rule?.groupFormation?.mode === 'size' && Number(rule.groupFormation.value) === 8;
      if (t && (t.rankingPrimary === 'games_diff' || (t.rankingPrimary === 'criteria' && (t.tiebreakers || []).includes('saldo_games')) || (eight && (t.tiebreakers || []).some(k => k === 'saldo_games' || k === 'games_vencidos')))) {
        gw1 = s1; gw2 = s2;
      }
    }

    var _u1m = Array.isArray(m.team1Uids) ? m.team1Uids : [];
    var _u2m = Array.isArray(m.team2Uids) ? m.team2Uids : [];
    // v4.4.117: só ATUALIZA quem já está no elenco (seed) — NÃO cria linha nova a partir do
    // nome do jogo (preserva "tabela = os do grupo"). Casa por UID (chave uid:...); se o nome
    // do jogo está clobberado mas o uid bate o do elenco, encontra a linha certa.
    // v1.7.79: itera pelo par POSICIONAL (uid manda) — `m.team1.forEach` era
    // name-driven e, sem rótulo gravado, não somava jogo nenhum.
    _ladoPares(m.team1, _u1m, m.team1SlotIds).forEach(function(_p) {
      var k = _monKey(_p.name, _p.uid, _p.slotId); if (!stats[k] || stats[k].isGhost) return;
      stats[k].played++;
      stats[k].pointsFor += s1;
      stats[k].pointsAgainst += s2;
      stats[k].setsWon += sw1;
      stats[k].setsLost += sw2;
      stats[k].gamesWon += gw1;
      stats[k].gamesLost += gw2;
      stats[k].tiebreaksWon += tb1;
      stats[k].tiebreaksLost += tb2;
      stats[k].tbPointsWon = (stats[k].tbPointsWon || 0) + _tbp.p1;
      stats[k].tbPointsLost = (stats[k].tbPointsLost || 0) + _tbp.p2;
      if (team1Won) stats[k].wins++; else stats[k].losses++;
    });
    _ladoPares(m.team2, _u2m, m.team2SlotIds).forEach(function(_p) {
      var k = _monKey(_p.name, _p.uid, _p.slotId); if (!stats[k] || stats[k].isGhost) return;
      stats[k].played++;
      stats[k].pointsFor += s2;
      stats[k].pointsAgainst += s1;
      stats[k].setsWon += sw2;
      stats[k].setsLost += sw1;
      stats[k].gamesWon += gw2;
      stats[k].gamesLost += gw1;
      stats[k].tiebreaksWon += tb2;
      stats[k].tiebreaksLost += tb1;
      stats[k].tbPointsWon = (stats[k].tbPointsWon || 0) + _tbp.p2;
      stats[k].tbPointsLost = (stats[k].tbPointsLost || 0) + _tbp.p1;
      if (!team1Won) stats[k].wins++; else stats[k].losses++;
    });
  });

  // Compute winRate (aproveitamento) as tiebreaker for players with fewer games
  Object.keys(stats).forEach(function(k) {
    stats[k].winRate = stats[k].played > 0 ? stats[k].wins / stats[k].played : 0;
  });

  // PONTOS AVANÇADOS: quando o torneio usa advancedScoring, o total avançado por jogador
  // (participação/vitória/games/TB) vira a métrica de classificação DESTE grupo.
  // v4.3.13: passa `matches` (só os jogos DESTE grupo, da fase classificatória) como
  // escopo — senão _calcAdvancedPoints varria TODAS as fases e os jogos da eliminatória
  // (que nem tem PA na config) vazavam na tabela do grupo. Bug: contava 4 jogos onde a
  // classificatória só tem 3 → a PA da tabela mudava DEPOIS da fase 1 e divergia do
  // pareamento (congelado na transição). Agora congela no fim da fase 1.
  var _adv = !!(t && t.advancedScoring && t.advancedScoring.enabled && typeof window._calcAdvancedPoints === 'function');
  if (_adv) {
    Object.keys(stats).forEach(function(k) {
      // Ghost não pontua — nem no PA (2.0.52).
      if (stats[k].isGhost) { stats[k].points = 0; return; }
      // v4.4.117: passa o uid EXATO (stats[k].uid) pro PA — casa os jogos por uid, não por
      // nome (k agora é 'uid:...'; o nome do slot pode estar clobberado). Fecha o homônimo.
      stats[k].points = window._calcAdvancedPoints(t, stats[k].name, category || null, matches, stats[k].uid).total;
    });
  }

  // ── BUCHHOLZ E SONNEBORN-BERGER TAMBÉM AQUI ─────────────────────────────────
  // Eram os dois critérios que o organizador podia configurar e que esta tabela não tinha
  // como aplicar (ficavam NEUTROS). Ordem do dono: os critérios valem "em qualquer fase".
  // Fórmula: a MESMA de _groupTeamStandings — buchholz soma os pontos de TODOS os
  // adversários enfrentados; sonneborn-berger soma os pontos dos adversários VENCIDOS
  // (metade nos empates, que aqui não existem — Rei/Rainha não tem empate).
  // "Pontos" em Rei/Rainha = 3 por vitória, o mesmo peso que a Fase de Grupos usa.
  (function () {
    var _pts = {};
    Object.keys(stats).forEach(function (k) { _pts[k] = (stats[k].wins || 0) * 3; stats[k].buchholz = 0; stats[k].sonnebornBerger = 0; });
    (matches || []).forEach(function (m) {
      if (!m || !m.winner || m.isBye || m.isSitOut) return;
      var l1 = _ladoPares(m.team1, m.team1Uids, m.team1SlotIds), l2 = _ladoPares(m.team2, m.team2Uids, m.team2SlotIds);
      var venceu1 = (window._matchWinnerSide(m) === 1);
      [[l1, l2, venceu1], [l2, l1, !venceu1]].forEach(function (par) {
        par[0].forEach(function (p) {
          var k = _monKey(p.name, p.uid, p.slotId);
          if (!stats[k]) return;
          par[1].forEach(function (o) {
            var ko = _monKey(o.name, o.uid, o.slotId);
            if (!stats[ko]) return;
            stats[k].buchholz += _pts[ko] || 0;
            if (par[2]) stats[k].sonnebornBerger += _pts[ko] || 0;   // só o que ele VENCEU
          });
        });
      });
    });
  })();

  // ── APLICA OS CRITÉRIOS QUE O ORGANIZADOR CONFIGUROU ────────────────────────
  // Ordem do dono (14/ago/2026): "os critérios de desempate devem sempre ser aplicados como
  // quer que tenha configurado o organizador. em todo o torneio. em todos os torneios. em
  // qualquer fase." Até aqui esta tabela usava uma cadeia FIXA no código — a Fase de Grupos
  // e a Liga já honravam `t.tiebreakers`, o Rei/Rainha não. MEDIDO: o Confra configura
  // `confronto_direto → saldo_pontos → vitorias → buchholz → …`, e nada disso era aplicado.
  // Sem configuração (ou sem `t`), cai na cadeia padrão — nada muda pra quem nunca mexeu.
  /* ⛔ A ENTRADA DO `sort` TEM QUE SER CANÔNICA — foi ela que fez a posição balançar.
   * Relato do dono (26/ago): _"quando jogamos eu estava em 3º e a Livia em 4º. depois de
   * arrumarmos algumas coisas essas posições se inverteram. agora voltou a ser como foi"_ —
   * e a consequência, na palavra dele: _"muda duplas e quem segue na competição por qual
   * caminho"_.
   *
   * A CAUSA: `Object.values(stats)` devolve na ordem em que as chaves entraram no objeto —
   * e `stats` é remontado de fontes diferentes conforme a tela (o `standings` gravado, o
   * recálculo dos jogos, o elenco). `Array.prototype.sort` é ESTÁVEL: quando dois empatam
   * em TODOS os critérios, quem decide é essa ordem de chegada. Ela muda, a posição vira.
   * ⭐ MEDIDO no grupo dele: Erika venceu os 3 jogos; ele, Livia e Loraine venceram 1 cada;
   * no saldo Loraine +1 e ELE e a LIVIA empatam em −3 com 1 vitória. Ou seja os dois só se
   * separam no ÚLTIMO critério — são exatamente o par que balançava.
   *
   * ⇒ O conserto é a ENTRADA, não o comparador. Ordenar as linhas por uma chave estável
   * ANTES de comparar faz a estabilidade do `sort` significar alguma coisa: empate total
   * passa a cair sempre no mesmo lado.
   * ⛔ E NÃO é um critério novo: os critérios continuam neutros quando não têm dado — a
   * invariante "sem o mapa de ordem o critério é neutro, nunca volta a sortear na hora"
   * (de quando o `Math.random` saiu daqui) segue valendo palavra por palavra. O que muda é
   * que a lista deixa de chegar embaralhada.
   */
  var _linhas = Object.values(stats).sort(function (x, y) {
    var kx = String((x && (x.uid || x.name)) || ''), ky = String((y && (y.uid || y.name)) || '');
    return kx < ky ? -1 : kx > ky ? 1 : 0;
  });
  /* ⛔ O RETRATO CONGELADO VALE NOS DOIS CAMINHOS. Ele era montado LÁ EMBAIXO, depois do
   * `return` antecipado logo abaixo — então torneio SEM `tiebreakers` configurado nunca
   * honrava `classifCongelada`: a ordem publicada era gravada e a tela seguia recalculando.
   * Achado em 26/ago/2026 caçando o Grupo D do Confra. [[project_classificacao_publicada_congela]] */
  var _cong = group && Array.isArray(group.classifCongelada) ? group.classifCongelada : null;
  var _ordCong = null;
  if (_cong && _cong.length) {
    var _posCong = {};
    _cong.forEach(function (x, i) {
      if (x && x.uid) _posCong['uid:' + x.uid] = i;
      if (x && x.name) _posCong['nome:' + x.name] = i;
    });
    _ordCong = function (l) {
      var byUid = (l && l.uid != null) ? _posCong['uid:' + l.uid] : undefined;
      if (byUid !== undefined) return byUid;
      var byName = (l && l.name) ? _posCong['nome:' + l.name] : undefined;
      return (byName !== undefined) ? byName : 9999;      // fora do retrato → fim
    };
  }
  var _cfgTb = (t && Array.isArray(t.tiebreakers)) ? t.tiebreakers : null;
  if ((!_cfgTb && (!t || ['games_diff', 'wins', 'criteria'].indexOf(t.rankingPrimary) < 0)) || typeof window._standingsCompareConfig !== 'function') {
    if (_ordCong) {
      return _linhas.slice().sort(function (a, b) {
        var d = _ordCong(a) - _ordCong(b);
        if (d) return d;
        return window._standingsCompare(a, b, _adv);      // só entre os que o retrato não cobre
      });
    }
    return _linhas.sort(function (a, b) { return window._standingsCompare(a, b, _adv); });
  }
  var _opts = {
    tiebreakers: _cfgTb, adv: _adv,
    primaryField: t && ['games_diff', 'wins', 'criteria'].indexOf(t.rankingPrimary) >= 0 ? t.rankingPrimary : (_adv ? 'advancedPoints' : 'points'),
    // confronto direto sai dos JOGOS DESTE GRUPO, por uid (nome só pra quem não tem conta)
    h2h: (typeof window._standingsBuildH2H === 'function')
      ? window._standingsBuildH2H(matches, function (m, lado) {
          var u = (typeof window._slotUids === 'function') ? (window._slotUids(m, lado) || []) : [];
          if (u.length) return u;
          var nomes = (lado === 'p1') ? m.team1 : m.team2;
          if (Array.isArray(nomes) && nomes.length) return nomes.filter(Boolean);
          var rot = (lado === 'p1') ? m.p1 : m.p2;
          return rot ? String(rot).split(' / ').map(function (x) { return x.trim(); }).filter(Boolean) : [];
        })
      : {},
    birth: (typeof window._tbBirthByName === 'function') ? window._tbBirthByName(t) : {},
    // `sorteio` = ORDEM DA CHAVE (o que aparece antes conta como sorteado antes)
    ordem: (typeof window._standingsOrdemChave === 'function')
      ? window._standingsOrdemChave(matches, function (m, lado) {
      var u = (typeof window !== 'undefined' && typeof window._slotUids === 'function') ? (window._slotUids(m, lado) || []) : [];
      if (u.length) return u;
      var nomes = (lado === 'p1') ? m.team1 : m.team2;
      if (Array.isArray(nomes) && nomes.length) return nomes.filter(Boolean);
      var rot = (lado === 'p1') ? m.p1 : m.p2;
      return rot ? String(rot).split(' / ').map(function (x) { return x.trim(); }).filter(Boolean) : [];
    })
      : null
  };
  // ⛔ CLASSIFICAÇÃO JÁ PUBLICADA NÃO SE REORDENA.
  //
  // Ordem do dono (22/ago/2026): _"essas duplas que já foram publicadas na classificação não
  // podem mudar. as pessoas já sabem suas duplas. mesmo que seja porque agora o sistema é
  // melhor. azar."_
  //
  // Quando a fase avançou, a ordem do grupo virou FATO: foi ela que formou as duplas Ouro
  // (1º+2º) e Prata (3º+4º) que estão gravadas na chave e que as pessoas já viram. O avanço
  // grava esse retrato em `group.classifCongelada`; daqui pra frente a tela LÊ o retrato em
  // vez de recalcular. Sem isto, melhorar a régua de desempate — e ela melhorou na 2.0.18 —
  // reordenava a tela e ela passava a discordar da chave.
  //
  // As ESTATÍSTICAS continuam vivas (V/D/saldo seguem refletindo os jogos); o que congela é
  // a ORDEM. Quem não está no retrato (entrou depois) vai pro fim, sem furar a ordem antiga.
  // (o retrato já foi montado no topo — vale para os dois caminhos)
  if (_ordCong) {
    return _linhas.slice().sort(function (a, b) {
      var d = _ordCong(a) - _ordCong(b);
      if (d) return d;
      return window._standingsCompareConfig(a, b, _opts);   // só entre os que o retrato não cobre
    });
  }

  return _linhas.sort(function (a, b) { return window._standingsCompareConfig(a, b, _opts); });
};

// ── QUEM ESTÁ NA FRENTE ───────────────────────────────────────────────────────
// A cadeia de desempate PADRÃO mora em js/views/standings-core.js (window._standingsCompare
// no browser/CF, require em Node). Vive lá, e não aqui, porque a ordem de QUEM SOBE pra
// eliminatória (phases-engine._globalStandings) tem que ser a MESMA da tabela — e este
// arquivo não é `require`-ável, então a regra ficaria inalcançável de metade dos contextos.
// Ver o cabeçalho do core: 80 posições divergiam entre as duas ordens no sandbox do Confra.

function _checkGroupRoundComplete(t, groupIndex) {
  if (!t.groups || !t.groups[groupIndex]) return;
  const g = t.groups[groupIndex];
  const activeRound = (g.rounds || []).find(r => r.status === 'active');
  if (!activeRound) return;
  const allDone = (activeRound.matches || []).every(m => m.winner || (m.isBye && !m.sobraAguardaDecisao) || m.isSitOut);
  if (allDone) {
    activeRound.status = 'complete';
    // Activate next pending round
    const nextRound = (g.rounds || []).find(r => r.status === 'pending');
    if (nextRound) nextRound.status = 'active';
  }
}

// Advanced Points System — Liga/Suíço puro (v0.14.51+)
// Calcula pontuação por eventos derivados do placar (games, TB pts) + eventos live (killing, pontos).
// Retorna { total, breakdown } com detalhamento por partida para transparência.
// Invariantes preservados por design de valores: vitória sempre > derrota; dominância recompensada;
// floor per-match em 0 evita totais negativos.
// v2.3.12: conta rodadas JOGADAS vs FOLGAS de um jogador (pra média dinâmica da
// compensação de folga). Uma rodada conta como "jogada" se o jogador disputou
// qualquer partida nela; como "folga" se só folgou (sit-out) sem jogar.
function _playerRoundStats(t, playerName, category) {
  // v2.3.81: distingue folga COMPENSÁVEL (saiu por sorteio/remainder → recebe a
  // média) de folga por INATIVIDADE (jogador desativado optou por sair → 0 pts e
  // a rodada NÃO entra na média). satOutCompensable exclui as inativas.
  var played = 0, satOut = 0, satOutCompensable = 0;
  (t.rounds || []).forEach(function(round) {
    var didPlay = false, didSit = false, sitInactive = false, tookWo = false;
    (round.matches || []).forEach(function(m) {
      if (category && m.category !== category) return;
      // v2.4.30: 'wo' (levou W.O. na rodada) = 0 pts, igual a 'inactive' — NÃO
      // compensável (não entra na média de folga). Só 'remainder' (sobrou do
      // sorteio) recebe a média.
      if (m.isSitOut) { if (m.p1 === playerName) { didSit = true; if (m.sitOutReason === 'inactive' || m.sitOutReason === 'wo') { sitInactive = true; if (m.sitOutReason === 'wo') tookWo = true; } } return; }
      if (m.isBye || !m.winner) return;
      if (m.isMonarch && Array.isArray(m.team1) && Array.isArray(m.team2)) {
        if (m.team1.indexOf(playerName) !== -1 || m.team2.indexOf(playerName) !== -1) didPlay = true;
      } else if (m.p1 === playerName || m.p2 === playerName) {
        didPlay = true;
      }
    });
    // W.O. tem PRECEDÊNCIA sobre jogos fantasma: se o jogador levou W.O. na rodada,
    // ela NÃO conta como jogada (não entra na média) mesmo que o nome dele tenha
    // sobrado em jogos stale no doc. Blindagem do mesmo bug do -100→+1560.
    if (tookWo) { satOut++; }
    else if (didPlay) played++;
    else if (didSit) { satOut++; if (!sitInactive) satOutCompensable++; }
  });
  return { played: played, satOut: satOut, satOutCompensable: satOutCompensable };
}
window._playerRoundStats = _playerRoundStats;

// Crédito da folga na unidade de pontuação da tabela. A escolha pertence ao
// torneio, não ao modo de formação da dupla. Ausência do campo preserva a média
// dinâmica dos documentos anteriores. Inatividade e W.O. já foram excluídos
// de satOutCompensable em _playerRoundStats.
function _rankingSitOutCredit(t, playedPoints, stats) {
  if (!stats || !stats.satOutCompensable) return 0;
  var cfg = t && t.rankingSitOutScoring || {};
  if (cfg.mode === 'zero') return 0;
  if (cfg.mode === 'fixed') {
    var fixed = Number(cfg.points);
    return (Number.isSafeInteger(fixed) && fixed >= 0 ? fixed : 0) * stats.satOutCompensable;
  }
  return stats.played > 0 ? Math.round((playedPoints / stats.played) * stats.satOutCompensable) : 0;
}
window._rankingSitOutCredit = _rankingSitOutCredit;

// Punição de W.O. nos Pontos Avançados — FONTE ÚNICA (motor + diálogos + render).
// Configurável pelo organizador (linha "Punição por W.O." na Pontuação Avançada):
//  • PA desligado → 0 (sem punição);
//  • linha nunca configurada (torneio antigo) → default -100 (regra do dono);
//  • linha desativada → 0; valor alterado → o valor do organizador.
function _woAdvPenalty(t) {
  if (!t || !t.advancedScoring || !t.advancedScoring.enabled) return 0;
  var c = (t.advancedScoring.categories || {}).wo_penalty;
  if (c === undefined) return -100;
  return (c && c.enabled) ? (parseInt(c.value, 10) || 0) : 0;
}
window._woAdvPenalty = _woAdvPenalty;

function _calcAdvancedPoints(t, playerName, category, matchesOverride, uidOverride) {
  if (!t || !t.advancedScoring || !t.advancedScoring.enabled || !playerName) {
    return { total: 0, breakdown: [] };
  }
  var cats = t.advancedScoring.categories || {};
  function getVal(key) {
    var c = cats[key];
    return (c && c.enabled) ? (parseInt(c.value, 10) || 0) : 0;
  }
  var vParticipation = getVal('participation');
  var vMatchWon = getVal('match_won');
  var vGameWon = getVal('game_won');
  var vGameLost = getVal('game_lost');
  var vTbPoint = getVal('tiebreak_point');
  var vKilling = getVal('killing_point');
  var vPointScored = getVal('point_scored');
  // v2.3.12: toggle do organizador. Quando desligado, os pontos que dependem de
  // PLACAR AO VIVO (killing point, ponto marcado) NÃO são aplicados — nivela
  // quem usa placar ao vivo vs quem prefere não usar. Default: aplica.
  if (t.advancedScoring.applyLiveScoring === false) {
    vKilling = 0;
    vPointScored = 0;
  }

  function _playerInSide(side, name) {
    if (Array.isArray(side)) return side.indexOf(name) !== -1;
    if (typeof side !== 'string') return false;
    if (side === name) return true;
    var parts = side.split(' / ');
    return parts.indexOf(name) !== -1;
  }

  var total = 0;
  var breakdown = [];

  // v4.4.115/117: uid do jogador consultado (casa jogos por UID). uidOverride (do caller,
  // ex.: _computeMonarchStandings que já sabe o uid exato do slot) VENCE — fecha até o caso
  // de dois homônimos com o MESMO nome. Sem override, resolve por nome (distinto → uid certo).
  var _queryUid = null;
  try {
    if (uidOverride) _queryUid = uidOverride;
    else {
      var _n2uQ = (typeof window._buildNameToUid === 'function') ? window._buildNameToUid(t) : null;
      if (_n2uQ && Object.prototype.hasOwnProperty.call(_n2uQ, playerName)) _queryUid = _n2uQ[playerName] || null;
    }
  } catch (e) {}

  // v2.3.3: format-agnostic — varre TODAS as partidas do torneio (eliminatórias,
  // grupos, rounds de Liga/Suíço, Rei/Rainha) via coletor canônico, em vez de só
  // t.rounds. Assim Pontos Avançados funciona em qualquer tipo de torneio.
  // v4.3.13: matchesOverride ESCOPA o cálculo a um conjunto de jogos (ex.: a tabela de
  // classificação de um GRUPO Rei/Rainha da Fase 1 passa só os jogos daquele grupo). Sem
  // isso, o coletor global varria TODAS as fases → os jogos da Fase 2 vazavam na PA da
  // tabela da Fase 1 (bug: inflava a PA e mudava a ordem exibida vs. o pareamento congelado
  // na transição). Sem override, comportamento global de sempre (métrica do torneio todo).
  var _allMatches = Array.isArray(matchesOverride)
    ? matchesOverride.slice()
    : ((typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : null);
  if (!_allMatches) {
    _allMatches = [];
    (t.rounds || []).forEach(function(round) { (round.matches || []).forEach(function(mm) { _allMatches.push(mm); }); });
  }
  // DEDUP por id: o mesmo jogo pode aparecer em mais de um container (t.rounds[].matches
  // + t.groups + phaseRounds + cópias stale de substituição/re-sorteio). Sem dedup, os
  // games/vitórias do jogador eram contados 2× (bug: games perdidos inflados). Mantém a
  // 1ª ocorrência de cada id; jogos sem id (raro) passam sem dedup.
  var _seenMid = {};
  _allMatches = _allMatches.filter(function (m) {
    if (!m) return false;
    var k = (m.id != null) ? String(m.id) : null;
    if (k == null) return true;
    if (_seenMid[k]) return false;
    _seenMid[k] = 1; return true;
  });
  // v4.4.113: dedup LÓGICO (além do id). Uma re-geração/re-sorteio da rodada pode criar
  // cópias do MESMO jogo com IDs DIFERENTES (id carrega Date.now()) — a dedup por id não
  // pega, e os games/participação DOBRAVAM nos Pontos Avançados (bug: 6 participações numa
  // rodada Rei/Rainha de 3 jogos; games ganhos acima do máximo físico). Chave lógica: rodada
  // + grupo + categoria + os dois lados (ordenados). Jogos legítimos SEMPRE diferem nessa
  // chave (pares distintos por rodada), então nunca deduplica jogo real. Sit-outs passam
  // (têm lógica própria de folga/inatividade).
  var _seenLogical = {};
  _allMatches = _allMatches.filter(function (m) {
    if (!m || m.isSitOut) return true;
    var _s1 = Array.isArray(m.team1) ? m.team1.slice().sort().join(',') : String(m.p1 || '');
    var _s2 = Array.isArray(m.team2) ? m.team2.slice().sort().join(',') : String(m.p2 || '');
    var _sides = [_s1, _s2].sort().join('__');
    // v4.4.114: NÃO inclui monarchGroup na chave — uma re-geração da rodada põe os MESMOS
    // 4 jogadores num índice de grupo diferente (gi=1 em vez de 0), e incluir o grupo
    // deixava a cópia escapar (por isso "nada mudou"). Os times já identificam o jogo
    // dentro da rodada (um jogador está em UM grupo só).
    var lk = String(m.round || m.roundNumber || 0) + '|' + (m.category || '') + '|' + (m.bracket || '') + '|' + _sides;
    if (_seenLogical[lk]) return false;
    _seenLogical[lk] = 1; return true;
  });
  // Rodadas em que o jogador LEVOU W.O.: ele NÃO jogou (foi substituído). NENHUM jogo
  // dessas rodadas pontua pra ele — só a punição de W.O. Blindagem contra jogos
  // "fantasma" com o nome dele que sobraram no doc após a substituição (a substituição
  // reescreve os slots em uma cópia, mas cópias stale podem restar e o _collectAllMatches
  // as vê). Sem isto, um W.O. somava participação/vitória/games (bug: -100 virava +1560).
  var _woRounds = {};
  _allMatches.forEach(function (m) {
    if (m && m.isSitOut && m.sitOutReason === 'wo' && (!category || m.category === category) &&
        (m.p1 === playerName || _playerInSide(m.p1, playerName))) {
      _woRounds[m.round || m.roundNumber || 0] = true;
    }
  });
  _allMatches.forEach(function(m) {
      if (category && m.category !== category) return;
      if (m.isBye || !m.winner || m.isSitOut) return;
      if (_woRounds[m.round || m.roundNumber || 0]) return; // rodada de W.O. → não jogou, não pontua

      var isMonarch = m.isMonarch && Array.isArray(m.team1) && Array.isArray(m.team2);
      var side1 = isMonarch ? m.team1 : m.p1;
      var side2 = isMonarch ? m.team2 : m.p2;
      // v4.4.115: IDENTIDADE POR UID. Se sabemos o uid do jogador consultado E o jogo guarda
      // uids nos slots, casa POR UID — imune a homônimo e a clobber de nome (ex.: os jogos da
      // Vivian que viraram "Vivi Hirata" por string têm team1Uids da Vivian → não contam pra
      // Vivi Hirata). Sem uid no jogo (dados legados) OU sem uid do consultado → cai no nome.
      var _mHasUids = Array.isArray(m.team1Uids) || Array.isArray(m.team2Uids) || m.p1Uid != null || m.p2Uid != null;
      var isInP1, isInP2;
      if (_queryUid && _mHasUids) {
        var _u1 = isMonarch ? (m.team1Uids || []) : [m.p1Uid];
        var _u2 = isMonarch ? (m.team2Uids || []) : [m.p2Uid];
        isInP1 = _u1.indexOf(_queryUid) !== -1;
        isInP2 = _u2.indexOf(_queryUid) !== -1;
      } else {
        isInP1 = _playerInSide(side1, playerName);
        isInP2 = _playerInSide(side2, playerName);
      }
      if (!isInP1 && !isInP2) return;

      var isDraw = m.winner === 'draw' || m.draw;
      var won;
      if (isDraw) {
        won = false;
      } else if (isMonarch) {
        won = (isInP1 && window._matchWinnerSide(m) === 1) || (isInP2 && window._matchWinnerSide(m) === 2);
      } else {
        won = (isInP1 && window._matchWinnerSide(m) === 1) || (isInP2 && window._matchWinnerSide(m) === 2) || m.winner === playerName;
      }

      var mBreakdown = { round: m.round || m.roundNumber || 0, opponent: isInP1 ? (m.p2 || '') : (m.p1 || ''), won: won, draw: isDraw, items: [] };
      var mTotal = 0;

      if (vParticipation) {
        mTotal += vParticipation;
        mBreakdown.items.push({ key: 'participation', count: 1, unit: vParticipation, value: vParticipation });
      }
      if (won && vMatchWon) {
        mTotal += vMatchWon;
        mBreakdown.items.push({ key: 'match_won', count: 1, unit: vMatchWon, value: vMatchWon });
      }

      var gamesWon = 0, gamesLost = 0, tbPtsWon = 0;
      if (Array.isArray(m.sets) && m.sets.length > 0) {
        m.sets.forEach(function(s) {
          if (s.superTiebreak) {
            tbPtsWon += isInP1 ? (parseInt(s.gamesP1) || 0) : (parseInt(s.gamesP2) || 0);
            return;
          }
          var g1 = parseInt(s.gamesP1) || 0;
          var g2 = parseInt(s.gamesP2) || 0;
          if (isInP1) { gamesWon += g1; gamesLost += g2; }
          else { gamesWon += g2; gamesLost += g1; }
          if (s.tiebreak) {
            var tp1 = parseInt(s.tiebreak.pointsP1) || 0;
            var tp2 = parseInt(s.tiebreak.pointsP2) || 0;
            tbPtsWon += isInP1 ? tp1 : tp2;
          }
        });
      } else {
        var s1 = parseInt(m.scoreP1) || 0;
        var s2 = parseInt(m.scoreP2) || 0;
        gamesWon = isInP1 ? s1 : s2;
        gamesLost = isInP1 ? s2 : s1;
      }
      if (vGameWon && gamesWon > 0) {
        var gw = gamesWon * vGameWon;
        mTotal += gw;
        mBreakdown.items.push({ key: 'game_won', count: gamesWon, unit: vGameWon, value: gw });
      }
      if (vGameLost && gamesLost > 0) {
        var gl = gamesLost * vGameLost;
        mTotal += gl;
        mBreakdown.items.push({ key: 'game_lost', count: gamesLost, unit: vGameLost, value: gl });
      }
      if (vTbPoint && tbPtsWon > 0) {
        var tbp = tbPtsWon * vTbPoint;
        mTotal += tbp;
        mBreakdown.items.push({ key: 'tiebreak_point', count: tbPtsWon, unit: vTbPoint, value: tbp });
      }

      // Eventos live (requer pontuação ao vivo — m.liveStats)
      if (vKilling && m.liveStats) {
        var myKill = isInP1 ? (parseInt(m.liveStats.killingP1) || 0) : (parseInt(m.liveStats.killingP2) || 0);
        if (myKill > 0) {
          var kTotal = myKill * vKilling;
          mTotal += kTotal;
          mBreakdown.items.push({ key: 'killing_point', count: myKill, unit: vKilling, value: kTotal });
        }
      }
      if (vPointScored && m.liveStats) {
        var myPts = isInP1 ? (parseInt(m.liveStats.pointsP1) || 0) : (parseInt(m.liveStats.pointsP2) || 0);
        if (myPts > 0) {
          var pTotal = myPts * vPointScored;
          mTotal += pTotal;
          mBreakdown.items.push({ key: 'point_scored', count: myPts, unit: vPointScored, value: pTotal });
        }
      }

      // Floor per-match em 0
      if (mTotal < 0) {
        mBreakdown.items.push({ key: 'floor', count: 1, unit: -mTotal, value: -mTotal });
        mTotal = 0;
      }
      mBreakdown.total = mTotal;
      total += mTotal;
      breakdown.push(mBreakdown);
  });

  // Crédito de folga por sorteio: zero, valor fixo ou média das rodadas
  // jogadas recalculada após cada novo resultado, conforme escolha do torneio.
  var _rs = _playerRoundStats(t, playerName, category);
  // v2.3.81: só folgas COMPENSÁVEIS (sorteio) recebem a média. Folga por
  // inatividade (desativado) = 0 e não conta.
  if (_rs.satOutCompensable > 0) {
    var _comp = _rankingSitOutCredit(t, total, _rs);
    if (_comp !== 0) {
      var _sitMode = (t.rankingSitOutScoring && t.rankingSitOutScoring.mode) || 'average';
      breakdown.push({
        round: 0, opponent: '', isSitOutComp: true, sitOutRounds: _rs.satOutCompensable, won: false, draw: false,
        items: [{ key: _sitMode === 'fixed' ? 'sitout_fixed' : 'sitout_avg',
          count: _rs.satOutCompensable,
          unit: _sitMode === 'fixed' ? Number(t.rankingSitOutScoring.points) : Math.round(total / _rs.played), value: _comp }],
        total: _comp
      });
      total += _comp;
    }
  }

  // W.O. PENALIZA nos Pontos Avançados (regra do dono, jul/2026): valor CONFIGURÁVEL
  // pelo organizador na linha "Punição por W.O." da Pontuação Avançada — default -100
  // quando o torneio nunca configurou; 0 quando a linha foi desativada. O marcador
  // canônico é o sit-out com sitOutReason 'wo' (p1 = ausente). Aplicado DEPOIS da
  // compensação de folga (não contamina a média) e FORA do floor per-match (o floor
  // protege placar de jogo; o W.O. é penalidade deliberada). Vale no grupo e na
  // geral — ambos somam via _calcAdvancedPoints.
  var _woUnit = _woAdvPenalty(t);
  if (_woUnit) {
    var _woCount = 0;
    _allMatches.forEach(function (m) {
      if (m && m.isSitOut && m.sitOutReason === 'wo' && m.p1 === playerName && (!category || m.category === category)) _woCount++;
    });
    if (_woCount > 0) {
      var _woPen = _woCount * _woUnit;
      breakdown.push({
        round: 0, opponent: '', isWoPenalty: true, won: false, draw: false,
        items: [{ key: 'wo_penalty', count: _woCount, unit: _woUnit, value: _woPen }],
        total: _woPen
      });
      total += _woPen;
    }
  }

  return { total: total, breakdown: breakdown };
}
window._calcAdvancedPoints = _calcAdvancedPoints;

// Média de Pontos Avançados (PA) por rodada JOGADA — base da compensação de
// folga quando o torneio usa Pontos Avançados. Espelha _computeAvgPointsPerRound
// (que faz a média dos pontos simples 3/1/0), mas somando PA. Remove o próprio
// item de compensação de folga do total pra não contaminar a média.
function _computeAvgAdvancedPerRound(t, playerName, category) {
  var rs = _playerRoundStats(t, playerName, category);
  if (!rs.played) return 0;
  var full = _calcAdvancedPoints(t, playerName, category);
  var comp = 0;
  // remove compensação de folga E a penalidade de W.O. — nenhuma das duas é "rodada
  // jogada" e ambas contaminariam a média que baseia a própria compensação.
  (full.breakdown || []).forEach(function(b) { if (b && (b.isSitOutComp || b.isWoPenalty)) comp += (b.total || 0); });
  return Math.round((full.total - comp) / rs.played);
}
window._computeAvgAdvancedPerRound = _computeAvgAdvancedPerRound;

// Compensação de folga (sit-out) atribuída/exibida, respeitando o sistema de
// pontuação do torneio: média de Pontos Avançados quando PA está ativo; senão,
// média dos pontos simples (3/1/0). É a regra do torneio — quem folga recebe a
// sua média no critério que rankeia a tabela.
function _sitOutComp(t, playerName, category) {
  var policy = t && t.rankingSitOutScoring || {};
  if (policy.mode === 'zero') return 0;
  if (policy.mode === 'fixed') {
    var points = Number(policy.points);
    return Number.isSafeInteger(points) && points >= 0 ? points : 0;
  }
  if (t && t.advancedScoring && t.advancedScoring.enabled) {
    return _computeAvgAdvancedPerRound(t, playerName, category);
  }
  return _computeAvgPointsPerRound(t, playerName, category);
}
window._sitOutComp = _sitOutComp;

// v2.2.47: nome do competidor → timestamp de nascimento (pros critérios de
// desempate antiguidade/juventude). birthDate vem no formato "DD/MM/AAAA".
// Para duplas/times, usa a MÉDIA das datas dos membros que tiverem data.
// Também mapeia cada membro individualmente (útil em Rei/Rainha).
// ⚠️ LIA SÓ dd/mm/aaaa — e o perfil grava ISO. Este parser exigia 3 partes separadas por
// barra (`String(bd).split('/')`), então `1980-05-10` devolvia null. O `birthDate` do perfil
// é gravado por `_displayDateToIso` (auth.js), ou seja SEMPRE ISO: na prática os critérios
// `antiguidade` e `juventude` que o organizador configura NUNCA desempataram nada — em fase
// nenhuma, em torneio nenhum. Não era regra desligada, era data que não era lida.
// Agora usa `_spTsData`, o parser ÚNICO de data do app (ISO → dd/mm/aa(aa) → mês por
// extenso → Date.parse), que é o mesmo cânone de [[project_date_parsing_canonical]].
// O fallback antigo fica só pro vendor da CF, que não carrega o store.js — e ele lê o
// formato com barra, que continua válido para dado legado.
function _tbParseBirth(bd) {
  if (!bd) return null;
  if (typeof window !== 'undefined' && typeof window._spTsData === 'function') {
    var ts0 = window._spTsData(bd, { fallback: null });
    return (ts0 == null || isNaN(ts0)) ? null : ts0;
  }
  var p = String(bd).split('/');
  if (p.length !== 3) return null;
  var d = parseInt(p[0], 10), mo = parseInt(p[1], 10), y = parseInt(p[2], 10);
  if (!y || !mo || !d) return null;
  var ts = new Date(y, mo - 1, d).getTime();
  return isNaN(ts) ? null : ts;
}
window._tbBirthByName = function(t) {
  var map = {};
  var parts = (t && Array.isArray(t.participants)) ? t.participants : [];
  parts.forEach(function(p) {
    if (!p || typeof p !== 'object') return;
    var nm = p.displayName || p.name || '';
    var times = [];
    var own = _tbParseBirth(window._pBirth ? window._pBirth(p) : p.birthDate); // v1.3.39: idade perfil-first
    if (own != null) times.push(own);
    if (Array.isArray(p.participants)) {
      p.participants.forEach(function(sub) {
        var st = _tbParseBirth(sub && sub.birthDate);
        if (st != null) times.push(st);
        var sn = sub && (sub.displayName || sub.name);
        if (sn && st != null && map[sn] == null) map[sn] = st;
      });
    }
    if (times.length) {
      var media = times.reduce(function (a, b) { return a + b; }, 0) / times.length;
      if (nm) map[nm] = media;
      // ⚠️ INDEXA TAMBÉM POR UID. O mapa era só por nome, e nome envelhece (a pessoa se
      // renomeia) e repete (dois homônimos viram um) — então o critério `antiguidade`
      // configurado pelo organizador podia cair na pessoa errada, ou não cair em ninguém.
      // As chaves por nome ficam: quem não tem conta só tem o nome.
      if (p.uid) map[p.uid] = media;
      if (Array.isArray(p.participants)) {
        p.participants.forEach(function (sub) {
          var st2 = _tbParseBirth(sub && sub.birthDate);
          if (sub && sub.uid && st2 != null && map[sub.uid] == null) map[sub.uid] = st2;
        });
      }
    }
  });
  return map;
};
window._tbParseBirth = _tbParseBirth;

window._computeStandings = _computeStandings; // expose globally for finishTournament
// ── A CLASSIFICAÇÃO DO TORNEIO É DERIVADA — E TEM UMA PORTA SÓ ───────────────
// ⛔ MEDIDO em produção (26/ago/2026): `t.standings` estava gravado em 2 dos 39 torneios,
// 120 linhas ao todo, TODAS zeradas e NENHUMA com uid. No Confra eram 110 linhas (12,5 KB,
// 16% do documento) dizendo 0 jogo disputado — enquanto o cálculo sobre os mesmos dados dá
// 103 linhas, 95 com jogo e 103 com uid. Não era cache desatualizado: era cadáver.
//
// ⭐ COMO O CADÁVER NASCE, e é isto que esta porta impede: `_computeStandings` lê os jogos de
// `t.rounds[].matches`. Num torneio DIVIDIDO esses jogos moram numa subcoleção, e enquanto
// não chegam o array está vazio — calcular ali devolve uma tabela inteira zerada, com cara
// de resposta legítima. Alguém calculou nesse instante e GRAVOU. Sete sítios diferentes
// faziam `t.standings = _computeStandings(t)`; bastava um deles rodar cedo demais.
//
// A porta devolve `null` — "ainda não sei" — em vez de `[]` ou de uma tabela zerada.
// `null` ≠ `[]`: vazio é uma AFIRMAÇÃO (não tem ninguém), e afirmar isso sem os jogos é
// mentir. [[project_cache_pinta_mas_nao_decide]] [[feedback_no_load_fallback]]
function _jogosFaltando(t) {
  if (!t) return false;
  if (t._faltamPesados) return true;                 // o enxerto já sabe que não achou
  var esperado = (typeof t._nJogos === 'number') ? t._nJogos : null;
  if (esperado == null) return false;                // torneio inteiro: não há o que esperar
  var tem = ((t.matches || []).length);
  (t.rounds || []).forEach(function (r) {
    if (!r) return;
    tem += ((r.matches || []).length);
    (r.monarchGroups || []).forEach(function (g) {
      if (!g) return;
      tem += ((g.matches || []).length);
      (g.rounds || []).forEach(function (rr) { tem += (((rr && rr.matches) || []).length); });
    });
  });
  return tem < esperado;
}
window._jogosFaltando = _jogosFaltando;

// A ÚNICA porta de leitura da classificação do TORNEIO. Devolve `null` se os jogos ainda
// não chegaram — quem chama decide o que mostrar, mas ninguém recebe zero como se fosse fato.
function _standingsDoTorneio(t) {
  if (!t) return null;
  if (_jogosFaltando(t)) return null;
  try { return _computeStandings(t); } catch (e) { return null; }
}
window._standingsDoTorneio = _standingsDoTorneio;

// A ÚNICA porta de ESCRITA em memória. Substitui os 7 `t.standings = _computeStandings(t)`
// espalhados (bracket-logic ×5, bracket-ui, tournaments-draw-prep). Não grava zero por cima
// de nada: sem os jogos, deixa como está.
// ⚠️ E `standings` NÃO vai mais pro banco — é derivado (ver firebase-db.saveTournament).
function _poeStandings(t) {
  if (!t) return null;
  var st = _standingsDoTorneio(t);
  if (st) t.standings = st;
  return t.standings || null;
}
window._poeStandings = _poeStandings;

function _publishTitlesIfReady(t) {
  if (!t || !(t.rulesContractVersion >= 2)) return true;
  var resolver = window.ScoreplaceTournamentTitles;
  if (!resolver || !window._phasesEngine) return false;
  var resolved = resolver.resolve(t, {
    engine: window._phasesEngine,
    teamCore: window.ScoreplaceTeamCompetition,
    standings: _computeStandings
  });
  if (!resolved.ok) return false;
  t.titleAwards = resolved.titles.map(function (title) {
    return Object.assign({ rulesContractVersion: 2 }, title);
  });
  return true;
}
window._publishTitlesIfReady = _publishTitlesIfReady;

function _computeStandings(t, category) {
  if(t?.participantSlotReplacements) {
    if(!window.ScoreplaceParticipantSlots) throw new Error('Recarregue o aplicativo para ler a pontuação das substituições.');
    t=window.ScoreplaceParticipantSlots.projectStandings(t,t,category);
  }
  const scoreMap = {};
  // O Super 8 de sorteio único guarda as sete rodadas em matches; rounds é vazio.
  // A classificação deve ler os mesmos confrontos que a tela e o placar editam.
  var _standingsRounds = (t.superEight === true && Array.isArray(t.matches) && t.matches.length)
    ? [{ matches: t.matches.filter(function (m) { return m && (m.phaseIndex == null || m.phaseIndex === 0) && m.isMonarch; }) }]
    : (t.rounds || []);

  // v2.4.30: "Jogador X" (convidado preenchendo vaga de W.O. num grupo de Liga)
  // nunca pontua e nunca entra na classificação. Os nomes ghost ficam em
  // t.ligaGhosts. Auto-contido aqui pra valer também no Cloud Function autoDraw.
  const _ghostSet = Array.isArray(t.ligaGhosts) ? t.ligaGhosts : [];
  const _isGhost = function(name) { return name && _ghostSet.indexOf(name) !== -1; };

  // v4.4.122: CLASSIFICAÇÃO POR UID (mesma blindagem do _computeMonarchStandings v4.4.117 e
  // do _buildHeadToHead v4.4.121). A linha da tabela é chaveada por UID quando conhecido —
  // dois homônimos, ou um nome clobberado no meio do torneio com o uid correto no slot do jogo,
  // NUNCA se somam na mesma linha nem racham em duas. Sem isto, o desempate confronto_direto
  // (e a própria agregação de pontos) podia casar a linha errada. Fontes de uid, em ordem:
  //   (1) uid do próprio slot do jogo (m.p1Uid/m.p2Uid nos 1v1; team1Uids/team2Uids no monarch);
  //   (2) nome→uid derivado dos PRÓPRIOS jogos (cobre nome clobberado que só o jogo carrega o uid);
  //   (3) nome→uid do elenco (_buildNameToUid).
  // Sem uid (dados legados, dupla pré-formada "p1 / p2" que é UMA entidade sem uid único) → cai
  // no nome puro = comportamento antigo. O nome exibido (s.name) vem do elenco no SEED (roda antes
  // do loop de jogos) → nome clobberado no jogo não corrompe a label. Auto-contido pra valer também
  // no Cloud Function autoDraw (vendor de bracket-logic.js).
  var _n2u = (typeof window._buildNameToUid === 'function') ? window._buildNameToUid(t) : {};
  var _matchN2u = {};
  _standingsRounds.forEach(function (r) {
    (r.matches || []).forEach(function (m) {
      if (!m) return;
      if (m.p1 && m.p1Uid && !_matchN2u[m.p1]) _matchN2u[m.p1] = m.p1Uid;
      if (m.p2 && m.p2Uid && !_matchN2u[m.p2]) _matchN2u[m.p2] = m.p2Uid;
      (m.team1 || []).forEach(function (nm, i) { var u = (m.team1Uids || [])[i]; if (nm && u && !_matchN2u[nm]) _matchN2u[nm] = u; });
      (m.team2 || []).forEach(function (nm, i) { var u = (m.team2Uids || [])[i]; if (nm && u && !_matchN2u[nm]) _matchN2u[nm] = u; });
    });
  });
  function _idKey(name, slotUid) {
    if (name == null) return name;
    var u = slotUid || _matchN2u[name] || _n2u[name] || null;
    return u ? ('uid:' + u) : String(name);
  }
  function _uidOfKey(k) { return (typeof k === 'string' && k.indexOf('uid:') === 0) ? k.slice(4) : null; }

  // Em torneio com vagas de teste, a ordem do sorteio é o elenco de fato.
  // O cadastro legado pode conter rótulo/numeração anterior sem jogo correspondente.
  const allP = (t.superEight === true && t.superEightDrawMode === 'single' &&
      (!Array.isArray(t.rounds) || !t.rounds.length) &&
      Array.isArray(t.matches) && t.matches.length >= 14 && t.superEightOrders &&
      Array.isArray(t.superEightOrders._default_) && t.superEightOrders._default_.length)
    ? t.superEightOrders._default_
    : (Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {}));
  allP.forEach(p => {
    // v4.0.76: nome de EXIBIÇÃO canônico (_entryDisplayName, derivado da estrutura) — a
    // dupla pré-formada vira a label "p1 / p2", mas a IDENTIDADE é uid (resolvida na borda
    // por _userTeamInMatch achando ESTA entrada pelo mesmo nome canônico → p1Uid/p2Uid).
    // Sem isto, o displayName dessas duplas vinha só com o p1 e o Suíço quebrava em "single".
    // Inline de fallback pra valer no autoDraw CF (sem store.js). Liga=indivíduos→displayName.
    const name = (typeof window._entryDisplayName === 'function')
      ? window._entryDisplayName(p)
      : ((typeof p === 'string') ? p
        : ((p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name)) ? ((p.p1Name || p.p1Uid || '') + ' / ' + (p.p2Name || p.p2Uid || ''))
        : (Array.isArray(p.participants) && p.participants.length > 1)
          ? p.participants.map(function (x) { return (typeof x === 'string') ? x : (x.displayName || x.name || ''); }).filter(Boolean).join(' / ')
          : (p.displayName || p.name || ''));
    // If filtering by category, only include participants in that category (supports multi-cat)
    if (category) {
      if (typeof p === 'object' && window._participantInCategory) {
        if (!window._participantInCategory(p, category)) return;
      } else {
        var pCat = typeof p === 'object' ? (p.category || '') : '';
        if (pCat !== category) return;
      }
    }
    // v4.4.122: uid do participante = identidade (só individual; dupla pré-formada "p1 / p2" e
    // participante-string não têm uid único → name-key). O SEED define o s.name canônico.
    var _pUid = (p && typeof p === 'object' && !((p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name)) && !(Array.isArray(p.participants) && p.participants.length > 1)) ? (p.uid || null) : null;
    var _pk = _idKey(name, _pUid);
    if (name && !scoreMap[_pk]) scoreMap[_pk] = { key: _pk, uid: (_pUid || _uidOfKey(_pk)), name: name, points: 0, wins: 0, losses: 0, draws: 0, pointsDiff: 0, played: 0, category: category || '', setsWon: 0, setsLost: 0, gamesWon: 0, gamesLost: 0, tiebreaksWon: 0 };
  });

  _standingsRounds.forEach(round => {
    (round.matches || []).forEach(m => {
      // If filtering by category, only count matches in that category
      if (category && m.category !== category) return;

      // Helper to ensure dynamic entry has GSM fields. v4.4.122: chaveia por uid (via _idKey) e
      // retorna a CHAVE (uid:… ou nome) — null pra ghost. O seed já fixou o s.name canônico; aqui
      // só cai quem não estava no elenco (raro). Nome novo → row com name = nome do jogo.
      function _ensureEntry(name, slotUid) {
        if (_isGhost(name)) return null; // Jogador X nunca entra na classificação
        var k = _idKey(name, slotUid);
        if (!scoreMap[k]) scoreMap[k] = { key: k, uid: _uidOfKey(k), name: name, points: 0, wins: 0, losses: 0, draws: 0, pointsDiff: 0, played: 0, category: category || '', setsWon: 0, setsLost: 0, gamesWon: 0, gamesLost: 0, tiebreaksWon: 0 };
        return k;
      }

      // Accumulate GSM (sets/games/tiebreaks) stats from match. v4.4.122: recebe as CHAVES já
      // resolvidas por uid (kP1/kP2) em vez de reler m.p1/m.p2 por nome.
      function _accumulateGSM(m, kP1, kP2) {
        /* ⛔⛔ PONTO DE RALLY PRIMEIRO, e FORA do `return` dos sets. O saldo vale na unidade mais rica
         * — rally > games > sets (`RIQUEZA_DO_SALDO`, src/domain/standings.ts) — e este construtor
         * nunca coletava rally. Pior: sair cedo quando não há `m.sets` descartaria o rally de um jogo
         * medido só ao vivo. ⇒ coleta antes, e o `return` dos sets continua valendo só para sets/games.
         * Sem placar ao vivo os dois ficam em 0 e `temUnidade` reprova a régua sozinha, descendo a
         * escada para games e, sem games, para sets. */
        if (m.liveStats) {
          var _rp1 = parseInt(m.liveStats.pointsP1) || 0;
          var _rp2 = parseInt(m.liveStats.pointsP2) || 0;
          if (scoreMap[kP1]) {
            scoreMap[kP1].rallyFor = (scoreMap[kP1].rallyFor || 0) + _rp1;
            scoreMap[kP1].rallyAgainst = (scoreMap[kP1].rallyAgainst || 0) + _rp2;
          }
          if (scoreMap[kP2]) {
            scoreMap[kP2].rallyFor = (scoreMap[kP2].rallyFor || 0) + _rp2;
            scoreMap[kP2].rallyAgainst = (scoreMap[kP2].rallyAgainst || 0) + _rp1;
          }
        }
        if (!Array.isArray(m.sets) || m.sets.length === 0) return;
        var sw1 = 0, sw2 = 0, gw1 = 0, gw2 = 0, tb1 = 0, tb2 = 0;
        m.sets.forEach(function(s) {
          if (s.superTiebreak) return; // STB é ponto de tiebreak, não game nem set
          var g1 = parseInt(s.gamesP1) || 0;
          var g2 = parseInt(s.gamesP2) || 0;
          gw1 += g1; gw2 += g2;
          if (g1 > g2) sw1++; else if (g2 > g1) sw2++;
          if (s.tiebreak) {
            var tp1 = parseInt(s.tiebreak.pointsP1) || 0;
            var tp2 = parseInt(s.tiebreak.pointsP2) || 0;
            if (tp1 > tp2) tb1++; else if (tp2 > tp1) tb2++;
          }
        });
        // pontos de tie-break (leitor único — ver standings-core.tiebreakPointsOfMatch)
        var _tbpG = (typeof window._standingsTbPoints === 'function') ? window._standingsTbPoints(m) : { p1: 0, p2: 0 };
        if (scoreMap[kP1]) { scoreMap[kP1].setsWon += sw1; scoreMap[kP1].setsLost += sw2; scoreMap[kP1].gamesWon += gw1; scoreMap[kP1].gamesLost += gw2; scoreMap[kP1].tiebreaksWon += tb1; scoreMap[kP1].tbPointsWon = (scoreMap[kP1].tbPointsWon || 0) + _tbpG.p1; scoreMap[kP1].tbPointsLost = (scoreMap[kP1].tbPointsLost || 0) + _tbpG.p2; }
        if (scoreMap[kP2]) { scoreMap[kP2].setsWon += sw2; scoreMap[kP2].setsLost += sw1; scoreMap[kP2].gamesWon += gw2; scoreMap[kP2].gamesLost += gw1; scoreMap[kP2].tiebreaksWon += tb2; scoreMap[kP2].tbPointsWon = (scoreMap[kP2].tbPointsWon || 0) + _tbpG.p2; scoreMap[kP2].tbPointsLost = (scoreMap[kP2].tbPointsLost || 0) + _tbpG.p1; }
      }

      // Sit-out (folga): NÃO pontua aqui. v2.3.12: a compensação é a MÉDIA das
      // rodadas JOGADAS (recalculada a cada rodada), aplicada DEPOIS do loop —
      // tanto nos pontos simples quanto nos avançados. O `m.sitOutPoints`
      // congelado (legado) deixou de ser usado. Folga nunca conta como
      // vitória/partida disputada.
      if (m.isSitOut) { if (m.p1) _ensureEntry(m.p1); return; }
      // Skip BYE and unresolved matches
      if (!m.winner || m.isBye || m.isSitOut) return;

      // Rei/Rainha (monarch) matches in Liga: individual stats from team matches
      if (m.isMonarch && m.team1 && m.team2) {
        var ms1 = parseInt(m.scoreP1) || 0;
        var ms2 = parseInt(m.scoreP2) || 0;
        var isDraw = m.winner === 'draw' || m.draw;
        var team1Won = !isDraw && window._matchWinnerSide(m) === 1;
        var team2Won = !isDraw && window._matchWinnerSide(m) === 2;
        // v2.3.15: acumula GAMES p/ a coluna "% games". O bloco monarch não chama
        // _accumulateGSM, então some aqui: usa m.sets quando houver (soma games de
        // todos os sets), senão usa scoreP1/scoreP2 (ex.: 6×2).
        // v3.0.x: além de games, acumula SETS e TIEBREAKS (igual _computeMonarchStandings).
        // Antes só games eram somados aqui → coluna ±S zerava e o desempate por set
        // (saldo_sets/sets_vencidos, que lideram os tiebreakers GSM) não fazia nada.
        var _g1 = 0, _g2 = 0, _sw1 = 0, _sw2 = 0, _tb1 = 0, _tb2 = 0;
        if (Array.isArray(m.sets) && m.sets.length) {
          m.sets.forEach(function(st){
            if (st.superTiebreak) return; // saldo de games exclui o placar 10–8 do STB
            var sg1 = parseInt(st.gamesP1) || 0, sg2 = parseInt(st.gamesP2) || 0;
            _g1 += sg1; _g2 += sg2;
            if (sg1 > sg2) _sw1++; else if (sg2 > sg1) _sw2++;
            if (st.tiebreak) {
              var _tp1 = parseInt(st.tiebreak.pointsP1) || 0, _tp2 = parseInt(st.tiebreak.pointsP2) || 0;
              if (_tp1 > _tp2) _tb1++; else if (_tp2 > _tp1) _tb2++;
            }
          });
        } else { _g1 = ms1; _g2 = ms2; }
        // pontos de tie-break (leitor único — ver standings-core.tiebreakPointsOfMatch)
        var _tbpM = (typeof window._standingsTbPoints === 'function') ? window._standingsTbPoints(m) : { p1: 0, p2: 0 };
        m.team1.forEach(function(name, _i) {
          if (_isGhost(name)) return; // Jogador X joga mas não pontua
          var k = _ensureEntry(name, Array.isArray(m.team1Uids) ? m.team1Uids[_i] : null);
          if (!k) return;
          scoreMap[k].played++;
          scoreMap[k].pointsDiff += (ms1 - ms2);
          scoreMap[k].gamesWon += _g1; scoreMap[k].gamesLost += _g2;
          scoreMap[k].setsWon += _sw1; scoreMap[k].setsLost += _sw2; scoreMap[k].tiebreaksWon += _tb1;
          scoreMap[k].tbPointsWon = (scoreMap[k].tbPointsWon || 0) + _tbpM.p1; scoreMap[k].tbPointsLost = (scoreMap[k].tbPointsLost || 0) + _tbpM.p2;
          if (isDraw) { scoreMap[k].draws = (scoreMap[k].draws || 0) + 1; scoreMap[k].points += 1; }
          else if (team1Won) { scoreMap[k].wins++; scoreMap[k].points += 3; }
          else { scoreMap[k].losses++; }
        });
        m.team2.forEach(function(name, _i) {
          if (_isGhost(name)) return; // Jogador X joga mas não pontua
          var k = _ensureEntry(name, Array.isArray(m.team2Uids) ? m.team2Uids[_i] : null);
          if (!k) return;
          scoreMap[k].played++;
          scoreMap[k].pointsDiff += (ms2 - ms1);
          scoreMap[k].gamesWon += _g2; scoreMap[k].gamesLost += _g1;
          scoreMap[k].setsWon += _sw2; scoreMap[k].setsLost += _sw1; scoreMap[k].tiebreaksWon += _tb2;
          scoreMap[k].tbPointsWon = (scoreMap[k].tbPointsWon || 0) + _tbpM.p2; scoreMap[k].tbPointsLost = (scoreMap[k].tbPointsLost || 0) + _tbpM.p1;
          if (isDraw) { scoreMap[k].draws = (scoreMap[k].draws || 0) + 1; scoreMap[k].points += 1; }
          else if (team2Won) { scoreMap[k].wins++; scoreMap[k].points += 3; }
          else { scoreMap[k].losses++; }
        });
        return;
      }

      // v4.4.122: chaves por uid dos dois lados (kP1/kP2) — usadas em todo o bloco 1v1.
      var kP1 = _ensureEntry(m.p1, m.p1Uid);
      var kP2 = _ensureEntry(m.p2, m.p2Uid);
      if (!kP1 || !kP2) return; // ghost em algum lado

      // Handle draws — both players get 1 point each
      if (m.winner === 'draw' || m.draw) {
        scoreMap[kP1].draws = (scoreMap[kP1].draws || 0) + 1;
        scoreMap[kP2].draws = (scoreMap[kP2].draws || 0) + 1;
        scoreMap[kP1].points += 1;
        scoreMap[kP2].points += 1;
        scoreMap[kP1].played++;
        scoreMap[kP2].played++;
        var ds1 = parseInt(m.scoreP1) || 0;
        var ds2 = parseInt(m.scoreP2) || 0;
        scoreMap[kP1].pointsDiff += (ds1 - ds2);
        scoreMap[kP2].pointsDiff += (ds2 - ds1);
        if (!Array.isArray(m.sets) || !m.sets.length) {
          scoreMap[kP1].gamesWon += ds1; scoreMap[kP1].gamesLost += ds2;
          scoreMap[kP2].gamesWon += ds2; scoreMap[kP2].gamesLost += ds1;
        }
        _accumulateGSM(m, kP1, kP2);
        return;
      }

      var winnerIsP1 = window._matchWinnerSide(m) === 1;
      var kW = winnerIsP1 ? kP1 : kP2;
      var kL = winnerIsP1 ? kP2 : kP1;

      scoreMap[kW].wins++;
      scoreMap[kW].points += 3;
      scoreMap[kW].played++;
      scoreMap[kL].losses++;
      scoreMap[kL].played++;

      const s1 = parseInt(m.scoreP1) || 0;
      const s2 = parseInt(m.scoreP2) || 0;
      scoreMap[kP1].pointsDiff += (s1 - s2);
      scoreMap[kP2].pointsDiff += (s2 - s1);
      if (!Array.isArray(m.sets) || !m.sets.length) {
        scoreMap[kP1].gamesWon += s1; scoreMap[kP1].gamesLost += s2;
        scoreMap[kP2].gamesWon += s2; scoreMap[kP2].gamesLost += s1;
      }
      _accumulateGSM(m, kP1, kP2);
    });
  });

  const standings = Object.values(scoreMap);

  // Build Buchholz scores (sum of opponents' points)
  var allRoundMatches = _standingsRounds.flatMap(r => r.matches || []);
  if (category) allRoundMatches = allRoundMatches.filter(m => m.category === category);
  // v4.4.122: Buchholz/Sonneborn-Berger comparam por CHAVE (uid) — não mais por nome. mk1/mk2 são
  // as chaves resolvidas dos dois lados do jogo; s.key é a chave da linha atual.
  standings.forEach(s => {
    s.buchholz = 0;
    allRoundMatches.forEach(m => {
      if (m.isBye || !m.winner) return;
      var mk1 = _idKey(m.p1, m.p1Uid), mk2 = _idKey(m.p2, m.p2Uid);
      if (m.winner === 'draw' || m.draw) {
        // Empate: ambos jogaram contra o outro — contar pontos do oponente
        if (mk1 === s.key && scoreMap[mk2]) s.buchholz += scoreMap[mk2].points;
        if (mk2 === s.key && scoreMap[mk1]) s.buchholz += scoreMap[mk1].points;
        return;
      }
      if (mk1 === s.key && scoreMap[mk2]) s.buchholz += scoreMap[mk2].points;
      if (mk2 === s.key && scoreMap[mk1]) s.buchholz += scoreMap[mk1].points;
    });
    // Sonneborn-Berger: sum of points of opponents you beat + half points of opponents you drew
    s.sonnebornBerger = 0;
    allRoundMatches.forEach(m => {
      if (m.isBye || !m.winner) return;
      var mk1 = _idKey(m.p1, m.p1Uid), mk2 = _idKey(m.p2, m.p2Uid);
      if (m.winner === 'draw' || m.draw) {
        // Empate: metade dos pontos do oponente
        var oppK = mk1 === s.key ? mk2 : (mk2 === s.key ? mk1 : null);
        if (oppK && scoreMap[oppK]) s.sonnebornBerger += scoreMap[oppK].points * 0.5;
        return;
      }
      // vencedor desta partida = s? (compara a chave do vencedor com s.key)
      var kWin = window._matchWinnerSide(m) === 1 ? mk1 : mk2;
      if (kWin === s.key) {
        var oppK2 = mk1 === s.key ? mk2 : mk1;
        if (scoreMap[oppK2]) s.sonnebornBerger += scoreMap[oppK2].points;
      }
    });
  });

  // Compute gamesDiff for each player
  standings.forEach(function(s) { s.gamesDiff = (s.gamesWon || 0) - (s.gamesLost || 0); s.setsDiff = (s.setsWon || 0) - (s.setsLost || 0); });

  // Advanced Points: compute per player if enabled. v2.3.12: o total já inclui
  // a compensação de folga (média das rodadas jogadas), calculada dentro de
  // _calcAdvancedPoints — então os avançados não precisam de ajuste extra aqui.
  if (t.advancedScoring && t.advancedScoring.enabled && typeof _calcAdvancedPoints === 'function') {
    // v4.3.14: escopa a PA aos jogos DESTA fase — os MESMOS de t.rounds que já contamos
    // pra V/saldo acima. Sem isto, o coletor global de _calcAdvancedPoints varria também
    // as fases seguintes (eliminatória vive em t.matches) e a classificação da fase
    // anterior MUDAVA depois de avançar. Congela a fase: nada da fase seguinte a altera.
    var _phaseMatches = [];
    _standingsRounds.forEach(function(r){ (r.matches || []).forEach(function(m){ if (m) _phaseMatches.push(m); }); });
    standings.forEach(function(s) {
      s.advancedPoints = _calcAdvancedPoints(t, s.name, category, _phaseMatches).total;
    });
  }

  // O mesmo crédito de folga vale para pontos simples e avançados. Média sem
  // rodada jogada é zero; valor fixo pode pontuar antes da primeira partida.
  standings.forEach(function(s) {
    var _rsB = _playerRoundStats(t, s.name, category);
    s.sitOutRounds = _rsB.satOut;
    // v2.3.81: compensa só folgas por sorteio (satOutCompensable). Folga por
    // inatividade (desativado) = 0 pts e não muda a média.
    s.points += _rankingSitOutCredit(t, s.points, _rsB);
  });

  // v0.17.40: ordem padrão recomendada (alinhada com a UI em
  // create-tournament.js): Confronto Direto → Saldo → Vitórias → Buchholz
  // → Sonneborn-Berger → Sorteio. Baseada em padrões ITF (tênis), FIDE
  // (xadrez) e FIBA (basquete). Em GSM, critérios de sets/games entram
  // entre Saldo e Vitórias pra dar granularidade ao desempate. Quando
  // Pontos Avançados está ativo, vai pro topo (já era assim).
  // O padrão só se aplica a torneios sem lista configurada. [] é explícito.
  var defaultTb = ['confronto_direto', 'saldo_pontos', 'vitorias', 'buchholz', 'sonneborn_berger', 'antiguidade', 'sorteio'];
  if (t.scoring && t.scoring.type === 'sets') {
    defaultTb = ['confronto_direto', 'saldo_sets', 'saldo_games', 'saldo_pontos_tiebreak', 'sets_vencidos', 'games_vencidos', 'tiebreaks_vencidos', 'vitorias', 'buchholz', 'sonneborn_berger', 'antiguidade', 'sorteio'];
  }
  if (t.advancedScoring && t.advancedScoring.enabled) {
    defaultTb = ['pontos_avancados'].concat(defaultTb);
  }
  // In either extra-singles mode, display only the criteria that run before
  // the singles decision. `singles_then_draw` goes straight to singles;
  // `singles_draw_two` draws two when 3+ remain tied. Exclude stale fallback
  // values from displayed standings too, including older tournament records.
  const tieResolution = t.fmt2 && t.fmt2.tieResolution;
  const tiebreakers = Array.isArray(t.tiebreakers)
    ? (tieResolution === 'singles_then_draw' && !t.fmt2.rankingScoringCount ? []
      : tieResolution === 'singles_then_draw' || tieResolution === 'singles_draw_two' || tieResolution === 'referee_draw'
        ? t.tiebreakers.filter(function (key) { return key !== 'sorteio'; })
        : t.tiebreakers)
    : defaultTb;

  // v2.2.47: mapa nome→timestamp de nascimento (pros critérios antiguidade/juventude)
  var birthByName = (typeof window._tbBirthByName === 'function') ? window._tbBirthByName(t) : {};

  // Build head-to-head map for confronto_direto.
  // v4.4.122: chaveado por UID (via _idKey) dos dois lados — não mais por nome cru. Assim o
  // desempate confronto_direto casa a linha certa mesmo com nome clobberado / homônimos (o uid
  // correto vive no slot do jogo). Duplas pré-formadas (sem uid único) caem no nome, como antes.
  const h2h = {};
  allRoundMatches.forEach(m => {
    if (!m.winner || m.isBye || m.isSitOut) return;
    var mk1 = _idKey(m.p1, m.p1Uid), mk2 = _idKey(m.p2, m.p2Uid);
    const isDraw = m.winner === 'draw' || m.draw;
    if (isDraw) {
      const key = `${mk1}|||${mk2}|||d`;
      h2h[key] = (h2h[key] || 0) + 1;
      const keyReverse = `${mk2}|||${mk1}|||d`;
      h2h[keyReverse] = (h2h[keyReverse] || 0) + 1;
    } else {
      var kWin = window._matchWinnerSide(m) === 1 ? mk1 : mk2;
      var kLos = window._matchWinnerSide(m) === 1 ? mk2 : mk1;
      const key = `${kWin}|||${kLos}`;
      h2h[key] = (h2h[key] || 0) + 1;
    }
  });

  // v2.3.11: quando o Sistema de Pontos Avançado está ativo, ELE é a pontuação
  // PRINCIPAL da Liga (substitui os pontos simples 3/1/0 como critério primário).
  // Os pontos avançados já são recomputados de todas as partidas em
  // _calcAdvancedPoints. Sem o sistema ativo, segue o padrão 3/1/0.
  var _advPrimary = !!(t.advancedScoring && t.advancedScoring.enabled);
  // ── DESEMPATE: O MESMO COMPARADOR DO RESTO DO APP ────────────────────────────
  // Era o TERCEIRO switch de critérios do projeto (a tabela do Rei/Rainha e a da Fase de
  // Grupos tinham os outros dois) — três cópias da mesma regra, que é o que faz uma delas
  // divergir na primeira mudança. Agora as três chamam `standingsCompareConfig`.
  //
  // ⚠️ E ISSO MATA UM DEFEITO MEDIDO: aqui o critério `sorteio` fazia
  // `return Math.random() - 0.5` DENTRO do comparador. Rodando 40 vezes o MESMO dado com
  // empate total saíam DUAS ordens diferentes (24× A>B, 16× B>A) — a classificação mudava
  // entre um render e outro, e a transição de fase podia levar gente diferente. Pior:
  // aleatório em comparador viola a consistência que o `sort` exige, então podia embaralhar
  // até quem NÃO estava empatado. O sorteio virou determinístico (hash da identidade +
  // semente do torneio): continua imprevisível, mas dá o mesmo resultado toda vez.
  var _cmpStd = (typeof window !== 'undefined' && typeof window._standingsCompareConfig === 'function')
    ? window._standingsCompareConfig : null;
  if (!_cmpStd && typeof require === 'function') {
    try { _cmpStd = require('./standings-core.js').standingsCompareConfig; } catch (e) { _cmpStd = null; }
  }
  if (_cmpStd) {
    var _optsStd = {
      tiebreakers: tiebreakers,
      // com pontuação avançada ligada, é ela que lidera — senão os pontos simples
      primaryField: ['games_diff', 'wins', 'criteria'].indexOf(t.rankingPrimary) >= 0 ? t.rankingPrimary : (_advPrimary ? 'advancedPoints' : 'points'),
      h2h: h2h, birth: birthByName,
      // `sorteio` = ORDEM DA CHAVE (quem aparece no jogo mais cedo vem antes) — regra do dono
      ordem: (typeof window._standingsOrdemChave === 'function')
        ? window._standingsOrdemChave(allRoundMatches, function (m, lado) {
      var u = (typeof window !== 'undefined' && typeof window._slotUids === 'function') ? (window._slotUids(m, lado) || []) : [];
      if (u.length) return u;
      var nomes = (lado === 'p1') ? m.team1 : m.team2;
      if (Array.isArray(nomes) && nomes.length) return nomes.filter(Boolean);
      var rot = (lado === 'p1') ? m.p1 : m.p2;
      return rot ? String(rot).split(' / ').map(function (x) { return x.trim(); }).filter(Boolean) : [];
    })
        : null
    };
    standings.sort(function (a, b) { return _cmpStd(a, b, _optsStd); });
  } else {
    // Sem o comparador canônico não se inventa uma segunda regra: mantém a ordem e avisa.
    if (typeof console !== 'undefined' && console.warn) console.warn('[standings] comparador ausente — ordem preservada');
  }

  return t.participantSlotReplacements ? window.ScoreplaceParticipantSlots.eligibleRows(standings,t,category) : standings;
}

// ─── Get champion (only from actual final with real participants) ──────────────
function _getChampion(t, activeRounds) {
  if (!activeRounds || activeRounds.length === 0) return null;

  const allMatches = t.matches || [];
  const roundsMap = {};
  allMatches.forEach(m => { if (!roundsMap[m.round]) roundsMap[m.round] = []; roundsMap[m.round].push(m); });

  // Champion only exists when ALL active rounds are complete (every non-BYE match has a winner)
  const allDone = activeRounds.every(r =>
    (roundsMap[r] || []).every(m => m.winner || (m.isBye && !m.sobraAguardaDecisao))
  );
  if (!allDone) return null;

  const lastRound = activeRounds[activeRounds.length - 1];
  const finalMatches = (roundsMap[lastRound] || []).filter(m => !m.isBye && m.p1 !== 'TBD');
  if (finalMatches.length === 0) return null;

  // All final matches must have a winner (handles double elim grand final too)
  const final = finalMatches.find(m => m.winner);
  return final ? final.winner : null;
}

// ─── Find match anywhere ──────────────────────────────────────────────────────
// Exposto pro window explicitamente: no browser _findMatch já é global (script top-level),
// mas via require() do vendor (draw-core) top-level vira LOCAL — bracket-ui._applyResultToTournament
// chama window._findMatch. Ver project_draw_canonization_cf_phase23_deferred.
window._findMatch = _findMatch;
function _findMatch(t, matchId) {
  // Use canonical collector: covers all 7 storage shapes
  // (t.matches, t.thirdPlaceMatch, t.rounds[].matches, t.groups[].matches,
  //  t.groups[].rounds[] array form, t.rodadas[].matches, t.rodadas[] array form).
  // Previously missed t.groups[].matches (flat group matches, not in sub-rounds)
  // and t.rodadas entirely — causing silent failures in advance-winner and
  // result-save for those shapes.
  var _idEq = function(a, b) { return a != null && b != null && String(a) === String(b); };
  if (typeof window._collectAllMatches === 'function') {
    const all = window._collectAllMatches(t);
    for (let i = 0; i < all.length; i++) {
      if (all[i] && _idEq(all[i].id, matchId)) return all[i];
    }
    return null;
  }
  // Defensive fallback: bracket-model.js not loaded.
  if (t.thirdPlaceMatch && _idEq(t.thirdPlaceMatch.id, matchId)) return t.thirdPlaceMatch;
  let m = (t.matches || []).find(m => _idEq(m.id, matchId));
  if (m) return m;
  for (const round of (t.rounds || [])) {
    m = (round.matches || []).find(m => _idEq(m.id, matchId));
    if (m) return m;
  }
  for (const group of (t.groups || [])) {
    if (Array.isArray(group.matches)) {
      m = group.matches.find(m => _idEq(m.id, matchId));
      if (m) return m;
    }
    for (const round of (group.rounds || [])) {
      if (Array.isArray(round)) {
        m = round.find(m => _idEq(m.id, matchId));
      } else {
        m = (round.matches || []).find(m => _idEq(m.id, matchId));
      }
      if (m) return m;
    }
  }
  return null;
}

// ─── Auto-resolve BYE match when a real player is placed ─────────────────────
function _autoResolveBye(t, match) {
  // Na sobra única posterior à estreia, o beneficiário só é conhecido após
  // fechar TODAS as fontes da rodada. O primeiro vencedor que chegar não pode
  // ganhar a folga por ordem de lançamento do placar.
  if (match && match.sobraAguardaDecisao) return;
  if (!match || match.winner) return; // already resolved
  var byeLabel = _t('bui.byeLabel');
  var p1Real = match.p1 && match.p1 !== 'TBD' && match.p1 !== byeLabel;
  var p2Real = match.p2 && match.p2 !== 'TBD' && match.p2 !== byeLabel;
  var p1Bye = match.p1 === byeLabel;
  var p2Bye = match.p2 === byeLabel;
  // One real player + one BYE → auto-resolve
  if (p1Real && p2Bye) {
    window._stampWinner(match, 1);
    match.isBye = true;
    _advanceWinner(t, match);
  } else if (p2Real && p1Bye) {
    window._stampWinner(match, 2);
    match.isBye = true;
    _advanceWinner(t, match);
  }
}

// ─── Advance winner to next round ────────────────────────��───────────────────
// ─── Identidade canônica por slot (uid) — v4.5.70 ──────────────────────────
// UMA leitura/escrita de identidade por slot de match, unificando os 3 esquemas
// históricos (p1Uid 1v1, team1Uids duplas, team1Obj objeto). O slot carrega
// SEMPRE o(s) uid(s); o nome (m.p1) é só cache de display. `_advanceWinner`
// usa isto pra CARREGAR o uid adiante (antes só o nome ia) — o furo que forçava
// os remendos de reconciliação. Ver memória project_match_slot_uid_identity.
function _slotUids(m, side) {
  if (!m) return [];
  var arr = side === 'p1' ? m.team1Uids : m.team2Uids;
  if (Array.isArray(arr) && arr.length) return arr.filter(Boolean);
  var single = side === 'p1' ? m.p1Uid : m.p2Uid;
  if (single) return [single];
  var obj = side === 'p1' ? m.team1Obj : m.team2Obj;
  /* Dupla formada guardada no esquema p1Uid/p2Uid: ambos são UIDs canônicos.
   * Não cair no rótulo aqui; o leitor precisa reconhecer a dupla sem UID-array. */
  if (obj && (obj.p1Uid || obj.p2Uid)) return [obj.p1Uid, obj.p2Uid].filter(Boolean);
  if (obj && typeof window._participantUids === 'function') {
    var u = window._participantUids(obj);
    if (u && u.length) return u;
  }
  return [];
}

/* ── CHAVE CANÔNICA DA CLASSIFICAÇÃO ───────────────────────────────────────────
 *
 * A posição pertence à ENTRADA que jogou, não ao texto exibido. Em dupla, casar por
 * um único membro confundiria "Ana / Bia" com "Ana / Carla"; por isso a chave usa o
 * CONJUNTO ORDENADO de todos os UIDs do slot. O rótulo só é fallback para a exceção
 * honesta: participante digitado pela organização sem conta/UID. Nunca se infere um
 * UID a partir de nome — homônimo não é identidade. Esta função será a única porta
 * da migração dos escritores/leitores de `classification`. [[project_classificacao_chave_canonica_com_fallback_manual]] */
function _classifEntryKey(label, uids) {
  var ids = (Array.isArray(uids) ? uids : []).map(String).filter(Boolean).sort();
  if (ids.length) return 'uid:' + ids.join('+');
  var manual = String(label == null ? '' : label).trim();
  return manual ? ('manual:' + manual) : '';
}
window._classifEntryKey = _classifEntryKey;

/* ⛔ A CLASSIFICAÇÃO É A IDENTIDADE DO TIME, NUNCA O RÓTULO. O mapa `classification`
 * continua por enquanto para leitores antigos; o registro paralelo é a fonte que não
 * perde duas entradas homônimas. Toda escrita nova precisa passar por
 * estas portas: escrever só o mapa legado recria a colisão, e escrever só o novo quebraria
 * a tela ainda instalada. A retirada do legado é uma leva posterior, depois de todos os
 * leitores migrarem. */
function _classifReset(t) {
  t.classification = {};
  t.classificationEntries = {};
}
function _classifPut(t, label, pos, uids) {
  if (!t || !label || pos == null) return;
  t.classification = t.classification || {};
  t.classificationEntries = t.classificationEntries || {};
  var ids = (Array.isArray(uids) ? uids : []).map(String).filter(Boolean).sort();
  var key = _classifEntryKey(label, ids);
  // Compatibilidade: leitores antigos ainda exibem o rótulo. Não é fonte canônica.
  t.classification[label] = pos;
  if (key) t.classificationEntries[key] = { pos: pos, name: String(label), uids: ids };
}
function _classifPutMatch(t, m, side, pos) {
  if (!m) return;
  _classifPut(t, m[side], pos, _slotUids(m, side));
}
function _classifHas(t, label, uids) {
  var ids = Array.isArray(uids) ? uids.filter(Boolean) : (uids ? [uids] : []);
  var key = _classifEntryKey(label, ids);
  if (key && t && t.classificationEntries && t.classificationEntries[key]) return true;
  // Quem traz UID já tem identidade suficiente. Cair no mapa por rótulo aqui faria
  // uma Ana com conta herdar a posição de outra Ana; o legado só vale para manual.
  if (ids.length) return false;
  return !!(t && t.classification && t.classification[label] !== undefined);
}
function _classifMaxPos(t) {
  var max = 0;
  Object.keys((t && t.classificationEntries) || {}).forEach(function(key) {
    var entry = t.classificationEntries[key];
    if (entry && entry.pos > max) max = entry.pos;
  });
  // A migração é progressiva: dados salvos antes de `classificationEntries` continuam
  // sendo uma fonte válida para o maior lugar, mas nunca para deduzir identidade.
  Object.keys((t && t.classification) || {}).forEach(function(label) {
    if (t.classification[label] > max) max = t.classification[label];
  });
  return max;
}
function _classifPutStanding(t, standing, pos) {
  if (!standing || !standing.name) return;
  // Rankings históricos podem trazer `uid` (simples) ou `uids`/`teamUids` (dupla).
  // Se não vier nenhum, é o caso manual: o fallback é o rótulo, sem tentar casar conta
  // pelo nome. [[project_classificacao_chave_canonica_com_fallback_manual]]
  var ids = standing.uids || standing.teamUids || standing.teamUid || standing.uid || [];
  if (!Array.isArray(ids)) ids = ids ? [ids] : [];
  _classifPut(t, standing.name, pos, ids);
}
function _classifRows(t) {
  var entries = (t && t.classificationEntries) || {};
  var keys = Object.keys(entries);
  if (keys.length) {
    return keys.map(function(key) {
      var e = entries[key] || {};
      return { key: key, name: e.name || '', pos: e.pos, uids: e.uids || [] };
    }).filter(function(e) { return e.name && typeof e.pos === 'number'; })
      .sort(function(a, b) { return a.pos - b.pos || a.name.localeCompare(b.name); });
  }
  // Documento anterior à migração: exibe o mapa histórico sem transformá-lo em UID.
  return Object.keys((t && t.classification) || {}).map(function(name) {
    return { key: 'legacy:' + name, name: name, pos: t.classification[name], uids: [] };
  }).filter(function(e) { return typeof e.pos === 'number'; })
    .sort(function(a, b) { return a.pos - b.pos || a.name.localeCompare(b.name); });
}
window._classifPut = _classifPut;
window._classifPutMatch = _classifPutMatch;
window._classifHas = _classifHas;
window._classifRows = _classifRows;

function _slotObj(m, side) {
  if (!m) return null;
  return side === 'p1' ? (m.team1Obj || null) : (m.team2Obj || null);
}

/* ⛔⛔⛔ A VAGA É O UID. PORTA ÚNICA PARA PÔR UM TIME NUM SLOT.
 *
 * ORDEM DO DONO, 27/set/2026, depois de o defeito sobreviver a três publicações:
 * _"deve ser só uid! só uid sem nome em lugar nenhum que nao na porra do perfil da onde hidrata
 * a porra do nome, telefone email"_.
 *
 * O QUE ISSO CONSERTA, e é a raiz de tudo que apareceu hoje: o slot guardava DUAS fontes de
 * verdade — o nome (`p1`) e a identidade (`team1Obj`/`team1Uids`) — e sete pontos deste arquivo
 * trocavam o ocupante escrevendo SÓ O NOME. A identidade ficava a do ocupante anterior.
 * MEDIDO no jogo 153 da Confra: `p1 = "Sandra Bighetto / Flávia Barchetta"` (certo) com
 * `team1Uids` = os uids de Rodrigo e Betsy (a dupla ELIMINADA). O card desenha pela identidade,
 * então a tela mostrava os eliminados jogando enquanto a classificação, lida do nome, os dava
 * como fora. Três publicações minhas não pegaram nisso porque eu corrigia o nome.
 *
 * ⇒ NINGUÉM entra num slot sem a identidade junto. Esta função é a única porta: move uid, objeto
 * e rótulo no mesmo gesto, e recusa mover um time que não tenha UID — porque nome sem uid
 * é exatamente o estado que produziu este defeito e o que derrubou o W.O. e a tela de inscritos.
 * ⚠️ O rótulo continua sendo gravado por compatibilidade com o app já instalado, que lê `p1`.
 * Ele é DERIVADO daqui — nunca fonte. Quem desenha deve hidratar do perfil pelo uid.
 * [[feedback_uid_controls_everything_name_only_ficticio]] [[project_slot_se_decide_por_uid]] */
function _poeTimeNoSlot(m, side, fonte) {
  if (!m || !fonte) return false;
  var uids = (fonte.uids || []).filter(Boolean);
  var obj = fonte.obj || null;
  if (!uids.length) return false;                // sem UID não entra ninguém
  if (side === 'p1') {
    m.p1 = fonte.nome; m.team1Obj = obj; m.team1Uids = uids;
    m.p1Uid = (uids.length === 1) ? uids[0] : null;
  } else {
    m.p2 = fonte.nome; m.team2Obj = obj; m.team2Uids = uids;
    m.p2Uid = (uids.length === 1) ? uids[0] : null;
  }
  return true;
}
function _limpaTimeDoSlot(m, side) {
  if (!m) return;
  m[side] = 'TBD';
  if (side === 'p1') { m.team1Obj = null; m.team1Uids = []; m.p1Uid = null; }
  else { m.team2Obj = null; m.team2Uids = []; m.p2Uid = null; }
}
/* Lê a identidade de um time a partir de QUALQUER jogo onde ele apareça inteiro. O rótulo é só a
 * chave de busca — quem manda é o que vem junto. */
function _identidadeDoTime(t, rotulo) {
  if (!t || !rotulo) return null;
  var todos = (typeof window._collectAllMatches === 'function')
    ? (window._collectAllMatches(t) || []) : (Array.isArray(t.matches) ? t.matches : []);
  for (var i = 0; i < todos.length; i++) {
    var m = todos[i];
    if (!m) continue;
    var lados = ['p1', 'p2'];
    for (var k = 0; k < 2; k++) {
      var sl = lados[k];
      if (String(m[sl]) !== String(rotulo)) continue;
      var u = _slotUids(m, sl), o = _slotObj(m, sl);
      if (u.length || o) return { nome: String(rotulo), uids: u, obj: o };
    }
  }
  return null;
}

/* IDENTIDADE CANÔNICA DA DUPLA PARA REPESCAGEM E W.O.
 *
 * INCIDENTES OURO/PRATA — 28/set/2026:
 *  - saldo de games precisa escolher a dupla que realmente jogou;
 *  - um rótulo pode envelhecer, repetir ou ser o provisório "Jogador X";
 *  - p1/p2 é só endereço físico legado do slot, jamais a identidade do time.
 *
 * Portanto toda decisão usa a chave ordenada dos UIDs. Sem UID não há inscrição
 * manual/homônima elegível e o item não participa de uma decisão automática. O nome
 * derivado do slot continua apenas para renderizar a interface compatível. */
function _refDoTimeNoSlot(m, side) {
  var uids = _slotUids(m, side).filter(Boolean).map(String).sort();
  var name = String((m && m[side]) || '');
  if (uids.length) return { key: 'uids:' + uids.join('|'), uids: uids, name: name, obj: _slotObj(m, side) };
  /* Leitura de chaves antigas sem UID: não é elegível para uma inscrição nova,
   * mas preserva torneio já publicado enquanto a migração hidrata os slots. */
  return name && name !== 'TBD' && !/^bye$/i.test(name) ? { key: 'legacy:' + name, uids: [], name: name, obj: _slotObj(m, side) } : null;
}
function _mesmoTimePorUid(a, b) {
  return !!a && !!b && String(a.key) === String(b.key);
}
if (typeof window !== 'undefined') {
  window._poeTimeNoSlot = _poeTimeNoSlot;
  window._identidadeDoTime = _identidadeDoTime;
  window._refDoTimeNoSlot = _refDoTimeNoSlot;
}
// v1.3.136: hint POSICIONAL de uid pro _resolveSideLive — 1 slot por membro na MESMA ordem do
// display, com vazio ('') pro membro FICTÍCIO (sem conta). Diferente de _slotUids, que filtra os
// vazios (certo pra avanço, errado pro display): sem a posição do ficto, uma dupla ficto+conta
// tinha contagem uid≠partes → a conta nunca resolvia pelo uid (o "Camila sumiu"). Aqui a conta
// resolve pelo SEU uid mesmo com parceiro fictício, sem gravar nome nem pattern-match.
// [[project_uid_identity_canon_locked]] — nome com uid nunca é gravado; resolve-se pelo uid.
// ─── ⭐ UID QUE FALTA NO SLOT SE RECUPERA — NÃO SE ACEITA ──────────────────────────
// Ordem do dono (23/ago/2026): _"não pode sumir o uid do slot porra!"_
//
// MEDIDO no doc real (SB do Confra, jogo ph-…-1-silver-VC-R1-P1): o slot p2 tem DOIS nomes
// e UM uid — `team2Obj.p1Uid` veio null porque a linha da classificação que originou a dupla
// nasceu sem uid (o nome dela estava velho e o resolvedor não o conhecia). Consertar o
// resolvedor (ver `_buildNameToUid`) cura o que for GERADO daqui pra frente; o slot que já
// está gravado continua furado — e é justamente ele que o card desenha hoje.
//
// Então o buraco se fecha na LEITURA: posição sem uid é preenchida pelo nome que está ali
// do lado, via o mapa nome→uid do torneio (que agora conhece os rótulos velhos). Sem escrita,
// sem migração — o dado gravado fica como está e a tela para de mentir.
// ⚠️ `t` é opcional: sem ele o comportamento é o de antes (nada a recuperar). Quem tem o
// torneio à mão (render do card, avanço) passa e ganha a cura.
// Memo de 1 posição porque o render varre UM torneio por vez e chama isto por CARD.
var _n2uMemoSig = '', _n2uMemoMap = null;
/* ⛔ 04/set/2026 — A CURA NÃO CONHECIA O ELENCO, e por isso só funcionava em torneio onde
 * ALGUM outro jogo já tivesse o par nome+uid gravado. `_nameToUidRecovery` lê só jogos,
 * rodadas e grupos; quem conhece os INSCRITOS — onde a pessoa se ligou à conta — é
 * `_buildNameToUid`, o MESMO mapa que a classificação usa. Passar a memoizar ele fecha o
 * buraco com UMA fonte, em vez de duas versões da mesma verdade.
 * ⚠️ E NÃO SE INVERTE: `_buildNameToUid` já chama `_nameToUidRecovery` por baixo (elenco e
 * nome vivo mandam; a recuperação entra depois). Mexer no sentido contrário — fazer a
 * recuperação chamar o elenco — fecha um CICLO: foi o que eu fiz primeiro, e a suíte
 * pendurou por 24 minutos em `draw-sweep-all-formats` até eu matar. A dependência é de mão
 * única, e é esta. */
function _nameToUidCached(t) {
  if (!t) return null;
  var sig = String(t.id) + '|' + String(t.updatedAt || '') + '|' + ((t.matches || []).length);
  if (_n2uMemoSig !== sig || !_n2uMemoMap) {
    _n2uMemoMap = (typeof window !== 'undefined' && typeof window._buildNameToUid === 'function')
      ? window._buildNameToUid(t)
      : _nameToUidRecovery(t);
    _n2uMemoSig = sig;
  }
  return _n2uMemoMap;
}
window._nameToUidCached = _nameToUidCached;
function _completaUidsPorNome(uids, nomes, t, bloqueadas) {
  if (!t || !Array.isArray(uids)) return uids;
  var map = null;
  var names = Array.isArray(nomes) ? nomes : [];
  var sameSideNames = Object.create(null);
  names.forEach(function(value) {
    var key = String(value || '').trim().toLocaleLowerCase();
    if (key) sameSideNames[key] = (sameSideNames[key] || 0) + 1;
  });
  for (var i = 0; i < uids.length; i++) {
    if (uids[i] || (Array.isArray(bloqueadas) && bloqueadas[i])) continue;
    var nm = String(names[i] || '').trim();
    if (!nm || nm === 'TBD' || nm === 'BYE') continue;
    var normalized = nm.toLocaleLowerCase();
    // O texto repetido no mesmo lado não diz qual pessoa ocupa a posição vazia,
    // mesmo quando o convidado só está representado no próprio jogo.
    if (sameSideNames[normalized] > 1) continue;
    map = map || _nameToUidCached(t);
    if (map && map[nm]) {
      // Nome ausente do elenco continua elegível para curar partidas legadas;
      // duas identidades encontradas (conta + convidado/homônimo) bloqueiam.
      var nameCounts = map.__memberNameCounts;
      var canCount = !!nameCounts || (typeof window._memberNameCount === 'function');
      var count = nameCounts ? (nameCounts[normalized] || 0)
        : (canCount ? window._memberNameCount(t, nm) : null);
      // Sem a contagem estrutural não é possível provar que o nome identifica
      // uma única pessoa. Falhar fechado evita colar UID em convidado homônimo
      // se este arquivo executar antes de identity-core.js.
      if (!canCount || count == null) continue;
      if (count >= 2) continue;
      uids[i] = map[nm];
    }
  }
  return uids;
}
function _slotUidsPositional(m, side, t) {
  if (!m) return [];
  var obj = side === 'p1' ? m.team1Obj : m.team2Obj;
  var slotIds = side === 'p1' ? m.team1SlotIds : m.team2SlotIds;
  var bloqueadas = function (length) {
    var mask = Array.from({ length: length }, function () { return false; });
    if (obj && typeof obj === 'object') {
      if (!obj.p1Uid && obj.p1ManualId && length > 0) mask[0] = true;
      if (!obj.p2Uid && obj.p2ManualId && length > 1) mask[1] = true;
    }
    if (Array.isArray(slotIds)) slotIds.forEach(function (id, i) {
      if (i < length && String(id || '').indexOf('manual:') === 0) mask[i] = true;
    });
    return mask;
  };
  // ── O CAMINHO DE SEMPRE, byte a byte ──────────────────────────────────────────────
  // ⛔ SEM `t` NADA MUDA. A cura precisa do torneio (é dele que sai o mapa nome→uid); sem
  // ele não há o que recuperar, e QUALQUER diferença aqui vaza pro motor. Eu já quebrei o
  // golden master da eliminatória uma vez por devolver o array PREENCHIDO com vazios quando
  // não havia `t` — o motor conta posições, e uma posição a mais muda o chaveamento inteiro.
  var antes;
  if (obj && typeof obj === 'object' && (obj.p1Uid || obj.p2Uid || (obj.p1Name && obj.p2Name))) {
    antes = [obj.p1Uid || '', obj.p2Uid || ''];
    if (!t) return antes;
    var rotObj = String((side === 'p1' ? m.p1 : m.p2) || '').split(' / ').map(function (x) { return x.trim(); });
    return _completaUidsPorNome(antes, [obj.p1Name || rotObj[0] || '', obj.p2Name || rotObj[1] || ''], t, bloqueadas(2));
  }
  if (obj && typeof obj === 'object' && Array.isArray(obj.participants) && obj.participants.length > 1) {
    antes = obj.participants.map(function (s) { return (s && typeof s === 'object' && s.uid) || ''; });
    if (!t) return antes;
    return _completaUidsPorNome(antes,
      obj.participants.map(function (s) { return (s && typeof s === 'object' && (s.displayName || s.name)) || ''; }), t,
      bloqueadas(obj.participants.length));
  }
  antes = _slotUids(m, side); // 1v1 / solo / legado sem obj
  if (!t) return antes;
  // Com o torneio à mão: time por arrays (Rei/Rainha) tem team1/team1Uids PARALELOS, então dá
  // pra recuperar a posição vazia pelo nome que está no mesmo índice.
  var arr = side === 'p1' ? m.team1 : m.team2;
  if (Array.isArray(arr) && arr.length && antes.length < arr.length) {
    // ⛔ 2.0.56 — POSIÇÃO NÃO SE INFERE DE ARRAY FILTRADO. `antes` (via _slotUids) perde
    // os BURACOS: uid null no MEIO do time some e `antes[i]` desliza o uid do parceiro
    // pra posição do fantasma. Medido no Confra (E2, 24/ago): team1 = ["Jogador X",
    // "Ana Ribeiro"], team1Uids = [null, uid-da-Ana] → o card resolvia AMBAS as posições
    // pro uid da Ana e desenhava "Ana Ribeiro / Ana Ribeiro". Os arrays team*/team*Uids
    // são PARALELOS — a posição vem do PRÓPRIO team*Uids, buraco preservado; a cura por
    // nome (_completaUidsPorNome) continua só nas posições realmente vazias (e "Jogador
    // X"/fictício não resolve → fica sem uid, que é a identidade correta dele).
    var _arrU = side === 'p1' ? m.team1Uids : m.team2Uids;
    var _posU = Array.isArray(_arrU)
      ? arr.map(function (nm, i) { return _arrU[i] || ''; })
      : arr.map(function (nm, i) { return antes[i] || ''; });
    return _completaUidsPorNome(_posU, arr, t, bloqueadas(arr.length));
  }
  var rotulos = String((side === 'p1' ? m.p1 : m.p2) || '').split(' / ').map(function (x) { return x.trim(); });
  var _fallbackUids = antes.slice();
  if (Array.isArray(slotIds) && slotIds.length) {
    _fallbackUids = rotulos.map(function (_, i) {
      var id = String(slotIds[i] || '');
      if (id.indexOf('manual:') === 0) return '';
      if (id.indexOf('uid:') === 0) return id.slice(4);
      return antes[i] || '';
    });
  }
  return _completaUidsPorNome(_fallbackUids, rotulos, t, bloqueadas(rotulos.length));
}
window._slotUidsPositional = _slotUidsPositional;
// Escreve a identidade num slot de destino: team*Uids sempre (forma geral),
// p*Uid só quando 1v1 (1 uid) pra o hint de _resolveSideLive não truncar dupla.
function _setSlot(m, side, uids, obj) {
  uids = (uids || []).filter(Boolean);
  if (side === 'p1') {
    m.team1Uids = uids;
    m.p1Uid = uids.length === 1 ? uids[0] : null;
    if (obj) m.team1Obj = obj;
  } else {
    m.team2Uids = uids;
    m.p2Uid = uids.length === 1 ? uids[0] : null;
    if (obj) m.team2Obj = obj;
  }
}
/* QUEM JOGA ESTE JOGO — a lista de uids do confronto.
 *
 * Mora AQUI (e não no store.js) porque os dois lados precisam: o cliente autoriza o
 * lançamento de placar, e o SERVIDOR grava `playerUids` em cada jogo espelhado — é esse
 * campo que sustenta a regra "só quem joga ESTE jogo escreve, e não pode se auto-incluir"
 * (firestore.rules). bracket-logic é vendorizado pro servidor; store.js não é.
 *
 * ⛔ UMA CASA SÓ. Não reimplementar do outro lado: em 25/ago/2026 três bugs saíram de
 * lógica duplicada que divergiu em silêncio.
 */
window._matchPlayerUids = function (t, m) {
  if (!t || !m) return [];
  var parts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
  var _uidsOf = (typeof window._participantUids === 'function') ? window._participantUids : function (p) { return (p && p.uid) ? [p.uid] : []; };
  // Identidade CANÔNICA do slot por uid (v4.5.74) — o slot carrega o(s) uid(s)
  // via _setSlot; o nome (m.p1) é só cache de display. Ler o uid direto resolve
  // homônimo certo (nome igual, uids distintos) e sobrevive a nome divergente
  // (o reconcile de nome foi removido em v4.5.73). É uid-first, NOME fallback:
  // slot sem uid (guest/informal ou rodada LEGADA sorteada antes do trabalho de
  // uid) cai no match por nome pra não parar de autorizar jogos antigos. Um nome
  // ambíguo, porém, NÃO escolhe a primeira conta: o jogo fica sem aquele roster
  // até a migração/revisão estrutural do slot.
  var _slot = (typeof window._slotUids === 'function') ? window._slotUids : null;
  var seen = {};
  function uniquePartByName(name) {
    var found = null, foundKey = '';
    for (var pi = 0; pi < parts.length; pi++) {
      var candidate = parts[pi];
      if (!candidate || typeof candidate !== 'object' || (candidate.displayName || candidate.name || '') !== name) continue;
      var ids = _uidsOf(candidate).filter(Boolean).sort();
      if (!ids.length) continue;
      var key = ids.join('|');
      if (!found) { found = candidate; foundKey = key; }
      else if (foundKey !== key) return null;
    }
    return found;
  }
  ['p1', 'p2'].forEach(function (side) {
    var entry = m[side];
    if (!entry || entry === 'TBD' || entry === 'BYE') return;
    // 1) IDENTIDADE ESTRUTURAL do slot (uid) — team*Uids → p*Uid → team*Obj.
    if (_slot) {
      var su = _slot(m, side);
      if (su && su.length) { su.forEach(function (u) { if (u) seen[u] = 1; }); return; }
    }
    // 2) fallback POR NOME — só quando o slot NÃO tem uid (guest/legado).
    // 2a) casa a ENTRADA inteira (solo ou dupla registrada como "A / B")
    var p = uniquePartByName(entry);
    if (p) { _uidsOf(p).forEach(function (u) { if (u) seen[u] = 1; }); return; }
    // 2b) dupla cujo slot mostra "A / B" mas cada membro é participante solo
    var members = entry.indexOf('/') !== -1 ? entry.split('/').map(function (n) { return n.trim(); }) : [entry];
    members.forEach(function (nm) {
      var mp = uniquePartByName(nm);
      if (mp) _uidsOf(mp).forEach(function (u) { if (u) seen[u] = 1; });
    });
  });
  return Object.keys(seen);
};

window._slotUids = _slotUids;

// ⛔ GRUPO QUE TERMINOU TEM A CLASSIFICAÇÃO CONGELADA NA HORA.
//
// Ordem do dono (22/ago/2026): _"é importante congelar agora os que foram jogados na Confra
// real. os que não têm resultado ainda podem ser recalculados sem problemas."_ — e antes:
// _"essas duplas que já foram publicadas na classificação não podem mudar. as pessoas já
// sabem suas duplas. mesmo que seja porque agora o sistema é melhor. azar."_
//
// A granularidade é o GRUPO, não o torneio: assim que os 3 jogos de um grupo fecham, aquela
// classificação virou fato — as pessoas do grupo já a viram e já sabem com quem vão jogar na
// fase 2. Grupo com jogo pendente segue sendo recalculado, porque ainda não há o que
// desmentir. É a mesma regra do placar lançado, um degrau acima.
//
// Congelar aqui (e não só no avanço) importa porque a Confra real está PELA METADE: 54 de
// 102 jogos. Os grupos já encerrados precisam do retrato AGORA, antes de qualquer melhoria
// futura na régua de desempate reordená-los.
// O gancho é o `_applyResultToTournament` (bracket-ui), porta ÚNICA de todo placar lançado —
// NÃO o `_advanceWinner`, que jogo de grupo nem chama (bracket-ui:1659 desvia grupo pro
// `_checkGroupRoundComplete`).
// [[project_criterios_desempate_canone]]
// ── ONDE MORAM OS JOGOS DE UM GRUPO — UM CAMINHO SÓ ──────────────────────────
// ⛔ MEDIDO no Confra REAL (26/ago): este congelador estava CEGO. Ele procurava os jogos em
// `g.matches` e `g.rounds[].matches` — e no Confra os 115 jogos moram em
// `t.rounds[0].matches`, cada um dizendo a que grupo pertence pelo campo `monarchGroup`.
// Resultado: `reais.length === 0` nos 35 grupos, o `return` logo abaixo, e ZERO retratos
// gravados. Sem erro, sem log — falhava em silêncio.
// A conta medida: 35 grupos, 24 REALMENTE fechados, 18 com retrato (gravados pelo OUTRO
// caminho, o avanço de fase em phases-engine) e 6 fechados SEM retrato — recalculados a cada
// tela. É o balanço que o dono relatou: _"depois de arrumarmos algumas coisas essas posições
// se inverteram. agora voltou a ser como foi logo quando jogamos"_.
//
// ⭐ A correção NÃO é somar mais um lugar na lista à mão — essa lista à mão já esqueceu uma
// parte quatro vezes neste projeto. É a mesma leitura servir a todo mundo. A regra do índice
// do grupo já estava copiada em 4 arquivos (phases-engine:1561, schedule-poll:577,
// wa-group:178, bracket:415); aqui ela vira UMA função e o congelador passa a enxergar
// exatamente o que a tela enxerga.
// [[project_classificacao_publicada_congela]] [[project_criterios_desempate_canone]]
function _indiceDoGrupoNoJogo(m) {
  if (!m) return null;
  if (m.groupIdx != null) return m.groupIdx;
  if (m.monarchGroup != null) return m.monarchGroup;
  if (m.group != null) return m.group;
  return null;
}
window._indiceDoGrupoNoJogo = _indiceDoGrupoNoJogo;

// Os jogos do grupo `gi` da rodada `r` (índice `ri`), venham de onde vierem: de dentro do
// próprio grupo, da rodada, ou da lista do torneio.
// ⛔ O ESCOPO É A RODADA: índice de grupo se repete entre fases, e juntar por índice sem
// olhar a rodada misturaria o Grupo A da Fase 1 com o Grupo A da Fase 2.
function _jogosDoGrupo(t, r, ri, g, gi) {
  var vistos = {}, saida = [];
  function poe(m) {
    if (!m) return;
    var k = m.id || (String(m.p1) + '|' + String(m.p2) + '|' + String(m._gameNum));
    if (vistos[k]) return;
    vistos[k] = 1; saida.push(m);
  }
  ((g && g.matches) || []).forEach(poe);
  ((g && g.rounds) || []).forEach(function (rr) { ((rr && rr.matches) || []).forEach(poe); });
  ((r && r.matches) || []).forEach(function (m) { if (_indiceDoGrupoNoJogo(m) === gi) poe(m); });
  var umaRodadaSo = ((t && t.rounds) || []).length <= 1;
  ((t && t.matches) || []).forEach(function (m) {
    if (_indiceDoGrupoNoJogo(m) !== gi) return;
    if (m.roundIndex != null) { if (m.roundIndex === ri) poe(m); }
    else if (umaRodadaSo) poe(m);       // sem rodada declarada só é seguro num torneio de 1
  });
  return saida;
}
window._jogosDoGrupo = _jogosDoGrupo;

/* ⛔⛔⛔ A CLASSIFICAÇÃO FINAL DA LINHA É GRAVADA — ela é RESULTADO, não desenho de tela.
 *
 * Ordem do dono, 26/set/2026: _"deveria ser gravado. é classificacao final de torneio. nao meramente
 * escrito ou desenhado na hora."_
 *
 * ⚠️ E ISTO NÃO CONTRADIZ TER APAGADO A `standings` DO DOCUMENTO — é o oposto, e a diferença é a
 * única coisa que importa aqui:
 *   · a classificação PARCIAL é derivada e não se grava. Foi gravá-la que deu o estrago medido em
 *     26/ago/2026: `standings` existia em 2 de 39 torneios, 120 linhas TODAS zeradas, afirmando
 *     "0 jogo disputado" num torneio com 115 jogos. Cópia derivada envelhece e passa a mentir;
 *   · a classificação FINAL é FATO. Quando a linha fecha, aquela ordem é o resultado do torneio:
 *     não pode mudar depois porque a régua de desempate melhorou, e tem de sobreviver a qualquer
 *     recálculo. Gravar aqui é o mesmo que já se faz com `classifCongelada` dos grupos.
 *
 * ⛔ E SÓ CONGELA QUANDO REALMENTE FECHOU — as duas condições, não uma:
 *   ① todo jogo real da linha decidido;
 *   ② NENHUMA vaga de repescagem indefinida. Foi exatamente o caso da Ouro da Confra: a classificação
 *      se apresentava como definida enquanto ainda não se sabia quem tinha caído. Congelar ali seria
 *      transformar um chute em registro permanente — o pior resultado possível.
 * ⚠️ Idempotente: nunca regrava. E as ESTATÍSTICAS seguem vivas; o que congela é a ORDEM. */
function _congelaLinhasEncerradas(t) {
  if (!t) return 0;
  var all = (typeof window._collectAllMatches === 'function') ? (window._collectAllMatches(t) || []) : (t.matches || []);
  if (!all.length) return 0;
  var _vaz = function (v) { return !v || v === 'TBD' || /a definir/i.test(String(v)); };
  var linhas = {};
  all.forEach(function (m) {
    if (!m) return;
    var k = String(m.bracket || 'main');
    (linhas[k] = linhas[k] || []).push(m);
  });
  t.classifFinalDaLinha = t.classifFinalDaLinha || {};
  var n = 0;
  Object.keys(linhas).forEach(function (k) {
    if (Array.isArray(t.classifFinalDaLinha[k])) return;              // idempotente
    var lm = linhas[k];
    var pendente = lm.some(function (m) {
      return ['p1', 'p2'].some(function (sl) {
        return m[sl + 'AguardaMelhor'] || (m[sl + 'FromRepechage'] && _vaz(m[sl]));
      });
    });
    if (pendente) return;                                             // ② ainda não se sabe quem caiu
    /* ⛔⛔ JOGO CONDICIONAL QUE NÃO FOI PRECISO NÃO É JOGO EM ABERTO. Na dupla eliminatória a
     * grande final extra (`condicional`) é materializada sempre, e só acontece se quem vinha da
     * chave inferior vencer a primeira. Quando não é preciso, ela fica para sempre sem vencedor —
     * e, contada como pendente, a linha NUNCA congelaria a classificação final. Achado pelo
     * revisor no diff desta leva; era defeito do congelador que eu escrevi.
     * ⇒ o discriminador é ter GENTE dentro: condicional sem vencedor E sem os dois lados
     * preenchidos nunca vai acontecer. Com gente marcada, ela é jogo de verdade e SEGURA.
     * ⚠️ O jogo de 3º lugar NÃO entra nesta isenção, de propósito: ele é jogo previsto e
     * disputado, e enquanto não tiver vencedor a classificação final da linha está incompleta. */
    var _condicionalMorta = function (m) {
      if (!m || !m.condicional || m.winner) return false;
      return _vaz(m.p1) || _vaz(m.p2);
    };
    var reais = lm.filter(function (m) {
      return m && !m.isSitOut && !m.isBye && !_condicionalMorta(m);
    });
    if (!reais.length) return;
    if (!reais.every(function (m) { return !!m.winner; })) return;    // ① ainda há jogo em aberto
    // A fotografia publicada nasce da lista canônica: o adaptador {nome:posição}
    // perde a segunda dupla se dois rótulos coincidirem. [[project_classificacao_chave_canonica_com_fallback_manual]]
    var entries = (typeof window._classifEntriesFromMatches === 'function') ? window._classifEntriesFromMatches(t, lm) : [];
    var porChave = {};
    lm.forEach(function(m) {
      if (!m) return;
      ['p1', 'p2'].forEach(function(side) {
        var key = _classifEntryKey(m[side], _slotUids(m, side));
        if (key) porChave[key] = true;
      });
    });
    /* Se a apuração nova já conhece a identidade das entradas, congela exatamente
     * essas entradas. Reencontrar UID pelo rótulo aqui fundiria uma homônima no
     * instante mais sensível: o resultado publicado. O mapa por nome continua
     * apenas como leitura de documentos anteriores à migração. */
    var canon = Object.keys((t && t.classificationEntries) || {}).filter(function(key) {
      return porChave[key] && t.classificationEntries[key] && typeof t.classificationEntries[key].pos === 'number';
    }).map(function(key) { return { key: key, entry: t.classificationEntries[key] }; })
      .sort(function(a, b) { return a.entry.pos - b.entry.pos; });
    if (!canon.length && !entries.length) return;
    var ordem = canon.length ? canon.map(function(x) { return x.key; })
      : entries.slice().sort(function (a, b) { return a.pos - b.pos; }).map(function (entry) { return entry.key; });
    if (!ordem.length) return;
    /* ⛔⛔ O RETRATO GUARDA OS UIDS, não só o rótulo. A lista canônica é keyed pela identidade
     * completa de time, porque dupla não tem uid próprio. Mas RÓTULO ENVELHECE: quem troca de displayName deixa de casar com o retrato congelado, e a
     * posição some da ficha da pessoa sem que nada fique vermelho. O retrato dos GRUPOS
     * (`_congelaGruposEncerrados`) já guardava uid; este não guardava — mesmo defeito, um lado só.
     * ⇒ os uids saem do SLOT do jogo (`_slotUids`), que é a identidade de verdade. */
    var _uidsDoRotulo = function (rotulo) {
      var su = (typeof window._slotUids === 'function') ? window._slotUids : null;
      if (!su) return [];
      for (var i = 0; i < lm.length; i++) {
        var m = lm[i];
        if (!m) continue;
        if (String(m.p1) === String(rotulo)) { var a = su(m, 'p1'); if (a && a.length) return a; }
        if (String(m.p2) === String(rotulo)) { var b = su(m, 'p2'); if (b && b.length) return b; }
      }
      return [];
    };
    t.classifFinalDaLinha[k] = ordem.map(function (nome) {
      if (canon.length) {
        var ce = t.classificationEntries[nome];
        return { name: ce.name, pos: ce.pos, uids: Array.isArray(ce.uids) ? ce.uids.slice() : [] };
      }
      var entry = entries.filter(function (candidate) { return candidate && candidate.key === nome; })[0];
      return { name: entry ? entry.name : nome, pos: entry ? entry.pos : null, uids: entry ? (entry.uids || []) : _uidsDoRotulo(nome) };
    });
    t.classifFinalDaLinha[k + '_at'] = new Date().toISOString();
    n++;
  });
  return n;
}
if (typeof window !== 'undefined') window._congelaLinhasEncerradas = _congelaLinhasEncerradas;

function _congelaGruposEncerrados(t) {
  if (!t) return;
  (t.rounds || []).forEach(function (r, ri) {
    ((r && r.monarchGroups) || []).forEach(function (g, gi) {
      if (!g || Array.isArray(g.classifCongelada)) return;      // idempotente: nunca regrava
      var ms = _jogosDoGrupo(t, r, ri, g, gi);
      var reais = ms.filter(function (m) { return m && !m.isSitOut && !m.isBye; });
      if (!reais.length) return;
      // TODO jogo real do grupo precisa estar decidido — senão ainda não há o que congelar.
      if (!reais.every(function (m) { return !!(m.winner || m.scoreP1 != null); })) return;
      try {
        var st = window._computeMonarchStandings({ players: g.players || [], playersUids: g.playersUids || [], matches: ms }, t, g.category || null) || [];
        if (!st.length) return;
        g.classifCongelada = st.map(function (x) { return { name: (x && x.name) || '', uid: (x && x.uid) || null }; });
        g.classifCongeladaAt = new Date().toISOString();
      } catch (e) { /* congelar nunca pode derrubar o lançamento de um placar */ }
    });
  });
}
window._congelaGruposEncerrados = _congelaGruposEncerrados;

// Formato da chave é uma propriedade da fase canônica. `t.format` só continua
// como fallback para documentos que ainda não passaram pela projeção segura de
// legado. Não usar o rótulo histórico quando a fase já o contradiz.
function _bracketPhaseFormat(t) {
  if (typeof window._phaseEliminationKind === 'function') return window._phaseEliminationKind(t);
  var phases = t && Array.isArray(t.phases) ? t.phases : null;
  var phase = phases && phases[t.currentPhaseIndex || 0];
  if (!phase || !phase.kind) return null;
  if (phase.kind !== 'elimination') return 'classification';
  return phase.elimination && phase.elimination.bracketType === 'double' ? 'double' : 'single';
}

function _isDoubleEliminationBracket(t) {
  if (typeof window._isDoubleEliminationPhase === 'function') return window._isDoubleEliminationPhase(t);
  var canonical = _bracketPhaseFormat(t);
  return canonical ? canonical === 'double' : !!(t && t.format === 'Dupla Eliminatória');
}

function _isEliminationBracket(t) {
  if (typeof window._isEliminationPhase === 'function') return window._isEliminationPhase(t);
  var canonical = _bracketPhaseFormat(t);
  if (canonical) return canonical === 'single' || canonical === 'double';
  var legacy = (t && t.format) || '';
  return legacy === 'Eliminatórias Simples' || legacy === 'Eliminatória Simples' ||
    legacy === 'Dupla Eliminatória';
}

function _grandFinalResetMatch(final) {
  var reset={id:String(final.id)+'-EXTRA',round:(final.round || 1)+1,bracket:'grand',phaseIndex:final.phaseIndex || 0,
    p1:final.p1,p2:final.p2,p1Uid:final.p1Uid || null,p2Uid:final.p2Uid || null,
    team1Uids:_slotUids(final,'p1'),team2Uids:_slotUids(final,'p2'),team1Obj:_slotObj(final,'p1'),team2Obj:_slotObj(final,'p2'),
    winner:null,isExtra:true,label:'Partida de reinício'};
  if (final.category!=null) reset.category=final.category;
  return reset;
}
window._grandFinalResetMatch=_grandFinalResetMatch;

function _advanceWinner(t, completedMatch) {
  const winner = completedMatch.winner;
  const loser = winner === completedMatch.p1 ? completedMatch.p2 : completedMatch.p1;
  // Identidade (uid) dos lados — carregada adiante junto com o nome.
  const _winSide = (winner === completedMatch.p1) ? 'p1' : 'p2';
  const _loseSide = _winSide === 'p1' ? 'p2' : 'p1';
  const _winUids = _slotUids(completedMatch, _winSide);
  const _loseUids = _slotUids(completedMatch, _loseSide);
  const _winObj = _slotObj(completedMatch, _winSide);
  const _loseObj = _slotObj(completedMatch, _loseSide);
  // Carimba a identidade do vencedor no próprio match (winnerUid não existia).
  completedMatch.winnerUids = _winUids;
  completedMatch.winnerUid = _winUids.length === 1 ? _winUids[0] : null;
  // Série de partidas: cada partida é um jogo físico com resultado próprio.
  // O próximo jogo só nasce enquanto nenhum lado alcançou a maioria configurada.
  if (Number(completedMatch.seriesBestOf || 1) > 1) {
    var _bestOf = Number(completedMatch.seriesBestOf);
    var _root = String(completedMatch.seriesRootId || completedMatch.id);
    var _series = (t.matches || []).filter(function (m) { return m && String(m.seriesRootId || '') === _root; });
    var _won1 = _series.filter(function (m) { return m.winner && window._matchWinnerSide(m) === 1; }).length;
    var _won2 = _series.filter(function (m) { return m.winner && window._matchWinnerSide(m) === 2; }).length;
    var _need = Math.floor(_bestOf / 2) + 1;
    var _pendingSeries = _series.filter(function (m) { return !m.winner && m !== completedMatch; });
    if (Math.max(_won1, _won2) < _need && !_pendingSeries.length) {
      var _nextGame = _series.length + 1;
      if (_nextGame > _bestOf) throw new Error('Série sem vencedor após todas as partidas previstas.');
      var _seriesMatch = {
        id: _root + '-S' + _nextGame, round: (completedMatch.round || 1) + 1,
        bracket: completedMatch.bracket, phaseIndex: completedMatch.phaseIndex || 0,
        p1: completedMatch.p1, p2: completedMatch.p2,
        p1Uid: completedMatch.p1Uid || null, p2Uid: completedMatch.p2Uid || null,
        team1Uids: _slotUids(completedMatch, 'p1'), team2Uids: _slotUids(completedMatch, 'p2'),
        team1Obj: _slotObj(completedMatch, 'p1'), team2Obj: _slotObj(completedMatch, 'p2'),
        winner: null, seriesRootId: _root, seriesBestOf: _bestOf,
        seriesGameNumber: _nextGame, label: 'Final · partida ' + _nextGame
      };
      if (completedMatch.category != null) _seriesMatch.category = completedMatch.category;
      if (completedMatch.tierLabel) _seriesMatch.tierLabel = completedMatch.tierLabel;
      // A vaga seguinte e a descida do perdedor pertencem ao resultado da
      // série, não ao primeiro jogo físico. O jogo decisivo herda as arestas.
      ['nextMatchId', 'nextSlot', 'loserMatchId', 'loserSlot',
        'loserNextMatchId', 'loserNextSlot'].forEach(function (key) {
        if (completedMatch[key] != null) _seriesMatch[key] = completedMatch[key];
      });
      t.matches.push(_seriesMatch);
    } else if (Math.max(_won1, _won2) >= _need && _pendingSeries.length) {
      // Se uma agenda antiga já havia criado partidas excedentes, a partida
      // decisiva assume também as saídas que só estavam nelas.
      _pendingSeries.forEach(function (pending) {
        ['nextMatchId', 'nextSlot', 'loserMatchId', 'loserSlot',
          'loserNextMatchId', 'loserNextSlot'].forEach(function (key) {
          if (completedMatch[key] == null && pending[key] != null) completedMatch[key] = pending[key];
        });
      });
      t.matches = t.matches.filter(function (m) { return _pendingSeries.indexOf(m) === -1; });
    }
    if (Math.max(_won1, _won2) < _need) return;
  }
  // Loser-drop pra chave de perdedores. Vale pra Dupla Eliminatória de torneio
  // normal E pra fase final (playoff) de Liga em Dupla Eliminatória — neste caso
  // o match tem phase:'playoff' + bracket ('upper'/'lower'/'grand'). Aditivo e
  // guardado: playoff de eliminatória simples não tem `bracket` → comportamento
  // intocado; Liga/torneios normais idem.
  const isDupla = _isDoubleEliminationBracket(t)
    || (completedMatch.phase === 'playoff' && !!completedMatch.bracket);

  if (completedMatch.nextMatchId) {
    const next = _findMatch(t, completedMatch.nextMatchId);
    if (next) {
      // v1.0.67-beta: marca slot como "veio de BYE" pra renderMatchCard
      // exibir tag "BYE" SÓ nesta rodada (rodadas seguintes, vitórias
      // normais não sinalizam mais). User: "isso deve se aplicar a todo
      // e qualquer bye em qualquer torneio".
      var fromBye = !!completedMatch.isBye;
      /* ⭐ A PROMO ACOMPANHA A DUPLA (2.2.2 — pedido do dono, 04/set: "não estou vendo a tag PROMO
       * da dupla que foi promovida"). Ela nascia só no 1º jogo eliminatório (phases-engine
       * carimba pXPromotedFromLower ali) e o avanço do vencedor não a levava adiante: a partir
       * da R2 a dupla promovida virava anônima. O BYE continua só na rodada em que aconteceu. */
      var fromPromo = !!completedMatch[_winSide + 'PromotedFromLower'];
      var _carimbaSlot = function (slot) {
        if (fromBye) next[slot + 'FromBye'] = true;
        if (fromPromo) next[slot + 'PromotedFromLower'] = true;
      };
      // Play-in matches specify which slot to fill via nextSlot
      if (completedMatch.nextSlot === 'p1') {
        next.p1 = winner; _setSlot(next, 'p1', _winUids, _winObj);
        _carimbaSlot('p1');
      } else if (completedMatch.nextSlot === 'p2') {
        next.p2 = winner; _setSlot(next, 'p2', _winUids, _winObj);
        _carimbaSlot('p2');
      } else {
        // Standard advancement: fill first available TBD slot
        if ((!next.p1 || next.p1 === 'TBD') && !next.p1AguardaMelhor) {
          next.p1 = winner; _setSlot(next, 'p1', _winUids, _winObj);
          _carimbaSlot('p1');
        } else if ((!next.p2 || next.p2 === 'TBD') && !next.p2AguardaMelhor) {
          next.p2 = winner; _setSlot(next, 'p2', _winUids, _winObj);
          _carimbaSlot('p2');
        } else if (!next.p1 || next.p1 === 'TBD') {
          next.p1 = winner; _setSlot(next, 'p1', _winUids, _winObj);
          _carimbaSlot('p1');
        } else if (!next.p2 || next.p2 === 'TBD') {
          next.p2 = winner; _setSlot(next, 'p2', _winUids, _winObj);
          _carimbaSlot('p2');
        }
      }
      // Auto-resolve BYE matches: if one slot is filled and the other is BYE
      _autoResolveBye(t, next);
    }
  }

  // Dupla Eliminatória: loser goes to lower bracket
  if (completedMatch.loserMatchId && isDupla) {
    const loserMatch = _findMatch(t, completedMatch.loserMatchId);
    if (loserMatch) {
      if (completedMatch.loserSlot === 'p1') { loserMatch.p1 = loser; _setSlot(loserMatch, 'p1', _loseUids, _loseObj); }
      else if (completedMatch.loserSlot === 'p2') { loserMatch.p2 = loser; _setSlot(loserMatch, 'p2', _loseUids, _loseObj); }
      else {
        if (!loserMatch.p1 || loserMatch.p1 === 'TBD') { loserMatch.p1 = loser; _setSlot(loserMatch, 'p1', _loseUids, _loseObj); }
        else if (!loserMatch.p2 || loserMatch.p2 === 'TBD') { loserMatch.p2 = loser; _setSlot(loserMatch, 'p2', _loseUids, _loseObj); }
      }
      _autoResolveBye(t, loserMatch);
    }
  }

  // Construtor de Fases: roteamento genérico do PERDEDOR (ex.: vice da chave Ouro
  // e vice da Prata → disputa de 3º/4º). Aditivo e guardado por campo — só dispara
  // quando o match define loserNextMatchId (gerado pelo phases-engine). Torneios
  // sem esse campo (todos os atuais) ficam intocados.
  if (completedMatch.loserNextMatchId) {
    const lnMatch = _findMatch(t, completedMatch.loserNextMatchId);
    if (lnMatch) {
      // ── VAGA DE REPESCAGEM: A ARESTA NÃO ESCREVE. NUNCA. (regra do dono, 28/jul) ────
      // "É para esperar todos os da rodada serem definidos, para só daí termos o ranking
      //  dos derrotados considerando os critérios de desempate, para só daí preencher
      //  conforme o ranking as vagas. Nada, absolutamente nada, antes disso. Serve para
      //  eliminatórias simples (1, 2 ou 4 linhas), duplas ou o que for. SEMPRE."
      //
      // O slot marcado `FromRepechage` (gravado no BUILD junto com esta aresta) é vaga
      // DISPUTADA entre os derrotados da rodada — não pertence ao perdedor deste jogo.
      // Quem preenche é `_reassignBestLosersToRepechage` (chamado no fim deste próprio
      // _advanceWinner), quando a rodada-fonte INTEIRA fecha. Até lá: vazia + marcada
      // (card mostra "A definir"). A mesma espera vale pra vaga descrita por `repFill`
      // (phases-engine), que é resolvida por `_resolveRepFills` na mesma condição.
      //
      // O que CONTINUA fluindo na hora por esta aresta: destino SEM a marca — p.ex. o
      // roteamento dos perdedores das semis pra disputa de 3º lugar.
      var _lnSlot = completedMatch.loserNextSlot
        || ((!lnMatch.p1 || lnMatch.p1 === 'TBD') ? 'p1' : ((!lnMatch.p2 || lnMatch.p2 === 'TBD') ? 'p2' : null));
      var _vagaRep = !!_lnSlot && (
        lnMatch[_lnSlot + 'FromRepechage']
        || (Array.isArray(lnMatch.repFill) && lnMatch.repFill.some(function (rf) { return rf && rf.slot === _lnSlot; }))
      );
      if (_vagaRep) {
        lnMatch[_lnSlot + 'AguardaMelhor'] = true;
        if (lnMatch[_lnSlot] && lnMatch[_lnSlot] !== 'TBD') {
          lnMatch[_lnSlot] = 'TBD';
          if (_lnSlot === 'p1') { lnMatch.team1Obj = null; lnMatch.team1Uids = []; lnMatch.p1Uid = null; }
          else { lnMatch.team2Obj = null; lnMatch.team2Uids = []; lnMatch.p2Uid = null; }
        }
      }
      else if (completedMatch.loserNextSlot === 'p1') { lnMatch.p1 = loser; _setSlot(lnMatch, 'p1', _loseUids, _loseObj); }
      else if (completedMatch.loserNextSlot === 'p2') { lnMatch.p2 = loser; _setSlot(lnMatch, 'p2', _loseUids, _loseObj); }
      else {
        if (!lnMatch.p1 || lnMatch.p1 === 'TBD') { lnMatch.p1 = loser; _setSlot(lnMatch, 'p1', _loseUids, _loseObj); }
        else if (!lnMatch.p2 || lnMatch.p2 === 'TBD') { lnMatch.p2 = loser; _setSlot(lnMatch, 'p2', _loseUids, _loseObj); }
      }
      if (!_vagaRep) _autoResolveBye(t, lnMatch);
    }
  }

  // Repechage: when R1 match completes, check if ALL R1 done → assign losers
  if (completedMatch.isRepechageR1 && t.repechageConfig) {
    _assignRepechageLosers(t);
  }
  // REPESCAGEM (mecanismo ÚNICO — single-elim E dupla-elim): qualquer jogo fechado pode
  // completar a rodada-fonte de uma vaga de repescagem (melhor derrotado sobe p/ a chave,
  // cai na inferior no dupla, ou repesca num merge/battle ímpar) → _resolveRepFills preenche
  // TODAS as vagas (repFill) cujas fontes já fecharam. Idempotente. feedback_resolution_one_logic.
  if (typeof window !== 'undefined' && typeof window._resolveRepFills === 'function') {
    try { window._resolveRepFills(t); } catch (e) {}
  }
  // v1.3.164: a resolução de repescagem pode ter PROMOVIDO alguém pra um jogo de tardio na
  // 1ª superior — a DONA ÚNICA da chave inferior (_syncLowerBracket) puxa o promovido da 1ª
  // inferior, re-aponta o perdedor do jogo do tardio pro buraco e refecha a conta ⌈descem/2⌉.
  // No-op barato fora da Dupla Eliminatória de árvore mínima (guardas internas).
  if (typeof window !== 'undefined' && typeof window._syncLowerBracket === 'function') {
    try { window._syncLowerBracket(t); } catch (e) {}
  }
  // Repechage: when repechage match completes, check if ALL done → advance best loser
  if (completedMatch.isRepechage && t.repechageConfig && t.repechageConfig.bestLoserCount > 0) {
    _advanceBestLoser(t);
  }

  // Swiss/Liga: check if round is fully complete
  if (completedMatch.roundIndex !== undefined) {
    const round = (t.rounds || [])[completedMatch.roundIndex];
    if (round && (round.matches || []).every(m => m.winner || (m.isBye && !m.sobraAguardaDecisao) || m.isSitOut)) {
      round.status = 'complete';
      _poeStandings(t);
    }
  }

  // REPESCADO = MELHOR DERROTADO — por ÚLTIMO: os passos acima (aresta, _resolveRepFills,
  // _syncLowerBracket) ainda escrevem nos slots. Idempotente; no-op com a rodada em curso.
    var _souOServidor = (typeof window !== 'undefined') && window._SP_SERVIDOR === true &&
    typeof window._reassignBestLosersToRepechage === 'function';
  /* ⛔⛔⛔ QUEM DECIDE A REPESCAGEM É O SERVIDOR. ORDEM DO DONO, 27/set/2026:
   * _"nao pode ser recalculado no cliente. tudo no servidor e nada client side"_.
   *
   * O QUE ISSO CONSERTA, e foi medido no mesmo dia: este arquivo roda nos DOIS lados — o cliente
   * tem a cópia original, o servidor a vendorizada. Os dois recalculavam. Quando discordavam, a
   * tela mostrava uma coisa e o banco guardava outra, sem nada acusar: o dono viu a MESMA tela
   * dizer "35º, eliminada" na classificação e, logo abaixo, a mesma dupla jogando com tarja de
   * repescagem. No banco aquele confronto não existia — conferido de quatro maneiras.
   *
   * ⛔ E NÃO ADIANTAVA CONSERTAR A RÉGUA: enquanto o cliente recalculasse, ele continuaria podendo
   * chegar a outro resultado — por dado velho em mãos, por versão antiga, por ordem diferente de
   * chegada das partes. Decisão que MUDA QUEM ESTÁ NA CHAVE não pode ter duas fontes.
   * ⇒ o cliente PINTA o que recebe. Se a vaga ainda não foi decidida, ela aparece como "A definir"
   * até o servidor decidir — que é a resposta honesta, e não um palpite que some no próximo eco.
   *
   * ⚠️ `typeof window !== 'undefined'` não distingue os dois lados: no servidor `window` é o
   * próprio global. A marca é posta por `draw-core` ao carregar. */
  if (_souOServidor) {
    try { window._reassignBestLosersToRepechage(t); } catch (e) {}
  }

  // Reinício da grande final é uma partida separada e só nasce se a regra
  // publicada o previu E o vencedor da chave inferior ganhou a primeira.
  if (completedMatch.bracket === 'grand' && !completedMatch.isExtra) {
    var _resetPhase = (t.phases || [])[completedMatch.phaseIndex || 0] || {};
    if (_resetPhase.grandFinalReset === true) {
      var _resetId = String(completedMatch.id) + '-EXTRA';
      var _existingReset = (t.matches || []).filter(function (m) { return String(m.id) === _resetId; })[0];
      if (window._matchWinnerSide(completedMatch) === 2) {
        if (!_existingReset) {
          var _resetMatch = _grandFinalResetMatch(completedMatch);
          t.matches.push(_resetMatch);
        }
      } else if (_existingReset) {
        if (_existingReset.winner) throw new Error('A partida de reinício já tem resultado; revise a correção da final.');
        t.matches = t.matches.filter(function (m) { return String(m.id) !== _resetId; });
      }
    }
  }

  _maybeGenerate3rdPlace(t);

  // Progressive classification: assign final positions to eliminated players
  _updateProgressiveClassification(t);

  // Auto-detect tournament completion for elimination formats
  _maybeFinishElimination(t);
}

// ─── Repechage helper: rank players using tournament tiebreaker criteria ─────
// Builds a rich stats object per player from all their matches, then sorts using
// the same criteria as _updateProgressiveClassification + configured t.tiebreakers.
/* ⛔⛔⛔ EM QUE RÉGUA O SALDO É MEDIDO — porta única, porque a pergunta aparece em todo lugar que
 * desempata, e duas respostas para ela é como um critério deixa de valer sem ninguém ver.
 *
 * Ordem do dono, 26/set/2026: _"sempre o valor mais rico; sets/games/pontos (no caso de placar ao vivo
 * aplicado)"_ — e, no mesmo dia, _"o criterio de desempate tem que ser rigorosamente como deixou
 * configurado o organizador. nao tem que ter critério por fora"_.
 * ⇒ As duas juntas querem dizer: a LISTA é dele, intocada; o que escolhemos aqui é só a UNIDADE em que
 * o saldo dele é contado — a mais rica que aquele torneio de fato produz.
 *   · placar ao vivo aplicado  → pontos de rally
 *   · torneio por sets/gsm     → games
 *   · torneio por pontos       → a unidade antiga (pontos corridos), sem mudar nada
 * ⚠️ Não devolver 'sets' nunca: o saldo em sets é um critério PRÓPRIO (`saldo_sets`) e só vale se o
 * organizador o tiver na lista. Medir `saldo_pontos` em sets foi exatamente o defeito da Confra. */
if (typeof window !== 'undefined') window._unidadeDoSaldo = function (t) {
  var sc = (t && t.scoring) || {};
  var adv = (t && t.advancedScoring) || {};
  /* ⛔ A MARCA DO PLACAR AO VIVO mora em `advancedScoring.applyLiveScoring` — eu tinha escrito
   * `t.liveScoringApplied`, campo que não existe, e o ramo mais rico NUNCA teria disparado. Campo
   * inventado não falha: só deixa de valer, em silêncio. */
  var aoVivo = !!(adv.enabled && adv.applyLiveScoring);
  /* ⚠️ E só vale como unidade se a linha de fato trouxer o ponto de rally — o comparador confere
   * isso do lado dele e cai na unidade seguinte quando não houver. */
  if (aoVivo) return 'pontos';
  if (sc.type === 'sets' || sc.type === 'gsm') return 'games';
  return null;                        /* ausente = comportamento antigo, para pontos corridos */
};

function _rankByTiebreakers(t, playerNames) {
  /* A classificação e a repescagem leem a mesma coleção completa, inclusive
   * categorias/fases aninhadas. Nunca decidir uma vaga pela cópia parcial da tela. */
  var allMatches = (typeof window._collectAllMatches === 'function'
    ? window._collectAllMatches(t) : null) || t.matches || [];
  var players = playerNames.map(function(rawPlayer) {
    /* A entrada nova é o ref por UIDs; aceitar nome aqui é compatibilidade de
     * torneio antigo, não caminho usado para decidir nova repescagem. */
    var supplied = rawPlayer && typeof rawPlayer === 'object' ? rawPlayer : null;
    var ref = supplied && supplied.key ? supplied : _identidadeDoTime(t, String(rawPlayer || ''));
    var name = String((supplied && supplied.name) || (ref && (ref.name || ref.nome)) || rawPlayer || '');
    if (!ref || !ref.key) ref = { key: 'legacy:' + name, uids: (ref && ref.uids) || [], name: name, obj: (ref && ref.obj) || null };
    var uidDoSlot = (ref && ref.key) || null;
    var totalScored = 0, totalConceded = 0, matchesWon = 0, matchesPlayed = 0;
    var setsWon = 0, setsLost = 0, gamesWon = 0, gamesLost = 0, tiebreaksWon = 0;
    var tbPointsWon = 0, tbPointsLost = 0;
    var lastScoreDiff = 0, lastPointsScored = 0;
    /* ⛔⛔ O SALDO É SEMPRE NA UNIDADE MAIS RICA — a escada é PONTO DE RALLY > GAMES > SETS, e vale a
     * mais rica que EXISTE nos dois lados (`unidadeMaisRicaComum`, em src/domain/standings.ts).
     * ⭐ Defeito meu, achado em 26/set/2026: esta função juntava sets e games e NUNCA juntava ponto de
     * rally. Com isso o topo da escada era inalcançável por aqui: mesmo com placar ao vivo aplicado, o
     * saldo caía para games — e a régua mais rica, que o dono pediu explicitamente, não valia no ponto
     * que decide a repescagem. Não é o campo faltando no domínio; é o coletor não coletando.
     * ⇒ o ponto de rally mora em `m.liveStats.pointsP1/pointsP2`, que é onde a pontuação avançada já o
     * lê. Se não houver, os dois ficam em 0 e `temUnidade` reprova a régua sozinho — é assim que a
     * escada desce para games e, sem games, para sets. */
    var rallyFor = 0, rallyAgainst = 0;

    allMatches.forEach(function(m) {
      if (!m.winner || m.isBye || m.isSitOut) return;
      var refP1 = _refDoTimeNoSlot(m, 'p1');
      var refP2 = _refDoTimeNoSlot(m, 'p2');
      var isP1 = uidDoSlot ? _mesmoTimePorUid(ref, refP1) : m.p1 === name;
      var isP2 = uidDoSlot ? _mesmoTimePorUid(ref, refP2) : m.p2 === name;
      if (!isP1 && !isP2) return;
      // ⚠️ IDENTIDADE POR UID nas DUAS pontas. O comparador canônico chaveia o confronto
      // direto por `uid || name`; se a linha do jogador vier só com nome e o mapa h2h vier
      // com uid, as chaves nunca casam e o critério vira NEUTRO em silêncio — o mesmo jeito
      // de um critério deixar de valer sem ninguém notar. [[project_uid_identity_canon_locked]]
      if (uidDoSlot == null) uidDoSlot = (isP1 ? (refP1 && refP1.key) : (refP2 && refP2.key)) || null;
      var scored = parseInt(isP1 ? m.scoreP1 : m.scoreP2) || 0;
      var conceded = parseInt(isP1 ? m.scoreP2 : m.scoreP1) || 0;
      totalScored += scored;
      totalConceded += conceded;
      matchesPlayed++;
      if (m.winner === name) matchesWon++;

      // Track last match (most recent = the loss that eliminated them)
      lastPointsScored = scored;
      lastScoreDiff = scored - conceded; // higher = closer game = better

      // PONTO DE RALLY — o degrau mais rico da escada do saldo.
      if (m.liveStats) {
        rallyFor     += parseInt(isP1 ? m.liveStats.pointsP1 : m.liveStats.pointsP2) || 0;
        rallyAgainst += parseInt(isP1 ? m.liveStats.pointsP2 : m.liveStats.pointsP1) || 0;
      }

      // Pontos de tie-break, inclusive supertiebreak. A fonte canônica distingue
      // 10–8 de games: são pontos usados apenas pelo saldo de tiebreak.
      var _tbpRank = (typeof window._standingsTbPoints === 'function') ? window._standingsTbPoints(m) : { p1: 0, p2: 0 };
      tbPointsWon += isP1 ? _tbpRank.p1 : _tbpRank.p2;
      tbPointsLost += isP1 ? _tbpRank.p2 : _tbpRank.p1;

      // GSM stats
      /* ⛔ W.O. NÃO É UM PLACAR 0-0. Para saldo de games — inclusive a ordem da
       * repescagem — a derrota por W.O. vale exatamente 0–12, portanto saldo −12.
       * Sem esta regra o parse de "W.O." virava zero e a dupla que não jogou podia
       * parecer melhor que uma dupla que perdeu em quadra. [[regression_wo_is_minus_12_games_in_repechage]] */
      if (m.wo) {
        var venceuPorWo = window._matchWinnerSide(m) === (isP1 ? 1 : 2);
        gamesWon += venceuPorWo ? 12 : 0;
        gamesLost += venceuPorWo ? 0 : 12;
      } else if (m.sets && Array.isArray(m.sets)) {
        m.sets.forEach(function(s) {
          /* ⛔ STB 10–8 é pontuação, não dezoito games. Mantê-lo separado é
           * obrigatório para que saldo_games continue sendo saldo de games e
           * saldo_pontos_tiebreak decida só quando o organizador o configurar. */
          if (s.superTiebreak) return;
          var pg = isP1 ? (s.gamesP1 || 0) : (s.gamesP2 || 0);
          var og = isP1 ? (s.gamesP2 || 0) : (s.gamesP1 || 0);
          gamesWon += pg; gamesLost += og;
          if (pg > og) setsWon++; else if (og > pg) setsLost++;
          if (s.tiebreak) {
            var tp = isP1 ? (s.tiebreak.pointsP1 || 0) : (s.tiebreak.pointsP2 || 0);
            var to = isP1 ? (s.tiebreak.pointsP2 || 0) : (s.tiebreak.pointsP1 || 0);
            if (tp > to) tiebreaksWon++;
          }
        });
      }
    });

    return {
      name: name,
      uid: uidDoSlot,
      key: uidDoSlot,
      uids: (ref && ref.uids) || [],
      wins: matchesWon,
      played: matchesPlayed,
      scored: totalScored,
      conceded: totalConceded,
      diff: totalScored - totalConceded,
      lastScoreDiff: lastScoreDiff,
      lastPointsScored: lastPointsScored,
      setsWon: setsWon,
      setsLost: setsLost,
      setsDiff: setsWon - setsLost,
      gamesWon: gamesWon,
      gamesLost: gamesLost,
      gamesDiff: gamesWon - gamesLost,
      rallyFor: rallyFor,
      rallyAgainst: rallyAgainst,
      tbPointsWon: tbPointsWon,
      tbPointsLost: tbPointsLost,
      tiebreaksWon: tiebreaksWon
    };
  });

  // Confronto direto no FORMATO CANÔNICO que `standingsCompareConfig` lê:
  // chave "vencedor|||perdedor" contada, e a identidade é o uid quando existe.
  // ⚠️ O formato antigo daqui era `{p1|p2: {w1,w2}}` — o comparador canônico nunca
  // acharia essas chaves, e o critério viraria silenciosamente NEUTRO. Duas formas para o
  // mesmo fato é como o critério deixa de valer sem ninguém perceber.
  var _idk = function (m, side) {
    var ref = _refDoTimeNoSlot(m, side);
    return (ref && ref.key) || ('legacy:' + String((m && m[side]) || ''));
  };
  var h2h = {};
  allMatches.forEach(function (m) {
    if (!m.winner || m.isBye || m.isSitOut) return;
    var k1 = _idk(m, 'p1'), k2 = _idk(m, 'p2');
    if (m.winner === 'draw' || m.draw) {
      h2h[k1 + '|||' + k2 + '|||d'] = (h2h[k1 + '|||' + k2 + '|||d'] || 0) + 1;
      h2h[k2 + '|||' + k1 + '|||d'] = (h2h[k2 + '|||' + k1 + '|||d'] || 0) + 1;
      return;
    }
    var venc = window._matchWinnerSide(m) === 1 ? k1 : k2;
    var perd = window._matchWinnerSide(m) === 1 ? k2 : k1;
    h2h[venc + '|||' + perd] = (h2h[venc + '|||' + perd] || 0) + 1;
  });

  // v0.17.40: alinhado com default principal — confronto direto + Buchholz
  // + Sonneborn fazem sentido em repechage também (rank de jogadores que
  // jogaram entre si). Empty array fallback aplicado.
  var defaultTb = ['confronto_direto', 'saldo_pontos', 'vitorias', 'buchholz', 'sonneborn_berger', 'antiguidade', 'sorteio'];
  if (t.scoring && t.scoring.type === 'gsm') {
    defaultTb = ['confronto_direto', 'saldo_sets', 'saldo_games', 'saldo_pontos_tiebreak', 'sets_vencidos', 'games_vencidos', 'vitorias', 'buchholz', 'sonneborn_berger', 'antiguidade', 'sorteio'];
  }
  var tiebreakers = Array.isArray(t.tiebreakers) ? t.tiebreakers : defaultTb;
  var birthByName = (typeof window._tbBirthByName === 'function') ? window._tbBirthByName(t) : {};

  // ── DESEMPATE: O MESMO COMPARADOR DO RESTO DO APP ────────────────────────────
  // ⚠️ ESTE ERA O QUARTO SWITCH DE CRITÉRIOS DO PROJETO. Os outros três (tabela do
  // Rei/Rainha, Fase de Grupos e classificação da chave) já foram unificados em
  // `standingsCompareConfig`; este caminho — o RANKING DOS DERROTADOS que decide a
  // repescagem — ficou para trás e foi divergindo em silêncio.
  //
  // O que ele fazia de errado, medido no Confra (22/ago/2026):
  //   1. um critério FANTASMA rodava ANTES da lista do organizador:
  //        if (a.lastScoreDiff !== b.lastScoreDiff) return b.lastScoreDiff - a.lastScoreDiff;
  //      a diferença do último jogo decidia primeiro, e não estava na tela, não podia ser
  //      reordenada nem excluída;
  //   2. `pontos_avancados` NÃO EXISTIA no switch — o primeiro critério configurado pelo
  //      dono caía no default e era ignorado sem aviso;
  //   3. `buchholz` e `sonneborn_berger` eram `case` VAZIOS ("skip for elimination");
  //   4. `sorteio` era neutro por não ter mapa de ordem.
  // Ou seja: de 8 critérios configurados, 4 não faziam nada e um quinto rodava por fora.
  //
  // Ordem do dono: _"os critérios devem ser considerados na ordem deixada pelo organizador
  // SEMPRE, senão é perfumaria a tela dos critérios; se ele muda ordem, exclui critério ou
  // inclui e nada muda, não serve pra nada a configuração"_.
  //
  // O desempenho do jogo da eliminatória NÃO se perdeu ao matar o fantasma: as estatísticas
  // acima são acumuladas sobre TODAS as partidas da pessoa (a derrota da eliminatória
  // inclusive), então ela entra por `saldo_pontos`/`saldo_sets`/`saldo_games` — dentro da
  // ordem que o organizador escolheu, e não antes dela.
  // [[feedback_unify_dual_entry_points]]
  var _cmpStd = (typeof window !== 'undefined' && typeof window._standingsCompareConfig === 'function')
    ? window._standingsCompareConfig : null;
  if (!_cmpStd && typeof require === 'function') {
    try { _cmpStd = require('./standings-core.js').standingsCompareConfig; } catch (e) { _cmpStd = null; }
  }
  var _advOn = !!(t.advancedScoring && t.advancedScoring.enabled);
  // campos com os NOMES que o comparador canônico lê (o builder acima usa nomes próprios)
  players.forEach(function (p, _i) {
    p._ord = _i;                                   // ordem de entrada = desempate ESTÁVEL final
    p.pointsFor = p.scored; p.pointsAgainst = p.conceded; p.pointsDiff = p.diff;
    // ⛔ NÃO INVENTAR CAMPO PRIMÁRIO. `standingsCompareConfig` aplica `primaryField` ANTES
    // da lista do organizador — mapear `points = wins` aqui recriava o critério fantasma que
    // este conserto veio matar (vitórias voltavam a decidir antes de tudo, e reordenar a
    // configuração não mudava nada). Derrotado de eliminatória não tem coluna de pontos:
    // sem pontuação avançada, `points` fica AUSENTE e quem decide é a lista, do primeiro ao
    // último. Pego pelo teste criterios-do-organizador-mandam.
    if (_advOn && typeof window._calcAdvancedPoints === 'function') {
      try { p.advancedPoints = window._calcAdvancedPoints(t, p.name, null, allMatches).total; } catch (e) {}
    }
    if (p.tiebreaksLost == null) p.tiebreaksLost = 0;
  });
  if (_cmpStd) {
    var _opts = {
      tiebreakers: tiebreakers,
      primaryField: t.rankingPrimary === 'criteria' ? 'criteria' : (_advOn ? 'advancedPoints' : 'points'),
      h2h: h2h, birth: birthByName,
      /* ⛔⛔ A UNIDADE DO SALDO — sem ela, `saldo_pontos` comparava o placar de SETS e a repescagem
       * saía errada. MEDIDO na Confra (26/set/2026): entre 18 derrotados, o saldo em sets dava só dois
       * valores (−1 e −2), repetia o critério anterior, não separava ninguém, e a ordem caía no
       * SORTEIO — quem perdeu 6-1/6-1 entrou e quem perdeu 6-4/6-4 ficou fora.
       * ⚠️ NÃO é critério a mais: é a unidade do critério que o organizador JÁ configurou. A lista
       * dele manda, do primeiro ao último; isto só diz em que régua o `saldo_pontos` é medido. */
      unidadeDoSaldo: (typeof window._unidadeDoSaldo === 'function') ? window._unidadeDoSaldo(t) : null
    };
    players.sort(function (a, b) {
      var d = _cmpStd(a, b, _opts);
      if (d) return d;
      // último recurso ESTÁVEL (nunca aleatório): ordem de entrada da lista
      return (a._ord || 0) - (b._ord || 0);
    });
  } else {
    // Sem o comparador canônico não há como ordenar por mérito SEM inventar uma segunda
    // régua — que é exatamente o defeito que este bloco existe pra matar.
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[repescagem] _standingsCompareConfig ausente — ordem de entrada preservada');
    }
  }

  return players;
}

// ─── Repechage: assign R1 losers to repechage matches by full tiebreaker criteria ─
// Called after each R1 result. Only acts when ALL R1 matches are complete.
// Ranks losers using tournament tiebreaker criteria (score diff, sets, games, h2h, etc).
if (typeof window !== 'undefined') window._rankByTiebreakers = _rankByTiebreakers;

// ─── RANKING CANÔNICO DE DERROTADOS (critérios do organizador; empate → ordem de entrada) ──
// `_rankByTiebreakers` ordena pelos tiebreakers configurados e devolve os STATS de cada um,
// mas não diz QUEM empatou — e a ordem que atribui a empatados é arbitrária (com 3 derrotados
// idênticos devolveu E6,E2,E4). Aqui a assinatura numérica dos stats decide: igual = empate de
// verdade, e dentro do bloco empatado vale a ORDEM DE ENTRADA (a ordem dos jogos, o desempate
// final que o dono definiu). Helper ÚNICO — usado pela reatribuição de vagas (abaixo) e pelo
// `_resolveRepFills` (phases-engine), pra nenhum caminho de repescagem ranquear diferente.
window._rankLosersByCriteria = function (t, nomes) {
  var entrada = (nomes || []).filter(Boolean);
  var devolveRefs = entrada.some(function(x) { return x && typeof x === 'object' && x.key; });
  var lista = entrada.map(function(x) { return x && typeof x === 'object' ? x : String(x); });
  if (lista.length < 2) return lista.slice();
  var _rankObjs;
  try {
    _rankObjs = (typeof window._rankByTiebreakers === 'function')
      ? window._rankByTiebreakers(t, lista)
      : lista.map(function (n) { return { name: n }; });
  } catch (e) { _rankObjs = lista.map(function (n) { return { name: n }; }); }
  var _chaveDe = function (x) { return String((x && (x.key || x.uid || x.name)) || x); };
  var _nomeDe = function (x) { return String((x && x.name) || x); };
  var _sig = function (x) {
    if (!x || typeof x !== 'object') return '';
    return Object.keys(x).filter(function (kk) { return kk.charAt(0) !== '_' && typeof x[kk] === 'number'; })
      .sort().map(function (kk) { return kk + '=' + x[kk]; }).join('|');
  };
  var _pIn = {};
  lista.forEach(function (n, i) { _pIn[_chaveDe(n)] = i; });
  var ranked = [], _bloco = [], _sigAtual = null;
  var _fecha = function () {
    if (!_bloco.length) return;
    _bloco.sort(function (a, b) { return _pIn[_chaveDe(a)] - _pIn[_chaveDe(b)]; });
    _bloco.forEach(function (x) { ranked.push(x); });
    _bloco = [];
  };
  _rankObjs.forEach(function (x) {
    var sg = _sig(x);
    if (_sigAtual !== null && sg !== _sigAtual) _fecha();
    _sigAtual = sg;
    _bloco.push(x);
  });
  _fecha();
  if (!devolveRefs) return ranked.map(_nomeDe);
  var porChave = {};
  lista.forEach(function(ref) { porChave[_chaveDe(ref)] = ref; });
  return ranked.map(function(x) { return porChave[_chaveDe(x)] || x; });
};

// ─── VAGA DE REPESCAGEM: ESPERA A RODADA FECHAR, DEPOIS ENTRA O MELHOR (regra do dono) ─────
// "É para esperar todos os da rodada serem definidos, para só daí termos o ranking dos
//  derrotados considerando os critérios de desempate, para só daí preencher conforme o
//  ranking as vagas que temos para repescagens. Nada, absolutamente nada, antes disso.
//  Isso serve para eliminatórias simples (de 1, 2 ou 4 linhas), duplas ou o que for. SEMPRE.
//  Vitoriosos ocupam suas vagas normalmente. Apenas derrotados disputam a vaga de
//  repescagem entre os demais derrotados."  (28/jul/2026)
//
// O que é vaga de repescagem: slot marcado `FromRepechage` no BUILD (chaves-adapter grava a
// marca junto com a aresta `loserNextMatchId`). O que NÃO é: o avanço do vencedor
// (nextMatchId), a DESCIDA do perdedor na Dupla (loserMatchId — caminho normal de todo
// derrotado) e o roteamento pra disputa de 3º (loserNextMatchId SEM a marca).
//
// Mecânica, por grupo (fase, categoria, chave-fonte, rodada-fonte):
//   rodada em curso  → a vaga fica VAZIA + `AguardaMelhor` (card mostra "A definir").
//   rodada fechada   → ranking dos derrotados (critérios do organizador; empate → ordem dos
//                      jogos) preenche as vagas na ordem. Vencedor da rodada nunca entra;
//                      quem já foi repescado noutra vaga não entra de novo (uma vida extra).
//
// DESLOCAMENTO (Dupla): o desenho anula a descida do perdedor cedido à vaga (o "designado"
// da aresta). Se o ranking escolher OUTRO derrotado, o escolhido sobe e sai do pouso dele na
// inferior — e o designado, que não tem pouso, assume exatamente esse lugar. Sem isso ou
// alguém some da chave ou fica vivo em dois lugares (o auto-confronto histórico —
// project_repechage_selfmatch_systemic). Na Simples não há pouso: preenchimento direto.
window._reassignBestLosersToRepechage = function (t) {
  if (!t) return 0;
  /* REGRESSÃO — Prata da Confra, 28/set/2026:
   * a dupla já presente na chave NÃO perde a repescagem porque um dos seus UIDs ainda
   * não resolve um perfil (ex.: "Jogador X" que será substituído depois de um W.O.).
   * A vaga é decidida pelo resultado e pelo UID registrado no jogo; W.O. e substituição
   * são eventos posteriores, que então recalculam o saldo. Nunca filtrar o time aqui por
   * disponibilidade de perfil, pois isso transforma uma pendência cadastral em eliminação. */
  var all = (typeof window._collectAllMatches === 'function') ? (window._collectAllMatches(t) || []) : (t.matches || []);
  if (!all.length) return 0;
  var _vazio = function (v) { return !v || v === 'TBD' || /^bye/i.test(String(v).trim()) || /a definir/i.test(String(v)); };
  var _r = function (m) { return (typeof m.round === 'number') ? m.round : 1; };
  var _fase = function (m) { return (m.phaseIndex == null) ? 0 : m.phaseIndex; };
  var _cat = function (m) { return (m.category == null ? '' : m.category); };
  var _bk = function (m) { return m.bracket || 'main'; };
  var _idCmp = function (a, b) { return String(a).localeCompare(String(b), undefined, { numeric: true }); };

  var byId = {};
  all.forEach(function (m) { if (m && m.id != null) byId[String(m.id)] = m; });

  // vagas em aberto: slot FromRepechage em jogo ainda não decidido
  var vagas = [];
  all.forEach(function (m) {
    if (!m || m.winner) return;
    ['p1', 'p2'].forEach(function (sl) {
      /* Uma vaga suspensa para auditoria permanece "A definir" até a decisão
       * explícita do organizador. O motor não pode republicá-la ao reconciliar a
       * chave, nem reabrir o risco de notificação com nomes ainda em conferência. */
      if (m[sl + 'FromRepechage'] && !m[sl + 'RepescagemSuspensa']) vagas.push({ m: m, slot: sl });
    });
  });
  if (!vagas.length) return 0;

  // a fonte de cada vaga vem da ARESTA (jogo cujo loserNextMatchId aponta pra ela)
  var edgeDe = {};   // '<matchId>|<slot>' → jogo-fonte
  all.forEach(function (g) {
    if (!g || !g.loserNextMatchId) return;
    var alvo = byId[String(g.loserNextMatchId)];
    if (!alvo) return;
    var sl = g.loserNextSlot || (alvo.p1FromRepechage ? 'p1' : (alvo.p2FromRepechage ? 'p2' : null));
    if (!sl) return;
    var kk = String(g.loserNextMatchId) + '|' + sl;
    if (!edgeDe[kk]) edgeDe[kk] = g;
  });

  // agrupa por (fase | categoria | chave-fonte | rodada-fonte)
  var grupos = {};
  vagas.forEach(function (s) {
    var e = edgeDe[String(s.m.id) + '|' + s.slot];
    var srcBk = e ? _bk(e) : _bk(s.m);
    var srcR;
    if (e) srcR = _r(e);
    else {
      // sem aresta (doc legado): normalização usa a 1ª rodada da própria chave; sobra usa a rodada da vaga
      var rs = all.filter(function (m) { return m && _fase(m) === _fase(s.m) && _cat(m) === _cat(s.m) && _bk(m) === srcBk; }).map(_r);
      var rMin = rs.length ? Math.min.apply(null, rs) : _r(s.m);
      srcR = (_r(s.m) > rMin) ? rMin : _r(s.m);
    }
    var gk = _fase(s.m) + '|' + _cat(s.m) + '|' + srcBk + '|' + srcR;
    (grupos[gk] = grupos[gk] || { fase: _fase(s.m), cat: _cat(s.m), bk: srcBk, r: srcR, slots: [] }).slots.push(s);
  });

  var trocas = 0;
  Object.keys(grupos).forEach(function (gk) {
    var G = grupos[gk];
    var slots = G.slots.slice().sort(function (a, b) { return _idCmp(a.m.id, b.m.id) || _idCmp(a.slot, b.slot); });

    // jogos que HOSPEDAM vaga pendente não são fonte (a vaga da sobra mora na própria
    // rodada: sem esta exclusão o grupo nunca "fecharia" — o jogo espera a própria vaga)
    var hospeda = {};
    slots.forEach(function (s) { hospeda[String(s.m.id)] = 1; });
    var fonte = all.filter(function (m) {
      return m && _fase(m) === G.fase && _cat(m) === G.cat && _bk(m) === G.bk && _r(m) === G.r &&
        !m.isBye && !m.isSitOut && !m.awaitsLatePartner && !hospeda[String(m.id)];
    });

    var _fechou = fonte.length && fonte.every(function (m) { return !!m.winner || _vazio(m.p1) || _vazio(m.p2); });
    if (!_fechou) {
      // RODADA EM CURSO ⇒ a vaga fica VAZIA. Ninguém entra "por enquanto" — nem o perdedor
      // da aresta, nem ocupante legado de doc antigo. O card mostra "A definir".
      slots.forEach(function (s) {
        if (!s.m[s.slot + 'AguardaMelhor']) { s.m[s.slot + 'AguardaMelhor'] = true; trocas++; }
        if (!_vazio(s.m[s.slot])) {
          _limpaTimeDoSlot(s.m, s.slot); trocas++;
        }
      });
      return;
    }
    slots.forEach(function (s) { if (s.m[s.slot + 'AguardaMelhor']) delete s.m[s.slot + 'AguardaMelhor']; });

    // derrotados NA ORDEM DOS JOGOS (o desempate final quando os critérios empatam)
    var derrotados = [];
    var derrotadosPorUid = {};
    fonte.slice().sort(function (a, b) { return _idCmp(a.id, b.id); })
      .forEach(function (m) {
        if (!m.winner) return;
        var perd = _refDoTimeNoSlot(m, window._matchWinnerSide(m) === 1 ? 'p2' : 'p1');
        /* Sem UID, é leitura histórica para exibir; nunca concorre automaticamente.
         * Repescagem nova não pode escolher pela aparência de um nome. */
        if (perd && perd.uids.length && !derrotadosPorUid[perd.key]) { derrotadosPorUid[perd.key] = 1; derrotados.push(perd); }
      });
    if (!derrotados.length) return;

    var ranked = window._rankLosersByCriteria(t, derrotados);

    // vencedor da rodada-fonte está vivo por mérito — nunca disputa a vaga
    var venceu = {};
    fonte.forEach(function (m) {
      if (!m.winner) return;
      var vencedor = _refDoTimeNoSlot(m, window._matchWinnerSide(m) === 1 ? 'p1' : 'p2');
      if (vencedor) venceu[vencedor.key] = 1;
    });
    // UMA vida extra POR CHAVE: quem já ocupa outra vaga de repescagem NA MESMA chave não
    // é puxado de novo. O escopo é a chave-fonte (G.bk) de propósito — na Dupla o desenho
    // publica vida extra na superior E outra na inferior (chaves.js: "sai com até 4
    // derrotas na dupla, 2 se nunca foi repescado"), então repescagem na superior não
    // proíbe a recursiva da inferior. [[project_lower_bracket_recursive_repechage]]
    var jaRepescado = {};
    all.forEach(function (m) {
      if (!m || _fase(m) !== G.fase || _cat(m) !== G.cat || _bk(m) !== G.bk) return;
      ['p1', 'p2'].forEach(function (sl) {
        if (m[sl + 'FromRepechage'] && !_vazio(m[sl])) {
          var repRef = _refDoTimeNoSlot(m, sl);
          if (repRef && repRef.uids.length) jaRepescado[repRef.key] = 1;
        }
      });
    });
    var fila = ranked.filter(function (ref) { return ref && !venceu[ref.key]; });

    var temInferior = all.some(function (m) { return m && _fase(m) === G.fase && _cat(m) === G.cat && m.bracket === 'lower'; });
    var congelada = all.some(function (m) { return m && _fase(m) === G.fase && _cat(m) === G.cat && /^C\d+\|/.test(String(m._sig || '')); });

    // designado da aresta por vaga (o perdedor que o DESENHO cederia — a descida dele foi anulada)
    var desigDe = {};
    slots.forEach(function (s) {
      var e = edgeDe[String(s.m.id) + '|' + s.slot];
      if (e && e.winner) {
        var pd = _refDoTimeNoSlot(e, window._matchWinnerSide(e) === 1 ? 'p2' : 'p1');
        if (pd) desigDe[String(s.m.id) + '|' + s.slot] = pd;
      }
    });
    var ehDesignado = {};
    Object.keys(desigDe).forEach(function (kk) { ehDesignado[desigDe[kk].key] = 1; });

    // onde um nome está VIVO agora (jogo pendente), fora da própria vaga
    var _origemDe = function (ref, sVaga) {
      var achou = null;
      all.some(function (m) {
        if (!m || m.winner) return false;
        return ['p1', 'p2'].some(function (sl) {
          if (sVaga && m === sVaga.m && sl === sVaga.slot) return false;
          if (m[sl + 'FromRepechage'] && _vazio(m[sl])) return false;   // outra vaga pendente não é "estar vivo"
          if (!_mesmoTimePorUid(_refDoTimeNoSlot(m, sl), ref)) return false;
          // POUSO CONQUISTADO NÃO É ORIGEM (cânone v1.5.3: "promover é ganho, TIRAR DE
          // JOGAR é proibido"). Se a pessoa chegou neste slot VENCENDO um jogo decidido
          // (inclusive avanço de BYE), puxá-la daqui deixa aquele vencedor decidido
          // re-avançando pra cá em qualquer replay/re-propagação — a pessoa fica viva em
          // dois lugares (DBLBOOK late/N10 no guardrail: A4 venceu o bye da inferior e
          // foi promovida mesmo assim). Slot alimentado por vitória decidida não é
          // origem válida — e sem origem o candidato não é puxado.
          var _conquistado = all.some(function (m2) {
            return m2 && m2 !== m && m2.winner && _mesmoTimePorUid(_refDoTimeNoSlot(m2, window._matchWinnerSide(m2) === 1 ? 'p1' : 'p2'), ref) &&
              String(m2.nextMatchId || '') === String(m.id);
          });
          if (_conquistado) return false;
          achou = { m: m, slot: sl }; return true;
        });
      });
      return achou;
    };

    var usados = {}, colocados = {}, vagados = [];
    slots.forEach(function (s) {
      var atual = _refDoTimeNoSlot(s.m, s.slot);

      // ── OCUPADO (doc legado, gravado antes desta regra): correção por SWAP simétrico ──
      if (atual) {
        /* ⛔⛔ REPESCAGEM DECIDIDA NÃO SE REESCREVE. Relato do dono em 26/set/2026, linha Ouro da
         * Confra: três vagas voltavam sozinhas para os times errados _"toda vez"_ — e a causa não era
         * a régua de desempate, era ESTE ramo. Ele pega o melhor candidato da fila e TROCA o ocupante
         * sempre que discordar dele. Ou seja: repescagem publicada é recalculada e sobrescrita a cada
         * abertura da chave, em silêncio, e qualquer correção feita nos dados é desfeita.
         *
         * ⚠️ Isto vale mesmo quando a régua está CERTA: quem entrou na repescagem já jogou, ou vai
         * jogar, e a chave foi divulgada. Trocar depois é mudar resultado publicado. É a mesma regra
         * que já vale para a entrada tardia no desenho de folga (que RECUSA redesenhar confronto
         * publicado) e para a classificação final (que congela e não regrava).
         * ⇒ a vaga preenchida com a rodada-fonte FECHADA é RESULTADO: fica marcada e nunca mais é
         * trocada. O swap continua existindo só para vaga ainda não fixada — doc legado, que é para
         * o que ele foi escrito. [[project_listas_derivadas_do_torneio]] */
        if (s.m[s.slot + 'RepescagemFixada']) return;
        if (congelada) return;   // inferior de outro construtor: trocar desalinha o pouso
        var querL = null;
        for (var li = 0; li < fila.length; li++) {
          var cL = fila[li];
          if (usados[cL.key]) continue;
          if (jaRepescado[cL.key] && !_mesmoTimePorUid(cL, atual)) continue;
          querL = cL; usados[cL.key] = 1; break;
        }
        if (!querL || !querL.uids.length || _mesmoTimePorUid(atual, querL)) { if (querL) colocados[querL.key] = 1; return; }
        var origemL = _origemDe(querL, s);
        if (!origemL && temInferior) return;   // sem pouso pra quem sai — não troca
        delete jaRepescado[atual.key];
        jaRepescado[querL.key] = 1; colocados[querL.key] = 1;
        /* ⛔⛔ A TROCA MOVE O TIME INTEIRO, não o rótulo. Escrever só o nome aqui deixava a
         * IDENTIDADE do ocupante anterior no slot — e o card desenha pela identidade. Foi este
         * ponto que pôs os uids de uma dupla ELIMINADA num jogo cujo nome já estava certo, e
         * sobreviveu a três publicações porque eu corrigia o nome. */
        _poeTimeNoSlot(s.m, s.slot, { nome: querL.name, uids: querL.uids, obj: querL.obj });
        if (origemL) _poeTimeNoSlot(origemL.m, origemL.slot, { nome: atual.name, uids: atual.uids, obj: atual.obj });
        trocas++;
        return;
      }

      // ── VAZIO (fluxo normal): preenchimento direto pelo ranking ──
      var quer = null;
      for (var fi = 0; fi < fila.length; fi++) {
        var cand = fila[fi];
        if (usados[cand.key]) continue;
        if (jaRepescado[cand.key]) continue;
        if (temInferior) {
          // na Dupla o candidato precisa ter de onde sair (pouso pendente na inferior) OU
          // ser um designado (que nunca desceu). Puxar de jogo FECHADO é proibido — regra
          // "promover é ganho, tirar de jogar é proibido".
          if (!ehDesignado[cand.key] && !_origemDe(cand, s)) continue;
        }
        quer = cand; usados[cand.key] = 1; break;
      }
      if (!quer || !quer.uids.length) return;
      var origem = _origemDe(quer, s);
      /* idem: identidade junto, sempre. Vaga preenchida só com rótulo é o defeito que derrubou o
       * botão de W.O. e a tela de inscritos em 26/set. */
      _poeTimeNoSlot(s.m, s.slot, { nome: quer.name, uids: quer.uids, obj: quer.obj });
      jaRepescado[quer.key] = 1; colocados[quer.key] = 1;
      if (origem) { _limpaTimeDoSlot(origem.m, origem.slot); vagados.push(origem); }
      trocas++;
    });

    /* ⭐ CARIMBO: a rodada-fonte já fechou (estamos depois do `_fechou`), então toda vaga que está
     * preenchida agora é decisão tomada. Marca uma vez; a partir daqui o ramo do swap acima devolve
     * cedo e a repescagem para de se reescrever sozinha. Idempotente: nunca desmarca. */
    slots.forEach(function (s) {
      if (_vazio(s.m[s.slot])) return;
      if (s.m[s.slot + 'RepescagemFixada']) return;
      s.m[s.slot + 'RepescagemFixada'] = true;
      trocas++;
    });

    // ── DESLOCAMENTO: designado preterido assume o pouso vagado pelo promovido ──
    var semCasa = [];
    slots.forEach(function (s) {
      var d = desigDe[String(s.m.id) + '|' + s.slot];
      if (!d || colocados[d.key] || venceu[d.key]) return;
      if (semCasa.some(function(x) { return _mesmoTimePorUid(x, d); })) return;
      if (_origemDe(d, s)) return;                    // já está vivo em algum lugar
      semCasa.push(d);
    });
    semCasa.forEach(function (d, i) {
      if (i < vagados.length) { _poeTimeNoSlot(vagados[i].m, vagados[i].slot, { nome: d.name, uids: d.uids, obj: d.obj }); trocas++; }
    });

    // ── FIAÇÃO ESPELHA A OCUPAÇÃO ────────────────────────────────────────────────
    // O ranking pode promover um derrotado DIFERENTE do designado da aresta. Se os fios
    // ficarem como o desenho os deixou, toda máquina que RELÊ a estrutura depois
    // (integração tardia, _syncLowerBracket, re-materialização 3b, _repropagateDecided)
    // recoloca as pessoas nos lugares ANTIGOS: o promovido re-desce pelo `loserMatchId`
    // velho e fica vivo em dois lugares (DBLBOOK no guardrail — medido em late/N10). Então,
    // fechado o grupo: quem ocupa vaga tem a aresta da vaga no SEU jogo e perde a descida;
    // jogo cujo designado foi preterido perde a aresta e ganha a descida pro pouso real.
    var vagaDe = {};
    slots.forEach(function (s) {
      var v = s.m[s.slot];
      if (!_vazio(v)) vagaDe[String(v)] = { id: s.m.id, slot: s.slot };
    });
    var vagaIds = {};
    slots.forEach(function (s) { vagaIds[String(s.m.id)] = 1; });
    fonte.forEach(function (g) {
      if (!g || !g.winner) return;
      var L = (window._matchWinnerSide(g) === 1) ? g.p2 : g.p1;
      if (!L || _vazio(L)) return;
      var vg = vagaDe[String(L)];
      if (vg) {
        // promovido: descida anulada, aresta aponta pra vaga que ele ocupa
        if (g.loserMatchId) { delete g.loserMatchId; delete g.loserSlot; trocas++; }
        if (String(g.loserNextMatchId) !== String(vg.id) || g.loserNextSlot !== vg.slot) {
          g.loserNextMatchId = vg.id; g.loserNextSlot = vg.slot; trocas++;
        }
      } else if (g.loserNextMatchId && vagaIds[String(g.loserNextMatchId)]) {
        // designado preterido: a aresta da vaga morre; a descida vai pro pouso onde ele ficou
        delete g.loserNextMatchId; delete g.loserNextSlot; trocas++;
        var pouso = _origemDe(L, null);
        if (pouso && !g.loserMatchId) { g.loserMatchId = pouso.m.id; g.loserSlot = pouso.slot; }
      }
    });
  });
  return trocas;
};

// Top N losers fill repechage matches; rest are eliminated.
function _assignRepechageLosers(t) {
  var cfg = t.repechageConfig;
  if (!cfg || cfg._losersAssigned) return;

  // Check if ALL R1 repechage matches are complete
  var r1Matches = cfg.r1MatchIds.map(function(id) { return _findMatch(t, id); }).filter(Boolean);
  var allDone = r1Matches.length === cfg.r1MatchIds.length && r1Matches.every(function(m) { return m.winner; });
  if (!allDone) return;

  // Collect loser names
  var loserNames = [];
  r1Matches.forEach(function(m) {
    var loser = window._matchWinnerSide(m) === 1 ? m.p2 : m.p1;
    if (loser && loser !== 'TBD' && loser !== 'BYE') loserNames.push(loser);
  });

  // Rank using full tiebreaker criteria
  var rankedLosers = _rankByTiebreakers(t, loserNames);

  // v1.0.66-beta: novo modelo (sem jogos de repescagem). Os N melhores
  // derrotados (N = bestLoserCount = excess) vão DIRETO pros slots
  // `awaitsBestLoser` da R2. Os piores são eliminados imediatamente.
  // Backward-compat: se cfg.repMatchIds tem partidas (modelo antigo
  // ainda em torneios criados pré-v1.0.66), mantém o caminho antigo.
  // v1.0.73-beta: awaitsBestLoser pode ter múltiplos slots ('p1,p2')
  // quando ambos slots da match são bestloser.
  if (!cfg.repMatchIds || cfg.repMatchIds.length === 0) {
    // Novo modelo: seleção direta pros slots awaitsBestLoser
    var bestLosers = rankedLosers.slice(0, cfg.bestLoserCount || 0);
    var blIdx = 0;
    var allM = t.matches || [];
    for (var ai = 0; ai < allM.length && blIdx < bestLosers.length; ai++) {
      var m = allM[ai];
      if (m.awaitsBestLoser && (!t._catFilterForRep || m.category === t._catFilterForRep)) {
        // suporta 'p1', 'p2' ou 'p1,p2' (múltiplos slots)
        var slots = String(m.awaitsBestLoser).split(',').map(function(s) { return s.trim(); }).filter(Boolean);
        for (var si = 0; si < slots.length && blIdx < bestLosers.length; si++) {
          m[slots[si]] = bestLosers[blIdx].name;
          // v2.1.36: marca o SLOT como "entrou por repescagem" (tag no time, só
          // nesta rodada). Quem avança por vitória depois NÃO herda a tag.
          m[slots[si] + 'FromRepechage'] = true;
          blIdx++;
        }
        delete m.awaitsBestLoser;
        _autoResolveBye(t, m);
      }
    }
    cfg._rankedLosers = rankedLosers;
    cfg._losersAssigned = true;
    cfg._bestLoserAdvanced = true; // skip _advanceBestLoser (já fizemos)
    return;
  }

  // Modelo antigo: top repParticipants vão pra rep matches
  var repLosers = rankedLosers.slice(0, cfg.repParticipants);
  var repMatches = cfg.repMatchIds.map(function(id) { return _findMatch(t, id); }).filter(Boolean);
  var slotIdx = 0;
  for (var i = 0; i < repLosers.length; i++) {
    var targetMatch = repMatches[Math.floor(slotIdx / 2)];
    if (targetMatch) {
      /* ⛔ identidade junto — ver `_poeTimeNoSlot`. `repLosers[i]` já é o objeto do time, então
       * a identidade vem dele e não precisa ser procurada. */
      var _sl = (slotIdx % 2 === 0) ? 'p1' : 'p2';
      var _uidsRep = (typeof window._participantUids === 'function')
        ? (window._participantUids(repLosers[i]) || []) : [];
      _poeTimeNoSlot(targetMatch, _sl, { nome: repLosers[i].name, uids: _uidsRep, obj: repLosers[i] });
    }
    slotIdx++;
  }

  // Store ranking for best-loser evaluation later
  cfg._rankedLosers = rankedLosers;
  cfg._losersAssigned = true;
}

// ─── Repechage: advance best losers to R2 after all repechage matches done ───
// When all repechage matches are complete and bestLoserCount > 0,
// re-rank ALL repechage losers using full tiebreaker criteria (not just R1 stats)
// and advance the best to their R2 slots.
function _advanceBestLoser(t) {
  var cfg = t.repechageConfig;
  if (!cfg || !cfg._losersAssigned || cfg._bestLoserAdvanced) return;
  if (cfg.bestLoserCount <= 0) return;

  // Check if ALL repechage matches are complete
  var repMatches = cfg.repMatchIds.map(function(id) { return _findMatch(t, id); }).filter(Boolean);
  var allDone = repMatches.length === cfg.repMatchIds.length && repMatches.every(function(m) { return m.winner; });
  if (!allDone) return;

  // Collect repechage losers
  var repLoserNames = [];
  repMatches.forEach(function(m) {
    var loser = window._matchWinnerSide(m) === 1 ? m.p2 : m.p1;
    if (loser && loser !== 'TBD' && loser !== 'BYE') repLoserNames.push(loser);
  });

  // Rank using full tiebreaker criteria (considers all matches: R1 + repechage)
  var rankedRepLosers = _rankByTiebreakers(t, repLoserNames);

  // Advance top bestLoserCount to their R2 slots
  var bestLosersToAdvance = rankedRepLosers.slice(0, cfg.bestLoserCount);
  var blIdx = 0;
  var allM = t.matches || [];
  for (var i = 0; i < allM.length && blIdx < bestLosersToAdvance.length; i++) {
    var m = allM[i];
    if (m.awaitsBestLoser) {
      var slot = m.awaitsBestLoser; // 'p1' or 'p2'
      m[slot] = bestLosersToAdvance[blIdx].name;
      m[slot + 'FromRepechage'] = true; // v2.1.36: tag no time que entrou por repescagem
      delete m.awaitsBestLoser;
      blIdx++;
      _autoResolveBye(t, m);
    }
  }

  cfg._bestLoserAdvanced = true;
}

// ─── Progressive classification for elimination formats ─────────────────────
// Assigns unique finalPosition to eliminated players using tiebreaker criteria.
// Players eliminated in the same round are ranked individually by:
//   1. Score in the losing match (closer score = higher rank)
//   2. Scores from previous rounds (accumulated)
//   3. Alphabetical as ultimate tiebreaker
// v1.0.90-beta: classificação específica para Dupla Eliminatória.
// User: 'preenchido até a grande final ainda diz que falta um jogo. não está
// informando a classificação personalizada. na verdade não dá classificação
// alguma.' Bug: _updateProgressiveClassification foi escrita pra Single Elim.
// Filtrava LOWER e GRAND brackets fora e tratava upper final winner=1º (errado:
// ele vai pra GF). Em DE a posição final = ordem de eliminação no Lower bracket.
//
// Lógica:
//   1º = GF winner, 2º = GF loser
//   3º = Lower Final loser, 4º = Lower R(final-1) loser
//   ...e assim sucessivamente até LR1 (primeiros eliminados = pior posição)
//
// Para 8 times DE: LR1(2 partidas)→pos 7-8, LR2(2)→5-6, LR3(1)→4, LR4(1)→3, GF→1-2.
// Para 16 times DE: LR1(4)→13-16, LR2(4)→9-12, LR3(2)→7-8, LR4(2)→5-6, LR5(1)→4,
//                   LR6(1)→3, GF→1-2.
//
// Suporta estado parcial (ex: GF pendente, LR4 não jogou ainda) — só atribui
// posição quando o match tem winner. Slots de matches não-jogados ainda contam
// pra deslocar nextPos (mantém numeração coerente quando completar).
function _updateDuplaElimClassification(t) {
  if (!Array.isArray(t.matches)) return;
  _classifReset(t);

  var lowerMatches = [];
  var grandFinal = null;
  t.matches.forEach(function(m) {
    if (!m) return;
    if (m.bracket === 'grand') grandFinal = m;
    else if (m.bracket === 'lower') lowerMatches.push(m);
  });

  // GF: 1º e 2º
  if (grandFinal && grandFinal.winner && grandFinal.winner !== 'draw') {
    var gfWinner = grandFinal.winner;
    var gfLoser = gfWinner === grandFinal.p1 ? grandFinal.p2 : grandFinal.p1;
    if (gfWinner && gfWinner !== 'TBD') _classifPutMatch(t, grandFinal, window._matchWinnerSide(grandFinal) === 1 ? 'p1' : 'p2', 1);
    if (gfLoser && gfLoser !== 'TBD') _classifPutMatch(t, grandFinal, window._matchWinnerSide(grandFinal) === 1 ? 'p2' : 'p1', 2);
  }

  // Lower bracket: agrupa por round, processa de DESC (final = maior round = melhor pos)
  var lowerByRound = {};
  lowerMatches.forEach(function(m) {
    if (m.round === undefined || m.round === null) return;
    if (!lowerByRound[m.round]) lowerByRound[m.round] = [];
    lowerByRound[m.round].push(m);
  });
  var roundNums = Object.keys(lowerByRound).map(Number).sort(function(a, b) { return b - a; });

  // Na v2, a mesma lista de desempates do organizador ordena quem caiu na
  // mesma rodada da inferior. Os torneios antigos conservam a margem histórica.
  var configured = t.rulesContractVersion >= 2 && Array.isArray(t.tiebreakers) &&
    typeof window._standingsCompareConfig === 'function';
  var birth = configured && typeof window._tbBirthByName === 'function' ? window._tbBirthByName(t) : {};
  function identity(m, side) { return _classifEntryKey(m[side], _slotUids(m, side)); }
  var order = {}, h2h = {}, nextOrder = 0;
  if (configured) {
    t.matches.slice().filter(Boolean).sort(function(a, b) {
      return (Number(a.round) || 0) - (Number(b.round) || 0) ||
        (Number(a.gameNumber || a.number) || 0) - (Number(b.gameNumber || b.number) || 0);
    }).forEach(function(m) {
      ['p1', 'p2'].forEach(function(side) {
        var key = identity(m, side);
        if (key && order[key] == null) order[key] = nextOrder++;
      });
      if (!m.winner || m.isBye || m.isSitOut) return;
      var winnerSide = window._matchWinnerSide(m);
      if (winnerSide !== 1 && winnerSide !== 2) return;
      var win = identity(m, winnerSide === 1 ? 'p1' : 'p2');
      var lose = identity(m, winnerSide === 1 ? 'p2' : 'p1');
      if (win && lose) h2h[win + '|||' + lose] = (h2h[win + '|||' + lose] || 0) + 1;
    });
  }
  function line(entry) {
    var key = identity(entry.match, entry.loserSide);
    var result = { name: entry.loser, uid: key, wins: 0, played: 0,
      pointsFor: 0, pointsAgainst: 0, setsWon: 0, setsLost: 0,
      gamesWon: 0, gamesLost: 0, tbPointsWon: 0, tbPointsLost: 0 };
    if (!key) return result;
    t.matches.forEach(function(m) {
      if (!m || !m.winner || m.isBye || m.isSitOut) return;
      var first = identity(m, 'p1') === key, second = identity(m, 'p2') === key;
      if (!first && !second) return;
      var own = first ? 1 : 2, other = own === 1 ? 2 : 1;
      result.played++;
      if (window._matchWinnerSide(m) === own) result.wins++;
      result.pointsFor += Number(m['scoreP' + own]) || 0;
      result.pointsAgainst += Number(m['scoreP' + other]) || 0;
      (Array.isArray(m.sets) ? m.sets : []).forEach(function(s) {
        var a = Number(s['gamesP' + own]) || 0, b = Number(s['gamesP' + other]) || 0;
        if (s.superTiebreak) {
          result.tbPointsWon += a; result.tbPointsLost += b;
        } else {
          result.gamesWon += a; result.gamesLost += b;
          if (a > b) result.setsWon++;
          else if (b > a) result.setsLost++;
          var tb = s.tiebreak;
          if (tb) {
            result.tbPointsWon += Number(own === 1 ? (tb.pointsP1 ?? tb.p1) : (tb.pointsP2 ?? tb.p2)) || 0;
            result.tbPointsLost += Number(other === 1 ? (tb.pointsP1 ?? tb.p1) : (tb.pointsP2 ?? tb.p2)) || 0;
          }
        }
      });
    });
    result.winRate = result.played ? result.wins / result.played : 0;
    if (birth && birth[entry.loser] != null && birth[key] == null) birth[key] = birth[entry.loser];
    return result;
  }

  var nextPos = 3;
  roundNums.forEach(function(rn) {
    var matchesInRound = lowerByRound[rn];
    // Coleta perdedores (só matches com winner)
    var losersWithMatch = [];
    matchesInRound.forEach(function(m) {
      if (!m.winner || m.winner === 'draw') return;
      var loser = window._matchWinnerSide(m) === 1 ? m.p2 : m.p1;
      // exclui BYE em qualquer rótulo ('BYE', 'BYE (Avança Direto)') — a estrutura nova usa byes
      // na inferior (a árvore-mínima antiga usava repescagem, nunca bye), então o rótulo do bye
      // vazava pra classificação. project_bye_rep_auto_resolution.
      if (!loser || loser === 'TBD' || /^\s*bye/i.test(String(loser)) || /a definir/i.test(String(loser))) return;
      var loserSide = window._matchWinnerSide(m) === 1 ? 'p2' : 'p1';
      if (_classifHas(t, loser, _slotUids(m, loserSide))) return; // já placed
      losersWithMatch.push({ match: m, loser: loser, loserSide: loserSide });
    });
    if (configured) losersWithMatch.forEach(function(entry) { entry.line = line(entry); });
    // Torneios novos seguem os critérios declarados; o legado conserva a margem.
    losersWithMatch.sort(function(a, b) {
      if (configured) {
        var compared = window._standingsCompareConfig(a.line, b.line,
          { tiebreakers: t.tiebreakers, ordem: order, h2h: h2h, birth: birth });
        if (compared) return compared;
        var aOrder = a.line.uid ? order[a.line.uid] : undefined;
        var bOrder = b.line.uid ? order[b.line.uid] : undefined;
        if (aOrder != null && bOrder != null && aOrder !== bOrder) return aOrder - bOrder;
        if (aOrder != null && bOrder == null) return -1;
        if (bOrder != null && aOrder == null) return 1;
        return String(a.loser).localeCompare(String(b.loser)) ||
          String(a.match.id || '').localeCompare(String(b.match.id || ''));
      }
      var aLS = window._matchWinnerSide(a.match) === 1 ? (parseInt(a.match.scoreP2) || 0) : (parseInt(a.match.scoreP1) || 0);
      var aWS = window._matchWinnerSide(a.match) === 1 ? (parseInt(a.match.scoreP1) || 0) : (parseInt(a.match.scoreP2) || 0);
      var bLS = window._matchWinnerSide(b.match) === 1 ? (parseInt(b.match.scoreP2) || 0) : (parseInt(b.match.scoreP1) || 0);
      var bWS = window._matchWinnerSide(b.match) === 1 ? (parseInt(b.match.scoreP1) || 0) : (parseInt(b.match.scoreP2) || 0);
      return (bLS - bWS) - (aLS - aWS); // diff menos negativo (mais próximo) primeiro
    });
    // Atribui posições no bloco
    losersWithMatch.forEach(function(e, idx) {
      _classifPutMatch(t, e.match, e.loserSide, nextPos + idx);
    });
    // Avança nextPos pelo TOTAL de matches do round (mesmo incompletos)
    // pra que LR(n-1) loser caia no slot certo se LR(n) match incompleto
    nextPos += matchesInRound.length;
  });

  // Suíço-cut times entram no FIM (mesma lógica da v1.0.89 pra Single Elim)
  if (Array.isArray(t.swissEliminated) && t.swissEliminated.length > 0 &&
      Array.isArray(t.swissStandings) && t.swissStandings.length > 0) {
    var maxPos = Math.max(nextPos - 1, _classifMaxPos(t));
    var advancedCount = t.swissStandings.length - t.swissEliminated.length;
    var eliminatedRanked = t.swissStandings.slice(advancedCount);
    eliminatedRanked.forEach(function(s, idx) {
      if (!s || !s.name) return;
      if (!_classifHas(t, s.name, s.uids || s.teamUids || s.teamUid || s.uid)) _classifPutStanding(t, s, maxPos + 1 + idx);
    });
  }
}

// Uma dupla refeita numa vaga de repescagem não cria outra colocação. Conserva
// os jogos da formação anterior como histórico, mas ela deixa de ser uma entrada
// separada da classificação quando a nova formação ocupa a vaga. Exige vínculo
// por UID, derrota anterior e marca explícita de repescagem; nomes não identificam
// duplas e uma entrada tardia comum não pode apagar uma colocação anterior.
function _classifDuplasSubstituidas(matches) {
  var entries = {}, byUid = {}, substituted = {};
  var brackets = {};
  (matches || []).forEach(function (m) {
    if (m && !m.isThirdPlace) brackets[m.bracket || 'main'] = true;
  });
  if (Object.keys(brackets).length !== 1) return substituted;
  (matches || []).forEach(function (m) {
    if (!m || m.round == null || m.isThirdPlace) return;
    ['p1', 'p2'].forEach(function (side) {
      var uids = _slotUids(m, side);
      if (!Array.isArray(uids) || uids.length !== 2 || !m[side] || m[side] === 'TBD') return;
      var key = _classifEntryKey(m[side], uids);
      if (!entries[key]) entries[key] = { key: key, uids: uids, first: m.round, last: m.round, firstMatch: m, firstSide: side, lastMatches: [] };
      var e = entries[key];
      if (m.round < e.first) { e.first = m.round; e.firstMatch = m; e.firstSide = side; }
      if (m.round > e.last) { e.last = m.round; e.lastMatches = []; }
      if (m.round === e.last) e.lastMatches.push({ match: m, side: side });
    });
  });
  Object.keys(entries).forEach(function (key) {
    entries[key].uids.forEach(function (uid) { (byUid[uid] = byUid[uid] || []).push(entries[key]); });
  });
  Object.keys(entries).forEach(function (key) {
    var newer = entries[key], m = newer.firstMatch, side = newer.firstSide;
    if (!m[side + 'FromRepechage']) return;
    var candidates = {};
    newer.uids.forEach(function (uid) {
      (byUid[uid] || []).forEach(function (older) {
        if (older.key === key || older.last >= newer.first) return;
        if (older.uids.filter(function (id) { return newer.uids.indexOf(id) !== -1; }).length !== 1) return;
        if (!older.lastMatches.some(function (item) {
          var won = window._matchWinnerSide(item.match);
          return won && won !== (item.side === 'p1' ? 1 : 2);
        })) return;
        candidates[older.key] = true;
      });
    });
    var oldKeys = Object.keys(candidates);
    if (oldKeys.length === 1) substituted[oldKeys[0]] = true;
  });
  return substituted;
}
if (typeof window !== 'undefined') window._classifDuplasSubstituidas = _classifDuplasSubstituidas;

function _updateProgressiveClassification(t) {
  if (!t.matches || t.matches.length === 0) return;
  // A classificação final de uma fase de grupos também precisa preservar a
  // identidade canônica de quem não avançou. Ela é complementada no bloco de
  // grupos ao fim desta função; não a descarte apenas porque o torneio ainda
  // não materializou a chave eliminatória.
  if (!_isEliminationBracket(t) && !(Array.isArray(t.groups) && t.groups.length > 0)) return;

  // v1.0.90-beta: Dupla Eliminatória usa lógica DEDICADA (lower bracket + GF).
  // A função abaixo (single-elim) trata upper-final winner=1º que é ERRADO em
  // DE — winner do upper-final vai pra GF, ainda pode ser 2º.
  if (_isDoubleEliminationBracket(t)) {
    _updateDuplaElimClassification(t);
    return;
  }

  // Always recompute from scratch — incremental updates cause position
  // collisions because already-classified losers are skipped, making every
  // new loser in a round land at posStart+0 instead of a unique offset.
  _classifReset(t);

  var allMatches = t.matches;
  var _substituidas = _classifDuplasSubstituidas(allMatches);
  var roundNums = {};
  allMatches.forEach(function(m) {
    if (m.round !== undefined && m.bracket !== 'lower' && m.bracket !== 'grand') {
      roundNums[m.round] = true;
    }
  });
  var rounds = Object.keys(roundNums).map(Number).sort(function(a,b) { return a - b; });
  var totalRounds = rounds.length;
  if (totalRounds < 1) return;

  // v2.8.22: round MÁXIMO em que cada equipe aparece. Com REPESCAGEM, um perdedor do
  // round R pode reaparecer em rounds > R (foi repescado) — ainda vivo ou eliminado
  // depois. A classificação só pode tratar um perdedor do round R como ELIMINADO ali
  // se R for a última aparição dele (maxRound==R). Sem isso, um repescado AINDA VIVO
  // (perdeu o round 0 mas está nas semis) ganhava posição no bloco do round 0 →
  // estourava o total (25º numa linha de 24) e dava posição a quem não foi eliminado.
  function _nomeDeGente(nm) {
    if (!nm) return false;
    var s = String(nm).trim();
    if (!s || s === 'TBD' || s === 'BYE') return false;
    if (/^\s*bye/i.test(s) || /a definir/i.test(s)) return false;
    return true;
  }

  var maxRoundByEntry = {};
  allMatches.forEach(function(m) {
    if (!m || m.bracket === 'lower' || m.bracket === 'grand') return;
    if (m.round === undefined || m.round === null) return;
    ['p1', 'p2'].forEach(function(side) {
      var nm = m[side];
      if (!nm || nm === 'TBD' || nm === 'BYE') return;
      var key = _classifEntryKey(nm, _slotUids(m, side));
      if (maxRoundByEntry[key] === undefined || m.round > maxRoundByEntry[key]) maxRoundByEntry[key] = m.round;
    });
  });
  function _advancedPast(entryKey, roundNum) {
    return maxRoundByEntry[entryKey] !== undefined && maxRoundByEntry[entryKey] > roundNum;
  }

  /* ⛔ QUEM CAI NÃO GANHA AS PRIMEIRAS POSIÇÕES — GANHA AS ÚLTIMAS.
   *
   * Relato do dono (12/set/2026, Confra BT Alta da Clínica, Ouro, 36 duplas na rodada):
   * _"não tem como com 36 duplas na r2 ter do 9º ao 5º definido com algumas derrotas.
   * primeiro que seria 36º"_.
   *
   * MEDIDO no documento real (tour_1780009816637, fase 2 remontada do banco): a linha Ouro
   * tem 36 duplas e 18 jogos na 1ª rodada, dos quais 5 tinham vencedor. A função devolvia
   * exatamente 5 posições — 5º, 6º, 7º, 8º e 9º — para os cinco eliminados. A Prata, com
   * 34 duplas, devolvia a mesma coisa.
   *
   * CAUSA: o contador de posições (`_runPos`) começava em 3 (ou 5, havendo disputa de 3º) e
   * andava da FINAL para trás. Como final, semis e quartas ainda não têm vencedor, nada era
   * atribuído lá e o contador NÃO ANDAVA — então a primeira rodada com resultado pegava as
   * posições logo abaixo do pódio. A conta só fechava com o torneio TERMINADO, quando todas
   * as rodadas contribuem.
   *
   * REGRA NOVA, do dono: posição de eliminado se conta DO FIM, e só vale quando a rodada
   * FECHOU — porque a repescagem acontece no fim da rodada, e antes disso não se sabe quem
   * de fato caiu. Enquanto uma rodada estiver aberta, ninguém dela (nem de nenhuma rodada
   * acima) recebe colocação: ainda pode melhorar. */
  var _totalDaLinha = (function () {
    var set = {};
    allMatches.forEach(function (m) {
      if (!m || m.bracket === 'lower' || m.bracket === 'grand') return;
      ['p1', 'p2'].forEach(function (side) {
        var nm = m[side];
        if (!_nomeDeGente(nm)) return;
        var key = _classifEntryKey(nm, _slotUids(m, side));
        if (!_substituidas[key]) set[key] = 1;
      });
    });
    return Object.keys(set).length;
  })();

  /* A rodada FECHOU? Todo jogo dela tem vencedor. BYE e folga não contam como pendência;
   * lado ainda "a definir" conta — a rodada nem começou por inteiro. */
  function _rodadaFechada(roundNum) {
    var ms = allMatches.filter(function (m) {
      return m && m.round === roundNum && m.bracket !== 'lower' && m.bracket !== 'grand' && !m.isThirdPlace;
    });
    if (!ms.length) return false;
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i];
      if (m.isBye || m.isSitOut) continue;
      if (!_nomeDeGente(m.p1) || !_nomeDeGente(m.p2)) {
        // um lado é BYE ⇒ jogo resolvido sozinho; um lado é TBD ⇒ rodada incompleta
        if (/^\s*bye/i.test(String(m.p1 || '')) || /^\s*bye/i.test(String(m.p2 || ''))) continue;
        return false;
      }
      if (!m.winner || m.winner === 'draw') return false;
    }
    return true;
  }

  /* ⛔ FECHAR A RODADA NÃO BASTA — A REPESCAGEM TEM DE ESTAR SORTEADA.
   *
   * Correção do dono (12/set/2026): _"na rodada 3 temos repescagens da r2 e isso impede de
   * sabermos quem ficou em 36º antes de todos os jogos da rodada 2 terminarem e rodarmos o
   * critério de desempate"_ · _"temos que esperar o fim de cada rodada para saber quem não
   * pode mais melhorar seu resultado e aí definir as posições ali com base nos critérios"_.
   *
   * MEDIDO na Confra (linha Ouro, tour_1780009816637): a rodada seguinte tem SETE jogos com
   * `isRepechageSlot`, `p1FromRepechage` e `p2FromRepechage`, com os dois lados em "TBD" —
   * ou seja, CATORZE dos dezoito perdedores daquela rodada voltam. Fechar a rodada e carimbar
   * os dezoito como eliminados poria em 19º–36º gente que continua no torneio.
   *
   * ⭐ MAS NÃO SE ESPERA O SORTEIO — correção do dono: _"ao final da r2, quem não for
   * repescado não tem como melhorar seu resultado, ANTES MESMO do sorteio da repescagem: os
   * repescados serão definidos por performance"_. Fechado o último placar da rodada, os
   * critérios de desempate ordenam TODOS os perdedores; os melhores ocupam as vagas e os que
   * sobram são os que de fato perderam a chance — e aí _"o pior perdedor da r2 é o 36º na
   * Ouro ou o 34º na Prata, e daí vai subindo"_.
   *
   * Esta função conta as vagas que AINDA ESTÃO ABERTAS, e é isso que se desconta. Quando o
   * sorteio já aconteceu, os repescados aparecem na rodada seguinte e `_advancedPast` já os
   * tirou da lista — a conta dá o mesmo número dos dois lados. */
  function _vagasDeRepescagemAbertas(roundNum) {
    var seguintes = allMatches.filter(function (m) {
      return m && m.round === roundNum + 1 && m.bracket !== 'lower' && m.bracket !== 'grand' &&
             (m.isRepechageSlot || m.p1FromRepechage || m.p2FromRepechage);
    });
    var abertas = 0;
    seguintes.forEach(function (m) {
      if ((m.p1FromRepechage || m.isRepechageSlot) && !_nomeDeGente(m.p1)) abertas++;
      if ((m.p2FromRepechage || m.isRepechageSlot) && !_nomeDeGente(m.p2)) abertas++;
    });
    return abertas;
  }

  // Helper: get loser's score and winner's score from a match
  function _getLoserStats(m) {
    var loserSide = window._matchWinnerSide(m) === 1 ? 'p2' : 'p1';
    var loser = m[loserSide];
    var loserScore = window._matchWinnerSide(m) === 1 ? (parseInt(m.scoreP2) || 0) : (parseInt(m.scoreP1) || 0);
    var winnerScore = window._matchWinnerSide(m) === 1 ? (parseInt(m.scoreP1) || 0) : (parseInt(m.scoreP2) || 0);
    // For GSM: use sets won as primary, then games diff
    var setsWon = 0, setsDiff = 0, gamesDiff = 0;
    if (m.sets && Array.isArray(m.sets)) {
      var lIdx = window._matchWinnerSide(m) === 1 ? 1 : 0; // loser index (0=p1, 1=p2)
      m.sets.forEach(function(s) {
        var lg = lIdx === 0 ? (s.gamesP1 || 0) : (s.gamesP2 || 0);
        var wg = lIdx === 0 ? (s.gamesP2 || 0) : (s.gamesP1 || 0);
        if (lg > wg) setsWon++;
        gamesDiff += (lg - wg);
      });
      setsDiff = (window._matchWinnerSide(m) === 1 ? (m.setsWonP2 || 0) - (m.setsWonP1 || 0) : (m.setsWonP1 || 0) - (m.setsWonP2 || 0));
    }
    return {
      loser: loser, loserSide: loserSide,
      loserKey: _classifEntryKey(loser, _slotUids(m, loserSide)),
      loserScore: loserScore,
      winnerScore: winnerScore,
      scoreDiff: loserScore - winnerScore, // higher (closer to 0) = better fight
      setsWon: setsWon,
      setsDiff: setsDiff,
      gamesDiff: gamesDiff
    };
  }

  // Helper: accumulated scores for a player across all their matches
  function _getPlayerHistory(entryKey) {
    var totalScored = 0, totalConceded = 0, matchesWon = 0;
    allMatches.forEach(function(m) {
      if (!m.winner || m.isBye || m.isSitOut) return;
      var isP1 = _classifEntryKey(m.p1, _slotUids(m, 'p1')) === entryKey;
      var isP2 = _classifEntryKey(m.p2, _slotUids(m, 'p2')) === entryKey;
      if (!isP1 && !isP2) return;
      var scored = parseInt(isP1 ? m.scoreP1 : m.scoreP2) || 0;
      var conceded = parseInt(isP1 ? m.scoreP2 : m.scoreP1) || 0;
      totalScored += scored;
      totalConceded += conceded;
      var winnerSide = window._matchWinnerSide(m);
      if ((winnerSide === 1 && isP1) || (winnerSide === 2 && isP2)) matchesWon++;
    });
    return { scored: totalScored, conceded: totalConceded, diff: totalScored - totalConceded, wins: matchesWon };
  }

  // Collect losers per round-group (same position block).
  // Process rounds from FINAL → R1 so definitive positions (1, 2, and 3/4 from
  // the 3rd place match) are recorded first. Players who made it further are
  // then skipped when we reach their earlier-round entry — this is critical
  // because stale/edited match data can list the same player as a loser in
  // multiple rounds. Without reverse order + skip, the earlier-round positionGroup
  // overwrites the canonical final position (e.g. final loser landing at pos 9
  // instead of pos 2 when they also appear in a stale R1 match).
  var positionGroups = []; // [{posStart, losers: [{name, stats, history}]}]
  var _blocosDeBaixo = []; // [{round, losers}] — posicionados DO FIM, depois do laço
  var placed = {}; // canonical entry key -> true: already assigned a definitive position

  // Record 3rd place match winner/loser up-front so semi/earlier rounds skip them.
  if (_thirdM && _thirdM.winner) {
    var _tpWinnerSide = window._matchWinnerSide(_thirdM) === 1 ? 'p1' : 'p2';
    var _tpLoserSide = _tpWinnerSide === 'p1' ? 'p2' : 'p1';
    placed[_classifEntryKey(_thirdM[_tpWinnerSide], _slotUids(_thirdM, _tpWinnerSide))] = true;
    var _tp_loser = _thirdM[_tpLoserSide];
    if (_tp_loser && _tp_loser !== 'TBD') placed[_classifEntryKey(_tp_loser, _slotUids(_thirdM, _tpLoserSide))] = true;
  }

  // v1.3.79: POSIÇÃO por CONTADOR CORRIDO (posições reais, sem buraco), NÃO 2^roundFromEnd+1.
  // A fórmula pow2 (perdedor da rodada X → posição 2^X+1) só bate quando a chave é potência de 2
  // cheia. Na fórmula MÍNIMA (⌈E/2⌉, ex. 9 equipes) o perdedor da 1ª rodada caía em 2³+1=9 pulando
  // 7 e 8 → "9 equipes com pior lugar 11º". Agora: 1,2 = final; 3,4 = 3º lugar (se houver); daí cada
  // grupo de rodada (do fim pro começo) pega as próximas posições livres, sem gap. Ver [[project_podium_classif_canonical]].
  // v1.3.79: 3º lugar pode vir do t.thirdPlaceMatch separado (legado) OU do match isThirdPlace
  // canônico dentro de t.matches (fórmula mínima). Trata os dois igual. Ver [[project_third_place_always]].
  // ⚠️ 1.8.30 — QUEM DECIDE O 3º/4º É O JOGO QUE FOI JOGADO, não a forma em que ele está
  // guardado. A precedência aqui era `t.thirdPlaceMatch ||` cru, e quando o doc tem AS DUAS
  // formas o legado ganhava mesmo estando VAZIO.
  // MEDIDO no "Duplas Mistas Sorteadas" (tour_1783511910924): `matches[7]` tem
  // `isThirdPlace:true` e foi DECIDIDO (W.O. da Leila, vencedor Catia/Francisco), e existe um
  // `t.thirdPlaceMatch` criado ~55min depois com `winner:null`. Rodando esta função contra o
  // doc real: com o fantasma a classificação sai **6 de 8** (sem 3º e sem 4º, e por isso a
  // tela dizia "parcial"); com o jogo real ela fecha **8 de 8**.
  // A regra escolhe por CONTEÚDO (tem vencedor?) e só depois por forma — e nunca inventa: se
  // nenhum dos dois foi decidido, segue valendo o que existir, como antes.
  var _thirdCanon = allMatches.find(function(m){ return m && m.isThirdPlace; });
  var _thirdLegado = t.thirdPlaceMatch;
  var _thirdM = (_thirdLegado && _thirdLegado.winner) ? _thirdLegado
              : ((_thirdCanon && _thirdCanon.winner) ? _thirdCanon : (_thirdLegado || _thirdCanon));
  var _runPos = _thirdM ? 5 : 3;
  var reverseOrder = rounds.slice().reverse(); // [final, semi, qf, ..., r1]
  reverseOrder.forEach(function(roundNum) {
    var originalIdx = rounds.indexOf(roundNum);
    var roundFromEnd = totalRounds - 1 - originalIdx;
    var matchesInRound = allMatches.filter(function(m) {
      // isThirdPlace tem round=final mas é jogo de COLOCAÇÃO, não degrau da escada — nunca conta
      // como perdedor de rodada (senão vira 1º/2º junto com a final). 3º/4º saem dele no fim.
      return m.round === roundNum && m.bracket !== 'lower' && m.bracket !== 'grand' && !m.isThirdPlace;
    });

    if (roundFromEnd === 0) {
      // Final: definitive 1st and 2nd
      matchesInRound.forEach(function(m) {
        if (!m.winner || m.winner === 'draw' || m.isBye) return;
        var winnerSide = window._matchWinnerSide(m) === 1 ? 'p1' : 'p2';
        var loserSide = winnerSide === 'p1' ? 'p2' : 'p1';
        var loser = m[loserSide];
        if (!loser || loser === 'TBD' || loser === 'BYE') return;
        _classifPutMatch(t, m, winnerSide, 1);
        _classifPutMatch(t, m, loserSide, 2);
        placed[_classifEntryKey(m[winnerSide], _slotUids(m, winnerSide))] = true;
        placed[_classifEntryKey(loser, _slotUids(m, loserSide))] = true;
      });
    } else if (roundFromEnd === 1) {
      // Semi: se EXISTE jogo de 3º lugar, as posições 3 e 4 saem SÓ dele (abaixo),
      // mesmo que ainda não tenha sido disputado — enquanto não houver vencedor, os
      // dois perdedores de semi NÃO recebem 3º/4º (não dá pra saber quem é quem).
      // v2.8.89: antes a condição tinha `|| !t.thirdPlaceMatch.winner`, então quando o
      // jogo de 3º existia mas estava SEM resultado os perdedores de semi eram ranqueados
      // 3º/4º por desempate — exatamente o que o organizador apontou que está errado.
      // Só ranqueia por desempate quando NÃO há jogo de 3º lugar (formatos legados).
      if (!_thirdM) {
        // v1.5.21: DEDUP por nome DENTRO do round — o mesmo tratamento que o bloco das
        // rodadas iniciais já fazia (v3.1.29) e que faltava aqui.
        //
        // BUG MEDIDO: classificação com BURACO — 5 inscritos saíam nas posições 1,2,3,5,6
        // (a 4ª vazia e um "6º lugar" num torneio de 5). Idem 6→1..7 e 9→1..10.
        //
        // Causa: na ÁRVORE MÍNIMA a repescagem pode cair na PRÓPRIA semi (E ímpar naquela
        // rodada), e ela consome o perdedor do primeiro jogo normal da MESMA rodada. Quem
        // perde o jogo normal e perde de novo a repescagem aparece como perdedor DUAS vezes
        // no mesmo round. `placed` só é gravado depois do forEach, então não pegava o duplo
        // — o nome entrava 2× em `semiLosers`, o contador `_runPos` avançava 2 posições e a
        // segunda atribuição sobrescrevia a primeira: uma posição consumida por ninguém.
        //
        // Mantém a ÚLTIMA aparição (a derrota que de fato eliminou), igual ao outro bloco.
        var _semiByEntry = {};
        matchesInRound.forEach(function(m) {
          if (!m.winner || m.winner === 'draw' || m.isBye) return;
          var stats = _getLoserStats(m);
          if (!stats.loser || stats.loser === 'TBD' || stats.loser === 'BYE') return;
          if (placed[stats.loserKey]) return;
          if (_advancedPast(stats.loserKey, roundNum)) return; // repescado: ainda em jogo OU já classificado por uma derrota posterior
          var history = _getPlayerHistory(stats.loserKey);
          _semiByEntry[stats.loserKey] = { name: stats.loser, key: stats.loserKey, match: m, side: stats.loserSide, stats: stats, history: history };
        });
        var semiLosers = Object.keys(_semiByEntry).map(function(k) { return _semiByEntry[k]; })
          .filter(function (e) { return !_substituidas[e.key]; });
        if (semiLosers.length > 0) {
          positionGroups.push({ posStart: _runPos, losers: semiLosers });
          semiLosers.forEach(function(e) { placed[e.key] = true; });
          _runPos += semiLosers.length;
        }
      }
    } else {
      // Collect all losers in this round for tiebreaking.
      // ⚠️ O `var posStart = _runPos` que morava aqui SAIU: era ele que dava 5º/6º/7º a quem
      // caiu na 1ª rodada de uma linha de 36. Estes blocos agora se ancoram no FIM da linha,
      // logo depois deste laço.
      // v3.1.29: DEDUP por nome dentro do round. Na resolução PLAY-IN/REPESCAGEM, o
      // round 0 tem o jogo normal (isPhaseRepR1) E o jogo de repescagem (isPhaseRepGame).
      // Um derrotado da R1 que é repescado pra disputar a repescagem e PERDE de novo
      // aparece como loser em DOIS jogos do mesmo round → era contado 2x e estourava o
      // total (28 numa linha de 27). O `placed` só é setado DEPOIS do round, então não
      // pega o duplo dentro do mesmo round. Mantém a ÚLTIMA aparição (a derrota que de
      // fato o eliminou). Bug reportado pelo dono.
      var _losersByEntry = {};
      matchesInRound.forEach(function(m) {
        if (!m.winner || m.winner === 'draw' || m.isBye) return;
        var stats = _getLoserStats(m);
        if (!stats.loser || stats.loser === 'TBD' || stats.loser === 'BYE') return;
        if (placed[stats.loserKey]) return;
        if (_advancedPast(stats.loserKey, roundNum)) return; // repescado: avançou além deste round → não é eliminado aqui
        _losersByEntry[stats.loserKey] = { name: stats.loser, key: stats.loserKey, match: m, side: stats.loserSide, stats: stats, history: _getPlayerHistory(stats.loserKey) };
      });
      var losers = Object.keys(_losersByEntry).map(function(k) { return _losersByEntry[k]; });

      losers = losers.filter(function (e) { return !_substituidas[e.key]; });
      if (losers.length > 0) {
        // ⛔ NÃO recebe posição aqui. A colocação destes blocos se conta DO FIM da linha e só
        // depois que a rodada fechou — resolvido no passo abaixo, com as rodadas em ordem
        // cronológica. `placed` continua sendo marcado agora, que é o que impede a mesma
        // pessoa de ser contada duas vezes.
        _blocosDeBaixo.push({ round: roundNum, losers: losers });
        losers.forEach(function(e) { placed[e.key] = true; });
      }
    }
  });

  // ── ENTRE OS QUE CAÍRAM NA MESMA FASE, VALEM OS CRITÉRIOS DO ORGANIZADOR ─────
  // Regra do dono (14/ago/2026): "o desempate pelos critérios se aplica ao definir quem fica
  // na frente quando tem os mesmos pontos; entre os que caíram na mesma fase com performance
  // igual etc."
  //
  // Isto era a QUARTA cadeia de desempate do app (as outras três eram a tabela de Pontos
  // Corridos, a do Rei/Rainha e a da Fase de Grupos) — e a única que ainda ordenava por
  // regra fixa no código, terminando em ORDEM ALFABÉTICA. Alfabético não é critério: é o
  // acaso do nome decidindo colocação de torneio.
  //
  // A linha de cada eliminado é montada a partir do que já se sabe dele (o jogo que o
  // eliminou + o histórico no torneio) no formato que o comparador único entende, e a ordem
  // sai dos MESMOS critérios configurados. `sorteio`, quando é o último da lista, cai na
  // ORDEM DA CHAVE — quem aparece no jogo mais cedo fica na frente.
  var _cmpElim = (typeof window !== 'undefined' && typeof window._standingsCompareConfig === 'function')
    ? window._standingsCompareConfig : null;
  var _tbElim = Array.isArray(t.tiebreakers) ? t.tiebreakers : null;
  var _ordElim = (typeof window !== 'undefined' && typeof window._standingsOrdemChave === 'function')
    ? window._standingsOrdemChave(allMatches, function (m, lado) {
        var u = (typeof window._slotUids === 'function') ? (window._slotUids(m, lado) || []) : [];
        if (u.length) return u;
        var rot = (lado === 'p1') ? m.p1 : m.p2;
        return rot ? [rot] : [];
      })
    : null;
  var _birthElim = (typeof window._tbBirthByName === 'function') ? window._tbBirthByName(t) : {};
  function _linhaDoEliminado(e) {
    // `e.key` veio do slot que eliminou a entrada. Nunca reconstrua a pessoa
    // pelo nome: dois homônimos podem cair em jogos diferentes. Equipes têm
    // vários UIDs e seguem com `uid:null`, pois não existe um UID único delas.
    var uid = null;
    var _oneUid = /^uid:([^+]+)$/.exec(String(e.key || ''));
    if (_oneUid) uid = _oneUid[1];
    return {
      name: e.name, uid: uid,
      // "performance" do eliminado, no vocabulário do comparador
      pointsDiff: e.stats.scoreDiff,
      pointsFor: e.history.scored, pointsAgainst: e.history.conceded,
      wins: e.history.wins,
      setsWon: e.stats.setsWon, setsLost: 0,
      gamesWon: (e.stats.gamesDiff > 0 ? e.stats.gamesDiff : 0), gamesLost: (e.stats.gamesDiff < 0 ? -e.stats.gamesDiff : 0),
      tiebreaksWon: 0, tiebreaksLost: 0, played: 0, winRate: 0
    };
  }
  /* MELHOR → PIOR entre os que caíram na mesma rodada, pelos critérios do organizador NA
   * ORDEM configurada. Ordem do dono (12/set/2026): _"para definir quem é o melhor perdedor
   * e quem é o pior tem que aplicar os critérios de desempate na ordem"_. É a MESMA cadeia
   * que ordena as tabelas do torneio — não há segunda régua. */
  function _ordenaEliminados(losers) {
    if (_cmpElim && _tbElim) {
      var _opts = { tiebreakers: _tbElim, ordem: _ordElim, birth: _birthElim };
      losers.forEach(function (e) { e._linha = _linhaDoEliminado(e); });
      losers.sort(function (a, b) { return _cmpElim(a._linha, b._linha, _opts); });
      return losers;
    }
    // Sem configuração de desempate: a cadeia histórica (performance no jogo que eliminou,
    // depois no torneio). Mantida como está — é o que os torneios sem config já produziam.
    losers.sort(function (a, b) {
      if (a.stats.scoreDiff !== b.stats.scoreDiff) return b.stats.scoreDiff - a.stats.scoreDiff;
      if (a.stats.setsWon !== b.stats.setsWon) return b.stats.setsWon - a.stats.setsWon;
      if (a.stats.gamesDiff !== b.stats.gamesDiff) return b.stats.gamesDiff - a.stats.gamesDiff;
      if (a.history.scored !== b.history.scored) return b.history.scored - a.history.scored;
      if (a.history.diff !== b.history.diff) return b.history.diff - a.history.diff;
      if (a.history.wins !== b.history.wins) return b.history.wins - a.history.wins;
      return a.name.localeCompare(b.name);
    });
    return losers;
  }

  /* ── AS POSIÇÕES DE BAIXO, ANCORADAS NO TOTAL DA LINHA ──────────────────────
   * Da rodada MAIS ANTIGA para a mais nova. Para cada rodada FECHADA:
   *   ① ordena TODOS os perdedores dela pelos critérios, na ordem;
   *   ② tira da conta os MELHORES, tantos quantas forem as vagas de repescagem ainda
   *      abertas — esses ainda podem melhorar, e não recebem posição;
   *   ③ os que sobram ocupam as ÚLTIMAS posições livres da linha: o pior de todos fica com
   *      o último lugar (36º na Ouro, 34º na Prata) e vai subindo.
   * ⛔ PARA na primeira rodada que ainda não fechou — dali pra cima ninguém tem posição. */
  _blocosDeBaixo.sort(function (a, b) { return a.round - b.round; });
  var _piso = _totalDaLinha;
  for (var _bi = 0; _bi < _blocosDeBaixo.length; _bi++) {
    var _bloco = _blocosDeBaixo[_bi];
    if (!_rodadaFechada(_bloco.round)) break;
    var _ordenados = _ordenaEliminados(_bloco.losers);
    var _vagas = _vagasDeRepescagemAbertas(_bloco.round);
    var _caidos = (_vagas > 0) ? _ordenados.slice(_vagas) : _ordenados;
    if (!_caidos.length) continue;
    positionGroups.push({ posStart: _piso - _caidos.length + 1, losers: _caidos, _jaOrdenado: true });
    _piso -= _caidos.length;
  }

  positionGroups.forEach(function(group) {
    if (!group._jaOrdenado) _ordenaEliminados(group.losers);

    group.losers.forEach(function(entry, idx) {
      _classifPutMatch(t, entry.match, entry.side, group.posStart + idx);
    });
  });

  // Handle 3rd place match result (applied LAST so it wins over any
  // contradictory entry a pathological dataset could produce).
  if (_thirdM && _thirdM.winner) {
    var tpWinnerSide = window._matchWinnerSide(_thirdM) === 1 ? 'p1' : 'p2';
    var tpLoserSide = tpWinnerSide === 'p1' ? 'p2' : 'p1';
    _classifPutMatch(t, _thirdM, tpWinnerSide, 3);
    var tp_loser = _thirdM[tpLoserSide];
    // v1.3.79: só há 4º lugar se o perdedor for OUTRA equipe. Em N pequeno (ex. N=3) o jogo de 3º
    // pode ser degenerado (mesma equipe repescada nos dois lados) → 4º não existe, não abrir buraco.
    if (tp_loser && tp_loser !== 'TBD' && tp_loser !== _thirdM.winner) _classifPutMatch(t, _thirdM, tpLoserSide, 4);
  }

  // v1.0.89-beta: incluir times cortados na fase Suíça na classificação final.
  // User: 'os 4 times que cairam antes das eliminatórias (nas rodadas suiças)
  // deveriam aparecer ocupando 20o ao 17o lugar'.
  // Quando p2Resolution='swiss', a transição Swiss→elim guarda em
  // t.swissEliminated os times que NÃO avançaram. Eles têm rank pelo
  // t.swissStandings (Buchholz/SB/etc). Aqui anexamos eles ao FINAL da
  // classificação na ordem do swissStandings (melhor cortado primeiro).
  // Mesma ideia se aplicaria a Reabrir/Play-in/Enquete/Lista no futuro,
  // mas Suíço é o caso onde os cortados jogaram (têm dado de classificação
  // real) — pra outros, o cut é arbitrário (alfabético, sorte) então
  // não faz sentido posição numérica.
  if (Array.isArray(t.swissEliminated) && t.swissEliminated.length > 0 &&
      Array.isArray(t.swissStandings) && t.swissStandings.length > 0) {
    // Encontra a maior posição já atribuída
    var _maxPos = _classifMaxPos(t);
    // Times cortados em swissStandings: são os ÚLTIMOS N do array (já
    // ordenado best→worst). swissStandings.length - swissEliminated.length
    // = quantos avançaram.
    var _advancedCount = t.swissStandings.length - t.swissEliminated.length;
    var _eliminatedRanked = t.swissStandings.slice(_advancedCount);
    // Atribui posições _maxPos+1, +2, ... (melhor cortado primeiro)
    _eliminatedRanked.forEach(function(s, idx) {
      if (!s || !s.name) return;
      // Não sobrescrever se já tem posição (não deveria, mas defensive)
      if (!_classifHas(t, s.name, s.uids || s.teamUids || s.teamUid || s.uid)) _classifPutStanding(t, s, _maxPos + 1 + idx);
    });
  }

  // v1.1.0-beta: incluir não-classificados da Fase de Grupos na classificação
  // final, USANDO os critérios de desempate configurados pelo organizador
  // (t.tiebreakers). User: 'mais uma vez a classificação não inclui os que
  // participaram da primeira fase do torneio... aqui ficam os critérios de
  // desempate e podem ser ordenados de forma diferente pelo organizador.'
  //
  // Lógica:
  //   1. Pra cada grupo, computa standings completas (points/wins/saldo +
  //      sets/games/tiebreaks GSM + Buchholz + Sonneborn-Berger)
  //   2. Skip top N (classificados pra elim — já têm posição da v1.0.97)
  //   3. Junta todos os não-classificados num pool
  //   4. Sort pool com tiebreakers do organizador (confronto_direto,
  //      saldo_pontos, vitorias, buchholz, sonneborn_berger, sorteio, etc)
  //   5. Atribui posições maxPos+1, +2, ... no fim da classificação
  //
  // Pra 20 times com 4 grupos × 5, top 2 = 8 elim. Posições 9-20: 12
  // não-classificados ordenados pelos tiebreakers do organizador (cruzando
  // entre grupos).
  if (Array.isArray(t.groups) && t.groups.length > 0) {
    // ─── Helper: compute standings for a group (same shape as _computeStandings) ───
    var _computeGroupStandings = function(g) {
      var participants = g.players || g.participants || [];
      var groupMatches = (g.matches || []).slice();
      (g.rounds || []).forEach(function(r) {
        if (Array.isArray(r.matches)) groupMatches = groupMatches.concat(r.matches);
      });
      var smap = {};
      var entryForMatch = function(m, side) {
        var name = m && m[side];
        var uids = _slotUids(m, side);
        return { name: name, uids: uids, key: _classifEntryKey(name, uids) };
      };
      var ensure = function(entry) {
        if (!entry || !entry.name || !entry.key) return null;
        if (!smap[entry.key]) smap[entry.key] = {
          key: entry.key, name: entry.name, uids: entry.uids || [],
          // O comparador usa `uid || name`; para dupla o identificador completo é
          // necessário, pois um parceiro em comum não identifica a equipe.
          uid: entry.key, points: 0, wins: 0, losses: 0, draws: 0, pointsDiff: 0, played: 0,
          setsWon: 0, setsLost: 0, gamesWon: 0, gamesLost: 0, tiebreaksWon: 0,
          buchholz: 0, sonnebornBerger: 0
        };
        return smap[entry.key];
      };
      participants.forEach(function(participant, index) {
        var nm = typeof participant === 'string' ? participant : (participant.displayName || participant.name || '');
        var ids = (participant && typeof participant === 'object' && typeof window._participantUids === 'function')
          ? (window._participantUids(participant) || []) : [];
        // O headless/legado pode não carregar _participantUids; o UID explícito do
        // participante ainda é dado de identidade, não uma dedução pelo nome.
        if (!ids.length && participant && typeof participant === 'object') ids = participant.uids || participant.teamUids || participant.uid || [];
        if (!Array.isArray(ids)) ids = ids ? [ids] : [];
        if (!ids.length && (g.playersUids || g.playerUids || [])[index]) ids = [((g.playersUids || g.playerUids)[index])];
        if (nm) ensure({ name: nm, uids: ids, key: _classifEntryKey(nm, ids) });
      });
      groupMatches.forEach(function(m) {
        if (!m.winner || m.isBye || m.isSitOut) return;
        var e1 = entryForMatch(m, 'p1'), e2 = entryForMatch(m, 'p2');
        var row1 = ensure(e1), row2 = ensure(e2);
        if (!row1 || !row2) return;
        var s1 = parseInt(m.scoreP1) || 0;
        var s2 = parseInt(m.scoreP2) || 0;
        row1.played++; row2.played++;
        row1.pointsDiff += (s1 - s2);
        row2.pointsDiff += (s2 - s1);
        if (m.draw || m.winner === 'draw') {
          row1.draws++; row1.points += 1;
          row2.draws++; row2.points += 1;
        } else {
          var winnerRow = window._matchWinnerSide(m) === 1 ? row1 : row2;
          var loserRow = window._matchWinnerSide(m) === 1 ? row2 : row1;
          winnerRow.wins++; winnerRow.points += 3;
          loserRow.losses++;
        }
        // GSM stats (sets/games/tiebreaks)
        if (Array.isArray(m.sets) && m.sets.length > 0) {
          var sw1=0, sw2=0, gw1=0, gw2=0, tb1=0, tb2=0;
          m.sets.forEach(function(s) {
            if (s.superTiebreak) return; // pontos do STB são contabilizados em tbPoints
            var g1 = parseInt(s.gamesP1) || 0;
            var g2 = parseInt(s.gamesP2) || 0;
            gw1 += g1; gw2 += g2;
            if (g1 > g2) sw1++; else if (g2 > g1) sw2++;
            if (s.tiebreak) {
              var tp1 = parseInt(s.tiebreak.pointsP1) || 0;
              var tp2 = parseInt(s.tiebreak.pointsP2) || 0;
              if (tp1 > tp2) tb1++; else if (tp2 > tp1) tb2++;
            }
          });
          row1.setsWon += sw1; row1.setsLost += sw2;
          row1.gamesWon += gw1; row1.gamesLost += gw2;
          row1.tiebreaksWon += tb1;
          row2.setsWon += sw2; row2.setsLost += sw1;
          row2.gamesWon += gw2; row2.gamesLost += gw1;
          row2.tiebreaksWon += tb2;
        }
      });
      // Buchholz: sum of opponents' points
      Object.keys(smap).forEach(function(key) {
        var s = smap[key];
        groupMatches.forEach(function(m) {
          if (!m.winner || m.isBye || m.isSitOut) return;
          var e1 = entryForMatch(m, 'p1'), e2 = entryForMatch(m, 'p2');
          if (e1.key === s.key && smap[e2.key]) s.buchholz += smap[e2.key].points;
          if (e2.key === s.key && smap[e1.key]) s.buchholz += smap[e1.key].points;
        });
      });
      // Sonneborn-Berger: opponents.points × (won=1, draw=0.5, loss=0)
      Object.keys(smap).forEach(function(key) {
        var s = smap[key];
        groupMatches.forEach(function(m) {
          if (!m.winner || m.isBye || m.isSitOut) return;
          var isDraw = m.draw || m.winner === 'draw';
          var e1 = entryForMatch(m, 'p1'), e2 = entryForMatch(m, 'p2');
          var oppKey = e1.key === s.key ? e2.key : (e2.key === s.key ? e1.key : null);
          if (!oppKey || !smap[oppKey]) return;
          if (isDraw) s.sonnebornBerger += smap[oppKey].points * 0.5;
          else if ((window._matchWinnerSide(m) === 1 && e1.key === s.key) || (window._matchWinnerSide(m) === 2 && e2.key === s.key)) s.sonnebornBerger += smap[oppKey].points;
        });
      });
      return smap;
    };

    // ─── Build h2h map from ALL group matches (cross-group h2h) ───
    var _h2hAllGroups = {};
    t.groups.forEach(function(g) {
      var allM = (g.matches || []).slice();
      (g.rounds || []).forEach(function(r) {
        if (Array.isArray(r.matches)) allM = allM.concat(r.matches);
      });
      allM.forEach(function(m) {
        if (!m.winner || m.isBye || m.isSitOut) return;
        // ⭐ SEMPRE UID (ordem do dono, 22/ago/2026). O comparador canônico chaveia o
        // confronto direto por `uid || name`; se o mapa vier por NOME e a linha do jogador
        // tiver uid, as chaves não casam e o critério vira NEUTRO em silêncio. Nome também
        // envelhece (a pessoa se renomeia) e repete (homônimos viram um só).
        // [[project_uid_identity_canon_locked]]
        var _k1 = _classifEntryKey(m.p1, _slotUids(m, 'p1'));
        var _k2 = _classifEntryKey(m.p2, _slotUids(m, 'p2'));
        var isDraw = m.draw || m.winner === 'draw';
        if (isDraw) {
          _h2hAllGroups[_k1 + '|||' + _k2 + '|||d'] = (_h2hAllGroups[_k1 + '|||' + _k2 + '|||d'] || 0) + 1;
          _h2hAllGroups[_k2 + '|||' + _k1 + '|||d'] = (_h2hAllGroups[_k2 + '|||' + _k1 + '|||d'] || 0) + 1;
        } else {
          var _lado = window._matchWinnerSide(m);
          var _kv = _lado === 1 ? _k1 : _k2, _kp = _lado === 1 ? _k2 : _k1;
          _h2hAllGroups[_kv + '|||' + _kp] = (_h2hAllGroups[_kv + '|||' + _kp] || 0) + 1;
        }
      });
    });

    // ─── User's configured tiebreakers (or default) ───
    // Mesma ordem default que _computeStandings (line 420): alinhada com a
    // UI em create-tournament.js.
    var _defaultTb = ['confronto_direto', 'saldo_pontos', 'vitorias', 'buchholz', 'sonneborn_berger', 'antiguidade', 'sorteio'];
    if (t.scoring && t.scoring.type === 'sets') {
      _defaultTb = ['confronto_direto', 'saldo_sets', 'saldo_games', 'saldo_pontos_tiebreak', 'sets_vencidos', 'games_vencidos', 'tiebreaks_vencidos', 'vitorias', 'buchholz', 'sonneborn_berger', 'antiguidade', 'sorteio'];
    }
    if (t.advancedScoring && t.advancedScoring.enabled) {
      _defaultTb = ['pontos_avancados'].concat(_defaultTb);
    }
    var _userTb = Array.isArray(t.tiebreakers) ? t.tiebreakers : _defaultTb;
    var _birthByName = (typeof window._tbBirthByName === 'function') ? window._tbBirthByName(t) : {};

    // ─── Sort comparator: same logic as _computeStandings sort ───
    // ── DESEMPATE: O MESMO COMPARADOR DO RESTO DO APP ────────────────────────────
    // ⚠️ Esta era a QUINTA cópia da lista de critérios no projeto (a do ranking de
    // derrotados, logo acima, era a quarta). Cada cópia envelhece sozinha: na quarta,
    // `buchholz` e `sonneborn_berger` eram `case` VAZIOS e `pontos_avancados` nem existia —
    // de 8 critérios configurados, 4 não faziam nada.
    //
    // Ordem do dono (22/ago/2026): _"os critérios de desempate e ordem escolhida pelo
    // organizador"_ têm de ser canônicos e _"aplicados sempre dessa forma"_ — senão a tela
    // de critérios é perfumaria. E: _"sempre uid"_ — a identidade das duas pontas (linha e
    // mapa de confronto direto) é o uid quando existe.
    // [[feedback_unify_dual_entry_points]] · [[project_uid_identity_canon_locked]]
    var _cmpTb = (typeof window !== 'undefined' && typeof window._standingsCompareConfig === 'function')
      ? window._standingsCompareConfig : null;
    if (!_cmpTb && typeof require === 'function') {
      try { _cmpTb = require('./standings-core.js').standingsCompareConfig; } catch (e) { _cmpTb = null; }
    }
    var _advTb = !!(t.advancedScoring && t.advancedScoring.enabled);
    var _applyTb = function (a, b) {
      if (!_cmpTb) return 0;                       // sem o canônico, ordem preservada — nunca 2ª régua
      return _cmpTb(a, b, {
        tiebreakers: _userTb,
        primaryField: t.rankingPrimary === 'criteria' ? 'criteria' : (_advTb ? 'advancedPoints' : 'points'),
        h2h: _h2hAllGroups, birth: _birthByName
      });
    };

    // ─── Identify non-classified pool ───
    var _classifiedPerGroup = parseInt(t.gruposClassified) || 2;
    var _nonClassifiedPool = [];
    t.groups.forEach(function(g) {
      var smap = _computeGroupStandings(g);
      var sorted = Object.values(smap).sort(_applyTb);
      // Skip top N (classificados — já têm posição da elim)
      sorted.slice(_classifiedPerGroup).forEach(function(s) {
        if (!s || !s.name) return;
        if (_classifHas(t, s.name, s.uids)) return; // já placed
        _nonClassifiedPool.push(s);
      });
    });

    if (_nonClassifiedPool.length > 0) {
      // Sort cross-group com tiebreakers do organizador
      _nonClassifiedPool.sort(_applyTb);
      var _maxPosG = _classifMaxPos(t);
      _nonClassifiedPool.forEach(function(s, idx) {
        if (!_classifHas(t, s.name, s.uids)) _classifPutStanding(t, s, _maxPosG + 1 + idx);
      });
    }
  }
}

// ─── Auto-finish elimination tournament ──────────────────────────────────────
// v2.6.97 — encerramento do CONSTRUTOR DE FASES. O torneio multi-fase encerra
// quando a ÚLTIMA fase termina (todas as partidas dela decididas, incluindo a
// grande final). Em fases anteriores NÃO encerra — o avanço é manual (botão).
// Campeão = vencedor da grande final da última fase; em chave única, o vencedor
// da final; em linhas independentes (sem grande final), fica sem nome único.
function _maybeFinishMultiPhase(t) {
  if (!t || t.status === 'finished') return false;
  if (!(window._isMultiPhase && window._isMultiPhase(t))) return false;
  var cur = t.currentPhaseIndex || 0;
  var last = t.phases.length - 1;
  // Num evento concentrado, a chave final pode ter sido materializada enquanto o
  // índice operacional ainda aponta para a classificatória. Só aceitar esse
  // caminho quando TODOS os jogos reais de TODAS as etapas estão decididos.
  var completedWithStaleIndex = cur < last && window._tournamentResultsComplete &&
    window._tournamentResultsComplete(t);
  // v4.5.12: mesma regra da inscrição tardia POR FASE — janela aberta (R1 da fase atual) não
  // auto-encerra; fecha no 1º resultado de R2 (ver window._lateEnrollWindowOpen).
  if (!completedWithStaleIndex && window._lateEnrollWindowOpen && window._lateEnrollWindowOpen(t)) return false;
  if (completedWithStaleIndex) cur = last;
  if (cur < 1 || cur < last) return false; // ainda em fase classificatória ou há fases por vir
  var pm = (t.matches || []).filter(function (m) { return (m.phaseIndex || 0) === cur; });
  // v3.1.16 (inc 8): última fase = Liga incremental (Pontos Corridos rodada a rodada) →
  // jogos moram em t.phaseRounds[cur].rounds. Só encerra quando TODAS as rodadas da
  // temporada (phases[cur].rounds) foram geradas (não encerra cedo a cada rodada).
  var _liSlot = t.phaseRounds && t.phaseRounds[cur];
  var _liLeague = !!(_liSlot && Array.isArray(_liSlot.rounds));
  if (_liLeague) {
    if (!_liSlot.rounds.length) return false;
    var _liNeed = parseInt((t.phases[cur] || {}).rounds, 10) || 0;
    if (_liNeed && _liSlot.rounds.length < _liNeed) return false; // temporada ainda em curso
    _liSlot.rounds.forEach(function (r) { (r && r.matches || []).forEach(function (m) { pm.push(m); }); });
  }
  if (!pm.length) return false;
  var pending = pm.filter(function (m) { return !m.isBye && !m.isSitOut && m.p1 && m.p1 !== 'TBD' && m.p2 && m.p2 !== 'TBD' && !m.winner; });
  if (pending.length) return false;
  var tbd = pm.filter(function (m) { return !m.isBye && !m.isSitOut && (!m.p1 || m.p1 === 'TBD' || !m.p2 || m.p2 === 'TBD'); });
  if (tbd.length) return false;

  // Campeão: grande final > líder da Liga incremental > final de chave única > (linhas
  // independentes: sem nome).
  var champion = null;
  var gf = pm.filter(function (m) { return m.bracket === 'grandfinal'; })[0];
  if (gf && gf.winner) champion = gf.winner;
  if (!champion && _liLeague && typeof _computeStandings === 'function') {
    try {
      var _lf = { participants: (_liSlot.pool || []).slice(), rounds: _liSlot.rounds, matches: [], scoring: t.scoring, tiebreakers: t.tiebreakers };
      var _lst = _computeStandings(_lf, null);
      if (_lst && _lst[0]) champion = _lst[0].displayName || _lst[0].name || null;
    } catch (e) {}
  }
  if (!champion) {
    var tierMs = pm.filter(function (m) { return (m.round || 1) < 99 && !m.isBye; });
    var brackets = {};
    tierMs.forEach(function (m) { (brackets[m.bracket] = brackets[m.bracket] || []).push(m); });
    var bk = Object.keys(brackets);
    if (bk.length === 1) {
      var ms = brackets[bk[0]];
      var lr = Math.max.apply(null, ms.map(function (m) { return m.round || 1; }));
      var fin = ms.filter(function (m) { return (m.round || 1) === lr; });
      if (fin.length === 1 && fin[0].winner) champion = fin[0].winner;
    }
  }

  var previousPhaseIndex = t.currentPhaseIndex || 0;
  if (completedWithStaleIndex) t.currentPhaseIndex = last;
  if (!_publishTitlesIfReady(t)) {
    if (completedWithStaleIndex) t.currentPhaseIndex = previousPhaseIndex;
    return false;
  }
  if (t.rulesContractVersion >= 2) {
    champion = Array.isArray(t.titleAwards) && t.titleAwards.length === 1 && t.titleAwards[0].scope === 'overall'
      ? t.titleAwards[0].winnerName : null;
  }
  t.status = 'finished';
  // O fechamento pode ser reconciliado depois. O relógio para no último placar,
  // nunca no instante da próxima abertura do app ou da rotina de reparo.
  var _finishStamps = (t.matches || []).concat((t.rounds || []).reduce(function (all, round) {
    return all.concat(round && round.matches || []);
  }, []), window._playedTournamentTieMatches ? window._playedTournamentTieMatches(t) : [])
    .filter(function (match) { return match && (match.winner || match.winnerKey) && match.resultAt; })
    .map(function (match) { return typeof match.resultAt === 'number' ? match.resultAt : new Date(match.resultAt).getTime(); })
    .filter(function (ms) { return Number.isFinite(ms) && ms > 0; });
  var _finishedMs = _finishStamps.length ? Math.max.apply(null, _finishStamps) : Date.now();
  if (!t.finishedAt) t.finishedAt = new Date(_finishedMs).toISOString();
  var _startMs = window._isContinuousClassificationTournament && window._isContinuousClassificationTournament(t) &&
    typeof window._tournamentPlayableFromTs === 'function' ? window._tournamentPlayableFromTs(t) : null;
  if (!_startMs) _startMs = (typeof t.tournamentStarted === 'number' && t.tournamentStarted > 0) ? t.tournamentStarted : null;
  if (_startMs && (t.durationMs == null)) t.durationMs = Math.max(0, _finishedMs - _startMs);
  if (typeof showNotification === 'function') {
    showNotification(_t('bui.tournamentFinished'), champion ? _t('bui.tournamentFinishedChamp', { name: champion }) : _t('bui.tournamentFinishedMsg'), 'success');
  }
  if (!t.finishNotifiedAt && typeof window._notifyTournamentParticipants === 'function') {
    t.finishNotifiedAt = new Date().toISOString();
    var _finMsg = _t('notif.tournamentFinished').replace('{name}', t.name || 'Torneio');
    if (champion) _finMsg += ' ' + champion + ' ' + _t('notif.isChampion');
    window._notifyTournamentParticipants(t, { type: 'tournament_finished', message: _finMsg, level: 'important' });
  }
  setTimeout(function () {
    try { if (typeof window._trophyOnTournamentFinished === 'function') window._trophyOnTournamentFinished(t, champion); } catch (_te) {}
  }, 500);
  return true;
}
window._maybeFinishMultiPhase = _maybeFinishMultiPhase;

// v4.5.12 CANÔNICO (pedido do dono): a janela da INSCRIÇÃO TARDIA ('standby'/'expand') está
// ABERTA enquanto a fase atual ainda está na R1 (ninguém jogou 2 jogos com resultado) e FECHA
// no lançamento do resultado de QUALQUER jogo da R2 (o 1º time a ter 2 jogos COM resultado na
// fase). Regra ÚNICA, pra qualquer formato configurado assim, avaliada POR FASE
// (currentPhaseIndex). Multi-fase: cada fase reabre na sua própria R1. Enquanto aberta:
// aceita novos inscritos + forma novos confrontos e o torneio NÃO auto-encerra. `status
// === 'closed'` (organizador fechou na mão) ou formato sem inscrição tardia → janela fechada.
// A SEGUNDA RODADA da fase já começou a ser jogada? "R2" = 2ª rodada, NÃO o número literal
// `round===2` — com play-in/repescagem o `round` começa em 0, então a 2ª rodada ("Quartas")
// pode ser round=1. Calculamos a 2ª rodada DISTINTA da LINHA PRINCIPAL (chave superior; exclui
// a chave inferior/grande final da Dupla). "Começou a jogar" = winner OU placar OU sets OU
// m.startedAt (proxy do 1º ponto no placar ao vivo, _openLiveScoring). Só a fase corrente.
// NÃO checa lateEnrollment/status — é a pergunta pura "R2 já começou?" (usada por
// _lateEnrollWindowOpen E pelo botão Encerrar/Reabrir, que some quando a R2 começa).
window._lateEnrollR2Started = function (t) {
  if (!t) return false;
  var cur = t.currentPhaseIndex || 0;
  var main = (Array.isArray(t.matches) ? t.matches : []).filter(function (m) {
    return m && !m.isBye && (m.phaseIndex || 0) === cur && m.bracket !== 'lower' && m.bracket !== 'grand' && m.round != null;
  });
  if (!main.length) return false;
  var uniqRounds = main.map(function (m) { return m.round; }).sort(function (a, b) { return a - b; })
    .filter(function (v, i, a) { return a.indexOf(v) === i; });
  if (uniqRounds.length < 2) return false; // só existe a 1ª rodada ainda → R2 não começou
  var secondRound = uniqRounds[1];
  // "R2 começou" = tem PLACAR LANÇADO num jogo da 2ª rodada (regra do dono). NÃO conta
  // startedAt (só abrir o placar ao vivo, sem lançar) nem um score parcial de um lado só —
  // senão a janela fecha ANTES de existir resultado e o +Participante fica inativo cedo demais.
  // Placar lançado = decidido (winner, inclui 'draw') OU placar registrado nos DOIS lados.
  return main.some(function (m) {
    if (m.round < secondRound) return false;
    return m.winner != null || (m.scoreP1 != null && m.scoreP2 != null);
  });
};

// A janela da INSCRIÇÃO TARDIA ('standby'/'expand') está ABERTA enquanto a fase está na R1 e
// FECHA no 1º resultado/ponto da R2 (2ª rodada). `status==='closed'` (fechado na mão) ou
// formato sem inscrição tardia → janela fechada. Regra ÚNICA, por fase (currentPhaseIndex).
window._lateEnrollWindowOpen = function (t) {
  if (!t) return false;
  var _le = window._effectiveLateEnrollment ? window._effectiveLateEnrollment(t) : t.lateEnrollment;
  if (_le !== 'standby' && _le !== 'expand') return false;
  if (t.status === 'closed' || t.status === 'finished') return false; // fechado na mão / encerrado
  return !window._lateEnrollR2Started(t); // aberta enquanto a 2ª rodada não começou
};

function _maybeFinishElimination(t) {
  if (t.status === 'finished') return;
  // v2.6.97: construtor de fases tem encerramento próprio (última fase concluída).
  if (window._isMultiPhase && window._isMultiPhase(t)) { _maybeFinishMultiPhase(t); return; }
  // v4.5.12: inscrição TARDIA ('standby'/'expand') — REGRA CANÔNICA (pedido do dono): a
  // janela de aceitar novos inscritos/confrontos fica aberta DURANTE a R1 da fase e FECHA no
  // lançamento do resultado de QUALQUER jogo da R2 (qualquer time que já jogou 2 jogos com
  // resultado na fase atual). Enquanto a janela está ABERTA, o torneio NÃO auto-encerra
  // (dá pra entrar mais gente e formar novos confrontos na R1). Depois que fecha, segue o
  // fluxo normal e encerra quando a chave completa. Vale pra QUALQUER formato configurado
  // assim, POR FASE (multi-fase: cada fase tem sua R1/R2). Ver window._lateEnrollWindowOpen.
  if (window._lateEnrollWindowOpen && window._lateEnrollWindowOpen(t)) return;
  if (t.currentStage === 'groups') return;
  // v2.0.4: BUG — o formato salvo é 'Eliminatórias Simples' (plural), mas aqui
  // checava 'Eliminatória Simples' (singular) → a função saía cedo e o torneio
  // NUNCA auto-encerrava (ficava "em andamento" mesmo com campeão definido).
  // Agora aceita ambos (plural atual + singular legado).
  if (!_isEliminationBracket(t)) return;

  const allMatches = t.matches || [];
  if (allMatches.length === 0) return;

  // Check if all non-BYE matches have a winner
  const pendingMatches = allMatches.filter(function(m) {
    return !m.isBye && m.p1 && m.p1 !== 'TBD' && m.p2 && m.p2 !== 'TBD' && !m.winner;
  });
  if (pendingMatches.length > 0) return;

  // Check if there are still TBD matches (bracket not fully populated)
  const tbdMatches = allMatches.filter(function(m) {
    return !m.isBye && (!m.p1 || m.p1 === 'TBD' || !m.p2 || m.p2 === 'TBD');
  });
  if (tbdMatches.length > 0) return;

  // v2.1.6: A FINAL encerra o evento. A disputa de 3º lugar NÃO trava mais o
  // encerramento — quando todas as partidas da chave principal (incluindo a
  // final) têm vencedor, o torneio é declarado encerrado (campeão + vice). A
  // partida de 3º lugar continua podendo ser lançada depois: o resultado dela
  // atualiza a classificação (3º/4º) via _updateProgressiveClassification, e
  // _maybeFinishElimination sai cedo (status já 'finished') sem reabrir nada.
  // Antes (≤v2.1.5) o check `t.thirdPlaceMatch && !winner → return` impedia o
  // torneio de encerrar pela final — e, com inscrição tardia ligada, as
  // inscrições ficavam abertas indefinidamente após a final.

  // Check group stage completion (Fase de Grupos)
  if (Array.isArray(t.groups) && t.groups.length > 0) {
    var groupsPending = t.groups.some(function(g) {
      return (g.rounds || []).some(function(r) {
        return (r.matches || []).some(function(m) {
          return !m.winner && !m.isBye;
        });
      });
    });
    if (groupsPending) return;
  }

  // All matches done — mark as finished
  if (!_publishTitlesIfReady(t)) return;
  t.status = 'finished';
  // v2.0.4: o "relógio para" no campeão — registra fim + duração do torneio.
  if (!t.finishedAt) t.finishedAt = new Date().toISOString();
  var _startMs = (typeof t.tournamentStarted === 'number' && t.tournamentStarted > 0) ? t.tournamentStarted : null;
  if (_startMs && (t.durationMs == null)) t.durationMs = Math.max(0, Date.now() - _startMs);
  var _finChampion = null;
  if (typeof showNotification === 'function') {
    var roundNums = allMatches.map(function(m) { return m.round || 0; });
    var lastRound = Math.max.apply(null, roundNums);
    var finalMatches = allMatches.filter(function(m) { return m.round === lastRound && !m.isBye; });
    if (finalMatches.length > 0 && finalMatches[0].winner) {
      _finChampion = finalMatches[0].winner;
    }
    if (t.rulesContractVersion >= 2) {
      _finChampion = Array.isArray(t.titleAwards) && t.titleAwards.length === 1 && t.titleAwards[0].scope === 'overall'
        ? t.titleAwards[0].winnerName : null;
    }
    showNotification(_t('bui.tournamentFinished'), _finChampion ? _t('bui.tournamentFinishedChamp', { name: _finChampion }) : _t('bui.tournamentFinishedMsg'), 'success');
  }
  // Notify all participants about tournament finish (idempotent guard)
  // v1.8.45-beta: flag persiste no Firestore (finishNotifiedAt) para sobreviver
  // a page reloads e snapshots que sobrescrevem o objeto em memória.
  if (!t.finishNotifiedAt && typeof window._notifyTournamentParticipants === 'function') {
    t.finishNotifiedAt = new Date().toISOString();
    var _finMsg = _t('notif.tournamentFinished').replace('{name}', t.name || 'Torneio');
    if (_finChampion) _finMsg += ' ' + _finChampion + ' ' + _t('notif.isChampion');
    window._notifyTournamentParticipants(t, {
      type: 'tournament_finished',
      message: _finMsg,
      level: 'important'
    });
  }
  // Trophy hook — tournament finished (checks win/podium for current user)
  setTimeout(function() {
    try {
      if (typeof window._trophyOnTournamentFinished === 'function') {
        window._trophyOnTournamentFinished(t, _finChampion);
      }
    } catch(_te) {}
  }, 500);
}
// ─── Reparação de rodadas futuras (motor canônico, sem DOM) ─────────────────
function _ensureFutureRounds(t, dryRun, opts) {
  opts = opts || {};
  // O reconciliador roda para qualquer torneio. Rodadas de uma classificatória
  // não são uma chave: reparar sua contagem aqui inventaria final e 3º lugar.
  if (!_isEliminationBracket(t)) return false;
  if (!t.matches || !t.matches.length) return false;
  // Repechage tournaments already have all rounds built — skip
  if (t.hasRepechage) return false;
  const isDupla = _isDoubleEliminationBracket(t);

  // Filtrar apenas matches do bracket principal (upper ou sem bracket)
  const mainMatches = isDupla
    ? t.matches.filter(m => m.bracket === 'upper' && !m.isThirdPlace)
    : t.matches.filter(m => !m.isThirdPlace && (!m.bracket || (m.bracket !== 'lower' && m.bracket !== 'grand')));

  const roundsMap = {};
  mainMatches.forEach(m => {
    if (!roundsMap[m.round]) roundsMap[m.round] = [];
    roundsMap[m.round].push(m);
  });

  // Skip repechage rounds (negative) — only process main bracket rounds
  const rounds = Object.keys(roundsMap).map(Number).filter(r => r >= 1).sort((a, b) => a - b);
  if (rounds.length === 0) return false;

  const r1Count = (roundsMap[rounds[0]] || []).length;
  if (r1Count <= 1) return false; // Final ou apenas 1 jogo — nada a gerar

  const expectedTotalRounds = Math.ceil(Math.log2(r1Count * 2));

  // Se já tem todas as rodadas, não precisa reparar
  if (rounds.length >= expectedTotalRounds) return false;

  // A mesma checagem serve para decidir se vale abrir uma transação. Assim, a
  // renderização não cria escrita alguma quando a chave já está íntegra.
  if (dryRun) return true;

  // Gerar rodadas faltantes
  const timestamp = Number.isFinite(opts.now) ? opts.now : Date.now();
  let currentRoundsMap = { ...roundsMap };

  // Precisa saber o último round number existente
  for (let ri = 0; ri < rounds.length; ri++) {
    currentRoundsMap[rounds[ri]] = roundsMap[rounds[ri]];
  }

  // Gerar a partir da última rodada existente
  const allRoundNums = [];
  for (let r = 1; r <= expectedTotalRounds; r++) allRoundNums.push(r);

  for (let i = 0; i < allRoundNums.length; i++) {
    const r = allRoundNums[i];
    if (i === 0) continue; // R1 já existe
    const prevR = allRoundNums[i - 1];
    const prevRound = currentRoundsMap[prevR] || [];
    const expectedNext = Math.ceil(prevRound.length / 2);

    if (!currentRoundsMap[r]) currentRoundsMap[r] = [];

    while (currentRoundsMap[r].length < expectedNext) {
      const idx = currentRoundsMap[r].length;
      const nm = {
        id: `match-r${r}-${idx}-${timestamp + r}`,
        round: r,
        ...(t.rulesContractVersion >= 2 ? { phaseIndex: Number(t.currentPhaseIndex || 0) } : {}),
        bracket: isDupla ? 'upper' : undefined,
        p1: 'TBD', p2: 'TBD', winner: null
      };
      currentRoundsMap[r].push(nm);
      window._appendCanonicalColumn(t, { phase: 'elim', bracket: isDupla ? 'upper' : undefined, round: r, matches: [nm] });
    }

    // Linkar matches da rodada anterior → próxima
    prevRound.forEach((m, idx) => {
      if (!m.nextMatchId) {
        const nextIdx = Math.floor(idx / 2);
        if (currentRoundsMap[r][nextIdx]) {
          m.nextMatchId = currentRoundsMap[r][nextIdx].id;
        }
      }
    });
  }

  // Propagar vencedores já existentes para rodadas futuras
  for (let i = 0; i < allRoundNums.length; i++) {
    const r = allRoundNums[i];
    (currentRoundsMap[r] || []).forEach(m => {
      if (m.winner && m.nextMatchId) {
        const next = t.matches.find(nm => nm.id === m.nextMatchId);
        if (next) {
          if (!next.p1 || next.p1 === 'TBD') next.p1 = m.winner;
          else if (!next.p2 || next.p2 === 'TBD') next.p2 = m.winner;
        }
      }
    });
  }

  // Nesta fase eliminatória, a disputa de 3º/4º recebe os dois derrotados das
  // semifinais. Sem quatro competidores reais não há 3º e 4º colocados.
  const semiRound = allRoundNums.length >= 2 ? allRoundNums[allRoundNums.length - 2] : null;
  const semis = semiRound ? (currentRoundsMap[semiRound] || []).filter(m => m && !m.isBye && !m.isThirdPlace) : [];
  if (!isDupla && semis.length === 2 && !t.thirdPlaceMatch) {
    const finalRound = allRoundNums[allRoundNums.length - 1];
    window._appendCanonicalColumn(t, {
      phase: 'thirdplace',
      matches: [{
        id: `match-3rd-${timestamp + 97}`,
        round: finalRound || 1,
        ...(t.rulesContractVersion >= 2 ? { phaseIndex: Number(t.currentPhaseIndex || 0) } : {}),
        label: opts.thirdPlaceLabel || ((typeof window._t === 'function') ? window._t('bracket.thirdPlaceLabel') : 'Disputa de 3º lugar'),
        p1: 'TBD', p2: 'TBD', winner: null
      }]
    });
  }

  // Sempre recalcular participantes do 3º lugar baseado nas semifinais
  if (!isDupla && semis.length === 2 && t.thirdPlaceMatch && !t.thirdPlaceMatch.winner) {
    if (semiRound && currentRoundsMap[semiRound]) {
      const losers = semis
        .filter(m => m.winner && m.winner !== 'draw' && !m.isBye)
        .map(m => window._matchWinnerSide(m) === 1 ? m.p2 : m.p1)
        .filter(name => name && name !== 'TBD' && name !== 'BYE');
      /* ⛔ o jogo de 3º também recebe IDENTIDADE: sem ela o card desenharia quem estava antes. */
      ['p1', 'p2'].forEach(function (sl, k) {
        var nome = losers.length >= (k + 1) ? losers[k] : null;
        if (!nome) { t.thirdPlaceMatch[sl] = 'TBD'; return; }
        var id = _identidadeDoTime(t, nome);
        if (id) _poeTimeNoSlot(t.thirdPlaceMatch, sl, id);
        /* ⛔⛔ SEM IDENTIDADE, FICA "A DEFINIR" — não se escreve o rótulo sozinho.
         * Eu tinha posto aqui um recuo que gravava só o nome "porque é tudo que há", e o portão
         * reprovou na hora: é exatamente o estado que pôs os uids de uma dupla eliminada num jogo
         * de outra. Slot com nome e sem uid mente para quem desenha, que lê a identidade. */
        else t.thirdPlaceMatch[sl] = 'TBD';
      });
    }
  }

  return true;
}


// A Function usa o mesmo motor ao reconciliar chaves legadas; o render nunca o persiste.
window._ensureFutureRounds = _ensureFutureRounds;

// A Function aplica resultado no documento fresco e precisa executar o mesmo
// encerramento. Expor o motor é seguro: ele é idempotente e só muda para finished
// quando toda a chave canônica já está resolvida.
window._maybeFinishElimination = _maybeFinishElimination;

// ─── 3rd place ────────────────────────────────────────────────────────────────
// Garante que o thirdPlaceMatch existe com TBD e preenche progressivamente
// com os perdedores das semifinais conforme os resultados são lançados
function _maybeGenerate3rdPlace(t) {
  var currentPhase = t && Array.isArray(t.phases) && t.phases[Number(t.currentPhaseIndex || 0)];
  if (currentPhase && currentPhase.thirdPlacePolicy === 'optional_super8' && currentPhase.thirdPlace === false) {
    if (t.thirdPlaceMatch && !t.thirdPlaceMatch.winner && !t.thirdPlaceMatch.resultAt) delete t.thirdPlaceMatch;
    return;
  }
  // Classificatória não tem disputa de 3º lugar. `_advanceWinner` chama este
  // helper após cada resultado, inclusive em fases classificatórias; sem esta
  // guarda ele recriava um campo separado mesmo com os jogos canônicos corretos.
  // Preserve um placar legado para investigação, mas limpe o placeholder vazio.
  if (!_isEliminationBracket(t)) {
    var oldThird = t && t.thirdPlaceMatch;
    if (oldThird && !(oldThird.winner || oldThird.result ||
        (oldThird.score1 != null && oldThird.score2 != null) ||
        (oldThird.scoreP1 != null && oldThird.scoreP2 != null) ||
        (Array.isArray(oldThird.sets) && oldThird.sets.length))) {
      delete t.thirdPlaceMatch;
    }
    return;
  }
  // 3rd place match is always generated for elimination formats — EXCEPT
  // Dupla Eliminatória.
  // v1.0.92-beta: DE não tem match dedicado de 3º lugar — 3º vem do Lower
  // Final loser. Antes este função criava t.thirdPlaceMatch{TBD,TBD} pra DE,
  // causando 2 bugs: (1) total reportado virava 15 em vez de 14 pq ele era
  // contado em _collectAllMatches, (2) _maybeFinishElimination travava em
  // 'if (t.thirdPlaceMatch && !t.thirdPlaceMatch.winner) return' — torneio
  // nunca finalizava. User: 'de novo diz que são 15 partidas mas só
  // renderiza 14 delas. tudo preenchido e não termina'.
  if (_isDoubleEliminationBracket(t)) {
    // Cleanup: deleta thirdPlaceMatch fantasma criado por bug anterior em
    // torneios velhos. Senão t.thirdPlaceMatch ainda aparece em
    // _collectAllMatches inflando o total.
    if (t.thirdPlaceMatch) delete t.thirdPlaceMatch;
    return;
  }

  const allMatches = t.matches || [];

  // v1.3.74: se JÁ existe o 3º lugar CANÔNICO (match isThirdPlace em t.matches — forma do
  // sorteio inicial/genTierBracket e da integração tardia unificada), NÃO cria um
  // t.thirdPlaceMatch separado (seria 2ª representação → render duplicado/perdido). Uma só.
  if (allMatches.some(function (m) { return m && m.isThirdPlace; })) {
    if (t.thirdPlaceMatch) delete t.thirdPlaceMatch; // limpa resíduo da representação antiga
    return;
  }

  // Identificar a rodada da semifinal (penúltima rodada do bracket)
  const allRounds = {};
  allMatches.filter(m => m.bracket !== 'lower' && m.bracket !== 'grand').forEach(m => {
    if (!allRounds[m.round]) allRounds[m.round] = [];
    allRounds[m.round].push(m);
  });
  const roundNums = Object.keys(allRounds).map(Number).sort((a, b) => a - b);
  if (roundNums.length < 2) return;

  const finalRoundNum = roundNums[roundNums.length - 1];
  const semiRoundNum = roundNums[roundNums.length - 2];
  const semis = allRounds[semiRoundNum] || [];

  // Perdedores da semi, SEM REPETIR NOME.
  //
  // v1.5.21 — BUG MEDIDO (Elim Simples, N=5, 6, 9, 10, 11, 12…): o jogo de 3º lugar
  // nascia `P3 x P3` — a MESMA pessoa dos dois lados. Na ÁRVORE MÍNIMA a penúltima
  // rodada pode conter o jogo normal E a repescagem daquela rodada (quando E é ímpar),
  // e a repescagem consome justamente o perdedor do jogo normal. Quem perde os dois
  // aparece como "perdedor de semi" DUAS vezes, e `losers[0]`/`losers[1]` caíam no
  // mesmo nome. Além do auto-confronto, isso abria BURACO na classificação: o jogo de
  // 3º reserva as posições 3 e 4, mas a 4 nunca era preenchida (não há adversário) —
  // 5 inscritos saíam em 1,2,3,5,6, com um "6º lugar" que não existe.
  //
  // E QUEM FOI REPESCADO NÃO É PERDEDOR DE SEMI. Perder um jogo da penúltima rodada
  // deixou de significar "eliminado ali": a repescagem daquela mesma rodada devolve a
  // vida, e quem a vence segue para a final. Sem este filtro o campeão entrava no jogo
  // de 3º lugar — e como o 3º/4º é aplicado POR ÚLTIMO na classificação (para vencer
  // dados contraditórios), ele SOBRESCREVIA o 1º lugar: medido em N=5, o campeão P1
  // terminava em 4º. Critério: quem venceu qualquer jogo desta rodada em diante não foi
  // eliminado nela.
  const seguiuVivo = {};
  allMatches.forEach(m => {
    if (!m || m.bracket === 'lower' || m.bracket === 'grand' || m.isThirdPlace) return;
    if (m.round == null || m.round < semiRoundNum) return;
    if (m.winner && m.winner !== 'draw') seguiuVivo[m.winner] = true;
  });

  const losers = [];
  semis
    .filter(m => m.winner && m.winner !== 'draw' && !m.isBye)
    .map(m => window._matchWinnerSide(m) === 1 ? m.p2 : m.p1)
    .filter(name => name && name !== 'TBD' && name !== 'BYE' && !seguiuVivo[name])
    .forEach(name => { if (losers.indexOf(name) === -1) losers.push(name); });

  // SEMI JÁ DECIDIDA e sem DOIS perdedores distintos ⇒ não existe disputa de 3º/4º.
  // Só há um eliminado naquele degrau (a repescagem devolveu a vida ao outro), então
  // o 3º sai pelo contador corrido da classificação e o 4º vem do degrau seguinte —
  // sem jogo impossível na tela e sem posição reservada para ninguém.
  const semisDecididas = semis.length > 0 &&
    semis.every(m => m.winner || (m.isBye && !m.sobraAguardaDecisao) || m.isSitOut);
  if (semisDecididas && losers.length < 2) {
    if (t.thirdPlaceMatch && !t.thirdPlaceMatch.winner) delete t.thirdPlaceMatch;
    return;
  }

  // Inicializar thirdPlaceMatch se não existir
  if (!t.thirdPlaceMatch) {
    window._appendCanonicalColumn(t, {
      phase: 'thirdplace',
      matches: [{
        id: `match-3rd-${Date.now()}`,
        round: finalRoundNum,
        label: _t('bui.thirdPlaceMatch'),
        p1: 'TBD', p2: 'TBD', winner: null
      }]
    });
  }

  // Se já tem resultado confirmado no 3º lugar, não mexer
  if (t.thirdPlaceMatch.winner) return;

  /* ⛔ idem: identidade junto */
  ['p1', 'p2'].forEach(function (sl, k) {
    var nome = losers.length >= (k + 1) ? losers[k] : null;
    if (!nome) { t.thirdPlaceMatch[sl] = 'TBD'; return; }
    var id = _identidadeDoTime(t, nome);
    if (id) _poeTimeNoSlot(t.thirdPlaceMatch, sl, id);
    else t.thirdPlaceMatch[sl] = 'TBD';   // idem: sem identidade, ninguém é posto no slot
  });
}
// v1.3.62: expõe pro rebuild de chave integrada (tardios) recriar o 3º lugar, que é
// apagado ao reconstruir as rodadas. Fonte única — mesma lógica do fluxo normal.
window._maybeGenerate3rdPlace = _maybeGenerate3rdPlace;

// ─── Close round + generate next ─────────────────────────────────────────────
// v0.17.27: auto-approve pending results scattered no bracket. Pedido do
// usuário: "quando temos resultados pendentes de aprovação e um novo
// sorteio está para acontecer, vamos fazer o sistema automaticamente
// aprovar o resultado." Aplica m.pendingResult → m.winner/scores em todos
// os matches que tem proposta mas ninguém aprovou. Chamado:
//   - No início de _closeRound (antes do unfinished check)
//   - No _fireLigaAutoDraw (antes de _generateNextRound subsequente)
// Retorna número de matches auto-aprovados (>0 = registra em t.history).
window._autoApprovePendingResults = function(t) {
  if (!t) return 0;
  var allMatches = [];
  if (Array.isArray(t.matches)) allMatches = allMatches.concat(t.matches);
  if (Array.isArray(t.rounds)) {
    t.rounds.forEach(function(r) {
      if (!r) return;
      if (Array.isArray(r.matches)) allMatches = allMatches.concat(r.matches);
      if (Array.isArray(r.monarchGroups)) {
        r.monarchGroups.forEach(function(g) {
          if (g && Array.isArray(g.matches)) allMatches = allMatches.concat(g.matches);
        });
      }
    });
  }
  if (Array.isArray(t.groups)) {
    t.groups.forEach(function(g) {
      if (g && Array.isArray(g.matches)) allMatches = allMatches.concat(g.matches);
    });
  }
  if (t.thirdPlaceMatch) allMatches.push(t.thirdPlaceMatch);

  var count = 0;
  // Dedup by id pra não aplicar 2x quando o mesmo match aparece em refs múltiplas
  var seenIds = {};
  allMatches.forEach(function(m) {
    if (!m || m.winner || !m.pendingResult) return;
    if (m.id && seenIds[m.id]) return;
    if (m.id) seenIds[m.id] = true;
    var pr = m.pendingResult;
    var s1 = pr.scoreP1, s2 = pr.scoreP2;
    if (pr.useSets && Array.isArray(pr.sets)) {
      m.sets = pr.sets.slice();
      m.setsWonP1 = pr.setsWonP1 || 0;
      m.setsWonP2 = pr.setsWonP2 || 0;
      if (pr.isFixedSet) m.fixedSet = true;
    }
    m.scoreP1 = s1;
    m.scoreP2 = s2;
    m.totalGamesP1 = pr.totalGamesP1 != null ? pr.totalGamesP1 : s1;
    m.totalGamesP2 = pr.totalGamesP2 != null ? pr.totalGamesP2 : s2;
    // O placar PROPOSTO guarda o vencedor por nome (foi assim que ele foi lançado). Na
    // aprovação, converte pro lado e carimba a identidade — é o instante em que o resultado
    // vira definitivo, e é aqui que ele tem que parar de depender de string.
    if (pr.draw) { m.winner = pr.winner; m.draw = true; }
    else if (window._pendingWinnerSide(m, pr) === 1) window._stampWinner(m, 1);
    else if (window._pendingWinnerSide(m, pr) === 2) window._stampWinner(m, 2);
    else { m.winner = pr.winner; m.draw = !!pr.draw; }
    delete m.pendingResult;
    if (typeof window._propagateMatchUpdate === 'function') {
      window._propagateMatchUpdate(t, m);
    }
    count++;
  });

  if (count > 0 && window.AppStore && typeof window.AppStore.logAction === 'function') {
    window.AppStore.logAction(t.id, count + ' resultado(s) pendente(s) auto-aprovado(s) (sem aprovação manual antes do encerramento da rodada)');
  }
  return count;
};

// v0.17.27: anchorMatchId permite que o re-render preserve scroll ancorando
// no match que disparou o close (auto-close após save/approve). Sem ele,
// _rerenderBracket fazia fallback pra "primeiro card visível" → scroll
// jumpava após aprovações.
// ── BLINDAGEM DE CONCORRÊNCIA (project_concurrency_safe_saves) — SORTEIO INICIAL ──
// Mutação PURA que aplica o DELTA do sorteio inicial (já computado por diff em
// _commitInitialDraw) sobre o doc FRESCO, dentro de commitTournamentTx. O sorteio
// gera a chave UMA vez com shuffle aleatório → NÃO re-executamos no fresco (daria
// outra chave); aplicamos os campos que mudaram/foram deletados. Guarda de
// IDEMPOTÊNCIA: se um sorteio CONCORRENTE já virou este torneio (que estava sem
// chave) em bracket ativo, retorna `false` pra ABORTAR — não clobbera a chave dele
// (evita duplo-sorteio de dois organizadores). `newHistory` é ANEXADO (append
// preserva entradas concorrentes). Função ÚNICA usada por commitDrawTx (produção) E
// pelo teste de concorrência no emulador (mesmo código sob corrida real).
window._applyDrawDeltaToTournament = function (freshT, changed, deleted, opts) {
  opts = opts || {};
  var freshHasBracket = (Array.isArray(freshT.matches) && freshT.matches.length > 0) ||
                        (Array.isArray(freshT.rounds) && freshT.rounds.length > 0);
  if (!opts.preHadBracket && freshHasBracket && freshT.status === 'active') {
    return false; // sorteio concorrente já produziu a chave — não sobrescrever
  }
  var ch = changed || {};
  Object.keys(ch).forEach(function (kk) { freshT[kk] = ch[kk]; });
  (deleted || []).forEach(function (kk) { delete freshT[kk]; });
  if (Array.isArray(opts.newHistory) && opts.newHistory.length) {
    if (!Array.isArray(freshT.history)) freshT.history = [];
    freshT.history = freshT.history.concat(opts.newHistory);
  }
  return undefined; // segue o commit
};

// ── BLINDAGEM DE CONCORRÊNCIA (project_concurrency_safe_saves) — save #2 ──────
// Mutação PURA de fechar rodada NÃO-transição: fecha a rodada, recalcula standings
// e decide o próximo passo — gera a próxima rodada, encerra uma classificatória
// no fim) ou nada (Liga com sorteio agendado). Não materializa a fase seguinte:
// isso é responsabilidade do motor multifase.
// nem side-effects (notificações/render). Rodada DENTRO de commitTournamentTx sobre o
// estado FRESCO. Idempotente: só gera a próxima se ainda não existir (retry/concorrência).
// Retorna: 'classificationFinished' | 'phaseComplete' | 'ligaScheduled' | 'nextRound' | null.
/* O AVISO DO FECHO DE RODADA, derivado do DESFECHO — não do caminho.
 *
 * `_applyRoundCloseToTournament` devolve o desfecho ('nextRound',
 * 'classificationFinished', 'phaseComplete', 'ligaScheduled'). Quem fecha pelo SERVIDOR recebe o
 * mesmo desfecho na resposta da CF — então o aviso na tela pode sair do mesmo lugar, em
 * vez de existir só no caminho local.
 * ⛔ Isto existe porque rotear o fecho pra CF SEM ele perderia avisos que a pessoa espera
 * ("Classificatória concluída", "Nova rodada — N jogos"): a tela mudaria em
 * silêncio. Tudo é derivado do `t` JÁ FECHADO, então serve pros dois caminhos.
 */
window._avisoDoFechoDeRodada = function (t, branch) {
  if (!t || !branch) return;
  var _n = function (k, fb) { try { var v = window._t && window._t(k); return (v && v !== k) ? v : fb; } catch (e) { return fb; } };
  var _msg = function (k, fb, vars) {
    try { var v = window._t && window._t(k, vars); if (v && v !== k) return v; } catch (e) {}
    return fb;
  };
  var ultima = (t.rounds || [])[(t.rounds || []).length - 1] || {};
  var nJogos = (ultima.matches || []).filter(function (m) { return m && !m.isBye && !m.isSitOut; }).length;
  if (branch === 'phaseComplete') {
    showNotification(_n('bui.swissClassifDone', 'Classificatória concluída'),
      _n('bui.swissClassifDoneMsg', 'Todos jogaram — avance para a eliminatória quando quiser.'), 'success');
  } else if (branch === 'classificationFinished') {
    showNotification('Classificatória concluída',
      'Todas as rodadas configuradas foram jogadas.', 'success');
  } else if (branch === 'nextRound') {
    showNotification(_n('bui.newRound', 'Nova rodada'),
      _msg('bui.newRoundMsg', 'Rodada ' + (t.rounds || []).length + ' com ' + nJogos + ' jogo(s).',
           { n: (t.rounds || []).length, count: nJogos }), 'success');
  }
  // 'ligaScheduled': o aviso do agendamento sai do próprio fluxo da Liga (data/hora), que
  // depende de estado que não vem no desfecho — segue no caminho de lá.
};

window._applyRoundCloseToTournament = function (t, roundIdx) {
  var round = (t.rounds || [])[roundIdx];
  if (!round) return null;
  round.status = 'complete';
  if (!round.completedAt) round.completedAt = Date.now();
  _poeStandings(t);

  var isClassificationRounds = typeof window._faseCorrenteEhClassificatoriaPorRodadas === 'function'
    ? window._faseCorrenteEhClassificatoriaPorRodadas(t)
    : (t.format === 'Suíço Clássico' || t.classifyFormat === 'swiss' || t.currentStage === 'swiss');
  var currentPhase = Array.isArray(t.phases) ? t.phases[t.currentPhaseIndex || 0] : null;
  var maxRounds = (currentPhase && parseInt(currentPhase.rounds, 10)) || t.swissRounds || 99;
  // Classificatória por rodadas seguida de eliminatória: o
  // avanço pra eliminatória (fase 1) é do motor MULTIFASE (advanceMultiPhase → materializeNextPhase),
  // avanço é do motor multifase, não de um atalho por formato.
  var _curIdxRC = t.currentPhaseIndex || 0;
  var isMultiPhaseClassification = isClassificationRounds
    && Array.isArray(t.phases) && t.phases.length > _curIdxRC + 1;

  if (isClassificationRounds && t.rounds.length >= maxRounds) {
    if (isMultiPhaseClassification) return 'phaseComplete';            // classificatória completa → Avançar (multifase)
    // Ponte de execução para um torneio iniciado por versão antiga e ainda sem
    // phases[]. Todo sorteio novo chega acima, no contrato multifase.
    if (t.p2Resolution === 'swiss' && t.currentStage === 'swiss' && t.p2TargetCount) return 'transition';
    if (!_publishTitlesIfReady(t)) return 'phaseComplete';
    t.status = 'finished';
    return 'classificationFinished';
  }
  if (typeof window._isLigaAutoDraw === 'function' && window._isLigaAutoDraw(t) &&
      !(t.superEight === true && t.superEightDrawMode === 'single')) return 'ligaScheduled';
  // Gera a próxima rodada só se ainda não existe uma após esta (idempotência).
  if (t.rounds.length <= roundIdx + 1) _generateNextRound(t);
  return 'nextRound';
};

// Mutação PURA da TRANSIÇÃO Suíço→eliminatória: guarda swissStandings/RoundsData,
// vira currentStage='elimination', filtra os classificados, e monta a chave pelo
// motor canônico (buildPhaseBrackets, seed 1×N pela classificação). Rodada DENTRO
// de commitTournamentTx sobre o estado FRESCO. Retorna o nº de classificados.
window._applySwissEliminationTransition = function (t, roundIdx) {
  // O recibo da sobra única é uma decisão persistente de posição na chave.
  // Mesmo uma chamada direta desta função no navegador não pode criá-lo: a
  // transição autoritativa roda no draw-core, que marca _SP_SERVIDOR.
  if (t.politicaDaChave === 'sobra_unica' &&
      (typeof window === 'undefined' || window._SP_SERVIDOR !== true)) {
    throw new Error('A decisão da sobra única exige a transição no servidor.');
  }
  var _targetCount = t.p2TargetCount;
  var _allParts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});

  // A transição não pode reescolher atletas pelo texto que aparece na tabela. A
  // classificação já vem com `uid:` quando o slot do jogo o conhece; era aqui que
  // esse dado era jogado fora e dois homônimos podiam promover a primeira pessoa
  // duas vezes. Para documentos antigos sem id no slot, nome só serve se for único.
  // Se não for, falhamos ANTES de tocar em rounds/participants: é melhor pedir a
  // conversão do legado do que montar uma chave com a pessoa errada.
  function _partName(p) {
    return String(typeof p === 'string' ? p : ((p && (p.displayName || p.name)) || '')).trim();
  }
  function _partKey(p) {
    if (!p || typeof p !== 'object') {
      var legacyLabel = _partName(p);
      return legacyLabel ? ('legacy:' + legacyLabel) : '';
    }
    if (typeof window._participantEntryKey === 'function') {
      var canonical = String(window._participantEntryKey(p) || '').trim();
      if (canonical) return canonical;
    }
    if (p.uid) return 'uid:' + String(p.uid);
    if (p.manualParticipantId) return 'manual:' + String(p.manualParticipantId);
    var legacyName = _partName(p);
    return legacyName ? ('legacy:' + legacyName) : '';
  }
  var _partsByKey = {}, _partsByName = {};
  _allParts.forEach(function (p) {
    var key = _partKey(p), name = _partName(p);
    if (key) _partsByKey[key] = p;
    if (name) (_partsByName[name] || (_partsByName[name] = [])).push(p);
  });
  // Um placar legado de homônimos sem identidade no próprio slot não permite
  // saber qual dos dois jogou. O ranking que ele produziu pode ter recebido um
  // UID de um mapa nome→uid antigo, isto é, uma aparência de certeza falsa.
  // Interrompemos antes de qualquer escrita; a conversão do legado precisa
  // completar os slots primeiro.
  (t.rounds || []).forEach(function (round) {
    (round.matches || []).forEach(function (m) {
      ['p1', 'p2'].forEach(function (side) {
        var label = String((m && m[side]) || '').trim();
        var repeated = label && (_partsByName[label] || []).length > 1;
        var slotIdentity = m && (m[side + 'Uid'] || m[side + 'ManualId'] || m[side + 'ManualParticipantId']);
        if (repeated && !slotIdentity) {
          throw new Error('Classificação legada ambígua: homônimo sem identidade no slot do jogo.');
        }
      });
    });
  });
  var _finalStandings = _computeStandings(t);
  function _standingPart(s) {
    var key = String((s && s.key) || '').trim();
    if (key && _partsByKey[key]) return _partsByKey[key];
    if (s && s.uid && _partsByKey['uid:' + s.uid]) return _partsByKey['uid:' + s.uid];
    if (s && s.manualParticipantId && _partsByKey['manual:' + s.manualParticipantId]) return _partsByKey['manual:' + s.manualParticipantId];
    var candidates = _partsByName[_partName(s)] || [];
    return candidates.length === 1 ? candidates[0] : null;
  }
  var _advancedParts = _finalStandings.slice(0, _targetCount).map(_standingPart);
  if (_advancedParts.length !== _targetCount || _advancedParts.some(function (p) { return !p; })) {
    throw new Error('Não foi possível avançar classificação ambígua sem identidade estrutural.');
  }
  var _advancedKeys = {};
  _advancedParts.forEach(function (p) {
    var key = _partKey(p);
    if (!key || _advancedKeys[key]) throw new Error('Classificação ambígua: participante sem identidade única.');
    _advancedKeys[key] = true;
  });
  // Validar a dependência antes de transformar o documento em eliminatória.
  // A mesma rotina roda sobre o torneio fresco na transação da Cloud Function.
  if (t.politicaDaChave === 'sobra_unica' &&
      (!window._bracketPolicy || typeof window._bracketPolicy.prepareTournamentSurplusDecision !== 'function')) {
    throw new Error('contrato de decisão da sobra indisponível na transição');
  }
  t.swissStandings = _finalStandings;
  t.swissRoundsData = (t.rounds || []).slice();
  t.currentStage = 'elimination';
  t.classifyFormat = null;
  t.rounds = [];
  t.swissEliminated = _allParts.filter(function (p) {
    var key = _partKey(p);
    return !key || !_advancedKeys[key];
  });
  t.participants = _advancedParts;
  t.p2Resolution = 'bye';
  var _tsE = parseInt(t.teamSize, 10) || 1;
  var _rankedPool = _advancedParts.map(function (p) {
    var nm = (typeof p === 'string') ? p : (p.displayName || p.name || '');
    var o = { name: nm, displayName: nm };
    if (p && typeof p === 'object') {
      if (p.uid) o.uid = p.uid;
      if (p.manualParticipantId) o.manualParticipantId = p.manualParticipantId;
      if (p.p1Name) { o.p1Name = p.p1Name; o.p2Name = p.p2Name; if (p.p1Uid) o.p1Uid = p.p1Uid; if (p.p2Uid) o.p2Uid = p.p2Uid; o.fixedPair = true; }
    }
    return o;
  });
  var _elimCfg = {
    source: { mapping: [{ dest: 'main', rankFrom: 1, rankTo: 999, label: '' }], scope: 'overall', rankingBasis: (_tsE > 1 ? 'team' : 'individual') },
    pairingStrategy: 'seed', bracketResolution: 'bye', fixedPairs: false, grandFinal: false, thirdPlace: true, /* sempre */
    politicaDaChave: t.politicaDaChave || 'repescagem', _surplusPhaseIndex: 0
  };
  if (_elimCfg.politicaDaChave === 'sobra_unica') {
    _elimCfg._prepareSurplusDecision = function (request) {
      return window._bracketPolicy.prepareTournamentSurplusDecision(t, request.scope, request.eligible);
    };
  }
  var _built = window._phasesEngine.buildPhaseBrackets([{ standings: _rankedPool }], _elimCfg, function (g) { return g.standings || []; }, 'swelim-' + roundIdx);
  _built.matches.forEach(function (m) { if (m.phaseIndex == null) m.phaseIndex = 0; if (m.category === undefined) m.category = null; });
  t.matches = _built.matches;
  t._canonicalDraw = true;
  return _targetCount;
};

// resultCtx (opcional) = { matchId, payload } do jogo que DISPAROU o auto-close.
// No auto-close vindo de _saveResultInline o resultado do último jogo é DEFERIDO
// (não persistido) — então a transação precisa re-aplicá-lo ANTES de fechar, senão
// o fresco não tem o vencedor e a rodada parece incompleta. Fecho manual não passa
// resultCtx (os resultados já estão persistidos via commitResultTx).
window._closeRound = function (tId, roundIdx, anchorMatchId, resultCtx) {
  const t = window._findTournamentById(tId);
  if (!t) return;
  const isSingleDrawSuperEight = t.superEight === true && t.superEightDrawMode === 'single';
  const superEightMatches = isSingleDrawSuperEight
    ? (t.matches || []).filter(function (m) {
        return m && Number(m.round) === roundIdx + 1 && (m.phaseIndex || 0) === (t.currentPhaseIndex || 0) && !m.isBye && !m.isSitOut;
      }) : [];
  const round = isSingleDrawSuperEight ? { matches:superEightMatches } : (t.rounds || [])[roundIdx];
  if (!round) return;
  if (isSingleDrawSuperEight && superEightMatches.length !== 2) {
    showNotification('Não consegui encerrar a rodada', 'O Super 8 precisa ter dois jogos válidos nesta rodada.', 'error');
    return;
  }

  // v0.17.27: auto-aprova resultados pendentes ANTES de checar unfinished —
  // se ninguém aprovou/contestou um placar proposto, considera aprovado
  // implicitamente quando a rodada vai fechar.
  if (typeof window._autoApprovePendingResults === 'function') {
    window._autoApprovePendingResults(t);
  }

  const unfinished = (round.matches || []).filter(m => !m.winner && !m.isBye && !m.isSitOut);
  if (unfinished.length > 0) {
    if (isSingleDrawSuperEight) {
      showNotification('Aguardando o outro jogo', 'A próxima rodada só libera quando os dois jogos desta rodada terminarem.', 'info');
      return;
    }
    showConfirmDialog(
      _t('bui.incompleteRound'),
      _t('bui.incompleteRoundMsg', {n: unfinished.length}),
      () => _doCloseRound(t, tId, roundIdx, anchorMatchId, resultCtx),
      null,
      { type: 'warning', confirmText: _t('btn.finishAnyway'), cancelText: _t('btn.back') }
    );
    return;
  }
  return _doCloseRound(t, tId, roundIdx, anchorMatchId, resultCtx);
};

function _doCloseRound(t, tId, roundIdx, anchorMatchId, resultCtx, _forcarLocal) {
  const isSingleDrawSuperEight = t.superEight === true && t.superEightDrawMode === 'single';
  if (isSingleDrawSuperEight) {
    const matches = (t.matches || []).filter(function (m) {
      return m && Number(m.round) === roundIdx + 1 && (m.phaseIndex || 0) === (t.currentPhaseIndex || 0) && !m.isBye && !m.isSitOut;
    });
    const closed = Array.isArray(t.superEightClosedRounds) ? t.superEightClosedRounds : [];
    var plannedEightRounds = Math.max(1, Math.min(7, Number(t.superEightRounds) || 7));
    if (matches.length !== 2 || roundIdx < 0 || roundIdx >= plannedEightRounds || closed.indexOf(roundIdx + 1) >= 0 ||
        (roundIdx > 0 && closed.indexOf(roundIdx) < 0) || matches.some(function (m) { return !m.winner; })) return;
  }
  // Guard: only close the most recent round. A stale call (from a duplicate
  // auto-close path, e.g. _saveResultInline + render-time safety net both
  // dispatching for the same round) would otherwise advance the next-round
  // generation or even trigger a premature phase transition.
  if (!isSingleDrawSuperEight && roundIdx !== (t.rounds || []).length - 1) return;
  if (t.rounds[roundIdx] && t.rounds[roundIdx].status === 'complete') return;

  // Classificatória por rodadas do construtor de fases (fase 0 de N). O FECHO
  // (gera a próxima rodada / marca a classificatória completa) roda na CF closeRound sobre o
  // doc FRESCO — NÃO fazemos a mutação otimista local (marcaria complete/geraria a próxima e
  // DIVERGIRIA do fresco; o closeRoundCore veria 'already-closed'). A CF é a autoridade; a
  // resposta substitui `t` e o .then renderiza. Sem fallback (a CF é a única versão do motor).
  // Se _callCloseRound faltar (cliente velho), cai no caminho local abaixo (com o pré-fix).
  // Ver project_draw_canonization_cf_phase23_deferred.
  var _curIdxDC = t.currentPhaseIndex || 0;
  var isMultiPhaseClassification = (typeof window._faseCorrenteEhClassificatoriaPorRodadas === 'function'
    ? window._faseCorrenteEhClassificatoriaPorRodadas(t)
    : (t.classifyFormat === 'swiss' || t.currentStage === 'swiss'))
    && Array.isArray(t.phases) && t.phases.length > _curIdxDC + 1;
  /* ⭐ 2.0.98 — O FECHO DE RODADA VAI PRA CF EM TODO FORMATO.
   * Ordem do dono (25/ago/2026): _"o certo é tudo rodar em CF só sendo disparado pelo
   * client side"_. Até aqui só o Suíço multifase roteava; nos demais o CLIENTE gerava a
   * rodada seguinte e a gravava — e é justamente isso que obriga as rules a deixarem o
   * participante escrever o torneio (ele CRESCE `t.rounds` legitimamente).
   * ⛔ Enquanto isso rodar no cliente, fechar as rules QUEBRA o ciclo de rodadas. Rotear
   * é o pré-requisito da trava marcada pra 09/set/2026.
   * A CF já era genérica (`closeRoundCore` → `_applyRoundCloseToTournament`, a MESMA
   * mutação canônica): não foi preciso motor novo, só parar de restringir aqui.
   * ⚠️ O caminho local segue abaixo como REDE pra cliente velho (nativo não tem
   * auto-update). Ele sai quando a trava entrar. */
  /* ⛔ SEM CF, NÃO FECHA. `_forcarLocal` existe SÓ pros testes que exercitam o motor da
   * transição — nunca pra produção. Em produção o caminho local abaixo é inalcançável, e
   * é assim que tem que ser: rodada gerada pelo cliente é rodada gerada por uma versão
   * qualquer do app. Ele some quando a trava das rules entrar (09/set/2026). */
  if (typeof window._callCloseRound !== 'function' && !_forcarLocal) {
    if (window._error) window._error('[closeRound] CF indisponível — o fecho NÃO roda no cliente');
    try {
      showNotification('Não consegui encerrar a rodada',
        'Atualize o aplicativo e tente de novo.', 'error');
    } catch (e) {}
    return;
  }
  if (!_forcarLocal) {
    window.AppStore.logAction(tId, `Rodada ${roundIdx + 1} encerrada`);
    return window._callCloseRound({ tournamentId: String(tId), roundIdx: roundIdx, resultCtx: resultCtx || null })
      .then(function (_res) {
        var d = (_res && _res.data) || {};
        if (d.ok && d.tournament) {
          // Estado AUTORITATIVO do servidor no `t` local (in-place: preserva refs de outras views).
          Object.keys(t).forEach(function (k) { delete t[k]; });
          Object.keys(d.tournament).forEach(function (k) { t[k] = d.tournament[k]; });
          if (typeof window._hydrateMonarchGroups === 'function') { try { window._hydrateMonarchGroups(t); } catch (_e) {} }
          try { window.AppStore._saveToCache(); } catch (_e) {}
          // o desfecho vem do servidor; o aviso é o MESMO do caminho local (fonte única)
          try { window._avisoDoFechoDeRodada(t, d.branch); } catch (_e) {}
        }
        // noop (d.ok===false: outro fechou primeiro / rodada não fechou) → o listener reconcilia.
        if (typeof window._rerenderBracket === 'function') window._rerenderBracket(tId, anchorMatchId);
        return d;
      })
      .catch(function (err) {
        window._lastSaveError = { tournamentId: tId, area: 'closeRound', code: (err && err.code) || '', message: (err && err.message) || String(err) };
        /* ⛔ NÃO EXISTE QUEDA PRO CLIENTE. Ordem do dono (25/ago/2026):
         *   _"nada no client side. imagina diferentes clientes com diferentes versões
         *    encerrando as rodadas e gerando a seguinte cada um com um código. de forma
         *    alguma. tudo na cf"_.
         * Eu tinha posto um fallback local aqui "pra não travar a quadra" — e ele recria
         * EXATAMENTE a divergência que a CF existe pra eliminar: um cliente velho geraria
         * a rodada seguinte com o motor velho, e o torneio passa a ter duas verdades.
         * NÃO FECHAR é melhor que fechar ERRADO: a rodada continua aberta e a pessoa
         * tenta de novo. O que não pode é falhar em silêncio — daí o aviso. */
        if (window._warn) window._warn('[closeRound] CF falhou (' + ((err && err.code) || '?') + ')');
        try {
          showNotification('Não consegui encerrar a rodada',
            'A rodada continua aberta. Confira a conexão e tente de novo.', 'error');
        } catch (e2) {}
        throw err;
      });
  }

  t.rounds[roundIdx].status = 'complete';
  // v2.3.17: marca a conclusão da rodada (último ponto/jogo lançado) — usado
  // como "Final real" na barra de progresso da rodada.
  if (!t.rounds[roundIdx].completedAt) t.rounds[roundIdx].completedAt = Date.now();
  _poeStandings(t);

  const isClassificationRounds = typeof window._faseCorrenteEhClassificatoriaPorRodadas === 'function'
    ? window._faseCorrenteEhClassificatoriaPorRodadas(t)
    : (t.format === 'Suíço Clássico' || t.classifyFormat === 'swiss' || t.currentStage === 'swiss');
  const _currentPhaseLocal = Array.isArray(t.phases) ? t.phases[t.currentPhaseIndex || 0] : null;
  const maxRounds = (_currentPhaseLocal && parseInt(_currentPhaseLocal.rounds, 10)) || t.swissRounds || 99;
  // O avanço para a eliminatória é do motor multifase. Este trecho só sobrevive
  // como fallback de cliente antigo, nunca como outra autoridade de produção.

  if (isClassificationRounds && t.rounds.length >= maxRounds) {
    if (isMultiPhaseClassification) {
      // Classificatória completa — NÃO encerra. Notifica e cai pro commit+render
      // abaixo, que persiste via _applyRoundCloseToTournament ('phaseComplete') e mostra "Avançar".
      showNotification(_t('bui.swissClassifDone') || 'Classificatória concluída',
        _t('bui.swissClassifDoneMsg') || 'Todos jogaram — avance para a eliminatória quando quiser.', 'success');
    } else if (t.p2Resolution === 'swiss' && t.p2TargetCount) {
      var _targetCount = t.p2TargetCount;
      // Mutação LOCAL otimista (UI + notificações imediatas).
      window._applySwissEliminationTransition(t, roundIdx);
      var _swLog = 'Suíço encerrado — ' + _targetCount + ' classificado(s) pra eliminatória';
      window.AppStore.logAction(tId, _swLog);
      // L7.P1.35: este ramo só existe para testes puros (`_forcarLocal`). A produção
      // já fechou acima pela CF closeRound; portanto nem a contingência de teste persiste
      // a transição no navegador.

      showNotification(_t('bui.swissFinished'), _t('bui.swissFinishedMsg', { n: _targetCount, format: t.format || 'Eliminatórias' }), 'success');
      if (typeof window._notifyTournamentParticipants === 'function') {
        window._notifyTournamentParticipants(t, {
          type: 'swiss_to_elimination',
          message: _t('bui.swissFinishedNotif', {n: _targetCount, format: t.format || 'Eliminatórias'}),
          level: 'important'
        });
      }
      return;
    } else {
      // Classificatória de fase única: encerra ao completar as rodadas.
      if (!_publishTitlesIfReady(t)) return;
      t.status = 'finished';
      showNotification(_t('bui.swissFinishedRounds'), _t('bui.swissFinishedRoundsMsg', { n: maxRounds }), 'success');
      // Notify all participants about Swiss tournament finish
      if (!t.finishNotifiedAt && typeof window._notifyTournamentParticipants === 'function') {
        t.finishNotifiedAt = new Date().toISOString();
        window._notifyTournamentParticipants(t, {
          type: 'tournament_finished',
          message: _t('notif.tournamentFinished').replace('{name}', t.name || 'Torneio'),
          level: 'important'
        });
      }
    }
  } else {
    // v2.3.7 FIX (bug reportado): Liga com sorteio AGENDADO NÃO gera a próxima
    // rodada ao COMPLETAR a atual. A próxima é gerada pelo poller agendado
    // (_checkLigaAutoDraws → _fireLigaAutoDraw) no horário certo
    // (drawFirstDate + N×intervalo). Antes, lançar o último placar da rodada
    // disparava _generateNextRound imediatamente, criando a rodada seguinte
    // ANTES da hora — e inflando o "X/Y partidas" (o progresso soma TODAS as
    // rodadas existentes). Liga manual e Suíço seguem gerando na conclusão,
    // pois têm gatilho próprio (botão / fluxo contínuo do Suíço).
    var _ligaScheduled = window._isLigaAutoDraw(t) &&
      !(t.superEight === true && t.superEightDrawMode === 'single');
    if (_ligaScheduled) {
      showNotification(
        _t('bui.roundClosedTitle') || 'Rodada encerrada',
        _t('bui.roundClosedScheduledMsg') || 'A próxima rodada será sorteada automaticamente no horário agendado.',
        'success'
      );
    } else {
      _generateNextRound(t);
      var _newRound = t.rounds[t.rounds.length - 1];
      // A mensagem de nova rodada anuncia PARTIDAS: marcador de folga ou BYE não
      // entra no número, mesmo se uma rodada legada o mantiver materializado.
      var _newMatchCount = (_newRound && _newRound.matches || []).filter(function(m) { return m && !m.isSitOut && !m.isBye; }).length;
      showNotification(_t('bui.newRound'), _t('bui.newRoundMsg', { n: t.rounds.length, count: _newMatchCount }), 'success');

      // Notify all participants — personalized per recipient (shows their match)
      if (typeof window._notifyDrawPersonalized === 'function') {
        window._notifyDrawPersonalized(t, tId, { type: 'new_round', roundIndex: t.rounds.length - 1 });
      }
    }
  }

  var _closeLogMsg = `Rodada ${roundIdx + 1} encerrada`;
  window.AppStore.logAction(tId, _closeLogMsg);
  // L7.P1.35: este ramo é exercitado apenas por testes de motor. Persistir daqui
  // reabriria uma segunda autoridade no navegador; a produção já retornou pela CF.
  // Notify Liga round via WhatsApp (fire-and-forget, only for Liga/Suíço formats)
  if (typeof window._rerenderBracket === 'function') {
    // v0.17.27: passa anchorMatchId quando vem de auto-close (após approve/save)
    // pra preservar scroll. Quando vem do botão "Encerrar Rodada" manual,
    // anchorMatchId é undefined → _rerenderBracket faz fallback pra primeiro
    // visível (comportamento anterior).
    window._rerenderBracket(tId, anchorMatchId);
  } else {
    renderBracket(document.getElementById('view-container'), tId);
  }
}

// ─── Swiss pairing ────────────────────────────────────────────────────────────
/* 2.2: `det` opcional — repassado ao dispatch dos geradores por jogador. Sem ele, nada
 * muda para os chamadores antigos (tournaments-draw, autoDraw, phases-engine:1497). */
function _generateNextRound(t, det) {
  det = det || {};
  // v4.5.85 (ITEM 3 · Fase 4): REHIDRATA o nome das entradas (perfil vivo por uid) ANTES do
  // sorteio — o storage é só-uid mas o motor lê p.displayName/p1Name (ex.: _getActiveLigaPlayers
  // descartaria quem não tem nome). Transiente (o save re-sanitiza). No autoDraw o draw-core
  // provê window._rehydrateEntryNames + _nameForUid (por _profileNameByUid do servidor).
  if (typeof window._rehydrateEntryNames === 'function') window._rehydrateEntryNames(t);
  // v2.4.28: ANTES de filtrar por categoria, encaixa quem está sem categoria
  // VÁLIDA na mais fraca elegível — senão _computeStandings(t, cat) joga esses
  // inscritos pra fora de TODA rodada e eles ficam de fora do sorteio (desastre
  // Confra 11/jun). Roda igual no cliente e no Cloud Function autoDraw (vendor).
  if (typeof window._assignUncategorizedToWeakest === 'function') {
    try { window._assignUncategorizedToWeakest(t); }
    catch (_e) { if (window._warn) window._warn('[draw] weakest-assign falhou', _e); }
  }

  // v2.7.5: Pontos Corridos com sorteio AUTOMÁTICO (drawManual !== true) NÃO tem
  // passo "Iniciar Torneio" — SORTEAR É INICIAR. Marcado AQUI no gerador (roda no
  // cliente, no poller _fireLigaAutoDraw, no "Realizar Sorteio" e na Cloud Function
  // autoDraw via vendor — 100% sozinho, sem depender de ninguém abrir nada). Manual
  // (drawManual===true) mantém o passo explícito (rede de segurança do banner).
  if (t.drawManual !== true && !t.tournamentStarted) t.tournamentStarted = Date.now();

  // v2.5.1: nº da rodada deste sorteio calculado UMA vez, ANTES do loop de
  // categorias = (maior round já existente) + 1. Passado pra cada gerador pra
  // que TODAS as categorias do mesmo sorteio fiquem na MESMA rodada (C e D ambas
  // Rodada 1). Sem isso, a 1ª categoria adicionava round=1 e a 2ª via max=1 e
  // virava round=2.
  var _batchRound = ((t.rounds || []).reduce(function (mx, c) { return Math.max(mx, (c && c.round) || 0); }, 0)) + 1;
  if (t.storageCanonico === true && t.superEight === true) {
    _batchRound = Math.max(_batchRound, (t.matches || []).reduce(function (mx, m) {
      return m && (m.phaseIndex || 0) === (t.currentPhaseIndex || 0)
        ? Math.max(mx, Number(m.round) || 0) : mx;
    }, 0) + 1);
  }

  // v4.4.114: CAMINHO ÚNICO CANÔNICO. O modo "round_robin" pré-agendado
  // (_drawFromRoundRobinSchedule) foi APAGADO — era um 2º gerador de rodada monarca com
  // lógica de folga/inativo DIVERGENTE (marcava tudo como 'remainder', nunca 'inactive'),
  // fonte de regressão. format2 (motor canônico) nunca usa round_robin (sempre 'standard').
  // Torneios legados com ligaDrawMode='round_robin' caem AQUI no gerador padrão incremental
  // (Rei/Rainha ou simples), que trata inativo corretamente. Nada é gerado fora deste ponto.

  // Gerador padrão: Rei/Rainha OU simples — ÚNICO caminho de geração de rodada.
  // O modo de sorteio pertence à fase corrente. Uma eliminatória posterior
  // não pode herdar Rei/Rainha só porque a classificatória inicial usou-o.
  var useReiRainha = typeof window._motorDaFaseUsaReiRainha === 'function'
    ? window._motorDaFaseUsaReiRainha(t)
    : t.ligaRoundFormat === 'rei_rainha';
  var genFn = useReiRainha ? _generateReiRainhaRoundForPlayers : _generateNextRoundForPlayers;

  var categories = (typeof window._sortCategoriesBySkillOrder === 'function')
    ? window._sortCategoriesBySkillOrder(t.combinedCategories || [], t.skillCategories)
    : (t.combinedCategories || []);
  if (categories.length === 0) {
    genFn(t, null, _batchRound, det);
  } else {
    categories.forEach(function(cat) { genFn(t, cat, _batchRound, det); });
  }
}
// v2.3.91: expostos pra que o Cloud Function autoDraw (functions-autodraw) chame
// o MESMO dispatcher de sorteio do cliente — server-side roda a lógica idêntica
// (Rei/Rainha, duplas, equilíbrio, categorias) em vez do stub 1×1 antigo.
window._generateNextRound = _generateNextRound;

// v1.5.6: `_advanceWinner` e `_autoResolveBye` TAMBÉM precisam ser expostos, pelo mesmo
// motivo — e a falta disso era INVISÍVEL nos testes.
//
// No browser este arquivo entra por <script>, então `function _x(){}` no topo JÁ é
// window._x e nada disso seria necessário. No servidor ele entra por require(): a função
// fica presa no escopo do módulo e `window._advanceWinner` é undefined. O harness headless
// carrega via vm com o sandbox COMO global, ou seja, se comporta igual ao browser — por
// isso a suíte ficava verde enquanto a CF estava quebrada.
//
// O motor determinístico depende dos dois: `_autoResolveBye` faz a folga auto-avançar já
// no sorteio, e `_advanceWinner` re-propaga os vencedores depois de recalcular a chave com
// um tardio. Sem eles a CF gravava chave com folga sem vencedor e, na entrada tardia,
// deixava todos os slots das rodadas seguintes presos em 'TBD' — quem já tinha avançado
// sumia da chave. Ver [[feedback_functions_must_mirror_app]].
window._advanceWinner = _advanceWinner;
window._autoResolveBye = _autoResolveBye;

// ─── Rei/Rainha round generation for Liga ────────────────────────────────────

// Helper: get active players for Liga (filters out ligaActive === false)
function _getActiveLigaPlayers(t) {
  var allP = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
  // v2.7.38: organizador desligou a auto-desativação → TODOS contam como ativos.
  var _selfDeactOff = (t && t.allowSelfDeactivation === false);
  var activeNames = {};
  allP.forEach(function(p) {
    if (!_selfDeactOff && typeof p === 'object' && p.ligaActive === false) return; // explicitly inactive
    var name = typeof p === 'string' ? p : (p.displayName || p.name || '');
    if (name) activeNames[name] = true;
  });
  return activeNames;
}

// Helper: get inactive players for this round (ligaActive === false)
function _getInactiveLigaPlayers(t) {
  // v2.7.38: auto-desativação desligada → ninguém inativo.
  if (t && t.allowSelfDeactivation === false) return [];
  var allP = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
  var names = [];
  allP.forEach(function(p) {
    if (typeof p === 'object' && p.ligaActive === false) {
      var name = p.displayName || p.name || '';
      if (name) names.push(name);
    }
  });
  return names;
}

// v4.5.78 (uid-audit Parte 14): chave de identidade por uid pros contadores de
// fairness do motor de sorteio (sitOutHistory/opponentHistory). Resolve o NOME do
// jogador → uid via _buildNameToUid; sem uid (guest sem conta OU rodada legada)
// usa o próprio nome. Fecha o "reset ao renomear no meio da Liga": o contador
// segue o UID, não a string de nome (que muda quando a pessoa troca o nome).
// NOTA: os arrays de trabalho do embaralhamento ainda são NOMES → homônimo dentro
// do shuffle segue limitado (identidade-por-uid nos arrays é leva à parte).
function _fairnessKey(n2u, name) {
  if (name == null) return name;
  var u = n2u && n2u[String(name).trim()];
  return u ? ('uid:' + u) : String(name);
}

// Helper: sorteia a folga entre os ativos com menos folgas anteriores.
function _chooseSitOutPlayers(t, players, numToSitOut, category, rnd) {
  if (numToSitOut <= 0) return { playing: players, sitOut: [] };
  // Build sit-out count per player from history
  var history = t.sitOutHistory || {};
  var _n2u = (typeof window._buildNameToUid === 'function') ? window._buildNameToUid(t) : {};
  // v0.16.58: Firestore não aceita field names que começam E terminam com
  // `__` (reserva pra internos como `__name__`). Antes usávamos `__all__`
  // como chave default, o que causava `[invalid-argument]` no save:
  // "Document fields cannot begin and end with '__' (found in field
  // sitOutHistory.__all__)". Trocado pra `_default_` (single underscore,
  // safe). Migração: ligas existentes que já têm `sitOutHistory.__all__`
  // continuam funcionando — `_recordSitOut` cria a nova chave; o histórico
  // antigo só vira "esquecido" mas nada quebra (sit-out é só fairness, não
  // afeta resultado de partida).
  var catKey = category || '_default_';
  var catHistory = history[catKey] || {};
  var legacyOrder = Number(t.rulesContractVersion || 0) < 2;
  var random = typeof rnd === 'function' ? rnd : Math.random;
  // A posição na classificação não decide a folga. O sorteio só desempata
  // atletas com o mesmo número de folgas anteriores.
  var indexed = players.map(function(name, idx) {
    var k = _fairnessKey(_n2u, name);
    // uid-first; cai no contador legado chaveado por nome (docs antigos) quando a
    // chave de uid ainda não existe — sem perder o histórico já acumulado.
    var so = catHistory[k];
    if (so === undefined && k !== name) so = catHistory[name];
    return { name: name, sitOuts: so || 0, lot: legacyOrder ? 0 : random(), index: idx };
  });
  // Quem menos folgou entra primeiro no sorteio da folga. O último critério
  // estável só resolve uma colisão exata do gerador aleatório.
  indexed.sort(function(a, b) {
    if (a.sitOuts !== b.sitOuts) return a.sitOuts - b.sitOuts;
    return legacyOrder ? b.index - a.index : a.lot - b.lot || a.index - b.index;
  });
  var sitOut = indexed.slice(0, numToSitOut).map(function(x) { return x.name; });
  var playing = players.filter(function(p) { return sitOut.indexOf(p) === -1; });
  return { playing: playing, sitOut: sitOut };
}

// Helper: record sit-out in tournament history
// v2.6.70: `reason` opcional. sitOutHistory é EXCLUSIVAMENTE o contador de fairness
// do sorteio (quem fica de fora POR SORTEIO/remainder). Folgas por INATIVIDADE ('inactive')
// ou W.O. ('wo') NÃO entram nessa contagem — um jogador pode ficar de fora N vezes por
// inatividade sem que isso reduza sua chance de ser sorteado pra folga quando voltar a
// ativo (ele conta como qualquer outro). Regra: antes de alguém ficar de fora 2x POR
// SORTEIO, todos os ativos ficam 1x (round-robin em _chooseSitOutPlayers).
function _recordSitOut(t, sitOutPlayers, category, reason) {
  if (!sitOutPlayers || sitOutPlayers.length === 0) return;
  if (reason === 'inactive' || reason === 'wo') return;
  if (!t.sitOutHistory) t.sitOutHistory = {};
  // v0.16.58: Firestore não aceita field names que começam E terminam com
  // `__` (reserva pra internos como `__name__`). Antes usávamos `__all__`
  // como chave default, o que causava `[invalid-argument]` no save:
  // "Document fields cannot begin and end with '__' (found in field
  // sitOutHistory.__all__)". Trocado pra `_default_` (single underscore,
  // safe). Migração: ligas existentes que já têm `sitOutHistory.__all__`
  // continuam funcionando — `_recordSitOut` cria a nova chave; o histórico
  // antigo só vira "esquecido" mas nada quebra (sit-out é só fairness, não
  // afeta resultado de partida).
  var catKey = category || '_default_';
  if (!t.sitOutHistory[catKey]) t.sitOutHistory[catKey] = {};
  var cat = t.sitOutHistory[catKey];
  var _n2u = (typeof window._buildNameToUid === 'function') ? window._buildNameToUid(t) : {};
  sitOutPlayers.forEach(function(name) {
    var k = _fairnessKey(_n2u, name);
    // migração lossless: se há contador legado por nome e a chave de uid ainda
    // não existe, herda o valor e apaga a chave de nome (o contador segue o uid).
    if (k !== name && cat[k] === undefined && cat[name] !== undefined) { cat[k] = cat[name]; delete cat[name]; }
    cat[k] = (cat[k] || 0) + 1;
  });
}

// v4.5.78: fábrica de keyOf(name)→uid pros shuffles (usa o mesmo _fairnessKey).
function _fairnessKeyOf(n2u) {
  return function (name) { return _fairnessKey(n2u, name); };
}

// v4.5.78: migração lossless do opponentHistory de UMA categoria de chaves-de-par
// por NOME ("a|||b") pra chaves por UID ("uid:X|||uid:Y"). Idempotente ('uid:X' não
// está em n2u → _fairnessKey devolve a própria string). Roda no início do gerador
// de rodada (antes do scorer LER o histórico) pra o anti-repeat enxergar o passado
// mesmo após rename. Soma contadores quando dois nomes colapsam no mesmo uid.
function _migrateOppHistToUid(t, catKey, n2u) {
  var cat = t.opponentHistory && t.opponentHistory[catKey];
  if (!cat || typeof cat !== 'object') return;
  var out = {};
  Object.keys(cat).forEach(function (pk) {
    var parts = String(pk).split('|||');
    if (parts.length !== 2) { out[pk] = (out[pk] || 0) + cat[pk]; return; }
    var a = _fairnessKey(n2u, parts[0]), b = _fairnessKey(n2u, parts[1]);
    var nk = a < b ? a + '|||' + b : b + '|||' + a;
    out[nk] = (out[nk] || 0) + cat[pk];
  });
  t.opponentHistory[catKey] = out;
}

// Helper: record which players were grouped together this round (for anti-repeat pairing)
// v4.5.78: chave do par por UID (via _fairnessKey), não por nome — imune a rename.
function _recordOpponentHistory(t, groups, category) {
  if (!groups || groups.length === 0) return;
  if (!t.opponentHistory) t.opponentHistory = {};
  var catKey = (category || '_default_').replace(/\s+/g, '_');
  if (!t.opponentHistory[catKey]) t.opponentHistory[catKey] = {};
  var h = t.opponentHistory[catKey];
  var n2u = (typeof window._buildNameToUid === 'function') ? window._buildNameToUid(t) : {};
  groups.forEach(function(grp) {
    var members = Array.isArray(grp) ? grp : (grp.players || []);
    for (var i = 0; i < members.length; i++) {
      for (var j = i + 1; j < members.length; j++) {
        var a = _fairnessKey(n2u, members[i]), b = _fairnessKey(n2u, members[j]);
        var key = a < b ? a + '|||' + b : b + '|||' + a;
        h[key] = (h[key] || 0) + 1;
      }
    }
  });
}

// Helper: score a player ordering by repeat-opponent count (lower = better)
// groupSize = number of players per group (4 for doubles)
// keyOf (v4.5.78): resolve o NOME do jogador → chave de identidade (uid). Assim a
// chave do par (a|||b) do opponentHistory é por uid, não por nome — imune a rename.
// Default = identidade (comportamento legado, usado por callers sem histórico uid).
function _scoreShuffle(playerOrder, opponentHistory, groupSize, keyOf) {
  keyOf = keyOf || function (x) { return x; };
  var score = 0;
  for (var i = 0; i < playerOrder.length; i += groupSize) {
    var grp = playerOrder.slice(i, i + groupSize);
    for (var gi = 0; gi < grp.length; gi++) {
      for (var gj = gi + 1; gj < grp.length; gj++) {
        var a = keyOf(grp[gi]), b = keyOf(grp[gj]);
        var key = a < b ? a + '|||' + b : b + '|||' + a;
        var c = opponentHistory[key] || 0;
        score += c * c; // squared: strongly penalise high-repeat pairs
      }
    }
  }
  return score;
}

// Helper: try N random shuffles and return the one with fewest repeat opponents
/* ⭐ 2.2 — `rnd` OPCIONAL. Sem ele, `Math.random()`, exatamente como sempre (o cliente e o
 * autoDraw não mudam). Com ele, o sorteio é reproduzível: o avanço de fase roda dentro de
 * uma transação que o Firestore RE-EXECUTA no retry, e um embaralhamento diferente por
 * tentativa geraria grupos diferentes para a MESMA operação. */
function _bestShuffle(players, opponentHistory, groupSize, attempts, keyOf, rnd) {
  attempts = attempts || 150;
  groupSize = groupSize || 4;
  var _r = (typeof rnd === 'function') ? rnd : Math.random;
  var best = players.slice();
  var bestScore = _scoreShuffle(best, opponentHistory, groupSize, keyOf);
  for (var a = 0; a < attempts; a++) {
    var candidate = players.slice();
    for (var i = candidate.length - 1; i > 0; i--) {
      var j = Math.floor(_r() * (i + 1));
      var tmp = candidate[i]; candidate[i] = candidate[j]; candidate[j] = tmp;
    }
    var s = _scoreShuffle(candidate, opponentHistory, groupSize, keyOf);
    if (s < bestScore) { bestScore = s; best = candidate; }
  }
  return best;
}

// Embaralho Fisher-Yates simples (cópia). Usado quando os grupos Rei/Rainha são
// formados por SORTEIO (groupsBy='sorteio') — diferente do _bestShuffle, que tenta
// minimizar reencontros e, com histórico vazio, devolveria a ordem inalterada.
/* `rnd` opcional — mesma regra do `_bestShuffle` acima. */
function _plainShuffle(arr, rnd) {
  var _r = (typeof rnd === 'function') ? rnd : Math.random;
  var a = arr.slice();
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(_r() * (i + 1));
    var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

// v2.6.69: Sorteio EQUILIBRADO por clusters (Pontos Corridos "Sorteio equilibrado").
// Particiona os jogadores em buckets de ~clusterSize por nível (ordem de ranking via
// rankIndex), e roda o anti-repeat (_bestShuffle) DENTRO de cada bucket — então os
// jogos só acontecem entre jogadores de nível próximo ("16 melhores entre si, os 16
// seguintes entre si…"), preservando a diversidade de parceiros/adversários intra-cluster.
// Sem cluster válido (config ausente, ou cluster ≥ total), cai no _bestShuffle global
// — comportamento legado intocado. clusterSize é arredondado pra baixo a múltiplo de
// groupSize pra que as fronteiras de cluster batam com as fronteiras de grupo.
function _clusteredBestShuffle(players, opponentHistory, groupSize, clusterSize, attempts, rankIndex, keyOf, rnd) {
  groupSize = groupSize || 4;
  var n = players.length;
  var eff = Math.floor((parseInt(clusterSize, 10) || 0) / groupSize) * groupSize;
  if (!eff || eff < groupSize || eff >= n) {
    return _bestShuffle(players, opponentHistory, groupSize, attempts, keyOf, rnd);
  }
  var ordered = players.slice().sort(function(a, b) {
    var ra = (rankIndex && rankIndex[a] != null) ? rankIndex[a] : 1e9;
    var rb = (rankIndex && rankIndex[b] != null) ? rankIndex[b] : 1e9;
    return ra - rb;
  });
  var out = [];
  for (var i = 0; i < ordered.length; i += eff) {
    out = out.concat(_bestShuffle(ordered.slice(i, i + eff), opponentHistory, groupSize, attempts, keyOf, rnd));
  }
  return out;
}
// Exposto pra paridade com a Cloud Function autoDraw e testes (igual _generateNextRoundForPlayers).
window._clusteredBestShuffle = _clusteredBestShuffle;

// Helper: compute average points per round for a player (for sit-out compensation)
function _computeAvgPointsPerRound(t, playerName, category) {
  var totalPoints = 0;
  var roundsPlayed = 0;
  (t.rounds || []).forEach(function(round) {
    var playedThisRound = false;
    (round.matches || []).forEach(function(m) {
      if (category && m.category !== category) return;
      if (m.isSitOut) return; // don't count sit-out compensation rounds
      if (m.isMonarch && m.team1 && m.team2) {
        if (m.team1.indexOf(playerName) !== -1 || m.team2.indexOf(playerName) !== -1) {
          if (m.winner) {
            playedThisRound = true;
            var isDraw = m.winner === 'draw' || m.draw;
            var team1Won = !isDraw && window._matchWinnerSide(m) === 1;
            var team2Won = !isDraw && window._matchWinnerSide(m) === 2;
            var inTeam1 = m.team1.indexOf(playerName) !== -1;
            if (isDraw) totalPoints += 1;
            else if ((inTeam1 && team1Won) || (!inTeam1 && team2Won)) totalPoints += 3;
          }
        }
      } else if (!m.isBye && m.winner) {
        if (m.p1 === playerName || m.p2 === playerName) {
          playedThisRound = true;
          if (m.winner === 'draw' || m.draw) totalPoints += 1;
          else if (m.winner === playerName) totalPoints += 3;
        }
      }
    });
    if (playedThisRound) roundsPlayed++;
  });
  // v0.16.97: fallback 0 (era 1) quando o jogador não tem nenhuma rodada
  // anterior pra basear média. Pedido do usuário: regra explícita "remainder
  // recebe sua pontuação média no torneio até ali" — sem média, sem pontos.
  // Antes retornava 1 (compensação simbólica) mas isso premiava jogadores
  // recém-chegados sem mérito.
  return roundsPlayed > 0 ? Math.round(totalPoints / roundsPlayed) : 0;
}

// ─── Lista de espera Rei/Rainha (v2.6.99) ──────────────────────────────────────
// A SOBRA da divisão por 4 numa rodada Rei/Rainha não é mais "folga com média":
// vira LISTA DE ESPERA. Ela carrega entre rodadas (com prioridade pra entrar nos
// grupos na próxima) e, quando junta 4 (sobra + novos inscritos via +participante),
// forma AUTOMATICAMENTE um novo grupo na rodada corrente. Decisão do dono (18-jun):
// auto-formar ao juntar 4; quem fica esperando segue pra próxima rodada (sem média).
// ─── Canônico: construção de um grupo Rei/Rainha ─────────────────────────────
// v2.7.2: ÚNICA fonte da estrutura de um grupo Rei/Rainha (4 jogadores → 3 jogos
// com parceiros rotativos AB/CD, AC/BD, AD/BC). Usado pelos TRÊS caminhos que
// criam grupo — sorteio standard (_generateReiRainhaRoundForPlayers), agendado
// round-robin (_drawFromRoundRobinSchedule) e formação por lista de espera
// (_tryFormMonarchWaitlistGroups). Mudou aqui, muda em todos: fim do drift que
// deixava uma rotina com folga 'remainder' e outra com lista de espera.
// opts: { roundNum, roundIndex, gi, players:[A,B,C,D], category, ts, idTag, idExtra, nameSuffix }
function _buildMonarchGroup(opts) {
  var roundNum = opts.roundNum;
  var P = opts.players, category = opts.category || null, gi = opts.gi;
  var ts = (opts.ts != null) ? opts.ts : Date.now();
  var idTag = opts.idTag || 'g';
  var idExtra = (opts.idExtra != null) ? opts.idExtra : '';
  var nameSuffix = opts.nameSuffix || '';
  var catSuffix = category ? '-' + category.replace(/\s+/g, '_') : '';
  var catLabel = category && window._displayCategoryName
    ? ' (' + window._displayCategoryName(category) + ')'
    : (category ? ' (' + category + ')' : '');
  var groupName = 'R' + roundNum + ' ' + (opts.groupName || window._groupName(gi) + nameSuffix);
  // v4.4.115: IDENTIDADE POR UID. Cada slot do jogo guarda o uid do jogador (team1Uids/
  // team2Uids) além do nome. Assim PA, render e o sync de nome resolvem por uid — homônimos
  // (ex.: "Vivian" × "Vivi Hirata") nunca mais se misturam. nameToUid vem do chamador.
  var _n2u = opts.nameToUid || null;
  var _uidOf = function (nm) { return (_n2u && Object.prototype.hasOwnProperty.call(_n2u, nm)) ? (_n2u[nm] || null) : null; };
  var A = P[0], B = P[1], C = P[2], D = P[3];
  var pairings = [{ t1: [A, B], t2: [C, D] }, { t1: [A, C], t2: [B, D] }, { t1: [A, D], t2: [B, C] }];
  if (opts.matchOrder != null) {
    if (!window.FORMAT2 || typeof window.FORMAT2.openingMatchOrderError !== 'function')
      throw new Error('Validador de cruzamentos indisponível.');
    if (window.FORMAT2.openingMatchOrderError(opts.matchOrder))
      throw new Error('Ordem dos três jogos Rei/Rainha inválida.');
    pairings = opts.matchOrder.map(function (index) { return pairings[index]; });
  } else if (typeof opts.rnd === 'function') {
    for (var pi=pairings.length-1;pi>0;pi--) {
      var pj=Math.floor(opts.rnd()*(pi+1));
      var tmp=pairings[pi];pairings[pi]=pairings[pj];pairings[pj]=tmp;
    }
  }
  var matches = pairings.map(function (pair, mi) {
    var m = {
      id: 'match-rr-r' + roundNum + '-' + idTag + gi + '-' + mi + catSuffix + '-' + ts + idExtra,
      round: roundNum, roundIndex: opts.roundIndex,
      p1: pair.t1.join(' / '), p2: pair.t2.join(' / '),
      team1: pair.t1, team2: pair.t2,
      team1Uids: pair.t1.map(_uidOf), team2Uids: pair.t2.map(_uidOf),
      winner: null, scoreP1: null, scoreP2: null,
      isMonarch: true, monarchGroup: gi,
      label: groupName + ' • Jogo ' + (mi + 1) + catLabel
    };
    if (category) m.category = category;
    return m;
  });
  return { name: groupName, players: P.slice(), playersUids: P.map(_uidOf), matches: matches };
}
window._buildMonarchGroup = _buildMonarchGroup;

// v4.4.115: mapa nome→uid dos INDIVÍDUOS do torneio, pra o sorteio gravar o uid em cada
// slot do jogo. Cobre indivíduos (uid+name) e membros de dupla (p1Name/p1Uid, p2Name/p2Uid,
// sub-participants[]). Nome jamais escolhe entre homônimos: se duas contas fornecem a mesma
// chave, ela fica explicitamente ambígua (null) e o fluxo deve usar o UID estrutural do slot.
// Isso preserva documentos legados sem conceder identidade à conta errada.
function _buildNameToUid(t) {
  var map = {};
  // v4.5.84 (ITEM 3 · Fase 3): resolver de nome VIVO por uid (perfil), quando disponível
  // (cliente). No autoDraw (sem store.js) window._nameForUid é undefined → cai só nas chaves de
  // nome GRAVADO (comportamento de hoje; o preload servidor é a Fase 4).
  var _live = (typeof window !== 'undefined' && typeof window._nameForUid === 'function') ? window._nameForUid : null;
  function _put(name, uid) {
    var key = String(name || '').trim();
    if (!key || !uid) return;
    if (!Object.prototype.hasOwnProperty.call(map, key)) { map[key] = uid; return; }
    if (map[key] !== uid) map[key] = null;
  }
  function _putLive(uid) {
    if (!_live || !uid) return;
    var ln = String(_live(uid) || '').trim();
    _put(ln, uid);
  }
  var parr = Array.isArray(t && t.participants) ? t.participants : Object.values((t && t.participants) || {});
  parr.forEach(function (p) {
    if (!p || typeof p !== 'object') return;
    if (p.p1Name && p.p1Uid) _put(p.p1Name, p.p1Uid);
    if (p.p2Name && p.p2Uid) _put(p.p2Name, p.p2Uid);
    if (Array.isArray(p.participants)) p.participants.forEach(function (s) {
      if (s && s.uid) _put(s.displayName || s.name, s.uid);
    });
    var nm = String((p.displayName || p.name) || '').trim();
    if (nm && p.uid) _put(nm, p.uid);
    // v4.5.84: chave de nome VIVO por uid (resolve entrada só-uid, sem p1Name/p2Name — pós-Fase-4).
    _putLive(p.p1Uid); _putLive(p.p2Uid); _putLive(p.uid);
    if (Array.isArray(p.participants)) p.participants.forEach(function (s) { if (s) _putLive(s.uid); });
    // v1.2.2: chave pelo nome de EXIBIÇÃO CANÔNICO (_entryDisplayName) — a MESMA função que
    // _computeStandings usa pra nomear o pool do sorteio. Sem isto o mapa e o pool falavam
    // línguas diferentes: uma inscrição órfã (uid sem users/, entrada stripada) não tem nome
    // gravado NEM perfil vivo, então nenhuma das chaves acima nascia e o uid SUMIA do sorteio
    // → _buildSitOut gravava o sit-out sem p1Uid, e o chip ficava presa ao nome de fallback
    // pra sempre (nem remapear a conta consertava, porque não sobrava uid pra re-resolver).
    // Aditivo e por último: só cria a chave que ninguém criou. Ver [[project_orphan_uid_entries]].
    if (p.uid && typeof window._entryDisplayName === 'function') {
      var _dn = String(window._entryDisplayName(p) || '').trim();
      _put(_dn, p.uid);
    }
  });

  // ─── ⭐ E O MOTOR TAMBÉM ENXERGA O NOME VELHO ──────────────────────────────────────
  // Ordem do dono (23/ago/2026), depois de eu ter escopado isto só pra tela: _"corrige a
  // merda do motor porra! estamos em sandbox justamente para conferir as merdas antes de
  // rodar de verdade com as pessoas vendo."_
  //
  // MEDIDO, gerando a eliminatória do Confra pelos DOIS caminhos (mesma semente):
  //     jogos 98 → 98 · pessoas 131 → 135 · sumiram 0 · slots furados 4 → 0
  // Ou seja: QUATRO pessoas entravam na eliminatória sem identidade, porque o nome delas no
  // documento era o antigo e este mapa não o conhecia. Não é "chaveamento diferente por
  // capricho" — é gente que estava sendo perdida. 20 dos 98 jogos pareiam diferente porque
  // a classificação passou a contar essas quatro no lugar certo.
  //
  // ⚠️ O GOLDEN MASTER DA ELIMINATÓRIA FOI RE-CONGELADO POR CAUSA DISTO, de propósito e com
  // a medição acima na mão. Golden que muda sem medição é regressão disfarçada; este mudou
  // porque o retrato velho fotografava o defeito. [[project_uid_identity_canon_locked]]
  //
  // Ordem das fontes: a recuperação entra por BAIXO — inscrito e nome vivo do perfil, que
  // são mais confiáveis, continuam mandando quando existem.
  try {
    var _rec = _nameToUidRecovery(t);
    Object.keys(_rec).forEach(function (n) { _put(n, _rec[n]); });
  } catch (e) { /* mapa incompleto é melhor que motor derrubado */ }

  // Counts share this map's lifetime, so every empty slot does not rescan the
  // full roster while rendering a large tournament.
  if (typeof window !== 'undefined' && typeof window._memberNameCounts === 'function') {
    try { Object.defineProperty(map, '__memberNameCounts', { value: window._memberNameCounts(t) }); }
    catch (e) { /* count guard below can fall back to the identity helper */ }
  }

  return map;
}
window._buildNameToUid = _buildNameToUid;

// ─── ⭐ RECUPERAÇÃO DE UID: o nome velho está no doc, do lado do uid ────────────────
//
// Relato do dono (23/ago/2026): _"o Rodrigo Unger havia diminuído o nome e está aparecendo
// nome completo"_ → _"não pode sumir o uid do slot porra!"_ → _"não tem que ter nome
// congelado se tiver uid."_
//
// MEDIDO no doc real (SB do Confra): o perfil dele já estava curto e o uid estava em todo
// lugar — inclusive `monarchGroups[6].playersUids[2]`. O que sobrou velho foi o NOME em
// `players[2]`. Um slot de fase nasceu com UM uid pra DOIS nomes, e sem uid o card cai no
// rótulo gravado: o nome velho, pra sempre.
//
// ⛔ POR QUE ISTO NÃO ENTROU NO `_buildNameToUid`: aquele mapa alimenta o MOTOR (semeadura,
// classificação, sorteio). MEDIDO: com estas fontes ele saltava de 1 pra 147 chaves e a
// eliminatória congelada do Confra MUDAVA de chaveamento — 5 uids passavam a ter dois nomes
// apontando pra eles (a mesma pessoa antes e depois de renomear), o que funde linhas que
// hoje são duas. Provavelmente é o certo, mas é mudança de MOTOR e merece leva própria, com
// o golden master re-congelado de propósito. Aqui o alvo é outro e menor: devolver o uid ao
// SLOT, que é o que a tela lê. Ver [[project_uid_identity_canon_locked]].
//
// Fontes (todas pares POSICIONAIS que já estão gravados):
//   • elenco dos grupos Rei/Rainha — players[i] ↔ playersUids[i]  ← onde o nome velho mora
//   • slots de jogo — team1[i] ↔ team1Uids[i], p1 ↔ p1Uid (só quando p1 é UMA pessoa)
//   • classificação congelada — linha.name ↔ linha.uid
function _nameToUidRecovery(t) {
  var map = {};
  function _par(nome, uid) {
    if (!uid) return;
    var n = String(nome == null ? '' : nome).trim();
    if (!n || n === 'TBD' || n === 'BYE') return;
    // ⛔ RÓTULO DE DUPLA NÃO É PESSOA. `m.p1` de um jogo de duplas é "Ana / Bia" e o
    // `m.p1Uid` de doc antigo às vezes traz o uid de UM dos dois — mapear a string inteira
    // pro uid de uma pessoa faria o resolvedor devolver a Ana quando perguntassem pela
    // dupla, e aí duas linhas de classificação viram uma. O '/' é tipografia, nunca chave.
    // [[project_dupla_entry_structural_not_slash]]
    if (n.indexOf(' / ') !== -1) return;
    if (!map[n]) map[n] = uid;
  }
  function _slotPares(m) {
    if (!m || typeof m !== 'object') return;
    _par(m.p1, m.p1Uid); _par(m.p2, m.p2Uid);
    (m.team1 || []).forEach(function (nm, i) { _par(nm, (m.team1Uids || [])[i]); });
    (m.team2 || []).forEach(function (nm, i) { _par(nm, (m.team2Uids || [])[i]); });
    [m.team1Obj, m.team2Obj].forEach(function (o) {
      if (!o || typeof o !== 'object') return;
      _par(o.p1Name, o.p1Uid); _par(o.p2Name, o.p2Uid);
      (o.participants || []).forEach(function (sp) { if (sp) _par(sp.displayName || sp.name, sp.uid); });
    });
  }
  try {
    (Array.isArray(t && t.matches) ? t.matches : []).forEach(_slotPares);
    (Array.isArray(t && t.rounds) ? t.rounds : []).forEach(function (r) {
      if (!r) return;
      (r.matches || []).forEach(_slotPares);
      (r.monarchGroups || []).forEach(function (g) {
        if (!g) return;
        (g.players || []).forEach(function (nm, i) { _par(nm, (g.playersUids || [])[i]); });
        (g.classifCongelada || []).forEach(function (l) { if (l) _par(l.name, l.uid); });
      });
    });
    (Array.isArray(t && t.groups) ? t.groups : []).forEach(function (g) {
      if (!g) return;
      (g.matches || []).forEach(_slotPares);
      (g.players || []).forEach(function (nm, i) { _par(nm, (g.playersUids || [])[i]); });
    });
  } catch (e) { /* mapa incompleto é melhor que render derrubado */ }

  return map;
}
window._nameToUidRecovery = _nameToUidRecovery;

// v4.5.26: matriz de Confrontos Diretos (H2H) POR UID — espelha a identidade-por-uid de
// _computeStandings (_idKey). O render (bracket.js) só formata o que sai daqui.
// Bug anterior (chave por NOME): se o displayName de alguém é clobberado no meio do torneio
// (Vivian→"Vivi Hirata", uid correto no slot p1Uid/p2Uid), os jogos dela não casavam com a
// linha dela (por nome) e vazavam pro homônimo. Aqui a chave da linha vem do próprio
// standings (s.key, já resolvido por _computeStandings) e a de cada lado do jogo é resolvida
// pela MESMA regra do _idKey: slot uid explícito → nome→uid dos jogos → nome→uid do elenco →
// nome puro (legado). O win/loss de cada jogo segue por nome DENTRO do jogo
// (window._matchWinnerSide(m) === 1) — consistente mesmo com nome trocado (winner/p1/p2 clobberados igual).
// Retorna { keys:[chave...], keyName:{chave→nome de exibição}, matrix:{a:{b:{w,d,l}}} } na
// ordem das linhas de `computedRows` (a classificação).
function _buildHeadToHead(t, computedRows, rounds) {
  var _n2u = (typeof window._buildNameToUid === 'function') ? window._buildNameToUid(t) : {};
  // nome→uid derivado dos PRÓPRIOS jogos (mesma fonte que _computeStandings usa no _idKey),
  // pra o lado do jogo e a linha resolverem a MESMA chave mesmo sem s.key/slot uid.
  var _matchN2u = {};
  (rounds || []).forEach(function (r) {
    ((r && r.matches) || []).forEach(function (m) {
      if (!m) return;
      if (m.p1 && m.p1Uid && !_matchN2u[m.p1]) _matchN2u[m.p1] = m.p1Uid;
      if (m.p2 && m.p2Uid && !_matchN2u[m.p2]) _matchN2u[m.p2] = m.p2Uid;
    });
  });
  function _keyFor(name, slotUid) {
    if (name == null) return name;
    var u = slotUid || _matchN2u[name] || _n2u[name] || null;
    return u ? ('uid:' + u) : String(name);
  }
  var keys = [];
  var keyName = {};
  var seen = {};
  (computedRows || []).forEach(function (s) {
    if (!s) return;
    // s.key já é a chave canônica do _computeStandings; fallback pra resolução local.
    var k = (s.key != null) ? s.key : _keyFor(s.name, s.uid ? s.uid : null);
    if (seen[k]) return; // dois rows na mesma chave não deveriam ocorrer; dedup por segurança
    seen[k] = 1;
    keys.push(k);
    keyName[k] = s.name;
  });
  var matrix = {};
  keys.forEach(function (a) { matrix[a] = {}; keys.forEach(function (b) { matrix[a][b] = { w: 0, d: 0, l: 0 }; }); });
  (rounds || []).forEach(function (rd) {
    ((rd && rd.matches) || []).forEach(function (m) {
      if (!m || !m.winner || !m.p1 || !m.p2) return;
      if (m.isBye || m.isSitOut) return;
      if (m.p1 === 'BYE' || m.p2 === 'BYE' || m.p1 === 'TBD' || m.p2 === 'TBD') return;
      var k1 = _keyFor(m.p1, m.p1Uid);
      var k2 = _keyFor(m.p2, m.p2Uid);
      // só conta o jogo se ambos os lados são linhas DESTA classificação
      if (!matrix[k1] || !matrix[k1][k2]) return;
      var isDraw = m.winner === 'draw' || m.draw;
      if (isDraw) {
        matrix[k1][k2].d++;
        matrix[k2][k1].d++;
      } else if (window._matchWinnerSide(m) === 1) {
        matrix[k1][k2].w++;
        matrix[k2][k1].l++;
      } else if (window._matchWinnerSide(m) === 2) {
        matrix[k2][k1].w++;
        matrix[k1][k2].l++;
      }
    });
  });
  return { keys: keys, keyName: keyName, matrix: matrix };
}
window._buildHeadToHead = _buildHeadToHead;

// v2.7.3: ÚNICA fonte da partida de FOLGA (sit-out). Antes construída à mão em 3
// lugares (round-robin, Rei/Rainha, Suíço) — drift de label/reason/pontos.
// opts: { player, roundNum, roundIndex, category, ts, idPrefix, idIndex, reason, points }
function _buildSitOut(opts) {
  var category = opts.category || null;
  var catSuffix = category ? '-' + category.replace(/\s+/g, '_') : '';
  var catLabel = category && window._displayCategoryName
    ? ' (' + window._displayCategoryName(category) + ')' : (category ? ' (' + category + ')' : '');
  var reason = opts.reason || 'remainder';
  var isInactive = reason === 'inactive';
  var o = {
    id: opts.idPrefix + opts.roundNum + '-' + opts.idIndex + catSuffix + '-' + opts.ts,
    round: opts.roundNum, roundIndex: opts.roundIndex,
    // folga NÃO tem vencedor — recebe sitOutPoints na classificação, sem vitória.
    p1: opts.player, p2: 'FOLGA',
    isSitOut: true, sitOutPoints: opts.points, sitOutReason: reason,
    label: 'R' + opts.roundNum + ' • Folga' + (isInactive ? ' (inativo)' : '') + catLabel
  };
  // v4.5.71: identidade por uid no slot real (p1). FOLGA é sentinela (sem uid).
  if (opts.playerUid) { o.p1Uid = opts.playerUid; o.team1Uids = [opts.playerUid]; }
  if (category) o.category = category;
  return o;
}
window._buildSitOut = _buildSitOut;

// v2.7.3: ÚNICA fonte da partida BYE. Antes em 3 lugares.
// opts: { player, roundNum, roundIndex, category, ts, idPrefix }
function _buildBye(opts) {
  var category = opts.category || null;
  var catSuffix = category ? '-' + category.replace(/\s+/g, '_') : '';
  var catLabel = category && window._displayCategoryName
    ? ' (' + window._displayCategoryName(category) + ')' : (category ? ' (' + category + ')' : '');
  var o = {
    id: opts.idPrefix + opts.roundNum + catSuffix + '-' + opts.ts,
    round: opts.roundNum, roundIndex: opts.roundIndex,
    p1: opts.player, p2: 'BYE', winner: opts.player, isBye: true,
    label: 'R' + opts.roundNum + ' • BYE' + catLabel
  };
  // v4.5.71: identidade por uid no slot real (p1 = vencedor do BYE). BYE é sentinela.
  if (opts.playerUid) { o.p1Uid = opts.playerUid; o.team1Uids = [opts.playerUid]; o.winnerUid = opts.playerUid; o.winnerUids = [opts.playerUid]; }
  if (category) o.category = category;
  return o;
}
window._buildBye = _buildBye;

function _monarchWaitKey(category) { return (category || '_default_').replace(/\s+/g, '_'); }
// A FILA GUARDA CHAVES: uid de quem tem conta, nome só de quem não tem (v1.7.61).
// A leitura NORMALIZA — nome legado de alguém com conta vira o uid dela, e item que não
// corresponde a ninguém da espera é DESCARTADO. É esse descarte que faz sumir sozinho o
// lixo gravado pela versão que guardava nome ("Jogador sem perfil (jSNA)"), sem migração
// à parte e sem ninguém precisar rodar nada. Ver o cabeçalho em waitlist-core.js.
window._getMonarchWaitlist = function (t, category) {
  var k = _monarchWaitKey(category);
  var arr = (t && t.monarchWaitlist && Array.isArray(t.monarchWaitlist[k])) ? t.monarchWaitlist[k] : [];
  var out = [], visto = {};
  for (var i = 0; i < arr.length; i++) {
    var key = (typeof window._wlNormalizeKey === 'function')
      ? window._wlNormalizeKey(t, arr[i])
      : String(arr[i] || '').trim();
    if (!key || visto[key]) continue;   // fantasma ou repetido: fora
    visto[key] = 1;
    out.push(key);
  }
  return out;
};
function _setMonarchWaitlist(t, category, keys) {
  if (!t.monarchWaitlist) t.monarchWaitlist = {};
  t.monarchWaitlist[_monarchWaitKey(category)] = (keys || []).slice();
}
// Forma grupos de 4 a partir da lista de espera e anexa à COLUNA da rodada corrente.
// Retorna quantos grupos formou. Chamado após o sorteio e após +participante.
// v3.1.22: regra canônica de "Novos Confrontos" (Inscrições durante a fase):
//   (1) só forma quando habilitado (não 'standby'/'closed' — Suplentes Apenas espera);
//   (2) MESMO DIA → só PRESENTES (check-in, não-ausentes) contam; multi-dia → todos;
//   (3) sorteia a ORDEM do pareamento dos 4 entrantes (os grupos já formados ficam
//       inalterados). Não-presentes e a sobra permanecem na fila pra próxima vez.
window._tryFormMonarchWaitlistGroups = function (t, category, roundNum, det) {
  det = det || {};
  // (1) "Novos Confrontos" desligado (standby/closed) → não forma automaticamente.
  if (typeof window._expandFormationAllowed === 'function' && !window._expandFormationAllowed(t)) return 0;
  var fullWl = window._getMonarchWaitlist(t, category); // todos da fila (persistido)
  if (fullWl.length < 4) return 0;
  // (2) MESMO DIA → só presentes formam (sem helper = trata multi-dia, sem filtro).
  var sameDay = (typeof window._tournamentIsSameDay === 'function') ? window._tournamentIsSameDay(t) : false;
  var eligible = fullWl.slice();
  if (sameDay) {
    var _ci = window._presencaViva(t), _ab = t.absent || {};
    // Presença/ausência são MAPAS POR UID (t.checkedIn/t.absent). Passa a ENTRADA, não a
    // string: `_idMapKey` extrai o uid dela e casa pela chave certa. Passar texto obrigava
    // o mapa a ser consultado por nome — que é justamente o que a entrada strippada não tem.
    eligible = eligible.filter(function (n) {
      var alvo = (typeof window._wlEntryByKey === 'function') ? (window._wlEntryByKey(t, n) || n) : n;
      return window._idMapHas(t, _ci, alvo) && !window._idMapHas(t, _ab, alvo);
    });
  }
  if (eligible.length < 4) return 0;
  var rounds = t.rounds || [];
  var colIdx = -1;
  for (var ci = rounds.length - 1; ci >= 0; ci--) {
    var r = rounds[ci];
    if (!r || r.round !== roundNum || !Array.isArray(r.monarchGroups)) continue;
    var sample = (r.matches || [])[0];
    var rcat = sample ? (sample.category || null) : null;
    if ((category || null) !== (rcat || null)) continue;
    colIdx = ci; break;
  }
  if (colIdx === -1) return 0;
  var col = rounds[colIdx];
  var ts = (det && det.ts != null) ? det.ts : Date.now();   /* 2.2: carimbo da operação quando a CF injeta; Date.now() nos demais chamadores */
  // (3) A ORDEM É A DA FILA — quem espera há mais tempo entra primeiro (v1.7.55).
  //
  // Aqui havia `_plainShuffle(eligible)`. Isso contradiz o cânone de que a espera é uma
  // FILA com ordem declarada (v1.6.88: "quem leva W.O. vai pro FIM; quem assume a vaga é o
  // PRIMEIRO dela") — e aparece na prática: no Confra, com 3 homens na fila e 1 vaga
  // masculina pela proporção 25/75, o embaralho deu a vaga ao SEGUNDO da fila e deixou o
  // primeiro esperando. O dono, olhando a mesma fila: _"deveria ter formado novo grupo com
  // Paulo Oriente, danielacsimao, Carol Capucho e Nádia"_ — Paulo é justamente o primeiro.
  //
  // Não se perde sorteio nenhum: em Rei/Rainha os 4 do grupo jogam TODOS contra todos em
  // duplas rotativas (AB×CD, AC×BD, AD×BC), então a ordem dentro do grupo não altera um
  // jogo sequer — ela só decidia QUEM ENTRAVA, e isso numa fila é antiguidade, não sorte.
  // O planejador da proporção preserva a ordem dentro de cada balde de gênero, então
  // manter a ordem aqui basta.
  var used = [];
  var formed = 0;
  var _n2uMapWl = _buildNameToUid(t); // v4.4.115: identidade por uid nos jogos formados da espera
  // ── v1.7.3 — GRUPO NOVO DA ESPERA NÃO FECHA COM MAIS DE 1 HOMEM ────────────────
  // Regra do dono (ago/2026): "precisamos manter a situação de não fechar um novo grupo,
  // pelo menos por enquanto, com mais de 1 homem no mesmo grupo" — o motivo é evitar que
  // 4 homens atrasados formem um grupo mais forte e levem vantagem EM CIMA DO ATRASO.
  // O sorteio inicial já garantiu isso pelo modo EQUILIBRADO; esta função era o único
  // caminho que ainda montava grupo às cegas (`_plainShuffle` + `splice(0,4)`).
  //
  // GÊNERO VEM DO PERFIL, POR UID: a entrada da espera é strippada (`gender` está em
  // _PROFILE_FIELDS desde a v1.3.52), então ler da entrada devolveria vazio sempre.
  //
  // v1.7.16 — SEM GÊNERO DETERMINADO, NÃO ENTRA EM GRUPO. Regra do dono (ago/2026, depois
  // do incidente do "R1 Grupo B2" no Confra): "sem gênero determinado tem que travar. não
  // pode assumir nem ser homem, nem ser mulher."
  //
  // Isto REVOGA a regra anterior ("desconhecido não conta como homem", v1.7.3) — ela era
  // literalmente a porta pela qual o grupo errado fechou. INCIDENTE MEDIDO: o B2 saiu com
  // `playersUids: [null,null,null,null]` e 3 homens. A causa não foi o cálculo do teto: era
  // `_isHomem` resolvendo o gênero por um mapa nome→uid (`_buildNameToUid`) que NÃO cobre
  // entrada strippada (só-uid, sem nome gravado) nem cache de perfil frio — dois dos quatro
  // tinham se inscrito minutos antes. O mapa saiu vazio, `_isHomem` devolveu false pra TODO
  // MUNDO (inclusive pra quem tem gender:'masculino' no perfil), H=0, e o teto de 1 homem
  // nunca chegou a ser testado. Com o mapa funcionando o grupo JÁ não teria fechado
  // (max(0,4-2)=2 > min(2,1)=1) — faltava enxergar, não calcular.
  //
  // Por isso o gênero agora é DECLARADO OU NADA, e "nada" sai do pool: uid que não resolve,
  // perfil ausente, cache frio e campo em branco caem todos no mesmo balde e ESPERAM. A
  // pessoa não perde o lugar na fila (não entra em `used`, então nada a remove da espera);
  // quem corrige o gênero é o organizador pela Análise de Inscritos, que desde a v1.7.2
  // enxerga a lista de espera. Falso-bloqueio é incômodo; grupo desequilibrado fechado em
  // cima de um palpite é irreversível depois que a rodada começa.
  //
  // NÃO DEU PRA FECHAR RESPEITANDO A REGRA ⇒ NÃO FECHA. A fila continua esperando, que é
  // literalmente o pedido — nunca montar o grupo "errado" só pra não deixar gente parada.
  // v1.7.4: a regra virou TOGGLE do organizador (`t.wlGroupBalance`), no box da Lista de
  // espera. 'equilibrado' (DEFAULT) = teto de 1 homem; 'livre' = sem teto, comportamento
  // anterior à 1.7.3. Default equilibrado porque foi o pedido do dono ("pelo menos por
  // enquanto") — desligar é escolha explícita, não estado inicial.
  // v1.7.16: a regra virou PROPORÇÃO configurável (gender-ratio-core.js), consumida também
  // pelo sorteio inicial equilibrado — uma versão só pros dois caminhos.
  //   sorteio LIVRE     → sem proporção e sem regra de gênero (forma na ordem);
  //   sorteio EQUILIBRADO → proporção (50/50 · 25/75 · 75/25) + toggle "Travar proporção".
  var _sorteioLivre = (typeof window._drawModeIsLivre === 'function') ? window._drawModeIsLivre(t) : false;
  var _ratioAtual = (typeof window._ratioForPhase === 'function') ? window._ratioForPhase(t, null, category) : '';
  var _ratioTravada = (typeof window._ratioIsLocked === 'function') ? window._ratioIsLocked(t) : true;
  // ENTRADA DA FILA PELA CHAVE (v1.7.61). A fila trabalha em CHAVES — uid de quem tem
  // conta, nome só de quem não tem. Antes estes mapas eram indexados por NOME, montados a
  // partir de `_pName(e)`; com a entrada strippada (só uid, desde a v1.3.52) o `_pName`
  // devolve o rótulo "Jogador sem perfil (XXXX)", que não é identidade de ninguém — daí o
  // gênero nunca resolver e NENHUM grupo fechar. Ver waitlist-core.js.
  var _wlEntryPorChave = {};
  (function () {
    var q = (typeof window._getWaitlist === 'function') ? (window._getWaitlist(t) || []) : [];
    q.forEach(function (e) {
      if (!e || typeof e !== 'object') return;
      var k = (typeof window._wlKey === 'function') ? window._wlKey(e) : '';
      if (k && !_wlEntryPorChave[k]) _wlEntryPorChave[k] = e;
    });
  })();
  var _entradaDe = function (k) {
    return _wlEntryPorChave[k] ||
      ((typeof window._wlEntryByKey === 'function') ? window._wlEntryByKey(t, k) : null);
  };
  // uid da chave: a chave JÁ É o uid quando a pessoa tem conta. O mapa do elenco só
  // socorre o caso legado em que a chave ainda é um nome de alguém COM conta.
  var _uidDaFila = function (k) {
    var e = _entradaDe(k);
    if (e && e.uid) return String(e.uid);
    return (_n2uMapWl && _n2uMapWl[k]) || null;
  };
  // Nome de EXIBIÇÃO — nunca identidade. Só serve pra montar o grupo e pintar a tela.
  var _nomeDe = function (k) {
    return (typeof window._wlDisplayName === 'function') ? window._wlDisplayName(t, k) : String(k || '');
  };
  // DECLARADO OU NADA: '' significa "não sei" e NUNCA é tratado como um gênero.
  //
  // Lê pela ENTRADA (`_pGender`), não por `_genderForUid` direto, porque os dois lados
  // guardam o gênero em lugares diferentes e a regra tem que valer nos dois
  // ([[feedback_functions_must_mirror_app]]): no CLIENTE `_pGender` resolve uid→perfil
  // e cai em `p.gender`; no SERVIDOR `_genderForUid` é um STUB que devolve '' sempre
  // (functions-autodraw/draw-core.js) e quem resolve é `_enrichParticipantsFromProfiles`,
  // que escreve `p.gender` nas entradas de standbyParticipants/waitlist ANTES do motor.
  // Ler só por uid deixaria a regra desligada no servidor (era o caso antes da v1.7.16)
  // ou, agora que desconhecido trava, bloquearia TODA formação lá.
  // ⚠️ NÃO usar window._canonGender aqui: o MESMO nome tem contratos DIFERENTES nos dois
  // lados — no cliente (store.js) devolve prefixo de CATEGORIA ('Masc'/'Fem'/'Misto'/'none')
  // e no servidor (draw-core.js) devolve o gênero ('masculino'/'feminino'). Normalizar por
  // ela fazia 'masculino' virar 'Masc', falhar a comparação e BLOQUEAR TODA formação.
  // A normalização aqui é por prefixo, que vale igual nos dois.
  var _generoDe = function (nm) {
    var e = _entradaDe(nm), u = _uidDaFila(nm);
    var g = '';
    if (e && typeof window._pGender === 'function') g = String(window._pGender(e) || '');
    if (!g && e && e.gender) g = String(e.gender);
    if (!g && u && typeof window._genderForUid === 'function') g = String(window._genderForUid(u) || '');
    g = g.trim().toLowerCase();
    if (g.indexOf('masc') === 0 || g === 'm' || g === 'male' || g === '♂') return 'masculino';
    if (g.indexOf('fem') === 0 || g === 'f' || g === 'female' || g === '♀') return 'feminino';
    return '';
  };
  // uid nos slots dos jogos formados: mapa do elenco + o da fila (é o que faltava no B2,
  // que saiu com playersUids todos nulos e virou jogo apontando pra ninguém).
  var _n2uFinal = {};
  Object.keys(_n2uMapWl || {}).forEach(function (k) { _n2uFinal[k] = _n2uMapWl[k]; });
  // nome de exibição → uid, pra que _buildMonarchGroup grave playersUids certo. A fonte
  // é a CHAVE (uid), não o nome: o nome aqui é derivado, nunca o contrário.
  Object.keys(_wlEntryPorChave).forEach(function (k) {
    var u = _uidDaFila(k); if (!u) return;
    var nm = _nomeDe(k); if (nm && !_n2uFinal[nm]) _n2uFinal[nm] = u;
  });
  // PLANEJA TODOS OS GRUPOS DE UMA VEZ — nunca um de cada vez.
  //
  // O guloso anterior ("pega os 4 primeiros que cabem, pula quem estoura a cota") PERDIA
  // grupo: ele gastava os não-homens no primeiro grupo e sobrava um pool só de homens que
  // não fechava. Medido: com 2 homens + 6 não-homens na fila, 21% das ordens de embaralho
  // formavam UM grupo em vez de dois — 4 pessoas ficavam esperando à toa, existindo divisão
  // válida. Era essa a intermitência de `tests/grupo-espera-max-1-homem.test.js` (~20% de
  // falha no cenário "2 homens + 6 mulheres"), que denunciava o defeito e não um teste ruim.
  //
  // Agora: descobre quantos grupos G são viáveis e RESERVA os homens antes de preencher.
  // Com h homens usados e G grupos, precisa de h <= min(H, G*MAX) (teto por grupo) e de
  // 4G-h <= N não-homens pra completar — logo G é viável quando max(0, 4G-N) <= min(H, G*MAX).
  // A ordem do embaralho é preservada dentro de cada balde, então o sorteio segue sorteio.
  // A DIVISÃO mora no núcleo puro (gender-ratio-core.js). Aqui só se traduz o pool de
  // NOMES da fila para {key, gênero, vaga} e se devolve os grupos. O núcleo é o mesmo que
  // o sorteio inicial equilibrado usa — mudou lá, mudou nos dois.
  var _planGrupos = function (pool) {
    // Sorteio LIVRE: nem proporção nem gênero entram na conta — forma na ordem sorteada.
    if (_sorteioLivre || typeof window._planGroupsByRatio !== 'function') {
      var gs = [];
      for (var i = 0; i + 4 <= pool.length; i += 4) gs.push(pool.slice(i, i + 4));
      return gs;
    }
    var res = window._planGroupsByRatio(pool.map(function (n) {
      var e = _entradaDe(n);
      return { key: n, gender: _generoDe(n), wildcard: !!(e && e.isPlaceholder) };
    }), { ratio: _ratioAtual, locked: _ratioTravada, size: 4 });
    return res.groups || [];
  };
  _planGrupos(eligible).forEach(function (grp) {
    // PORTA (v1.7.17): com a proporção TRAVADA o grupo só nasce se a composição REAL
    // atender a regra. Regra do dono: "não quero que coloque 4 num grupo para depois
    // perceber que quebrou a regra". O planejador já devolve grupos válidos — isto existe
    // pra que NENHUM caminho (nem uma falha de resolução de gênero como a que produziu o
    // "R1 Grupo B2") consiga criar um grupo torto. Na dúvida, NÃO cria.
    if (_ratioTravada && !_sorteioLivre && _ratioAtual &&
        typeof window._groupMeetsRatio === 'function') {
      var _comp = grp.map(function (n) {
        var e = _entradaDe(n);
        return { gender: _generoDe(n), wildcard: !!(e && e.isPlaceholder) };
      });
      if (!window._groupMeetsRatio(_comp, _ratioAtual)) {
        try { (window._warn || function(){})('[proporção] grupo recusado na porta (não atende ' + _ratioAtual + '):', grp); } catch (e) {}
        return;
      }
    }
    var gi = (col.monarchGroups || []).length;
    // A chave é a identidade; o NOME é derivado dela só agora, pra montar o grupo. Assim
    // `players` sai com o nome VIVO da pessoa e `playersUids` com o uid — e trocar de nome
    // depois não desfaz nada, porque nada foi indexado pelo nome.
    var _nomes = grp.map(_nomeDe);
    grp.forEach(function (k, i) { var u = _uidDaFila(k); if (u) _n2uFinal[_nomes[i]] = u; });
    var g = _buildMonarchGroup({ roundNum: roundNum, roundIndex: colIdx, gi: gi, players: _nomes, category: category, ts: ts, idTag: 'wl', idExtra: '-' + formed, nameToUid: _n2uFinal });
    col.monarchGroups.push(g);
    col.matches = (col.matches || []).concat(g.matches);
    grp.forEach(function (n) { used.push(n); });
    formed++;
  });
  // remove os usados de TODAS as fontes da espera (monarch + standby + waitlist);
  // não-presentes e a sobra permanecem na fila monarch desta categoria.
  if (used.length) {
    // Sai da espera pela CHAVE: uid de quem tem conta, nome só do informal. Remover por
    // nome deixava na fila quem não tinha nome gravado — a pessoa jogava E continuava
    // esperando, que é o fantasma que o cânone da espera proíbe.
    used.forEach(function (k) {
      if (typeof window._removeFromWaitlistByKey === 'function') window._removeFromWaitlistByKey(t, k);
      else if (typeof window._removeFromWaitlist === 'function') window._removeFromWaitlist(t, k);
    });
    _setMonarchWaitlist(t, category, fullWl.filter(function (n) { return used.indexOf(n) === -1; }));
  }
  if (formed > 0 && typeof _recordOpponentHistory === 'function') {
    try { _recordOpponentHistory(t, col.monarchGroups.slice(-formed), category); } catch (e) {}
  }
  return formed;
};

// v3.1.22: dispara a formação de novos grupos Rei/Rainha a partir da LISTA DE ESPERA
// completa — inclui a inscrição tardia (que cai em standbyParticipants/waitlist) além
// da fila monarch. Faz a ponte standby → fila do Rei/Rainha e chama a formação canônica
// (expand + presença mesmo-dia + sorteio, dentro de _tryFormMonarchWaitlistGroups).
// Idempotente: sem 4 elegíveis → forma 0 (sem efeito). Retorna nº de grupos formados.
window._expandMonarchFromWaitlist = function (t) {
  if (!t) return 0;
  var _rotativaAqui = typeof window._faseCorrenteUsaEntradasRotativas === 'function'
    ? window._faseCorrenteUsaEntradasRotativas(t)
    : !!(window._isLigaFormat && window._isLigaFormat(t));
  var _monarchAqui = typeof window._motorDaFaseUsaReiRainha === 'function'
    ? window._motorDaFaseUsaReiRainha(t)
    : t.ligaRoundFormat === 'rei_rainha';
  if (!_rotativaAqui || !_monarchAqui) return 0;
  if (typeof window._expandFormationAllowed === 'function' && !window._expandFormationAllowed(t)) return 0;
  var rounds = t.rounds || [];
  var target = null;
  for (var i = rounds.length - 1; i >= 0; i--) {
    var r = rounds[i];
    if (r && Array.isArray(r.monarchGroups) && r.monarchGroups.length) { target = r; break; }
  }
  if (!target) return 0;
  var roundNum = target.round;
  // QUEM JÁ JOGA nesta rodada não volta pra fila. Indexado por UID (playersUids, que o
  // motor grava desde a v4.4.115); o nome só entra pro slot que NÃO tem uid — o informal
  // digitado à mão, onde o nome é a única identidade que existe. Antes isto era só por
  // nome, e com a entrada strippada o nome não resolvia: a mesma pessoa era re-enfileirada
  // enquanto já estava jogando.
  var inGroup = {};
  (target.monarchGroups || []).forEach(function (g) {
    if (!g) return;
    (g.playersUids || []).forEach(function (u) { if (u) inGroup[String(u)] = 1; });
    (g.players || []).forEach(function (n, i) {
      var u = (g.playersUids || [])[i];
      if (u) return;                                   // com uid já foi indexado acima
      var nm = String(n || '').trim();
      if (nm) inGroup[nm.toLowerCase()] = 1;
    });
  });
  // ── A FILA É DA CATEGORIA DA RODADA, NUNCA DA CATEGORIA DA INSCRIÇÃO (v1.7.55) ────
  // BUG MEDIDO (dono, 06/ago/2026, Confra): 6 pessoas na espera — 3 homens e 3 mulheres,
  // TODAS com gênero no perfil — e nenhum grupo se formava, com a proporção 25/75 travada
  // (1 homem + 3 mulheres) tendo exatamente UMA divisão possível. Rodando o motor REAL
  // contra o doc REAL: **0 grupos**, e a fila saía partida em `Masc_C:3`, `_default_:2`,
  // `Fem_D:1` — NENHUMA chegando aos 4 do `if (fullWl.length < 4) return 0`.
  //
  // A ponte enfileirava cada pessoa na fila da categoria gravada NA INSCRIÇÃO DELA. Só que
  // essa categoria é rótulo de HABILIDADE/gênero do inscrito ("Masc C", "Fem D") — não uma
  // divisão do torneio. Os 28 grupos e os 87 jogos da rodada estão TODOS **sem categoria**:
  // o Confra é categoria única, sorteio misto. Ou seja, a fila se partia em três por um
  // critério que a rodada não usa, e cada pedaço esperava para sempre.
  //
  // Havia um SEGUNDO bloqueio somado, que sozinho já impediria: `_tryFormMonarchWaitlistGroups`
  // procura a coluna da rodada cuja categoria bate (`(category||null) !== (rcat||null)`).
  // Com a rodada em `null`, formar para "Masc C" nunca acharia coluna (`colIdx === -1`) —
  // então mesmo 4 homens Masc C na fila NÃO formariam grupo. Chavear pela rodada mata os dois.
  //
  // REGRA: a fila é chaveada pela categoria em que a pessoa REALMENTE entraria, que é a da
  // rodada-alvo. Quando a rodada não segmenta (uma categoria só — inclusive "nenhuma"),
  // todo mundo vai para essa fila. Só num torneio segmentado DE VERDADE (rodada com mais de
  // uma categoria) a categoria da pessoa volta a valer — ali ela é divisão real, e misturar
  // seria pior que esperar.
  var _catsDaRodada = {};
  (target.monarchGroups || []).forEach(function (g) {
    _catsDaRodada[_monarchWaitKey(g && g.category)] = (g && g.category) || null;
  });
  (target.matches || []).forEach(function (m) {
    if (m && !m.isSitOut) _catsDaRodada[_monarchWaitKey(m.category)] = m.category || null;
  });
  var _chavesRodada = Object.keys(_catsDaRodada);
  var _rodadaSegmentada = _chavesRodada.length > 1;
  var _catUnicaDaRodada = _chavesRodada.length ? _catsDaRodada[_chavesRodada[0]] : null;

  // ponte: indivíduos em standbyParticipants/waitlist → fila monarch da categoria da RODADA.
  var cats = {};
  // Guarda a ENTRADA original de quem veio da espera, por nome. É ela que vira INSCRITO
  // quando o grupo se forma — ver o bloco "vira INSCRITO" no fim desta função.
  var _daEspera = {};
  var bridge = function (e) {
    // CHAVE, não nome: uid de quem tem conta, nome só de quem não tem. Ler por `_pName`
    // aqui era o defeito — entrada strippada devolvia o rótulo "Jogador sem perfil (XXXX)",
    // que não é identidade de ninguém e envenenava a fila (v1.7.61).
    var nm = (typeof window._wlKey === 'function') ? window._wlKey(e) : '';
    if (!nm) return;
    // Dupla pré-formada não entra: o Rei/Rainha forma grupo de 4 INDIVÍDUOS.
    if (nm.indexOf(' / ') !== -1) return;
    if (inGroup[nm] || inGroup[nm.toLowerCase()]) return;   // já joga nesta rodada
    _daEspera[nm] = e;
    var cat = (e && (e.category || (Array.isArray(e.categories) && e.categories[0]))) || null;
    // A categoria da inscrição só governa a fila quando a RODADA de fato separa por
    // categoria E aquela categoria existe nela. Fora disso, a fila é a da rodada.
    if (!_rodadaSegmentada || _chavesRodada.indexOf(_monarchWaitKey(cat)) === -1) {
      cat = _rodadaSegmentada ? cat : _catUnicaDaRodada;
    }
    var wl = window._getMonarchWaitlist(t, cat);
    if (wl.indexOf(nm) === -1) { wl.push(nm); _setMonarchWaitlist(t, cat, wl); }
    // Resíduo: quem já tinha sido enfileirado sob a chave ERRADA (por uma versão anterior
    // desta ponte) sai de lá. Nome duplicado em duas chaves faz a mesma pessoa ser contada
    // e sorteada duas vezes — é o "fantasma" que o cânone da espera manda evitar.
    var _chaveCerta = _monarchWaitKey(cat);
    Object.keys(t.monarchWaitlist || {}).forEach(function (k) {
      if (k === _chaveCerta || !Array.isArray(t.monarchWaitlist[k])) return;
      // Compara NORMALIZADO: a mesma pessoa pode estar na outra chave pelo NOME legado
      // enquanto aqui ela já é uid. Sem normalizar, a duplicata sobrevive à limpeza.
      t.monarchWaitlist[k] = t.monarchWaitlist[k].filter(function (x) {
        var xk = (typeof window._wlNormalizeKey === 'function') ? window._wlNormalizeKey(t, x) : String(x || '').trim();
        return xk !== nm;
      });
    });
    cats[_monarchWaitKey(cat)] = cat || null;
  };
  (Array.isArray(t.standbyParticipants) ? t.standbyParticipants : []).forEach(bridge);
  (Array.isArray(t.waitlist) ? t.waitlist : []).forEach(bridge);
  // as categorias da própria rodada também entram (a fila monarch pode já ter gente).
  // Pela MESMA chave normalizada do `_getMonarchWaitlist` — usar a categoria crua aqui
  // criava uma segunda entrada pra mesma fila quando o nome tem espaço ("Masc C" ×
  // "Masc_C") e a formação rodava duas vezes sobre listas diferentes.
  _chavesRodada.forEach(function (k) { cats[k] = _catsDaRodada[k]; });
  var formed = 0;
  Object.keys(cats).forEach(function (k) {
    try { formed += (window._tryFormMonarchWaitlistGroups(t, cats[k], roundNum) || 0); } catch (e) {}
  });

  // ── QUEM ENTROU NA CHAVE VIRA INSCRITO (v1.5.28) ────────────────────────────────
  // BUG MEDIDO (dono, 27/jul, Confra SB, tour_1785146858717_sb): 4 placeholders foram
  // adicionados, formaram um grupo Rei/Rainha e estavam JOGANDO 3 jogos — mas o card
  // dizia 104 INSCRITOS em vez de 108. No doc: `participants` com 104 (103 uid + 1
  // fictício), `standbyParticipants` VAZIO, e os "Jogador 01..04" só dentro de
  // `rounds[].monarchGroups`.
  //
  // Causa: esta função é só uma PONTE — leva o nome da espera para a fila monarch e
  // forma o grupo. Ela nunca gravou ninguém em `t.participants`, e o
  // `_sanitizeWaitlistVsGroups` (wlClean) depois remove da espera quem já está em
  // grupo. Resultado: a pessoa joga, sai da espera e NUNCA vira inscrita — órfã de
  // roster ([[project_formed_pair_roster_orphan]]).
  //
  // O cânone é "INSCRITOS = participants[]. Ponto." (store.js). Então quem passou a
  // ocupar um lugar na chave tem de estar no roster — senão a contagem, a Análise de
  // Inscritos e a presença enxergam menos gente do que está em quadra.
  if (formed > 0) {
    // Quem está em grupo AGORA, na MESMA chave que `_daEspera` usa (uid quando há conta,
    // nome só pro informal). Antes era só nome minúsculo, e com a entrada strippada o
    // casamento falhava: a pessoa entrava na chave e NÃO virava inscrita.
    var _agora = {};
    (target.monarchGroups || []).forEach(function (g) {
      if (!g) return;
      (g.players || []).forEach(function (n, i) {
        var u = (g.playersUids || [])[i];
        if (u) { _agora[String(u)] = 1; return; }
        var s2 = String(n == null ? '' : n).trim();
        if (!s2 || s2.indexOf(' / ') !== -1) return;    // só indivíduos
        _agora[s2] = 1;
        _agora[s2.toLowerCase()] = 1;
      });
    });
    if (!Array.isArray(t.participants)) t.participants = t.participants ? Object.values(t.participants) : [];
    // dedup por uid quando há (cânone), por nome quando é fictício/vaga
    var _jaUid = {}, _jaNome = {};
    t.participants.forEach(function (p) {
      ((typeof window._participantUids === 'function') ? window._participantUids(p) : []).forEach(function (u) { _jaUid[String(u)] = 1; });
      var s = String(window._pName ? window._pName(p, '') : ((p && (p.displayName || p.name)) || '')).trim();
      if (s) _jaNome[s.toLowerCase()] = 1;
    });
    // Só quem veio da espera NESTA passagem: é a entrada original, com uid, categoria e
    // contato preservados. Nada é inventado a partir do nome.
    Object.keys(_daEspera).forEach(function (k) {
      if (!_agora[k]) return;                      // não entrou em grupo agora
      var e = _daEspera[k];
      var us = (typeof window._participantUids === 'function') ? window._participantUids(e) : [];
      if (us.some(function (u) { return _jaUid[String(u)]; })) return;
      if (_jaNome[k]) return;
      t.participants.push(e);
      us.forEach(function (u) { _jaUid[String(u)] = 1; });
      _jaNome[k] = 1;
    });
    // e sai da espera: está na chave XOR na espera, nunca nos dois
    var _fora = function (arr) {
      return (Array.isArray(arr) ? arr : []).filter(function (e) {
        var k2 = (typeof window._wlKey === 'function') ? window._wlKey(e) : '';
        if (!k2) return true;
        return !(_agora[k2] || _agora[k2.toLowerCase()]);
      });
    };
    t.standbyParticipants = _fora(t.standbyParticipants);
    t.waitlist = _fora(t.waitlist);
  }
  return formed;
};
// Chamado quando um +participante entra num torneio Rei/Rainha com rodada em
// andamento (fase 0): joga o novo na lista de espera da rodada corrente e tenta
// formar grupo. Retorna {added, formed}. Caller salva se added.
window._onParticipantAddedToMonarchRound = function (t, playerName, category) {
  var res = { added: false, formed: 0 };
  if (!t || !playerName) return res;
  var isLiga = typeof window._faseCorrenteUsaEntradasRotativas === 'function'
    ? window._faseCorrenteUsaEntradasRotativas(t)
    : !!(window._isLigaFormat && window._isLigaFormat(t));
  var isMonarch = typeof window._motorDaFaseUsaReiRainha === 'function'
    ? window._motorDaFaseUsaReiRainha(t)
    : t.ligaRoundFormat === 'rei_rainha';
  if (!isLiga || !isMonarch) return res;
  // Nesta política, o inscrito entra no sorteio da próxima rodada; não completa
  // um quarteto depois de a rodada corrente ter sido sorteada.
  if (t.rankingRemainderPolicy === 'lottery_average') return res;
  var rounds = t.rounds || [];
  var target = null;
  for (var i = rounds.length - 1; i >= 0; i--) {
    var r = rounds[i];
    if (!r || !Array.isArray(r.monarchGroups) || !r.monarchGroups.length) continue;
    var sample = (r.matches || [])[0];
    var rcat = sample ? (sample.category || null) : null;
    if ((category || null) !== (rcat || null)) continue;
    target = r; break;
  }
  if (!target) return res;
  var inGroup = (target.monarchGroups || []).some(function (g) { return (g.players || []).indexOf(playerName) !== -1; });
  var wl = window._getMonarchWaitlist(t, category);
  if (inGroup || wl.indexOf(playerName) !== -1) return res;
  wl.push(playerName);
  _setMonarchWaitlist(t, category, wl);
  res.added = true;
  res.formed = window._tryFormMonarchWaitlistGroups(t, category, target.round);
  return res;
};

// v2.7.1: auto-cura — em Rei/Rainha NINGUÉM fica "Sem grupo (recebe média)". Quem
// sobrou do agrupamento por 4 É a lista de espera (entrou primeiro). Converte
// qualquer folga 'remainder' (de sorteios feitos antes da lista de espera existir,
// ou copiados de outro ambiente) em lista de espera no TOPO, remove a partida de
// folga e tenta formar grupo ao juntar 4. Idempotente: sem 'remainder' → no-op.
// Guarda: NÃO mexe no modo "Todos contra todos" (round_robin), onde a folga é
// rodízio agendado legítimo (o jogador joga em outras rodadas), não fila.
window._healMonarchRemainderToWaitlist = function (t) {
  if (!t || !Array.isArray(t.rounds)) return false;
  if (t.rankingRemainderPolicy === 'lottery_average') return false;
  var _rotativaAqui = typeof window._faseCorrenteUsaEntradasRotativas === 'function'
    ? window._faseCorrenteUsaEntradasRotativas(t)
    : !!(window._isLigaFormat && window._isLigaFormat(t));
  var _monarchAqui = typeof window._motorDaFaseUsaReiRainha === 'function'
    ? window._motorDaFaseUsaReiRainha(t)
    : t.ligaRoundFormat === 'rei_rainha';
  if (!_rotativaAqui || !_monarchAqui) return false;
  if (t.ligaDrawMode === 'round_robin') return false; // rodízio agendado, não fila
  var changed = false;
  var touchedCats = {};
  var _isRem = function (m) { return m && m.isSitOut && m.sitOutReason !== 'inactive' && m.sitOutReason !== 'wo'; };
  t.rounds.forEach(function (col) {
    if (!col || col.format !== 'rei_rainha' || !Array.isArray(col.matches)) return;
    var rem = col.matches.filter(_isRem);
    if (!rem.length) return;
    var byCat = {};
    rem.forEach(function (m) {
      var ck = _monarchWaitKey(m.category || null);
      (byCat[ck] = byCat[ck] || { cat: (m.category || null), names: [] }).names.push(m.p1);
    });
    Object.keys(byCat).forEach(function (ck) {
      var cat = byCat[ck].cat;
      var names = byCat[ck].names.filter(Boolean);
      var wl = window._getMonarchWaitlist(t, cat);
      // remainder entrou primeiro → vai pra frente da fila (dedup)
      var merged = names.concat(wl.filter(function (n) { return names.indexOf(n) === -1; }));
      _setMonarchWaitlist(t, cat, merged);
      touchedCats[ck] = { cat: cat, round: col.round };
    });
    col.matches = col.matches.filter(function (m) { return !_isRem(m); });
    changed = true;
  });
  if (changed) {
    Object.keys(touchedCats).forEach(function (ck) {
      var tc = touchedCats[ck];
      try { window._tryFormMonarchWaitlistGroups(t, tc.cat, tc.round); } catch (e) {}
    });
  }
  return changed;
};

// Rei/Rainha é MODO INDIVIDUAL (parceiro rotativo): entrada-TIME (casal/dupla pré-formada)
// é DECOMPOSTA nos MEMBROS — cada PESSOA é um jogador do sorteio (fix Confra; sem isto o
// gerador juntava 2 duplas num "time de 4"). Decomposição ESTRUTURAL (participants[]/
// p1Name+p2Name — nunca split de "/" no nome, ver project_dupla_entry_structural_not_slash).
// Mora na FUNÇÃO (não no render) pra valer no cliente, na Rodada Extra e no autoDraw da CF.
function _monarchIndividuals(t, names) {
  var byLabel = {};
  (Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {})).forEach(function (p) {
    if (!p || typeof p !== 'object') return;
    var mem = null;
    if (Array.isArray(p.participants) && p.participants.length > 1) {
      mem = p.participants.map(function (x) { return (typeof x === 'string') ? x : (x && (x.displayName || x.name)) || ''; }).filter(Boolean);
    } else if ((p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name)) {
      mem = [(window._displayNameForUid ? window._displayNameForUid(p.p1Uid, p.p1Name) : (p.p1Name || p.p1Uid || '')), (window._displayNameForUid ? window._displayNameForUid(p.p2Uid, p.p2Name) : (p.p2Name || p.p2Uid || ''))].filter(Boolean);
    }
    if (!mem || mem.length < 2) return;
    var label = (typeof window._entryDisplayName === 'function') ? window._entryDisplayName(p)
      : (((p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name)) ? ((p.p1Name || p.p1Uid || '') + ' / ' + (p.p2Name || p.p2Uid || '')) : (p.displayName || p.name || mem.join(' / ')));
    if (label) byLabel[label] = mem;
  });
  var seen = {}, out = [];
  (names || []).forEach(function (nm) {
    (byLabel[nm] || [nm]).forEach(function (one) { if (one && !seen[one]) { seen[one] = 1; out.push(one); } });
  });
  return out;
}

// Gênero de um jogador pelo NOME, na ordem em que a verdade é mais confiável:
// o uid (perfil vivo) → o que está gravado na inscrição → nada.
function _monarchGenderOf(t, nome) {
  var alvo = String(nome || '').trim().toLowerCase();
  if (!alvo) return '';
  var parts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i]; if (!p) continue;
    /* ⛔ A DECISÃO MARCADA DO ORGANIZADOR VEM ANTES DO PERFIL (23/set/2026) — e aqui ela decide a
     * COROA. As portas do sorteio pararam de empurrar gênero ao perfil de terceiro, então a decisão
     * vive no inscrito com `genderSource`/`pNGenderSource`. Sem esta preferência, Rei/Rainha
     * continuaria coroando pelo gênero do perfil e a decisão não valeria onde mais aparece.
     * ⛔ `misto` nunca é gênero de pessoa: é categoria. */
    var _GEN_OK = { feminino: 1, masculino: 1, outro: 1 };
    var _decidido = function (obj, campo, fonte) {
      return (obj && obj[fonte] === 'organizador' && _GEN_OK[obj[campo]] === 1) ? obj[campo] : '';
    };
    var cands = [
      { n: p.displayName || p.name, uid: p.uid, g: p.gender, dec: _decidido(p, 'gender', 'genderSource') },
      { n: p.p1Name, uid: p.p1Uid, g: p.p1Gender || p.gender,
        dec: _decidido(p, 'p1Gender', 'p1GenderSource') || _decidido(p, 'gender', 'genderSource') },
      { n: p.p2Name, uid: p.p2Uid, g: p.p2Gender || p.gender,
        dec: _decidido(p, 'p2Gender', 'p2GenderSource') || _decidido(p, 'gender', 'genderSource') }
    ];
    for (var k = 0; k < cands.length; k++) {
      var c = cands[k];
      var nm = (c.n && typeof window._displayNameForUid === 'function') ? window._displayNameForUid(c.uid, c.n) : c.n;
      if (!nm || String(nm).trim().toLowerCase() !== alvo) continue;
      /* ⛔ DECIDIDO PELO ORGANIZADOR VENCE: só depois dele vem o perfil, e por último o campo solto. */
      var g = c.dec || (c.uid && typeof window._genderForUid === 'function' && window._genderForUid(c.uid)) || c.g || '';
      g = String(g).toLowerCase().trim();
      // "misto" é CATEGORIA, não gênero de pessoa — não serve pra equilibrar nada.
      if (g.indexOf('misto') === 0) return '';
      if (g.indexOf('f') === 0) return 'f';
      if (g.indexOf('m') === 0) return 'm';
      return '';
    }
  }
  return '';
}

// Espalha a MINORIA de gênero pelos grupos de 4, por troca. Devolve a lista reordenada.
// Melhor esforço e determinístico: percorre os grupos com excesso e troca com os que
// ainda não têm ninguém da minoria. Não conhece "homem" nem "mulher" — só quem é minoria.
function _spreadMinorityGender(t, lista, numGroups) {
  var gen = {}, cF = 0, cM = 0;
  lista.forEach(function (n) { var g = _monarchGenderOf(t, n); gen[n] = g; if (g === 'f') cF++; else if (g === 'm') cM++; });
  if (!cF || !cM) return lista;                       // um gênero só (ou nenhum sabido) → nada a fazer
  var min = (cM <= cF) ? 'm' : 'f';
  var G = [];
  for (var i = 0; i < numGroups; i++) G.push(lista.slice(i * 4, i * 4 + 4));
  var sobra = lista.slice(numGroups * 4);             // não entra em grupo nenhum
  function qtd(g) { return g.filter(function (n) { return gen[n] === min; }).length; }
  // NIVELA: enquanto o grupo mais cheio tiver 2 a mais que o mais vazio, move um.
  // Uma regra só, que cobre os dois casos que o dono descreveu: com MENOS minoria que
  // grupos, ninguém fica com 2 enquanto houver grupo com 0; com MAIS minoria que grupos,
  // todo grupo recebe 1 antes de qualquer um receber 2 (e assim por diante). Para quando
  // a diferença é no máximo 1 — daí não existe troca que melhore.
  // Antes daqui a busca era "primeiro grupo com 2+" × "primeiro com 0", o que dava certo
  // no papel mas parava cedo quando a distribuição já vinha quase boa. Agora é sempre o
  // MAIOR contra o MENOR: não há como sobrar um grupo com 2 e outro com 0.
  for (var passo = 0; passo < numGroups * 8; passo++) {
    var hi = 0, lo = 0;
    for (var a = 1; a < G.length; a++) {
      if (qtd(G[a]) > qtd(G[hi])) hi = a;
      if (qtd(G[a]) < qtd(G[lo])) lo = a;
    }
    if (qtd(G[hi]) - qtd(G[lo]) < 2) break;           // já está o mais parelho possível
    var iM = G[hi].findIndex(function (n) { return gen[n] === min; });
    var iO = G[lo].findIndex(function (n) { return gen[n] !== min; });
    if (iM < 0 || iO < 0) break;
    var tmp = G[hi][iM]; G[hi][iM] = G[lo][iO]; G[lo][iO] = tmp;
  }
  return G.reduce(function (acc, g) { return acc.concat(g); }, []).concat(sobra);
}
window._spreadMinorityGender = _spreadMinorityGender;
window._monarchGenderOf = _monarchGenderOf;

window._generateReiRainhaRoundForPlayers = function _generateReiRainhaRoundForPlayers(t, category, _rn, det) {
  det = det || {};
  var standings = _computeStandings(t, category);
  var allPlayers = standings.map(function(s) { return s.name; });
  var isLiga = typeof window._faseCorrenteUsaEntradasRotativas === 'function'
    ? window._faseCorrenteUsaEntradasRotativas(t)
    : !!(window._isLigaFormat && window._isLigaFormat(t));

  // Liga: filter out inactive players and record them as sit-out
  var players = allPlayers;
  var inactiveSitOuts = [];
  if (isLiga) {
    var activeNames = _getActiveLigaPlayers(t);
    players = allPlayers.filter(function(name) { return activeNames[name]; });
    inactiveSitOuts = allPlayers.filter(function(name) { return !activeNames[name]; });
  }
  // decompõe entradas-time nos indivíduos (após o filtro de ativos, que é por entrada)
  players = _monarchIndividuals(t, players);
  var lotteryRemainder = isLiga && t.rankingRemainderPolicy === 'lottery_average';

  if (players.length === 0) return;
  if (players.length < 2 && !lotteryRemainder) {
    window._warn('[bracket-logic] Not enough active players for Rei/Rainha round:', players.length);
    return;
  }
  if (players.length < 4 && !lotteryRemainder) {
    // Not enough for Rei/Rainha groups, fallback to standard pairing
    _generateNextRoundForPlayers(t, category, _rn, det);
    return;
  }

  // v2.5.1: o nº da rodada deriva do MAIOR `round` já existente +1, não da
  // contagem de colunas. Multi-categoria gera 1 coluna por categoria no MESMO
  // sorteio — todas têm que ficar na MESMA rodada (C e D ambas Rodada 1), senão
  // a 2ª categoria virava "Rodada 2". roundIndex (índice físico da coluna)
  // continua = length.
  var roundNum = (typeof _rn === 'number') ? _rn : (((t.rounds || []).reduce(function (mx, c) { return Math.max(mx, (c && c.round) || 0); }, 0)) + 1);
  var ts = (det && det.ts != null) ? det.ts : Date.now();   /* 2.2: carimbo da operação quando a CF injeta; Date.now() nos demais chamadores */
  var catSuffix = category ? '-' + category.replace(/\s+/g, '_') : '';
  var catLabel = category && window._displayCategoryName ? ' (' + window._displayCategoryName(category) + ')' : (category ? ' (' + category + ')' : '');

  if (t.superEight === true) {
    var core = window.ScoreplaceSuperEight;
    if (!core || typeof core.build !== 'function') throw new Error('Motor de oito atletas indisponível.');
    var maxEightRounds = Math.max(1, Math.min(7, parseInt(t.superEightRounds, 10) || 7));
    // As reservas manuais podem ter sido criadas depois da inscrição de uma
    // pessoa real. O nome antigo "Jogador 01" não é a posição dela na fila.
    // Use a mesma ordem canônica exibida nos cards também nos confrontos.
    if (typeof window._enrollQueue === 'function') {
      var eightQueue = window._enrollQueue(t);
      var eightRank = {};
      eightQueue.forEach(function (person, index) { eightRank[String(person.key)] = index + 1; });
      var eightNames = {};
      (Array.isArray(t.participants) ? t.participants : []).forEach(function (person) {
        if (!person || person.isPlaceholder !== true || !person.manualParticipantId) return;
        var rank = eightRank[String(person.manualParticipantId)];
        if (!rank) return;
        eightNames[String(person.displayName || person.name)] = 'Jogador ' + String(rank).padStart(2, '0');
      });
      players = players.map(function (name) { return eightNames[name] || name; });
    }
    if (players.length !== 8 || new Set(players).size !== 8) {
      throw new Error('Esta configuração exige exatamente oito atletas ativos e identificáveis por nome.');
    }
    if (roundNum > maxEightRounds) throw new Error('A agenda configurada para este grupo já terminou.');
    var nameToUid = _buildNameToUid(t);
    if (!t.superEightOrders) t.superEightOrders = {};
    var eightKey = category || '_default_';
    if (!Array.isArray(t.superEightOrders[eightKey])) {
      var eightSeed = players.slice();
      if (t.superEightDrawMode === 'single' || t.superEightDrawMode === 'rounds') {
        var eightRandom = det && typeof det.rnd === 'function' ? det.rnd : Math.random;
        for (var si = eightSeed.length - 1; si > 0; si--) {
          var sj = Math.floor(eightRandom() * (si + 1));
          var swap = eightSeed[si]; eightSeed[si] = eightSeed[sj]; eightSeed[sj] = swap;
        }
      }
      t.superEightOrders[eightKey] = eightSeed.map(function (name) {
        return { uid: nameToUid[name] || null, name: name };
      });
    }
    var ordered = t.superEightOrders[eightKey].map(function (entry) {
      return players.filter(function (name) {
        return entry.uid ? nameToUid[name] === entry.uid : name === entry.name;
      })[0];
    });
    if (ordered.some(function (name) { return !name; }) || new Set(ordered).size !== 8) {
      throw new Error('O elenco de oito atletas mudou durante o ciclo.');
    }
    var scheduleIndex = roundNum - 1;
    if (t.superEightDrawMode === 'rounds') {
      if (!t.superEightRoundOrder) t.superEightRoundOrder = {};
      var chosen = t.superEightRoundOrder[eightKey] || (t.superEightRoundOrder[eightKey] = []);
      if (chosen[scheduleIndex] == null) {
        var available = Array.from({ length: maxEightRounds }, function (_, index) { return index; })
          .filter(function (i) { return chosen.indexOf(i) < 0; });
        var random = det && typeof det.rnd === 'function' ? det.rnd : Math.random;
        chosen[scheduleIndex] = available[Math.floor(random() * available.length)];
      }
      scheduleIndex = chosen[scheduleIndex];
    }
    var scheduled = core.build(ordered, maxEightRounds).rounds[scheduleIndex];
    // Os dois confrontos são jogos da MESMA chave de oito atletas. Um quarteto
    // por jogo não é um grupo classificatório separado.
    var eightMatches = scheduled.map(function (duel, gi) {
      var m = _buildMonarchGroup({ roundNum: roundNum, roundIndex: roundNum - 1,
        gi: gi, players: duel[0].concat(duel[1]), category: category, ts: ts,
        nameToUid: nameToUid }).matches[0];
      m.monarchGroup = 0;
      m.groupName = 'Super 8';
      m.label = 'Rodada ' + roundNum + ' • Jogo ' + (gi + 1);
      return m;
    });
    var eightGroup = { name: 'Super 8', players: ordered.slice(),
      playersUids: ordered.map(function (name) { return nameToUid[name] || null; }),
      superEightLetters: ordered.map(function (name, index) { return { letter: String.fromCharCode(65 + index), name: name, uid: nameToUid[name] || null }; }),
      matches: eightMatches };
    window._appendCanonicalColumn(t, { phase: 'monarch', round: roundNum, status: 'active',
      format: 'rei_rainha', matches: eightMatches, monarchGroups: [eightGroup] });
    return;
  }

  // Torneios novos: ativos sem quarteto folgam por sorteio e recebem a média
  // dinâmica. Torneios antigos conservam a lista de espera que já usavam.
  var remainder = players.length % 4;
  var playingPlayers = players;
  var sitOutPlayers = [];

  if (isLiga) {
    if (lotteryRemainder) {
      var selection = _chooseSitOutPlayers(t, players, remainder, category, det.rnd);
      playingPlayers = selection.playing;
      sitOutPlayers = selection.sitOut;
      _recordSitOut(t, sitOutPlayers, category, 'remainder');
    } else if (remainder > 0) {
      var _prevWl = window._getMonarchWaitlist(t, category).filter(function (n) { return players.indexOf(n) !== -1; });
      var _rest = players.filter(function (n) { return _prevWl.indexOf(n) === -1; });
      var _ordered = _prevWl.concat(_rest);
      playingPlayers = _ordered.slice(0, _ordered.length - remainder);
      _setMonarchWaitlist(t, category, _ordered.slice(_ordered.length - remainder));
    } else {
      _setMonarchWaitlist(t, category, []); // sem sobra → ninguém esperando
    }
  }

  // Formação dos grupos de 4 (groupsBy):
  //   'ranking' (default) = mantém a ordem de classificação/seeding — comportamento legado.
  //   'sorteio'           = embaralha → grupos aleatórios.
  // Liga continuada: a partir da 2ª rodada SEMPRE usa _bestShuffle (evita reencontros),
  // independente do groupsBy — a justiça da rotação vence. groupsBy só decide a 1ª
  // formação (quando ainda não há histórico de adversários).
  var _rrGroupsBy = (t.reiRainhaGroupsBy || 'ranking');
  if (isLiga) {
    var _rrCatKey = (category || '_default_').replace(/\s+/g, '_');
    var _rrN2u = (typeof window._buildNameToUid === 'function') ? window._buildNameToUid(t) : {};
    _migrateOppHistToUid(t, _rrCatKey, _rrN2u); // v4.5.78: legado nome→uid antes de ler
    var rrOpHist = (t.opponentHistory && t.opponentHistory[_rrCatKey]) || {};
    var _hasHist = rrOpHist && Object.keys(rrOpHist).length > 0;
    if (!_hasHist && _rrGroupsBy === 'sorteio') {
      playingPlayers = _plainShuffle(playingPlayers, det.rnd); // 1ª rodada por sorteio
    } else {
      playingPlayers = _bestShuffle(playingPlayers, rrOpHist, 4, 200, _fairnessKeyOf(_rrN2u), det.rnd);
    }
  } else if (_rrGroupsBy === 'sorteio') {
    playingPlayers = _plainShuffle(playingPlayers, det.rnd);
  }

  // Um elenco oficial informado pela organização vale para qualquer torneio
  // deste formato. O campo antigo continua legível nos torneios já publicados.
  var openingSource=t.fmt2?.eliminatoria?.openingGroupSource;
  var officialGroupsByCategory = window._officialOpeningGroups(t);
  var officialGroups = roundNum === 1 && officialGroupsByCategory && officialGroupsByCategory[category];
  if (roundNum === 1 && openingSource==='formed' && !officialGroups)
    throw new Error('Cadastre os grupos oficiais da categoria '+category+' antes de gerar os jogos.');
  if (officialGroups) {
    var officialField = t.officialGroupsByCategory ? 'officialGroupsByCategory' : 'camisOfficialGroups';
    if (!Array.isArray(officialGroups)) throw new Error('Grupos oficiais inválidos em ' + officialField +
      ' do torneio ' + String(t.id || '') + '.');
    var officialOrder = officialGroups.flat();
    var identity = function (name) { return String(name || '').trim().normalize('NFKC').toLocaleLowerCase('pt-BR'); };
    var available = new Map(playingPlayers.map(function (name) { return [identity(name), name]; }));
    if (!Array.isArray(officialGroups) || officialGroups.length !== Math.floor(playingPlayers.length / 4) ||
        officialGroups.some(function (group) { return !Array.isArray(group) || group.length !== 4; }) ||
        officialOrder.length !== playingPlayers.length || available.size !== playingPlayers.length ||
        new Set(officialOrder.map(identity)).size !== officialOrder.length ||
        officialOrder.some(function (name) { return !available.has(identity(name)); })) {
      throw new Error('Grupos oficiais em ' + officialField + ' do torneio ' + String(t.id || '') +
        ' divergem das inscrições da categoria ' + category +
        ' (' + officialOrder.length + ' planejados, ' + playingPlayers.length + ' disponíveis, ' +
        officialOrder.filter(function (name) { return !available.has(identity(name)); }).length + ' ausentes).');
    }
    playingPlayers = officialOrder.map(function (name) { return available.get(identity(name)); });
  }

  // EQUILÍBRIO DE GÊNERO NOS GRUPOS (t.equilibrado !== false). Pedido do dono
  // (31/jul/2026) num torneio com 91 mulheres e 14 homens: "no sorteio não coloque 2
  // homens num mesmo time / não devem cair num mesmo grupo 2 homens — o mais possível".
  // É reparo por TROCA depois da ordenação, não uma ordenação nova: o `_bestShuffle`
  // acabou de evitar reencontros e jogar isso fora sairia caro. Trocamos só o necessário
  // pra espalhar a minoria, e paramos quando não dá mais — "o mais possível" é literal,
  // nunca uma falha.
  var numGroups = Math.floor(playingPlayers.length / 4);
  // ⭐ 2.1 — O ESPALHAMENTO VIROU O MODO **DESTRAVADO**, e deixou de rodar sozinho.
  //
  // Relato do dono, olhando a tela em "Sem regra": _"estava em sem regra antes de eu mudar e
  // funcionava, o que indica que funcionava por outra razão quando essa deveria ser a única
  // razão."_ Ele estava certo: eram DOIS motores no mesmo sorteio —
  //   • este `_spreadMinorityGender` ("o mais possível"), que rodava SEMPRE que o sorteio
  //     fosse equilibrado, olhasse ou não a proporção configurada;
  //   • o `_planGroupsByRatio` logo abaixo, que só entra quando há proporção.
  // Com os dois, a tela podia dizer "sem regra" e o grupo sair equilibrado assim mesmo — a
  // configuração não explicava o resultado, que é o defeito de fundo.
  //
  // Agora há UMA explicação por comportamento, e é a trava que escolhe entre elas:
  //   TRAVADA   → regra dura: `_planGroupsByRatio` monta só grupo que atende a proporção.
  //   DESTRAVADA→ este espalhamento: busca a proporção e flexibiliza pra incluir mais gente.
  // É literalmente o que o texto do toggle já prometia ao organizador.
  var _travadaAqui = (typeof window._ratioIsLocked === 'function') ? window._ratioIsLocked(t) : true;
  if (!officialGroups && t.equilibrado !== false && numGroups > 1 && !_travadaAqui && t.genderRatioDisabled !== true) {
    playingPlayers = _spreadMinorityGender(t, playingPlayers, numGroups);
  }
  var groups = [];
  var _n2uMap = _buildNameToUid(t); // v4.4.115: nome→uid pra gravar identidade nos jogos

  // ── PROPORÇÃO DE GÊNERO (v1.7.16) ──────────────────────────────────────────────────
  // O MESMO núcleo que a formação por lista de espera usa (gender-ratio-core.js). Só entra
  // no sorteio EQUILIBRADO; no livre a divisão continua sendo a ordem sorteada.
  // Quem não couber respeitando a proporção NÃO é excluído do torneio: vai pra LISTA DE
  // ESPERA, exatamente como a sobra da divisão por 4 já ia ("a sobra vira espera").
  var _plano = null;
  if (!officialGroups && typeof window._planGroupsByRatio === 'function' &&
      typeof window._drawModeIsLivre === 'function' && !window._drawModeIsLivre(t) &&
      typeof window._ratioConfigured === 'function' && window._ratioConfigured(t, null, category)) {
    // SEM DEFAULT aqui de propósito (ver _ratioConfigured): o sorteio inicial nunca teve
    // regra dura de gênero, e ligá-la sozinha faria todo torneio sem gênero preenchido
    // sortear ZERO grupos. Escolhida a proporção na fase, ela passa a valer aqui também.
    var _rt = (typeof window._ratioConfigured === 'function') ? window._ratioConfigured(t, null, category) : '';
    var _lk = window._ratioIsLocked(t);
    var _gOf = function (nm) {
      var u = _n2uMap[nm];
      var gg = (u && typeof window._genderForUid === 'function') ? String(window._genderForUid(u) || '') : '';
      if (!gg) {
        // servidor: o gênero vem enriquecido na ENTRADA, não pelo uid (draw-core.js)
        var pe = (t.participants || []).filter(function (p) { return p && p.uid && p.uid === u; })[0];
        if (pe && typeof window._pGender === 'function') gg = String(window._pGender(pe) || '');
      }
      gg = gg.trim().toLowerCase();
      if (gg.indexOf('masc') === 0 || gg === 'm') return 'masculino';
      if (gg.indexOf('fem') === 0 || gg === 'f') return 'feminino';
      return '';
    };
    _plano = window._planGroupsByRatio(playingPlayers.map(function (nm) {
      return { key: nm, gender: _gOf(nm) };
    // flexIncludesUnknown: SÓ no sorteio inicial (regra do dono). Quem está no sorteio joga,
    // mesmo sem gênero no perfil — entra por último e nunca conta pra cota de um gênero.
    }), { ratio: _rt, locked: _lk, size: 4, flexIncludesUnknown: true });
  }

  if (_plano) {
    _plano.groups.forEach(function (gPlayers, gi) {
      // PORTA (v1.7.17): mesma conferência do lado da espera — travado, grupo torto não nasce.
      if (_lk && _rt && typeof window._groupMeetsRatio === 'function' &&
          !window._groupMeetsRatio(gPlayers.map(function (nm) { return _gOf(nm); }), _rt)) {
        try { (window._warn || function(){})('[proporção] grupo recusado na porta (sorteio inicial):', gPlayers); } catch (e) {}
        return;
      }
      groups.push(_buildMonarchGroup({ roundNum: roundNum, roundIndex: (t.rounds || []).length, gi: gi, players: gPlayers, category: category, ts: ts, nameToUid: _n2uMap }));
    });
    // Se a proporção impedir outro quarteto, a política nova também registra
    // essas pessoas como folga da rodada, sem montar grupo incompleto.
    if (_plano.leftover.length) {
      if (lotteryRemainder) {
        var _extraSitOuts = _plano.leftover.filter(function (n) {
          return sitOutPlayers.indexOf(n) === -1;
        });
        sitOutPlayers = sitOutPlayers.concat(_extraSitOuts);
        _recordSitOut(t, _extraSitOuts, category, 'remainder');
      } else {
        var _wlAtual = window._getMonarchWaitlist(t, category);
        _setMonarchWaitlist(t, category, _wlAtual.concat(_plano.leftover.filter(function (n) {
          return _wlAtual.indexOf(n) === -1;
        })));
      }
    }
  } else {
    for (var gi = 0; gi < numGroups; gi++) {
      var gPlayers = playingPlayers.slice(gi * 4, gi * 4 + 4);
      var formedMatchConfig = roundNum === 1 && openingSource === 'formed' && t.fmt2 && t.fmt2.eliminatoria;
      var freeMatchOrder = formedMatchConfig && formedMatchConfig.openingMatchOrderMode === 'free';
      groups.push(_buildMonarchGroup({ roundNum: roundNum, roundIndex: (t.rounds || []).length, gi: gi, players: gPlayers, category: category, ts: ts, nameToUid: _n2uMap,
        groupName: officialGroups ? t.officialGroupNamesByCategory?.[category]?.[gi] : undefined,
        matchOrder:formedMatchConfig && !freeMatchOrder ? (formedMatchConfig.openingMatchOrder || [0,1,2]) : undefined,
        rnd:freeMatchOrder ? (det && typeof det.rnd === 'function' ? det.rnd : Math.random) : undefined }));
    }
  }

  // Record opponent pairings for anti-repeat logic in future rounds
  if (isLiga) _recordOpponentHistory(t, groups, category);

  // Sit-out matches for Liga: remainder + inactive players receive average points compensation
  var sitOutMatches = [];
  if (isLiga) {
    var allSitOuts = sitOutPlayers.concat(inactiveSitOuts);
    // v2.6.70: inativos NÃO contam na fairness do sorteio (reason 'inactive').
    _recordSitOut(t, inactiveSitOuts, category, 'inactive');
    allSitOuts.forEach(function(name, si) {
      // v1.7.80 — FOLGA SEM IDENTIDADE NÃO NASCE.
      // MEDIDO (Confra, 09/ago/2026): uma linha de classificação sem nome nem uid
      // virava uma folga fantasma — `p1: undefined`, `p1Uid` vazio, sem perfil.
      // Ela aparece na caixa "Ficaram de fora desta rodada" como um jogador que
      // não existe, e nenhum caminho consegue removê-la depois (não há uid pra
      // casar nem nome pra procurar). Registro que não identifica ninguém é lixo:
      // não gravar é melhor que gravar errado — a mesma regra da v1.7.45.
      var _uidFolga = _n2uMap[name] || null;
      if (!name && !_uidFolga) return;
      var isInactive = inactiveSitOuts.indexOf(name) !== -1;
      var avgPts = isInactive ? 0 : _sitOutComp(t, name, category);
      var soObj = _buildSitOut({ player: name, playerUid: (_n2uMap[name] || null), roundNum: roundNum, roundIndex: (t.rounds || []).length, category: category, ts: ts, idPrefix: 'sitout-rr-r', idIndex: si, reason: isInactive ? 'inactive' : 'remainder', points: avgPts });
      sitOutMatches.push(soObj);
    });
  }

  // Non-Liga remainder: old behavior (standard pairings / BYE)
  var remainderMatches = [];
  if (!isLiga && remainder > 0) {
    var remRemainder = players.length % 4;
    if (remRemainder >= 2) {
      var remPlayers = players.slice(numGroups * 4);
      for (var ri = 0; ri < remPlayers.length; ri += 2) {
        if (ri + 1 < remPlayers.length) {
          var rObj = {
            id: 'match-rr-r' + roundNum + '-rem-' + ri + catSuffix + '-' + ts,
            round: roundNum, roundIndex: (t.rounds || []).length,
            p1: remPlayers[ri], p2: remPlayers[ri + 1],
            winner: null, label: 'R' + roundNum + ' • Extra' + catLabel
          };
          if (category) rObj.category = category;
          remainderMatches.push(rObj);
        } else {
          var byeObj = _buildBye({ player: remPlayers[ri], playerUid: (_n2uMap[remPlayers[ri]] || null), roundNum: roundNum, roundIndex: (t.rounds || []).length, category: category, ts: ts, idPrefix: 'bye-rr-r' });
          remainderMatches.push(byeObj);
        }
      }
    } else if (remRemainder === 1) {
      var byeObj2 = _buildBye({ player: players[players.length - 1], playerUid: (_n2uMap[players[players.length - 1]] || null), roundNum: roundNum, roundIndex: (t.rounds || []).length, category: category, ts: ts, idPrefix: 'bye-rr-r' });
      remainderMatches.push(byeObj2);
    }
  }

  // Collect all matches for the round
  var allMatches = [];
  groups.forEach(function(g) { allMatches = allMatches.concat(g.matches); });
  allMatches = allMatches.concat(remainderMatches);
  allMatches = allMatches.concat(sitOutMatches);

  window._appendCanonicalColumn(t, {
    phase: 'monarch', round: roundNum, status: 'active',
    format: 'rei_rainha', matches: allMatches, monarchGroups: groups
  });

  // Só o contrato antigo completa grupos com a lista de espera durante a rodada.
  if (isLiga && !lotteryRemainder) window._tryFormMonarchWaitlistGroups(t, category, roundNum, det);
};

function _generateNextRoundForPlayers(t, category, _rn, det) {
  det = det || {};
  const standings = _computeStandings(t, category);
  // O rótulo legado "Liga" não pode sequestrar uma classificatória de
  // entradas fixas. A política canônica da fase decide: `entryMode:'fixed'`
  // usa o pareamento entre entradas abaixo (por ranking OU livre); somente
  // entradas rotativas seguem o motor de parceiros/adversários da Liga. Isso
  // também cobre a configuração criada pelo FORMAT2, não apenas a ponte antiga.
  var _phaseForPairing = Array.isArray(t.phases) ? t.phases[t.currentPhaseIndex || 0] : null;
  var _phasePairing = _phaseForPairing && _phaseForPairing.classification && _phaseForPairing.classification.pairing;
  var _fixedClassificationEntries = _phasePairing && typeof _phasePairing === 'object' && _phasePairing.entryMode === 'fixed';
  const _isLigaFmtHere = (typeof window._faseCorrenteUsaEntradasRotativas === 'function'
    ? window._faseCorrenteUsaEntradasRotativas(t)
    : !!(window._isLigaFormat && window._isLigaFormat(t))) && !_fixedClassificationEntries;
  // v2.5.1: ver comentário em _generateReiRainhaRoundForPlayers — round = maior
  // round existente +1, pra categorias do mesmo sorteio compartilharem a rodada.
  const roundNum = (typeof _rn === 'number') ? _rn : (((t.rounds || []).reduce(function (mx, c) { return Math.max(mx, (c && c.round) || 0); }, 0)) + 1);
  const roundIdx = (t.rounds || []).length;
  const timestamp = (det && det.ts != null) ? det.ts : Date.now();   /* 2.2: carimbo da operação quando a CF injeta; Date.now() nos demais chamadores */
  const catSuffix = category ? '-' + category.replace(/\s+/g, '_') : '';
  const catLabel = category && window._displayCategoryName ? ' (' + window._displayCategoryName(category) + ')' : (category ? ' (' + category + ')' : '');

  // v4.4.122: nome→uid do elenco pra GRAVAR a identidade em cada slot do jogo (p1Uid/p2Uid nos
  // 1v1; team1Uids/team2Uids nas duplas da Liga). Assim a classificação (_computeStandings) casa
  // a linha por uid mesmo se o displayName for clobberado depois. Espelha o que o monarch já faz.
  var _n2uGen = (typeof _buildNameToUid === 'function') ? _buildNameToUid(t) : {};
  var _uidForName = function (n) { return (n && _n2uGen[n]) || null; };

  // Liga: filter inactive players, create sit-outs for them
  var inactiveSitOutsSwiss = [];
  var activeNamesSwiss = null;
  if (_isLigaFmtHere) {
    activeNamesSwiss = _getActiveLigaPlayers(t);
    inactiveSitOutsSwiss = _getInactiveLigaPlayers(t);
    _recordSitOut(t, inactiveSitOutsSwiss, category, 'inactive');
  }

  var allPlayersSwiss = standings.map(s => s.name);
  // v4.1.17 (regra do dono): num Suíço/Liga, o conjunto de participantes é FIXO — só os
  // CONFRONTOS mudam. (a) Quem está na LISTA DE ESPERA / standby NUNCA entra no sorteio
  // dos confrontos (só via W.O. explícito). (b) Num torneio de DUPLAS (teamSize>1) do
  // formato Suíço de duplas FORMADAS (não Rei/Rainha, que usa indivíduos), só ENTRADAS de
  // dupla ("A / B") jogam — um SOLO nunca é pareado (antes um solo que ficou em
  // t.participants jogava SOZINHO contra uma dupla).
  var _waitSet = {};
  [t.waitlist, t.standbyParticipants].forEach(function (arr) {
    (Array.isArray(arr) ? arr : []).forEach(function (e) {
      var raw = (typeof e === 'string') ? e : ((e && (e.displayName || e.name)) || '');
      if (raw) _waitSet[raw] = 1;
      var disp = (typeof window._entryDisplayName === 'function') ? window._entryDisplayName(e) : raw;
      if (disp) _waitSet[disp] = 1;
    });
  });
  var _teamsTourney = (parseInt(t.teamSize, 10) || 1) > 1;
  allPlayersSwiss = allPlayersSwiss.filter(function (n) {
    if (_waitSet[n]) return false;                                                  // espera nunca entra
    if (!_isLigaFmtHere && _teamsTourney && String(n).indexOf(' / ') === -1) return false; // dupla obrigatória (Suíço de duplas)
    return true;
  });
  // Sorteio livre continua sendo uma classificatória de ENTRADAS FIXAS: muda
  // somente a ordem de preferência dos confrontos. A política anti-repetição
  // permanece ativa, para não degradar em re-encontros desnecessários.
  if (_fixedClassificationEntries && _phasePairing.strategy === 'free_draw') {
    var _freeRnd = (det && typeof det.rnd === 'function') ? det.rnd : Math.random;
    for (var _freeI = allPlayersSwiss.length - 1; _freeI > 0; _freeI--) {
      var _freeJ = Math.floor(_freeRnd() * (_freeI + 1));
      var _freeTmp = allPlayersSwiss[_freeI]; allPlayersSwiss[_freeI] = allPlayersSwiss[_freeJ]; allPlayersSwiss[_freeJ] = _freeTmp;
    }
  }
  // Liga: filter out inactive players
  let players = (_isLigaFmtHere && activeNamesSwiss)
    ? allPlayersSwiss.filter(function(n) { return activeNamesSwiss[n]; })
    : allPlayersSwiss;
  if (players.length < 2) {
    window._warn('[bracket-logic] Not enough active players for round generation:', players.length);
    return;
  }

  // ─── Liga: form doubles and match them (dupla vs dupla), anti-repeat ─────
  if (_isLigaFmtHere) {
    // First shuffle to determine sit-outs (using opponent history for fairness)
    var _ligaCatKey = (category || '_default_').replace(/\s+/g, '_');
    _migrateOppHistToUid(t, _ligaCatKey, _n2uGen); // v4.5.78: legado nome→uid antes de ler
    var _ligaKeyOf = _fairnessKeyOf(_n2uGen);
    var ligaOpHist = (t.opponentHistory && t.opponentHistory[_ligaCatKey]) || {};
    var shuffled = _bestShuffle(players.slice(), ligaOpHist, 4, 200, _ligaKeyOf, det.rnd);

    // Handle sit-outs: need multiple of 4 for doubles matches
    var remainder = shuffled.length % 4;
    var playingPlayers = shuffled;
    var sitOutPlayers = [];
    if (remainder > 0) {
      var result = _chooseSitOutPlayers(t, shuffled, remainder, category, det.rnd);
      playingPlayers = result.playing;
      sitOutPlayers = result.sitOut;
      _recordSitOut(t, sitOutPlayers, category);
    }

    // Re-shuffle playing players with anti-repeat for partner assignment.
    // v2.6.69: "Sorteio equilibrado" (t.equilibrado) + tamanho de cluster (t.clusterSize)
    // restringem o pareamento a buckets de nível próximo. Ranking vem das standings
    // (rankIndex 0 = mais forte). Sem clusterSize → _bestShuffle global (legado).
    var _ligaRankIndex = {};
    standings.forEach(function(s, _ri) { _ligaRankIndex[s.name] = _ri; });
    var _ligaBalanced = (t.equilibrado !== false) && t.clusterSize;
    playingPlayers = _ligaBalanced
      ? _clusteredBestShuffle(playingPlayers, ligaOpHist, 4, t.clusterSize, 200, _ligaRankIndex, _ligaKeyOf)
      : _bestShuffle(playingPlayers, ligaOpHist, 4, 200, _ligaKeyOf, det.rnd);

    // Form doubles: take consecutive pairs of 4 → team1 = [0,1] vs team2 = [2,3]
    var newMatches = [];
    for (var mi = 0; mi < playingPlayers.length; mi += 4) {
      var A = playingPlayers[mi], B = playingPlayers[mi + 1];
      var C = playingPlayers[mi + 2], D = playingPlayers[mi + 3];
      var matchObj = {
        id: 'match-r' + roundNum + '-' + newMatches.length + catSuffix + '-' + timestamp,
        round: roundNum, roundIndex: roundIdx,
        p1: A + ' / ' + B, p2: C + ' / ' + D,
        team1: [A, B], team2: [C, D],
        team1Uids: [_uidForName(A), _uidForName(B)], team2Uids: [_uidForName(C), _uidForName(D)],
        winner: null, scoreP1: null, scoreP2: null,
        isMonarch: true,
        label: 'R' + roundNum + ' • Partida ' + (newMatches.length + 1) + catLabel
      };
      if (category) matchObj.category = category;
      newMatches.push(matchObj);
    }

    // Record groups formed this round for anti-repeat logic
    var _ligaGroups = [];
    for (var _gi = 0; _gi < playingPlayers.length; _gi += 4) {
      _ligaGroups.push(playingPlayers.slice(_gi, _gi + 4));
    }
    _recordOpponentHistory(t, _ligaGroups, category);

    // Sit-out matches: a pontuação depende da escolha do organizador.
    var allSitOuts = sitOutPlayers.concat(inactiveSitOutsSwiss);
    // v2.6.70: inativos NÃO contam na fairness do sorteio (reason 'inactive').
    _recordSitOut(t, inactiveSitOutsSwiss, category, 'inactive');
    allSitOuts.forEach(function(name, idx) {
      var isInactive = inactiveSitOutsSwiss.indexOf(name) !== -1;
      var avgPts = isInactive ? 0 : _sitOutComp(t, name, category);
      var soObj = _buildSitOut({ player: name, playerUid: _uidForName(name), roundNum: roundNum, roundIndex: roundIdx, category: category, ts: timestamp, idPrefix: 'sitout-r', idIndex: idx, reason: isInactive ? 'inactive' : 'remainder', points: avgPts });
      newMatches.push(soObj);
    });

    window._appendCanonicalColumn(t, {
      phase: 'liga', round: roundNum, status: 'active', matches: newMatches
    });
    return;
  }

  // Ranking novo de entradas fixas: a entrada sem adversário folga por sorteio,
  // com histórico de folgas e a mesma política de pontos das demais modalidades.
  // Torneios antigos, sem essa decisão gravada, conservam o BYE histórico.
  var _fixedRankingSitOuts = [];
  if (_fixedClassificationEntries && t.rankingSitOutScoring && players.length % 2) {
    var _fixedSitOutSelection = _chooseSitOutPlayers(t, players, 1, category, det.rnd);
    players = _fixedSitOutSelection.playing;
    _fixedRankingSitOuts = _fixedSitOutSelection.sitOut;
    _recordSitOut(t, _fixedRankingSitOuts, category);
  }

  // ─── Entradas fixas: pareamento por ranking ou sorteio livre ────────────
  var pairCounts = {};
  var _pairKey = function (a, b) {
    // As entradas deste fluxo são times/participantes fixos. A chave ordenada
    // mede quantas vezes O PAR se enfrentou, independentemente do lado da
    // súmula. UIDs são usados quando disponíveis; nome é somente fallback para
    // entrada manual/legada sem identidade.
    var ak = _uidForName(a) || a;
    var bk = _uidForName(b) || b;
    return String(ak) < String(bk) ? (String(ak) + '|||' + String(bk)) : (String(bk) + '|||' + String(ak));
  };
  (t.rounds || []).forEach(r => {
    (r.matches || []).forEach(m => {
      if (category && m.category !== category) return;
      if (m.p1 && m.p2 && m.p2 !== 'BYE' && m.p2 !== 'FOLGA') {
        var previousKey = _pairKey(m.p1, m.p2);
        pairCounts[previousKey] = (pairCounts[previousKey] || 0) + 1;
      }
    });
  });
  var _pairCount = function (a, b) { return pairCounts[_pairKey(a, b)] || 0; };

  var matched = new Set();
  var newMatches = [];

  // Pareia pela classificação, preferindo o cluster configurado e evitando
  // repetição. O cluster é uma política da fase, não um novo formato: se ele
  // não for definido, o ranking inteiro é o único cluster (comportamento
  // equivalente aos torneios existentes).
  var _classificationPhase = Array.isArray(t.phases) ? t.phases[t.currentPhaseIndex || 0] : null;
  var _pairingPolicy = _classificationPhase && _classificationPhase.classification && _classificationPhase.classification.pairing;
  var _fixedClusterSize = _pairingPolicy && typeof _pairingPolicy === 'object'
    ? parseInt(_pairingPolicy.clusterSize, 10) || 0 : 0;
  var _hasFixedClusters = _fixedClusterSize >= 2 && _fixedClusterSize < players.length;
  var _sameFixedCluster = function (i, j) {
    return !_hasFixedClusters || Math.floor(i / _fixedClusterSize) === Math.floor(j / _fixedClusterSize);
  };

  for (let i = 0; i < players.length; i++) {
    if (matched.has(players[i])) continue;
    let paired = false;
    // Primeiro, sem repetição e dentro do cluster de ranking.
    for (let j = i + 1; j < players.length; j++) {
      if (matched.has(players[j])) continue;
      if (_sameFixedCluster(i, j) && _pairCount(players[i], players[j]) === 0) {
        var matchObj = {
          id: `match-r${roundNum}-${newMatches.length}${catSuffix}-${timestamp}`,
          round: roundNum, roundIndex: roundIdx,
          p1: players[i], p2: players[j],
          p1Uid: _uidForName(players[i]), p2Uid: _uidForName(players[j]),
          winner: null,
          label: `R${roundNum} • Partida ${newMatches.length + 1}` + catLabel
        };
        if (category) matchObj.category = category;
        newMatches.push(matchObj);
        matched.add(players[i]); matched.add(players[j]);
        paired = true; break;
      }
    }
    // Se o cluster se esgotou, mantém a regra anti-repetição e abre para o
    // próximo cluster — ninguém fica sem jogo por uma restrição de preferência.
    if (!paired && _hasFixedClusters) {
      for (let j = i + 1; j < players.length; j++) {
        if (matched.has(players[j]) || _pairCount(players[i], players[j]) !== 0) continue;
        var matchObjAcrossClusters = {
          id: `match-r${roundNum}-${newMatches.length}${catSuffix}-${timestamp}`,
          round: roundNum, roundIndex: roundIdx,
          p1: players[i], p2: players[j],
          p1Uid: _uidForName(players[i]), p2Uid: _uidForName(players[j]),
          winner: null,
          label: `R${roundNum} • Partida ${newMatches.length + 1}` + catLabel
        };
        if (category) matchObjAcrossClusters.category = category;
        newMatches.push(matchObjAcrossClusters);
        matched.add(players[i]); matched.add(players[j]);
        paired = true; break;
      }
    }
    if (!paired) {
      // Último recurso: permite repetição, ainda preferindo o cluster e o
      // adversário menos repetido. Assim ninguém reencontra uma pessoa pela
      // segunda vez enquanto há outro adversário do cluster não esgotado.
      var _repeatJ = -1, _repeatCount = Infinity;
      for (let j = i + 1; j < players.length; j++) {
        if (!matched.has(players[j]) && _sameFixedCluster(i, j) && _pairCount(players[i], players[j]) < _repeatCount) {
          _repeatJ = j;
          _repeatCount = _pairCount(players[i], players[j]);
        }
      }
      if (_repeatJ >= 0) {
        var j = _repeatJ;
          var matchObj2 = {
            id: `match-r${roundNum}-${newMatches.length}${catSuffix}-${timestamp}`,
            round: roundNum, roundIndex: roundIdx,
            p1: players[i], p2: players[j],
            p1Uid: _uidForName(players[i]), p2Uid: _uidForName(players[j]),
            winner: null,
            label: `R${roundNum} • Partida ${newMatches.length + 1}` + catLabel
          };
          if (category) matchObj2.category = category;
          newMatches.push(matchObj2);
          matched.add(players[i]); matched.add(players[j]);
          paired = true;
      }
    }
    if (!paired && _hasFixedClusters) {
      var _crossRepeatJ = -1, _crossRepeatCount = Infinity;
      for (let j = i + 1; j < players.length; j++) {
        if (matched.has(players[j]) || _pairCount(players[i], players[j]) >= _crossRepeatCount) continue;
        _crossRepeatJ = j;
        _crossRepeatCount = _pairCount(players[i], players[j]);
      }
      if (_crossRepeatJ >= 0) {
        var j = _crossRepeatJ;
        var matchObjRepeatAcrossClusters = {
          id: `match-r${roundNum}-${newMatches.length}${catSuffix}-${timestamp}`,
          round: roundNum, roundIndex: roundIdx,
          p1: players[i], p2: players[j],
          p1Uid: _uidForName(players[i]), p2Uid: _uidForName(players[j]),
          winner: null,
          label: `R${roundNum} • Partida ${newMatches.length + 1}` + catLabel
        };
        if (category) matchObjRepeatAcrossClusters.category = category;
        newMatches.push(matchObjRepeatAcrossClusters);
        matched.add(players[i]); matched.add(players[j]);
        paired = true;
      }
    }
  }

  // Remainder: BYE legado; no ranking novo, folga creditada conforme a regra.
  players.filter(p => !matched.has(p)).forEach(p => {
    var byeObj = _buildBye({ player: p, playerUid: _uidForName(p), roundNum: roundNum, roundIndex: roundIdx, category: category, ts: timestamp, idPrefix: 'bye-r' });
    newMatches.push(byeObj);
  });
  _fixedRankingSitOuts.forEach(function(name, idx) {
    newMatches.push(_buildSitOut({ player: name, playerUid: _uidForName(name), roundNum: roundNum,
      roundIndex: roundIdx, category: category, ts: timestamp, idPrefix: 'sitout-r',
      idIndex: idx, reason: 'remainder', points: _sitOutComp(t, name, category) }));
  });

  window._appendCanonicalColumn(t, {
    phase: 'classification_rounds', round: roundNum, status: 'active', matches: newMatches
  });
}
// v2.3.91: exposto pro Cloud Function autoDraw (ver _generateNextRound acima).
window._generateNextRoundForPlayers = _generateNextRoundForPlayers;

// v3.1.13 (brick 4): driver INCREMENTAL da Liga (Pontos Corridos) rodada a rodada
// como fase POSTERIOR. Monta um faux "Liga isolada" desta fase (participants = pool
// persistido em t.phaseLeagueState[idx]; rounds reconstruídos das partidas
// bracket:'league'; opponentHistory/sitOutHistory acumulam na sub-state) e chama o
// motor canônico _generateNextRoundForPlayers INTOCADO. A nova rodada é taggeada
// (phaseIndex + bracket:'league') e mergeada em t.matches. PURO (sem DOM/AppStore) —
// a cadência de UI (_phaseCloseLeagueRound) e o avanço por cron (etapa 4) são à parte.
/* 2.2: `det` opcional desce até o gerador de rodada; sem ele nada muda. */
function _phaseRoundRng(seed) {
  var state = 2166136261;
  String(seed).split('').forEach(function(ch) {
    state ^= ch.charCodeAt(0);
    state = Math.imul(state, 16777619);
  });
  return function() {
    state += 0x6D2B79F5;
    var x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
window._phaseRoundRng = _phaseRoundRng;

function _phaseGenNextLeagueRound(t, phaseIdx, det) {
  det = det || {};
  if (!t || typeof window._generateNextRoundForPlayers !== 'function') return false;
  var st = t.phaseRounds && t.phaseRounds[phaseIdx];
  if (!st || !Array.isArray(st.pool) || !st.pool.length) return false;
  var cfg = (t.phases && t.phases[phaseIdx]) || {};
  // v3.1.16 (inc 8): rodadas REAIS na sub-state (mesma forma de t.rounds) — não há mais
  // reconstrução a partir de m.round em t.matches. _generateNextRound empilha em
  // faux.rounds (= st.rounds, mesma referência) e acumula opponentHistory/sitOutHistory
  // in-place. As standings da fase e o nº da próxima rodada vêm direto de st.rounds.
  st.rounds = Array.isArray(st.rounds) ? st.rounds : [];
  st.opponentHistory = st.opponentHistory || {};
  st.sitOutHistory = st.sitOutHistory || {};
  // v3.1.15: MODO DE SORTEIO é ortogonal à cadência. ligaRoundFormat='rei_rainha' faz
  // _generateNextRound formar grupos de 4 rotativos a cada rodada (igual Fase 0); senão
  // duplas simples. Chamamos o DISPATCHER _generateNextRound (não o gerador simples
  // direto) pra honrar o modo de sorteio do jeito canônico — o mesmo motor da 1ª fase.
  var _cfgMonarch = (cfg.reiRainha === true || cfg.drawMode === 'rei_rainha');
  var faux = {
    id: t.id, format: 'Liga', ligaDrawMode: 'standard',
    superEight: cfg.superEight === true,
    superEightDrawMode: cfg.superEightDrawMode,
    superEightOrders: st.superEightOrders,
    superEightRoundOrder: st.superEightRoundOrder,
    ligaRoundFormat: _cfgMonarch ? 'rei_rainha' : 'standard',
    // Rei/Rainha: formação dos grupos de 4 honra o eixo da FASE (cfg.groupsBy:
    // 'sorteio'|'ranking'); fallback pro top-level e pro default do gerador ('ranking').
    reiRainhaGroupsBy: cfg.groupsBy || t.reiRainhaGroupsBy || 'ranking',
    rankingRemainderPolicy: cfg.rankingRemainderPolicy || t.rankingRemainderPolicy || 'waitlist_legacy',
    rankingSitOutScoring: cfg.rankingSitOutScoring || t.rankingSitOutScoring || { mode: 'average' },
    participants: st.pool.slice(),
    rounds: st.rounds, matches: [],
    combinedCategories: Array.from(new Set(st.pool.map(p=>p.category).filter(Boolean))), skillCategories: [],
    scoring: cfg.scoring, tiebreakers: t.tiebreakers, // v3.1.39: phase-only (cfg=fase; completa pós-migração)
    equilibrado: cfg.equilibrado, clusterSize: cfg.clusterSize,
    allowSelfDeactivation: false,
    opponentHistory: st.opponentHistory, sitOutHistory: st.sitOutHistory
  };
  var before = faux.rounds.length;
  try { window._generateNextRound(faux, det); }
  catch (e) { if (window._warn) window._warn('[brick4] gen liga round falhou', e); return false; }
  if (faux.superEightOrders) st.superEightOrders = faux.superEightOrders;
  if (faux.superEightRoundOrder) st.superEightRoundOrder = faux.superEightRoundOrder;
  if (faux.rounds.length <= before) return false;
  var newRound = faux.rounds[faux.rounds.length - 1];
  if (!newRound || !Array.isArray(newRound.matches) || !newRound.matches.length) return false;
  // bracket='league' = FORMATO (Pontos Corridos). A FORMA da rodada (monarchGroup/
  // isMonarch p/ Rei/Rainha; duplas soltas p/ simples) viaja nos próprios matches e é
  // reconstruída no render — sem virar um "bracket monarch" à parte (que seria tratar
  // Rei/Rainha como formato). NÃO vão pra t.matches: moram em st.rounds[last].matches
  // (mesmo lugar/forma de t.rounds da Fase 0). _collectAllMatches varre phaseRounds.
  newRound.matches.forEach(function (m) {
    m.phaseIndex = phaseIdx; m.bracket = 'league';
    if (m.category === undefined) m.category = null;
  });
  st.rounds = faux.rounds;
  st.opponentHistory = faux.opponentHistory;
  st.sitOutHistory = faux.sitOutHistory;
  return true;
}
window._phaseGenNextLeagueRound = _phaseGenNextLeagueRound;

// v3.1.14 (brick 4 etapa 4): dispara UMA rodada agendada da Liga incremental da fase
// atual, SE devida (slot agendado da fase ≤ agora e ainda não sorteado). Usado pelo
// poller do cliente (_checkLigaAutoDraws). Idempotência via phaseLeagueState[cur].
// lastAutoDrawAt = o slot disparado (mesma dedup do Fase-0 lastAutoDrawAt). A Cloud
// Function tem o equivalente server-side em functions-autodraw/index.js.
// v1.2.11: _firePhaseLigaAutoDrawIfDue REMOVIDA — o sorteio agendado da Liga é do SERVIDOR.
// Ficou com ZERO chamadas quando _checkLigaAutoDraws parou de sortear (fim da corrida
// cliente×CF). Apagada em vez de mantida dormente: uma função de sorteio viva no
// cliente é a corrida a uma linha de voltar. Quem sorteia: functions-autodraw
// (autoDraw, cron 1min) via draw-core.generateLigaRound — o MESMO motor, vendored.

// ─── v2.3.8: self-heal de rodadas geradas ANTES da hora ─────────────────────
// O bug pré-v2.3.7 fazia COMPLETAR a rodada gerar a SEGUINTE imediatamente,
// antes do sorteio agendado. Esta função remove rodadas extras que (a) ainda
// não chegaram no horário agendado E (b) não têm nenhum resultado lançado.
// Roda no poller (só organizador escreve) e corrige os dados já afetados sem
// intervenção manual. Retorna true se removeu alguma rodada.
function _healPrematureLigaRounds(t) {
  if (t && t.superEight === true && t.superEightDrawMode === 'single') return false;
  // `rounds` é o storage da fase 0. Em fase posterior, ou sem agenda
  // classificatória canônica, nunca tentar "curar" pelo rótulo histórico Liga.
  var autoCfg = window._autoDrawScheduleForCurrentPhase && window._autoDrawScheduleForCurrentPhase(t);
  if (!autoCfg || autoCfg.phaseIndex !== 0) return false;
  var schedule = autoCfg.schedule;
  if (schedule.drawManual === true || !schedule.drawFirstDate) return false;
  if (!Array.isArray(t.rounds) || t.rounds.length < 2) return false;
  var firstDraw = new Date(schedule.drawFirstDate + 'T' + (schedule.drawFirstTime || '19:00')).getTime();
  if (isNaN(firstDraw)) return false;
  var intervalDays = parseInt(schedule.drawIntervalDays) || 7;
  if (intervalDays < 1) intervalDays = 1;
  var intervalMs = intervalDays * 86400000;
  var now = Date.now();
  var removed = false;
  while (t.rounds.length >= 2) {
    var lastIdx = t.rounds.length - 1;
    // idx 1 = 2ª rodada = firstDraw + 1 intervalo; idx N = firstDraw + N intervalos
    var scheduledForLast = firstDraw + lastIdx * intervalMs;
    if (scheduledForLast <= now) break;            // horário do sorteio já chegou → legítima
    var lastRound = t.rounds[lastIdx];
    var played = (lastRound && lastRound.matches || []).some(function(m) { return m.winner && !m.isSitOut; });
    if (played) break;                             // tem resultado → não mexe
    t.rounds.pop();
    removed = true;
  }
  if (removed && typeof _computeStandings === 'function') {
    _poeStandings(t);
  }
  return removed;
}
window._healPrematureLigaRounds = _healPrematureLigaRounds;

// v2.3.9: remove o `winner` legado de partidas de FOLGA (sit-out). Antes a folga
// era criada com winner=jogador, o que vazava como "vitória"/"partida disputada"
// nas estatísticas. Roda no poller (organizador) e limpa os dados já gravados.
// Retorna true se alterou algo.
function _healSitOutWinners(t) {
  if (!Array.isArray(t.rounds)) return false;
  var changed = false;
  t.rounds.forEach(function(r) {
    (r && r.matches || []).forEach(function(m) {
      if (m && m.isSitOut && m.winner !== undefined) { delete m.winner; changed = true; }
    });
  });
  if (changed && typeof _computeStandings === 'function') {
    try { _poeStandings(t); } catch (e) {}
  }
  return changed;
}
window._healSitOutWinners = _healSitOutWinners;

// ─── Liga auto-draw poller ──────────────────────────────────────────────────
// Runs periodically on the organizer's browser. For every Liga tournament
// where drawManual is off and drawFirstDate/Time are set, fires the scheduled
// draw when its time has arrived. First draw seeds standings + round 1;
// subsequent draws generate the next round. Stops once t.endDate has passed.
window._checkLigaAutoDraws = async function() {
  var store = window.AppStore;
  if (!store || !Array.isArray(store.tournaments) || !store.currentUser) return;

  var now = new Date();
  var tournaments = store.tournaments.slice();
  for (var i = 0; i < tournaments.length; i++) {
    var t = tournaments[i];
    if (!t) continue;

    // v3.1.14 (brick 4 etapa 4): Liga incremental de FASE POSTERIOR tem agenda PRÓPRIA
    // por fase. Num multi-fase t.format NÃO é 'Liga', então o filtro _isLigaFormat abaixo
    // pularia — trata ANTES, à parte. Só o organizador dispara (evita corrida entre abas).
    // v1.2.11 — O SORTEIO AGENDADO É DO SERVIDOR (fim da corrida). O cliente NÃO
    // sorteia mais a Liga de fase: quem faz é a CF autoDraw (cron 1min), que trata
    // este mesmo caminho (functions-autodraw/index.js — _isIncrementalLigaPhase).
    // Ver o comentário do sorteio single-phase abaixo pro porquê.
    if (window._isIncrementalLigaPhase && window._isIncrementalLigaPhase(t)) {
      continue;
    }

    // Só a agenda canônica DA FASE ATUAL justifica reconciliação. Um torneio
    // que nasceu como Liga pode estar na eliminatória; o rótulo histórico do
    // topo não pode fazer o navegador acordar uma chave já em andamento.
    if (!(window._isLigaAutoDraw && window._isLigaAutoDraw(t))) continue;

    // Só o organizador chegava aqui (participante nunca sorteia). Mantido: a
    // auto-cura abaixo mexe no doc e só o organizador tem permissão de gravar.
    var _isOrg = window._souOrganizador(t);
    if (!_isOrg) continue;

    // Skip finished
    if (t.status === 'finished') continue;

    // Auto-correções legadas são da mesma Function que reconcilia a chave. O poller
    // só despacha uma vez por torneio nesta sessão; não calcula nem persiste no navegador.
    window._ligaRepairRequested = window._ligaRepairRequested || {};
    if (!window._ligaRepairRequested[String(t.id)] && typeof window._callCF === 'function') {
      window._ligaRepairRequested[String(t.id)] = true;
      window._callCF('reconcileBracket', { tournamentId: String(t.id) }, 'Entre na sua conta para atualizar o torneio.')
        .catch(function () { try { delete window._ligaRepairRequested[String(t.id)]; } catch (_e) {} });
    }

    // ── v1.2.11: O SORTEIO AGENDADO DA LIGA É DO SERVIDOR — FIM DA CORRIDA ──────
    // Decisão do dono (jul/2026): "os cânones rodam em CF, disparados pelo app —
    // assim evita cada usuário rodar uma função diferente com app desatualizado".
    //
    // O QUE HAVIA AQUI: este poller computava o slot agendado e chamava
    // _fireLigaAutoDraw → _generateNextRound LOCALMENTE. A CF autoDraw (cron 1min)
    // fazia o MESMO, e os dois disputavam o gate `lastAutoDrawAt` — QUEM DISPARASSE
    // PRIMEIRO VENCIA. Com o app nas lojas, um binário de meses atrás no aparelho do
    // organizador podia ganhar a corrida e gerar a rodada pelo ALGORITMO VELHO.
    // Os dois lados estavam "certos", mas eram VERSÕES diferentes — o bug que a
    // canonização existe pra matar.
    //
    // AGORA: só a CF sorteia (functions-autodraw/index.js `autoDraw`, onSchedule
    // every 1 minutes). Ela cobre os DOIS caminhos — Liga single-phase e Liga
    // incremental de fase (_isIncrementalLigaPhase) — e roda o MESMO motor via
    // draw-core/vendor. Uma versão só, sempre a atual. Custo: até ~60s de espera
    // numa rodada AGENDADA (não é interativa — o slot é 19:00, sair 19:00:40 é igual).
    //
    // O que ficou no cliente de propósito: a AUTO-CURA acima (dados legados) — não é
    // sorteio; e o sorteio MANUAL (t.drawManual), que é o organizador clicando.
    // Ver [[project_draw_canonization_cf]] / [[project_autodraw_server_parity]].
    //
    // A dependência do gate/temporada/agenda vive agora SÓ no servidor (index.js
    // espelha _ligaSeasonEndMs/_suppressAutoDrawForPhases/lastAutoDrawAt via vendor).
    continue;
  }
};

// ─── Rede de segurança: sorteio em revisão (pendingDraw) — v2.3.96 ────────────
// Quando t.stagedDraw, o autoDraw do servidor escreve o sorteio em t.pendingDraw
// (NÃO em t.rounds) e não notifica — nada vai a público. O organizador revisa e:
//  • Publicar → move pendingDraw → rounds + dispara notificações (vai a público)
//  • Anular   → descarta pendingDraw (nada público aconteceu); re-sorteia depois.
// Preview read-only da chave sorteada (grupos Rei/Rainha ou jogos), pra validar.
// A conferência e a imagem compartilhável consomem exatamente o mesmo modelo.
window._initialDrawResultModel = function (pd) {
  var draft = pd && pd.draft || {}, games = Array.isArray(draft.matches) ? draft.matches : [];
  var rounds = Array.isArray(draft.rounds) ? draft.rounds : [];
  var teams = Array.isArray(draft.competitionTeams) ? draft.competitionTeams : [];
  var nameByTeam = {}, categories = [], categoryByName = {}, seen = {};
  teams.forEach(function (team) { if (team && team.id != null) nameByTeam[String(team.id)] = team.name || String(team.id); });
  var matchById = {};
  games.forEach(function (m) { if (m && m.id != null) matchById[String(m.id)] = m; });
  rounds.forEach(function (r) { (r.matches || []).forEach(function (m) { if (m && m.id != null && !matchById[String(m.id)]) matchById[String(m.id)] = m; }); });
  function addMatch(m, forcedName, forcedCategory, forcedRound) {
    if (!m) return;
    var identity = String(m.id || '') || [forcedName, m.p1, m.p2, m.label].join('|');
    if (seen[identity]) return;
    seen[identity] = true;
    var categoryName = String(m.category || forcedCategory || 'Sem categoria');
    var category = categoryByName[categoryName];
    if (!category) { category = { name:categoryName, groups:[], extras:[] }; categoryByName[categoryName] = category; categories.push(category); }
    function sidePlayers(number) {
      var pair = m['team' + number];
      if (Array.isArray(pair) && pair.length) return pair.filter(Boolean).map(String);
      return [nameByTeam[String(m['p' + number + 'CompetitionTeamId'] || '')] || m['p' + number] || 'A definir'];
    }
    function side(number) { return sidePlayers(number).join(' + '); }
    if (m.isBye || m.isSitOut) { category.extras.push({ label:m.isSitOut ? 'Folga' : 'Avanço', name:side(1) }); return; }
    var round = Number(m.round || forcedRound) || 1;
    var labelGroup = String(m.label || '').split(' • Jogo ')[0].replace(/^R\d+\s+/, '');
    var groupId = forcedName || m.groupName || (labelGroup && labelGroup !== String(m.label || '') ? labelGroup : null) ||
      (m.monarchGroup != null ? window._groupName(Number(m.monarchGroup)) : null);
    var isGroup = !!(m.isMonarch || m.monarchGroup != null || m.bracket === 'group' || groupId);
    if (!isGroup) { category.extras.push({ id:String(m.id || ''), label:'R' + round, name:side(1) + ' × ' + side(2) }); return; }
    var key = round + '|' + String(groupId || 'Grupo');
    var group = category.groups.find(function (g) { return g.key === key; });
    if (!group) { group = { key:key, name:String(groupId || 'Grupo'), round:round, matches:[] }; category.groups.push(group); }
    var labelNumber = /(?:^|\s)Jogo\s+(\d+)/i.exec(String(m.label || ''));
    var onePlayers = sidePlayers(1), twoPlayers = sidePlayers(2);
    group.matches.push({ id:String(m.id || ''), number:labelNumber ? Number(labelNumber[1]) : group.matches.length + 1,
      one:onePlayers.join(' + '), two:twoPlayers.join(' + '), onePlayers:onePlayers, twoPlayers:twoPlayers });
  }
  games.forEach(function (m) { addMatch(m); });
  rounds.forEach(function (round, ri) {
    (round.monarchGroups || []).forEach(function (g) {
      var refs = (g.matches && g.matches.length ? g.matches : g.matchIds) || [];
      refs.forEach(function (ref) {
        var m = typeof ref === 'string' ? matchById[ref] : ref && ref.id && matchById[String(ref.id)] || ref;
        if (m && typeof m === 'object') addMatch(m, g.name, g.category || round.category, round.round || ri + 1);
        else {
          var catName = String(g.category || round.category || 'Sem categoria');
          var cat = categoryByName[catName];
          if (!cat) { cat = { name:catName, groups:[], extras:[] }; categoryByName[catName] = cat; categories.push(cat); }
          var key = String(round.round || ri + 1) + '|' + String(g.name || 'Grupo');
          var group = cat.groups.find(function (item) { return item.key === key; });
          if (!group) { group = { key:key, name:String(g.name || 'Grupo'), round:Number(round.round || ri + 1), matches:[] }; cat.groups.push(group); }
          group.matches.push({ id:'', number:group.matches.length + 1, one:'Jogo não encontrado', two:'', onePlayers:['Jogo não encontrado'], twoPlayers:[''] });
        }
      });
    });
    (round.matches || []).forEach(function (m) { addMatch(m, null, round.category, round.round || ri + 1); });
  });
  categories.forEach(function (category) {
    category.groups.forEach(function (group) { group.matches.sort(function (a, b) { return a.number - b.number; }); });
  });
  categories.sort(function (a, b) {
    function order(name) { var s = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); return /diamante/.test(s) ? 1 : /ouro/.test(s) ? 2 : /prata/.test(s) ? 3 : 4; }
    return order(a.name) - order(b.name) || a.name.localeCompare(b.name);
  });
  // O rótulo “Jogo N” vindo do motor é local à rodada. Na prévia do sorteio,
  // porém, o número identifica o jogo no torneio inteiro e não pode reiniciar
  // em cada rodada ou grupo. Reatribui em ordem cronológica depois de organizar
  // as categorias, mantendo a ordem original dos jogos dentro de cada rodada.
  var tournamentGameNumber = 0;
  categories.forEach(function (category) {
    category.groups.sort(function (a, b) { return a.round - b.round; });
  });
  var numberedGroups = [];
  categories.forEach(function (category, categoryIndex) {
    category.groups.forEach(function (group, groupIndex) {
      numberedGroups.push({ group:group, categoryIndex:categoryIndex, groupIndex:groupIndex });
    });
  });
  numberedGroups.sort(function (a, b) {
    return a.group.round - b.group.round || a.categoryIndex - b.categoryIndex || a.groupIndex - b.groupIndex;
  }).forEach(function (entry) {
    entry.group.matches.forEach(function (match) { match.number = ++tournamentGameNumber; });
  });
  // Nomes distintos para categorias que reutilizam as letras dos grupos.
  if (categories.length > 1) categories.forEach(function (category, ci) {
    var normalized = category.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    var suffix = /diamante/.test(normalized) ? 1 : /ouro/.test(normalized) ? 2 : /prata/.test(normalized) ? 3 : ci + 1;
    category.groups.forEach(function (group) {
      var match = /^(?:R\d+\s+)?Grupo\s+([A-Z])$/i.exec(group.name);
      if (match) group.name = 'Grupo ' + match[1].toUpperCase() + suffix;
    });
  });
  return { categories:categories, gameCount:categories.reduce(function (sum, c) { return sum + c.groups.reduce(function (n, g) { return n + g.matches.length; }, 0) + c.extras.filter(function (e) { return /^R\d+/.test(e.label); }).length; }, 0), teamCount:Number(pd && pd.teamCount) || teams.length };
};

// Composição do sorteio usa a mesma identidade global da classificação e da TV.
window._initialDrawGroupsModel = function (t, pd) {
  var draft = pd && pd.draft || {}, source = Array.isArray(draft.matches) ? draft.matches : [];
  var view = Object.assign({}, t || {}, draft, { matches:source });
  var phases = view.phases || [];
  var phaseIds = phases.map(function (p, i) {
    return p && p.kind === 'classification' && (p.superEight === true ||
      p.classification?.partnerRotation === 'unique_8' ||
      p.classification?.partnerRotation === 'groups' && (p.classification.rotationCategoryRules || [])
        .some(function (r) { return r.groupFormation?.mode === 'size' && Number(r.groupFormation.value) === 8; })) ? i : -1;
  }).filter(function (i) { return i >= 0; });
  if (!phaseIds.length) return null;
  var fail = function () { throw new Error('Não foi possível conferir os grupos completos. Reabra o resultado do sorteio.'); };
  if (typeof window._super8StandingsGroups !== 'function' || t?._faltamPesados || t?._resumo ||
      Number(t?._nJogos) > 0 && Array.isArray(t.matches) && t.matches.length < Number(t._nJogos)) fail();
  var games = source.filter(function (m) { return m && phaseIds.indexOf(Number(m.phaseIndex || 0)) >= 0 && !m.isBye && !m.isSitOut && !m.isTieBreak; });
  var grouped = window._super8StandingsGroups(view, games);
  var assignments = (view.scheduleWindow?.interleavedPlan?.groupAssignments || [])
    .filter(function (a) { return phaseIds.indexOf(Number(a.phaseIndex)) >= 0; });
  var seenMatches = new Set(), categories = [], order = view.combinedCategories || [];
  grouped.forEach(function (g) {
    var assignment = assignments.find(function (a) { return Number(a.phaseIndex) === g.phaseIndex &&
      a.category === g.category && Number(a.groupNumber) === g.groupIdx + 1; });
    var label = String(g.label || '').replace(/^Grupo\s+/, '');
    if (assignments.length && (!assignment || String(assignment.label).replace(/^Grupo\s+/, '') !== label)) fail();
    if (g.players.length !== 8 || !label || !g.category || order.length && order.indexOf(g.category) < 0) fail();
    var identities = new Map();
    g.matches.forEach(function (m) {
      seenMatches.add(String(m.id));
      [1, 2].forEach(function (side) {
        var names = m['team' + side] || [];
        if (names.length !== 2) fail();
        names.forEach(function (name, i) {
          var uid = (m['team' + side + 'Uids'] || [])[i], slot = (m['team' + side + 'SlotIds'] || [])[i];
          var key = uid ? 'uid:' + uid : slot || 'name:' + name;
          if (!name || name === 'A definir' || identities.has(key) && identities.get(key) !== name) fail();
          identities.set(key, name);
        });
      });
    });
    if (identities.size !== 8) fail();
    var first = g.matches.filter(function (m) { return Number(m.round || 1) === 1; });
    if (first.length !== 2 || new Set(first.flatMap(function (m) {
      return [1, 2].flatMap(function (side) { return m['team' + side].map(function (name, i) {
        var uid = (m['team' + side + 'Uids'] || [])[i];
        return uid ? 'uid:' + uid : (m['team' + side + 'SlotIds'] || [])[i] || 'name:' + name;
      }); });
    })).size !== 8) fail();
    var category = categories.find(function (c) { return c.name === g.category; });
    if (!category) { category = { name:g.category, groups:[], extras:[] }; categories.push(category); }
    category.groups.push({ name:'Grupo ' + label, label:label, phaseIndex:g.phaseIndex, groupIdx:g.groupIdx,
      players:g.players.slice(), matches:[] });
  });
  if (!grouped.length || games.some(function (m) { return !seenMatches.has(String(m.id)); }) ||
      assignments.length && grouped.length !== assignments.length) fail();
  categories.sort(function (a, b) {
    var ai = order.indexOf(a.name), bi = order.indexOf(b.name);
    return (ai < 0 ? order.length : ai) - (bi < 0 ? order.length : bi);
  });
  categories.forEach(function (c) { c.groups.sort(function (a, b) {
    if (!assignments.length) return a.phaseIndex - b.phaseIndex || a.groupIdx - b.groupIdx;
    return assignments.findIndex(function (r) { return Number(r.phaseIndex) === a.phaseIndex && r.category === c.name && Number(r.groupNumber) === a.groupIdx + 1; }) -
      assignments.findIndex(function (r) { return Number(r.phaseIndex) === b.phaseIndex && r.category === c.name && Number(r.groupNumber) === b.groupIdx + 1; });
  }); });
  return { rosterOnly:true, categories:categories, gameCount:seenMatches.size,
    playerCount:grouped.reduce(function (n, g) { return n + g.players.length; }, 0), groupCount:grouped.length };
};

// Metadados de apresentação: a exportação não aplica nem altera a agenda.
window._initialDrawPdfSchedule = function (t, pd, model) {
  var draft = pd && pd.draft || {}, byId = {}, items = {};
  function timestamp(value) {
    if (value == null || value === '') return NaN;
    try {
      if (typeof value.toMillis === 'function') return Number(value.toMillis());
      if (typeof value === 'object' && value.seconds != null) return Number(value.seconds) * 1000 + Number(value.nanoseconds || 0) / 1000000;
      return new Date(value).getTime();
    } catch (_error) { return NaN; }
  }
  function collect(match) {
    if (match && match.id != null && !match.isBye && !match.isSitOut && !byId[String(match.id)]) byId[String(match.id)] = match;
  }
  (draft.matches || []).forEach(collect);
  (draft.rounds || []).forEach(function (round) { (round.matches || []).forEach(collect); });
  var view = Object.assign({}, t, draft);
  view.id = t.id; view.matches = draft.matches; view.scheduleRevision = Number(pd && pd.scheduleRevision || 0);
  var plan = null;
  // Sem começo configurado, o planejador usa Date.now(): isso não é um horário
  // anunciado. A exportação só calcula quando há uma janela declarada.
  if (typeof window._operationalSchedulePlan === 'function' && isFinite(timestamp(view.startDate))) {
    plan = window._operationalSchedulePlan(view);
  }
  var planned = {};
  if (plan && Array.isArray(plan.items)) plan.items.forEach(function (item) { planned[String(item.matchId)] = item; });
  var displayed = [];
  model.categories.forEach(function (category) {
    category.groups.forEach(function (group) { displayed = displayed.concat(group.matches); });
    displayed = displayed.concat(category.extras.filter(function (extra) { return extra.id != null; }));
  });
  var first = Infinity, numbers = new Set(), canonicalNumbers = displayed.length > 0;
  displayed.forEach(function (match) {
    var raw = byId[match.id] || {}, suggestion = planned[match.id] || {};
    var at = timestamp(raw.scheduledAt);
    if (!isFinite(at)) at = timestamp(suggestion.scheduledAt);
    var number = Number(raw.scheduledGameNumber == null ? suggestion.scheduledGameNumber : raw.scheduledGameNumber);
    if (!Number.isInteger(number) || number < 1 || numbers.has(number)) canonicalNumbers = false;
    numbers.add(number);
    var label = isFinite(at) && typeof window._scheduleDateTimeLabel === 'function'
      ? window._scheduleDateTimeLabel(new Date(at).toISOString()) : '';
    var parts = /^(\d{2}\/\d{2}).*?(\d{2}:\d{2})/.exec(label);
    items[match.id] = { number:number, date:parts ? parts[1] : '', time:parts ? parts[2] : '' };
    if (parts && at < first) first = at;
  });
  return { items:items, canonicalNumbers:canonicalNumbers,
    firstLabel:isFinite(first) ? window._scheduleDateTimeLabel(new Date(first).toISOString()) : '' };
};

// Um arquivo para o sorteio inteiro. Cada folha conserva o layout da arte, mas
// todas as categorias e grupos entram no mesmo PDF, na ordem do modelo acima.
window._initialDrawPdfPage = function (t, category, pageGroups, extras, pageNumber, pageCount, logo, options) {
  var canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  if (!ctx) return null;
  options = options || {};
  var provenance = window.ScoreplaceRosterProvenance;
  var rosterEvents = options.rosterEvents || [];
  function marked(name, group) {
    return String(name || '') + (provenance && provenance.forAthlete(rosterEvents, name, group) ? ' *' : '');
  }
  var pageChanges = rosterEvents.filter(function (event) {
    return event.kind === 'substitution' && pageGroups.some(function (group) {
      return (!event.group || provenance.sameGroup(group.label || group.name, event.group)) &&
        group.players && group.players.some(function (name) { return String(name) === event.toName; });
    });
  });
  var schedule = options.schedule || { items:{} };
  var width = 1500, margin = 48, gap = 20, cardWidth = (width - 2 * margin - gap) / 2, line = 30;
  var sideWidth = 252, leftX = 70, versusX = 354, rightX = cardWidth - 22;
  ctx.font = '24px Arial, sans-serif';
  function lines(value, maxWidth) {
    var words = String(value || '').split(/\s+/), out = [], current = '';
    words.forEach(function (word) {
      var next = current ? current + ' ' + word : word;
      if (current && ctx.measureText(next).width > maxWidth) { out.push(current); current = word; }
      else current = next;
    });
    if (current) out.push(current);
    return out.length ? out : [''];
  }
  var blocks = pageGroups.map(function (g) {
    if (options.rosterOnly) {
      var rosterRows = g.players.map(function (name) {
        var parts = lines(marked(name, g.label || g.name), cardWidth - 40);
        return { one:[parts], height:Math.max(line + 12, parts.length * line + 12) };
      });
      return { group:g, rows:rosterRows, height:74 + rosterRows.reduce(function (n, row) { return n + row.height; }, 0) + 14 };
    }
    var rows = g.matches.map(function (m, i) {
      var one = (m.onePlayers || [m.one]).map(function (name) { return lines(marked(name, g.label || g.name), sideWidth); });
      var two = (m.twoPlayers || [m.two]).map(function (name) { return lines(marked(name, g.label || g.name), sideWidth); });
      var rowLines = Math.max(2, one.reduce(function (n, parts) { return n + parts.length; }, 0), two.reduce(function (n, parts) { return n + parts.length; }, 0));
      var slot = schedule.items[m.id] || {};
      return { label:'J' + (schedule.canonicalNumbers ? slot.number : (m.number || i + 1)), slot:slot, one:one, two:two, height:rowLines * line + 12 };
    });
    var height = 74 + rows.reduce(function (sum, row) { return sum + row.height; }, 0) + 14;
    return { group:g, rows:rows, height:height };
  });
  canvas.width = width;
  var rowHeights = [];
  for (var bi = 0; bi < blocks.length; bi += 2) rowHeights.push(Math.max(blocks[bi].height, blocks[bi + 1] ? blocks[bi + 1].height : 0));
  canvas.height = 180 + rowHeights.reduce(function (sum, h) { return sum + h + gap; }, 0) + extras.length * 42 + pageChanges.length * 30 + 68;
  function hex(value, fallback) { return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : fallback; }
  function mix(a, b, amount) {
    var v = [1, 3, 5].map(function (i) { return Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - amount) + parseInt(b.slice(i, i + 2), 16) * amount); });
    return '#' + v.map(function (n) { return n.toString(16).padStart(2, '0'); }).join('');
  }
  function luminance(value) {
    var rgb = [1, 3, 5].map(function (i) { var c = parseInt(value.slice(i, i + 2), 16) / 255; return c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4); });
    return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
  }
  function contrastRatio(a, b) {
    var pair = [luminance(a), luminance(b)].sort(function (x, y) { return y - x; });
    return (pair[0] + .05) / (pair[1] + .05);
  }
  var cover = hex(t.coverColor, '#1f2937');
  var secondary = t.coverGradientEnabled ? hex(t.coverGradientColor, cover) : cover;
  var footerBg = cover;
  if (t.coverGradientEnabled) {
    var rawAngle = Number(t.coverGradientAngle);
    var angle = Math.max(0, Math.min(360, t.coverGradientAngle == null || !Number.isFinite(rawAngle) ? 135 : rawAngle));
    var radians = angle * Math.PI / 180;
    var dx = Math.sin(radians), dy = -Math.cos(radians);
    var halfSpan = (Math.abs(dx) * width + Math.abs(dy) * canvas.height) / 2;
    var centerX = width / 2, centerY = canvas.height / 2;
    var gradient = ctx.createLinearGradient(centerX - dx * halfSpan, centerY - dy * halfSpan,
      centerX + dx * halfSpan, centerY + dy * halfSpan);
    var balance = Math.max(10, Math.min(90, Number(t.coverGradientBalance) || 50));
    var blend = t.coverGradientBlend;
    var stops = typeof window._tournamentGradientStops === 'function'
      ? window._tournamentGradientStops(balance, blend)
      : (function () {
        if (blend == null || blend === '') { var half = Math.min(15, balance, 100 - balance); return [balance - half, balance + half]; }
        var span = Math.max(0, Math.min(100, Number(blend) || 0));
        var start = Math.max(0, Math.min(100 - span, balance - span / 2));
        return [start, start + span];
      })();
    gradient.addColorStop(0, cover);
    gradient.addColorStop(stops[0] / 100, cover);
    gradient.addColorStop(stops[1] / 100, secondary);
    gradient.addColorStop(1, secondary);
    var footerPosition = ((width - margin - 70 - centerX) * dx + (canvas.height - 28 - centerY) * dy + halfSpan) / (2 * halfSpan);
    var firstStop = stops[0] / 100, secondStop = stops[1] / 100;
    footerBg = footerPosition <= firstStop ? cover : footerPosition >= secondStop ? secondary
      : mix(cover, secondary, (footerPosition - firstStop) / (secondStop - firstStop));
    ctx.fillStyle = gradient;
  } else ctx.fillStyle = cover;
  ctx.fillRect(0, 0, width, canvas.height);
  var titleColor = hex(t.titleColor, '#ffffff');
  if (luminance(titleColor) < .35) titleColor = '#ffffff';
  var accent = hex(t.brandColor, mix(cover, '#ffffff', .68));
  var cardBackground = mix(cover, '#ffffff', .12);
  var cardText = luminance(cardBackground) >= .45 ? '#172033' : '#ffffff';
  var cardAccent = contrastRatio(accent, cardBackground) >= 3
    ? accent : (luminance(cardBackground) >= .45 ? '#334155' : '#f8fafc');
  var headerTextWidth = width - 2 * margin;
  if (logo) {
    var logoWidth = Number(logo.naturalWidth || logo.width) || 1;
    var logoHeight = Number(logo.naturalHeight || logo.height) || 1;
    var logoScale = Math.min(132 / logoWidth, 132 / logoHeight);
    var drawnWidth = logoWidth * logoScale, drawnHeight = logoHeight * logoScale;
    var logoX = width - margin - drawnWidth;
    ctx.drawImage(logo, logoX, (170 - drawnHeight) / 2, drawnWidth, drawnHeight);
    headerTextWidth = logoX - margin - 28;
  }
  ctx.fillStyle = titleColor; ctx.font = 'bold 38px Arial, sans-serif';
  ctx.fillText(t.name || t.title || 'Torneio', margin, 61, headerTextWidth);
  ctx.fillStyle = accent; ctx.font = 'bold 30px Arial, sans-serif';
  ctx.fillText('RESULTADO DO SORTEIO · ' + category.name, margin, 135, headerTextWidth);
  if (options.timeMode && pageNumber === 1) {
    ctx.fillStyle = titleColor; ctx.font = '22px Arial, sans-serif';
    ctx.fillText(schedule.firstLabel ? 'Início do primeiro jogo: ' + schedule.firstLabel : 'Início a definir', margin, 98, headerTextWidth);
  }
  var y = 170;
  blocks.forEach(function (block, index) {
    var row = Math.floor(index / 2), x = margin + (index % 2) * (cardWidth + gap);
    var top = 170 + rowHeights.slice(0, row).reduce(function (sum, h) { return sum + h + gap; }, 0);
    ctx.fillStyle = cardBackground; ctx.fillRect(x, top, cardWidth, rowHeights[row]);
    ctx.fillStyle = cardAccent; ctx.font = 'bold 27px Arial, sans-serif'; ctx.fillText(block.group.name, x + 20, top + 38);
    var rowY = top + 58;
    block.rows.forEach(function (match) {
      if (options.rosterOnly) {
        ctx.fillStyle = cardText; ctx.font = '23px Arial, sans-serif'; ctx.textAlign = 'left';
        match.one[0].forEach(function (part, i) { ctx.fillText(part, x + 20, rowY + 23 + i * line); });
        rowY += match.height;
        return;
      }
      ctx.fillStyle = cardAccent; ctx.font = 'bold 21px Arial, sans-serif'; ctx.fillText(match.label, x + 20, rowY + 23);
      if (options.timeMode === 'all' && match.slot.time) {
        ctx.font = '13px Arial, sans-serif'; ctx.fillText(match.slot.date, x + 20, rowY + 42, 46);
        ctx.font = '14px Arial, sans-serif'; ctx.fillText(match.slot.time, x + 20, rowY + 61, 46);
      }
      ctx.fillStyle = cardText; ctx.font = '23px Arial, sans-serif';
      ctx.textAlign = 'center'; ctx.fillText('×', x + versusX, rowY + 23); ctx.textAlign = 'left';
      match.one.forEach(function (player, pi) { player.forEach(function (part, li) {
        var before = match.one.slice(0, pi).reduce(function (n, lines) { return n + lines.length; }, 0);
        ctx.fillText(part, x + leftX, rowY + 23 + (before + li) * line, sideWidth);
      }); });
      ctx.textAlign = 'right';
      match.two.forEach(function (player, pi) { player.forEach(function (part, li) {
        var before = match.two.slice(0, pi).reduce(function (n, lines) { return n + lines.length; }, 0);
        ctx.fillText(part, x + rightX, rowY + 23 + (before + li) * line, sideWidth);
      }); });
      ctx.textAlign = 'left';
      rowY += match.height;
    });
  });
  y = 170 + rowHeights.reduce(function (sum, h) { return sum + h + gap; }, 0);
  extras.forEach(function (extra) {
    var slot = schedule.items[extra.id] || {};
    var when = options.timeMode === 'all' && slot.time ? ' · ' + slot.date + ' ' + slot.time : '';
    ctx.fillStyle = '#ffffff'; ctx.font = '22px Arial, sans-serif';
    ctx.fillText(extra.label + ': ' + extra.name + when, margin, y + 20, width - 2 * margin); y += 42;
  });
  pageChanges.forEach(function (event) {
    ctx.fillStyle = '#ffffff'; ctx.font = '17px Arial, sans-serif';
    ctx.fillText('* ' + provenance.description(event), margin, y + 20, width - 2 * margin);
    y += 30;
  });
  ctx.fillStyle = luminance(footerBg) >= .18 ? '#000000' : '#ffffff'; ctx.font = '18px Arial, sans-serif';
  ctx.textAlign = 'left';
  if (options.generatedStamp) ctx.fillText(options.generatedStamp, margin, canvas.height - 28, width - 2 * margin - 190);
  ctx.textAlign = 'right';
  ctx.fillText('Página ' + pageNumber + ' de ' + pageCount, width - margin, canvas.height - 28);
  ctx.textAlign = 'left';
  return canvas;
};

window._initialDrawPdfBlob = function (canvases) {
  var encoder = new TextEncoder(), parts = [], offsets = [0], size = 0;
  function add(data) { var bytes = typeof data === 'string' ? encoder.encode(data) : data; parts.push(bytes); size += bytes.length; }
  function object(number, body) { offsets[number] = size; add(number + ' 0 obj\n'); add(body); add('\nendobj\n'); }
  add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  var children = canvases.map(function (_c, i) { return (3 + i * 3) + ' 0 R'; });
  object(2, '<< /Type /Pages /Kids [' + children.join(' ') + '] /Count ' + canvases.length + ' >>');
  canvases.forEach(function (canvas, i) {
    var page = 3 + i * 3, content = page + 1, image = page + 2;
    var w = 750, h = Math.round(canvas.height * w / canvas.width);
    var base64 = canvas.toDataURL('image/jpeg', .92).split(',')[1];
    var binary = atob(base64), jpeg = new Uint8Array(binary.length);
    for (var j = 0; j < binary.length; j++) jpeg[j] = binary.charCodeAt(j);
    object(page, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h + '] /Resources << /XObject << /Im0 ' + image + ' 0 R >> >> /Contents ' + content + ' 0 R >>');
    var commands = 'q\n' + w + ' 0 0 ' + h + ' 0 0 cm\n/Im0 Do\nQ\n';
    object(content, '<< /Length ' + encoder.encode(commands).length + ' >>\nstream\n' + commands + 'endstream');
    offsets[image] = size;
    add(image + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + canvas.width + ' /Height ' + canvas.height +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n');
    add(jpeg); add('\nendstream\nendobj\n');
  });
  var xref = size, count = 3 + canvases.length * 3;
  add('xref\n0 ' + count + '\n0000000000 65535 f \n');
  for (var n = 1; n < count; n++) add(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  add('trailer\n<< /Size ' + count + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  return new Blob(parts, { type:'application/pdf' });
};

window._downloadInitialDrawPdf = async function (t, pd, options) {
  options = options || {};
  var timeMode = options.timeMode === 'first' ? 'first' : 'all';
  var rosterEvents = [];
  if (window.ScoreplaceRosterProvenance && t && t.id) {
    try { rosterEvents = await window.ScoreplaceRosterProvenance.load(t.id, true); }
    catch (error) {
      if (window.showNotification) window.showNotification('Histórico indisponível', 'Não foi possível conferir as substituições. Tente novamente.', 'error');
      return false;
    }
  }
  var composition;
  try { composition = window._initialDrawGroupsModel(t, pd); }
  catch (error) {
    if (window.showNotification) window.showNotification('PDF indisponível', error.message, 'error');
    return false;
  }
  var model = composition || window._initialDrawResultModel(pd);
  if (!model.gameCount) {
    if (window.showNotification) window.showNotification('PDF indisponível', 'O sorteio ainda não tem jogos para exportar.', 'error');
    return false;
  }
  var schedule = composition ? { items:{} } : window._initialDrawPdfSchedule(t, pd, model);
  var plan = [];
  model.categories.forEach(function (category) {
    var pages = Math.max(1, Math.ceil(category.groups.length / 4));
    for (var page = 0; page < pages; page++) plan.push({ category:category,
      groups:category.groups.slice(page * 4, (page + 1) * 4), extras:page === pages - 1 ? category.extras : [] });
  });
  var logoSrc = typeof window._tourLogoSrc === 'function' ? window._tourLogoSrc(t) : (t.logoUrl || t.logoData || '');
  var logo = null;
  if (logoSrc) {
    try {
      logo = await new Promise(function (resolve, reject) {
        var image = new Image();
        image.crossOrigin = 'anonymous';
        var timer = setTimeout(function () { reject(new Error('logo timeout')); }, 12000);
        image.onload = function () { clearTimeout(timer); resolve(image); };
        image.onerror = function () { clearTimeout(timer); reject(new Error('logo')); };
        // Evita reutilizar uma resposta sem CORS mantida no cache do navegador.
        image.src = /^https?:/i.test(logoSrc)
          ? logoSrc + (logoSrc.indexOf('?') === -1 ? '?' : '&') + 'drawPdf=' + Date.now()
          : logoSrc;
      });
    } catch (_logoError) {
      // O resultado completo continua disponível se o arquivo do logo falhar.
      if (window.showNotification) window.showNotification('Logo não carregado', 'O PDF será gerado sem o logo. Tente novamente para incluí-lo.', 'warning');
    }
  }
  try {
    var generatedStamp = typeof window._documentGenerationStamp === 'function'
      ? window._documentGenerationStamp(new Date()) : '';
    var canvases = plan.map(function (entry, i) {
      return window._initialDrawPdfPage(t, entry.category, entry.groups, entry.extras, i + 1, plan.length, logo, { timeMode:composition ? null : timeMode, schedule:schedule, rosterOnly:!!composition, generatedStamp:generatedStamp, rosterEvents:rosterEvents });
    });
    if (canvases.some(function (c) { return !c; })) throw new Error('canvas unavailable');
    var url = URL.createObjectURL(window._initialDrawPdfBlob(canvases));
  } catch (pdfError) {
    console.error('[initialDrawPdf] Falha ao gerar o PDF', pdfError);
    if (window.showNotification) window.showNotification('Erro ao gerar PDF', 'Não foi possível montar o resultado do sorteio. Tente novamente.', 'error');
    return false;
  }
  var link = document.createElement('a');
  link.href = url;
  link.download = 'resultado-sorteio-' + String(t.name || t.title || 'torneio').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase() + (composition ? '-grupos.pdf' : timeMode === 'first' ? '-so-inicio.pdf' : '-com-horarios.pdf');
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 300000);
  return { url:url, filename:link.download };
};

window._bindInitialDrawPdfButton = function (button, t, pd) {
  if (!button) return;
  var originalText = button.textContent;
  button.onclick = async function () {
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = 'Preparando PDF…';
    try {
      var mode = button.getAttribute && button.getAttribute('data-draw-pdf');
      await window._downloadInitialDrawPdf(t, pd, { timeMode:mode });
      button.textContent = originalText;
    } catch (error) {
      console.error('[initialDrawPdf] Falha inesperada', error);
      if (window.showNotification) window.showNotification('Erro ao gerar PDF', 'Não foi possível baixar o resultado do sorteio. Tente novamente.', 'error');
      button.textContent = originalText;
    } finally { button.disabled = false; }
  };
};

window._renderPendingDrawPreview = function (t) {
  var pd = t && ((window.__pendingInitialDraws || {})[String(t.id)] || t.pendingDraw);
  if (!pd) return '<div style="color:var(--text-muted);font-size:0.8rem;">(sem dados)</div>';
  var esc = window._safeHtml || function (s) { return String(s == null ? '' : s); };
  var provenance = window.ScoreplaceRosterProvenance;
  var rosterEvents = t._rosterEvents || [];
  function playerHtml(name, group) {
    var event = provenance && provenance.forAthlete(rosterEvents, name, group);
    return esc(name) + (event ? '<sup title="' + esc(provenance.description(event)) + '">*</sup>' : '');
  }
  function changesHtml(group) {
    return rosterEvents.filter(function (event) {
      return event.kind === 'substitution' && (!event.group || provenance.sameGroup(group.label || group.name, event.group)) &&
        group.players && group.players.includes(event.toName);
    }).map(function (event) { return '<p class="sp-draw-change">* ' + esc(provenance.description(event)) + '</p>'; }).join('');
  }
  /* Sorteio inicial por times: o rascunho contém os jogos materializados, mas
   * ainda não existe em `t.matches`. A prévia é exclusivamente para conferência
   * da organização; a chave pública segue vazia até "Publicar sorteio". */
  if (pd.kind === 'initial') {
    if (!pd.draft) return '<div style="color:var(--text-muted);font-size:0.8rem;">Rascunho protegido. Abra a revisão para conferi-lo.</div>';
    var composition;
    try { composition = window._initialDrawGroupsModel(t, pd); }
    catch (error) { return '<div role="alert">' + esc(error.message) + '</div>'; }
    if (composition) {
      var stamp = typeof window._documentGenerationStamp === 'function' ? window._documentGenerationStamp(new Date()) : '';
      var rosterHtml = '<p class="sp-draw-generated-at">' + esc(stamp) + '</p>' +
        '<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;">' +
        '<span>' + composition.groupCount + ' grupos · ' + composition.playerCount + ' atletas</span>' +
        '<button class="btn btn-outline" data-draw-pdf="groups">Baixar PDF dos grupos</button></div>';
      composition.categories.forEach(function (category) {
        rosterHtml += '<h3>' + esc(category.name) + '</h3>';
        category.groups.forEach(function (group) {
          rosterHtml += '<section class="sp-draw-roster"><h4>' + esc(group.name) + '</h4><ul>';
          group.players.forEach(function (name) { rosterHtml += '<li class="sp-draw-player">' + playerHtml(name, group.label || group.name) + '</li>'; });
          rosterHtml += '</ul>' + changesHtml(group) + '</section>';
        });
      });
      return rosterHtml;
    }
    var model = window._initialDrawResultModel(pd);
    if (!model.gameCount) return '<div style="color:var(--text-muted);font-size:0.8rem;">(rascunho sem jogos)</div>';
    var initialStamp = typeof window._documentGenerationStamp === 'function' ? window._documentGenerationStamp(new Date()) : '';
    var initialHtml = '<p class="sp-draw-generated-at">' + esc(initialStamp) + '</p>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px;">' +
      '<span style="font-size:0.78rem;color:var(--text-muted);">' +
      (model.teamCount ? esc(String(model.teamCount)) + ' times · ' : '') + esc(String(model.gameCount)) + ' jogos</span>' +
      '<button class="btn btn-outline" data-draw-pdf="all">PDF com horários</button><button class="btn btn-outline" data-draw-pdf="first">PDF só com início</button></div>';
    model.categories.forEach(function (category, index) {
      initialHtml += '<div style="margin:14px 0 6px;"><strong style="color:var(--sp-c-22d3ee,#22d3ee);">' + esc(category.name) + '</strong></div>';
      category.groups.forEach(function (group) {
        initialHtml += '<div style="background:rgba(255,255,255,.05);border:1px solid rgba(125,211,252,.25);border-radius:8px;padding:8px 10px;margin-bottom:7px;"><strong style="font-size:.82rem;color:var(--sp-c-e2e8f0,#e2e8f0);">' + esc(group.name) + '</strong>';
        group.matches.forEach(function (m, i) {
          function playersHtml(names) { return names.map(function (name) { return '<span class="sp-draw-player">' + playerHtml(name, group.label || group.name) + '</span>'; }).join(''); }
          initialHtml += '<div class="sp-draw-result-match"><span class="sp-draw-game">J' + (m.number || i + 1) + '</span>' +
            '<span class="sp-draw-side">' + playersHtml(m.onePlayers || [m.one]) + '</span>' +
            '<span class="sp-draw-versus">×</span>' +
            '<span class="sp-draw-side">' + playersHtml(m.twoPlayers || [m.two]) + '</span></div>';
        });
        initialHtml += changesHtml(group) + '</div>';
      });
      category.extras.forEach(function (extra) { initialHtml += '<div style="font-size:.76rem;color:var(--text-muted);">' + esc(extra.label) + ': ' + esc(extra.name) + '</div>'; });
    });
    return initialHtml;
  }
  if (!Array.isArray(pd.rounds) || !pd.rounds.length) return '<div style="color:var(--text-muted);font-size:0.8rem;">(sem dados)</div>';
  var html = '';
  pd.rounds.forEach(function (round, ri) {
    html += '<div style="font-weight:700;color:var(--text-bright);margin:10px 0 4px;font-size:0.85rem;">Rodada ' + (round.round || ri + 1) + '</div>';
    if (Array.isArray(round.monarchGroups) && round.monarchGroups.length) {
      round.monarchGroups.forEach(function (g) {
        html += '<div style="background:var(--sp-g-255-255-255-004,rgba(255,255,255,0.04));border-radius:8px;padding:8px 10px;margin-bottom:6px;">' +
          '<div style="font-size:0.78rem;font-weight:700;color:var(--sp-c-22d3ee,#22d3ee);margin-bottom:4px;">' + esc(g.name || '') + '</div>';
        (g.matches || []).forEach(function (m) {
          html += '<div style="font-size:0.78rem;color:var(--text-main);">' + esc(m.p1) + ' <span style="opacity:0.55;">×</span> ' + esc(m.p2) + '</div>';
        });
        html += '</div>';
      });
    } else {
      (round.matches || []).filter(function (m) { return m && !m.isSitOut; }).forEach(function (m) {
        if (m.isBye) { html += '<div style="font-size:0.78rem;color:var(--text-muted);">' + esc(m.p1) + ' — BYE</div>'; return; }
        html += '<div style="font-size:0.78rem;color:var(--text-main);">' + esc(m.p1) + ' <span style="opacity:0.55;">×</span> ' + esc(m.p2) + '</div>';
      });
    }
    var folgas = (round.matches || []).filter(function (m) { return m && m.isSitOut; });
    if (folgas.length) html += '<div style="font-size:0.72rem;color:var(--text-muted);margin-top:4px;">Folga: ' + folgas.map(function (m) { return esc(m.p1); }).join(', ') + '</div>';
  });
  return html;
};

// O resultado continua disponível depois da publicação: o rascunho protegido é
// descartado nesse momento, mas os jogos Rei/Rainha publicados preservam os
// mesmos confrontos. A imagem e a prévia usam o mesmo modelo de dados.
window._publishedInitialDrawData = function (t) {
  var allMatches = t && typeof window._collectAllMatches === 'function'
    ? window._collectAllMatches(t) : t && t.matches || [];
  var matches = allMatches.filter(function (m) {
    return m && (m.isMonarch === true || m.monarchGroup != null);
  });
  return matches.length ? { kind:'initial', draft:{ matches:matches, rounds:[], competitionTeams:t.competitionTeams || [] } } : null;
};

window._openPublishedInitialDrawResult = async function (tId) {
  var t = window._findTournamentById ? window._findTournamentById(tId) :
    window.AppStore && (window.AppStore.tournaments || []).find(function (x) { return String(x.id) === String(tId); });
  var pd = window._publishedInitialDrawData(t);
  if (!pd) {
    if (window.showNotification) window.showNotification('Resultado indisponível', 'Os jogos do sorteio ainda não foram carregados.', 'error');
    return;
  }
  var rosterEvents = [];
  if (window.ScoreplaceRosterProvenance) {
    try { rosterEvents = await window.ScoreplaceRosterProvenance.load(t.id, true); }
    catch (_error) {
      if (window.showNotification) window.showNotification('Histórico indisponível', 'Não foi possível conferir as substituições. Tente novamente.', 'error');
      return;
    }
  }
  var old = document.getElementById('published-draw-result-overlay'); if (old) old.remove();
  var overlay = document.createElement('div');
  overlay.id = 'published-draw-result-overlay'; overlay.className = 'modal-overlay active';
  var preview = window._renderPendingDrawPreview(Object.assign({}, t, { id:'published:' + String(t.id), pendingDraw:pd, _rosterEvents:rosterEvents }));
  overlay.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-label="Resultado do sorteio" style="width:min(920px,96vw);max-height:88%;display:flex;flex-direction:column;">' +
    '<div style="display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:10px;"><h2 style="margin:0;font-size:1.15rem;">Resultado do sorteio</h2><button class="btn btn-outline" data-close>Fechar</button></div>' +
    '<div style="overflow:auto;padding-right:4px;">' + preview + '</div></div>';
  overlay.querySelector('[data-close]').onclick = function () { overlay.remove(); };
  overlay.querySelectorAll('[data-draw-pdf]').forEach(function (button) { window._bindInitialDrawPdfButton(button, t, pd); });
  document.body.appendChild(overlay);
};

// Agenda antes da publicação: usa o mesmo planejador da agenda operacional, mas
// monta uma visão efêmera sobre `pendingDraw.draft`. Assim a organização pode mudar
// a ordem ou a quadra e ver os outros jogos se rearranjarem sem criar jogos públicos.
window._finishDrawTransition = function (tId) {
  if (String(window.__openingPendingInitialScheduleFromDraw || '') !== String(tId)) return;
  window.__openingPendingInitialScheduleFromDraw = null;
  if (typeof window._hideLoading === 'function') window._hideLoading();
  if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
};
window._openPendingInitialSchedule = function (tId) {
  var getTournament = window._findTournamentById || function (id) {
    return window.AppStore && (window.AppStore.tournaments || []).find(function (x) { return String(x.id) === String(id); });
  };
  var t = getTournament(tId), cache = window.__pendingInitialDraws || (window.__pendingInitialDraws = {}), pd = t && (cache[String(tId)] || t.pendingDraw), draft = pd && pd.kind === 'initial' && pd.draft;
  if (t && pd && pd.kind === 'initial' && !draft) {
    if (window.showNotification) window.showNotification('Abrindo revisão…', 'Carregando o rascunho protegido da organização.', 'info');
    window._callCF('getPendingInitialDraw', { tournamentId:String(tId), sandbox:String(tId).indexOf('sb_')===0 }, 'Entre na sua conta para revisar o sorteio.')
      .then(function (res) { var dado = (res && res.data && res.data.pendingDraw) || null; if (!dado) throw new Error('Rascunho indisponível.'); cache[String(tId)] = dado; window._openPendingInitialSchedule(tId); if (window._rerenderBracket) window._rerenderBracket(tId); })
      .catch(function (e) { window._finishDrawTransition(tId); if (window.showNotification) window.showNotification('Revisão indisponível', (e && e.message) || 'Tente novamente.', 'error'); });
    return;
  }
  if (!t || !draft || !Array.isArray(draft.matches) || !draft.matches.length || typeof window._operationalSchedulePlan !== 'function') {
    window._finishDrawTransition(tId);
    if (window.showNotification) window.showNotification('Agenda indisponível', 'Atualize a tela e tente novamente.', 'error');
    return;
  }
  var esc = window._safeHtml || function (s) { return String(s == null ? '' : s); };
  var manual = {}, activeDay = '', gridScroll = { top:0, left:0 }, revealNames = false;
  var old = document.getElementById('sp-pending-schedule-overlay'); if (old) old.remove();
  var overlay = document.createElement('div'); overlay.id = 'sp-pending-schedule-overlay';
  // A grade rola lateralmente no seu próprio painel. O overlay nunca pode rolar
  // no eixo X: Voltar e Publicar pertencem ao cabeçalho da página e devem ficar
  // visíveis mesmo quando existem muitas quadras.
  overlay.style.cssText = 'position:fixed;inset:0;z-index:200100;background:rgba(2,6,23,.78);padding:18px;overflow:hidden;box-sizing:border-box;';
  // ⛔ REVISÃO PENDENTE NÃO PODE SUMIR AO VOLTAR DA AGENDA. O rascunho ainda
  // existe até Anular ou Publicar; portanto o detalhe canônico precisa ser
  // repintado com os únicos retornos coerentes: Planejar novamente ou Anular.
  function returnToPendingDetail() {
    overlay.remove();
    if (pd && typeof window._rememberPendingDrawMarker === 'function') window._rememberPendingDrawMarker(tId, pd);
    var container = document.getElementById('view-container');
    if (container && typeof window.renderTournaments === 'function') window.renderTournaments(container, String(tId));
  }
  function view() {
    var x = Object.assign({}, t, draft);
    x.id = t.id; x.matches = draft.matches; x.scheduleRevision = Number(pd.scheduleRevision || 0);
    return x;
  }
  function saveSchedule(latest) {
    return window._callCF('setPendingInitialSchedule', { tournamentId:String(t.id), sandbox:String(t.id).indexOf('sb_')===0, jogos:latest.items.map(function (i) { return { matchId:i.matchId, court:i.court, scheduledAt:i.scheduledAt, scheduledGameNumber:i.scheduledGameNumber, scheduleLocked:true }; }) }, 'Entre na sua conta para salvar a agenda.')
      .then(function (res) {
        /* Mantém o cofre já aberto coerente até a próxima leitura autenticada. */
        latest.items.forEach(function (item) {
          var match = (draft.matches || []).find(function (m) { return String(m.id) === String(item.matchId); });
          if (match) { match.court = item.court; match.scheduledAt = item.scheduledAt; match.scheduledGameNumber = item.scheduledGameNumber; match.scheduleLocked = true; match.scheduleSource = 'organizer'; }
        });
        return res;
      });
  }
  function plan() { return window._operationalSchedulePlan(view(), Object.keys(manual).map(function (id) { return manual[id]; })); }
  function render() {
    /* ⛔ REGRESSÃO DE EDIÇÃO DA GRADE: soltar um jogo recalcula a agenda e
     * reconstrói o HTML da grade. Sem guardar a rolagem do painel, o navegador
     * volta para (0,0) e faz a organização perder o ponto que estava ajustando.
     * A barra fica fora da rolagem; somente este painel pode ter sua posição
     * preservada entre um drop e o próximo render. */
    var previousScroll = overlay.querySelector('[data-pis-scroll]');
    if (previousScroll) gridScroll = { top:previousScroll.scrollTop, left:previousScroll.scrollLeft };
    var p = plan(), board = window._operationalScheduleGrid(view(), p, { prefix:'pis', activeDay:activeDay, renumberBySchedule:true, scrollOwner:'parent', revealNames:revealNames }); activeDay = board.activeDay;
    overlay.innerHTML = '<div role="dialog" aria-modal="true" style="width:100%;max-width:1600px;height:100%;margin:0 auto;background:#111827;border:1px solid rgba(56,189,248,.5);border-radius:16px;box-sizing:border-box;overflow:hidden;color:var(--text-main);box-shadow:0 24px 70px rgba(0,0,0,.55);display:flex;flex-direction:column;isolation:isolate">' +
      /* ⛔ REGRESSÃO DO CABEÇALHO DA AGENDA: este bloco é IRMÃO do painel que
       * rola, e não `sticky` dentro dele. Sticky deixava a grade pintar por trás
       * da barra em alguns navegadores/zoom. A única área com overflow é
       * `[data-pis-scroll]`; Voltar, Salvar ajustes, Publicar E as abas de dia
       * ficam sempre opacos, visíveis e fora da rolagem vertical/horizontal. */
      '<div data-pis-toolbar style="position:relative;z-index:2;flex:none;padding:16px;background:#111827;border-bottom:1px solid rgba(148,163,184,.28);box-shadow:0 8px 16px rgba(2,6,23,.55)"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center"><button type="button" data-pis-close class="btn btn-outline" style="flex:none">← Voltar</button><h2 style="margin:0;min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center;font-size:1.05rem">📍 Planejar antes de publicar</h2><div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;flex:none;flex-wrap:wrap"><button type="button" data-pis-shuffle class="btn btn-outline" title="Mantém os slots de quadra e horário; troca os jogos do dia">↻ Embaralhar</button><button type="button" data-pis-copy-other-day class="btn btn-outline" title="Repete no dia aberto os mesmos horários e quadras do outro dia">⧉ Copiar estrutura</button><button type="button" data-pis-apply class="btn btn-outline">Salvar ajustes</button><button type="button" data-pis-publish class="btn btn-shine" style="background:#10b981;color:#fff">🚀 Publicar</button></div></div><p style="margin:8px 0 0;font-size:.82rem;line-height:1.4;color:#cbd5e1">A estrutura desta grade é o contrato da chave: dia, horário, quadra, ordem e confronto só mudam por ação explícita da organização.</p></div>' +
      '<div data-pis-day-tabs style="position:relative;z-index:2;flex:none;padding:10px 16px;background:#111827;border-bottom:1px solid rgba(148,163,184,.28);box-shadow:0 6px 12px rgba(2,6,23,.4)">' + board.tabsHtml + '</div>' +
      '<div data-pis-scroll style="position:relative;z-index:1;flex:1;min-height:0;overflow:auto;padding:16px;box-sizing:border-box"><div style="font-size:.76rem;color:#94a3b8;margin-bottom:6px">' + p.items.length + ' jogos · ' + p.courts.length + ' quadras. Cada linha é um horário; cada coluna é uma quadra. Horários são estimados e podem mudar conforme o andamento.</div>' +
      (!p.cabe ? '<div style="margin:0 0 10px;color:#fbbf24;font-size:.82rem;font-weight:700">⚠ Agenda incompleta: ' + (p.unscheduledCount || 0) + ' jogo(s) sem horário dentro dos dias configurados' + (p.extraMs ? '; excedente de ' + Math.ceil(p.extraMs / 60000) + ' min' : '') + '. Corrija as janelas ou a distribuição antes de salvar/publicar.</div>' : '') + board.gridHtml +
      '</div></div>';
    var restoredScroll = overlay.querySelector('[data-pis-scroll]');
    if (typeof window._hydrateUidNames === 'function') window._hydrateUidNames(overlay);
    if (restoredScroll) { restoredScroll.scrollTop = gridScroll.top; restoredScroll.scrollLeft = gridScroll.left; }
    var revealButton = overlay.querySelector('[data-pis-reveal-all]');
    if (revealButton) revealButton.onclick = function () { revealNames = !revealNames; render(); };
    overlay.querySelector('[data-pis-close]').onclick = returnToPendingDetail;
    Array.prototype.forEach.call(overlay.querySelectorAll('[data-pis-day]'), function (control) { control.onclick = function () { activeDay = control.getAttribute('data-pis-day'); render(); }; });
    function orderSlots(items) {
      return (items || []).slice().sort(function (a, b) {
        var at = Date.parse(a.scheduledAt || ''), bt = Date.parse(b.scheduledAt || '');
        if (at !== bt) return at - bt;
        var ac = p.courts.indexOf(a.court), bc = p.courts.indexOf(b.court);
        if (ac !== bc) return ac - bc;
        return String(a.matchId).localeCompare(String(b.matchId));
      });
    }
    function itemsOn(day) { return (p.items || []).filter(function (item) { return window._scheduleLocalDayKey(item.scheduledAt) === day; }); }
    function fixMatchOnSlot(matchId, slot) {
      manual[String(matchId)] = { matchId:String(matchId), court:slot.court, scheduledAt:slot.scheduledAt };
    }
    function applySlots(assignments) {
      // Uma ação de toolbar é atômica: se algum slot for inválido, não deixamos
      // metade da agenda alterada. Isto evita o falso "copiei" que antes só
      // guardava parte das mudanças no objeto manual.
      if (!Array.isArray(assignments) || !assignments.length || assignments.some(function (entry) {
        return !entry || !entry.matchId || !entry.slot || !entry.slot.court || !entry.slot.scheduledAt;
      })) return false;
      assignments.forEach(function (entry) { fixMatchOnSlot(entry.matchId, entry.slot); });
      return true;
    }
    function shuffledGames(slots) {
      var games = slots.slice(), changed = false;
      // Fisher–Yates é o sorteio; porém sua permutação pode ser a identidade.
      // Um clique em "Embaralhar" precisa SEMPRE produzir uma ordem nova quando
      // existem dois ou mais jogos, ou a organização não tem feedback material.
      for (var i = games.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1)), swap = games[i];
        games[i] = games[j]; games[j] = swap;
      }
      for (var index = 0; index < games.length; index++) {
        if (String(games[index].matchId) !== String(slots[index].matchId)) { changed = true; break; }
      }
      if (!changed && games.length > 1) games.push(games.shift());
      return games;
    }
    function matchForSlot(slot) {
      return (draft.matches || []).find(function (match) { return String(match && match.id) === String(slot && slot.matchId); }) || null;
    }
    function structuralKey(slot) {
      var match = matchForSlot(slot);
      if (!match) return '';
      var category = String(match.category || (match.team1Obj && match.team1Obj.category) || (match.team2Obj && match.team2Obj.category) || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        // Dia feminino e masculino podem usar o mesmo molde. A categoria
        // competitiva que precisa coincidir é Light/Power/Extreme, não o gênero.
        .replace(/\b(fem|feminina|feminino|masc|masculina|masculino|female|male)\b/g, '')
        .replace(/[^a-z0-9]+/g, ' ').trim();
      var a = String(match.p1CompetitionTeamId || (match.team1Obj && match.team1Obj.competitionTeamId) || '').trim();
      var b = String(match.p2CompetitionTeamId || (match.team2Obj && match.team2Obj.competitionTeamId) || '').trim();
      if (!category || !a || !b) return '';
      return [String(match.round || 1), category, [a, b].sort().join('×')].join('|');
    }
    var shuffleButton = overlay.querySelector('[data-pis-shuffle]');
    if (shuffleButton) shuffleButton.onclick = function () {
      var slots = orderSlots(itemsOn(activeDay));
      if (slots.length < 2) {
        if (window.showNotification) window.showNotification('Não há jogos para embaralhar', 'Este dia precisa ter ao menos dois jogos.', 'info');
        return;
      }
      var games = shuffledGames(slots);
      // Apenas o conteúdo dos slots muda. O desenho decidido pela
      // organização (dia, horário e quadra) continua intacto e visível na grade.
      var changed = applySlots(games.map(function (game, index) { return { matchId:game.matchId, slot:slots[index] }; }));
      if (!changed) {
        if (window.showNotification) window.showNotification('Jogos não embaralhados', 'Não foi possível montar uma nova ordem para este dia.', 'error');
        return;
      }
      if (window.showNotification) window.showNotification('Jogos embaralhados', 'Confrontos alterados; dia, horário e quadra foram preservados.', 'success');
      render();
    };
    var copyOtherDayButton = overlay.querySelector('[data-pis-copy-other-day]');
    if (copyOtherDayButton) copyOtherDayButton.onclick = function () {
      var otherDay = (board.days || []).find(function (day) { return day !== activeDay; });
      var target = orderSlots(itemsOn(activeDay)), source = orderSlots(itemsOn(otherDay));
      if (!otherDay || !target.length || !source.length) {
        if (window.showNotification) window.showNotification('Estrutura não copiada', 'Abra um dia que tenha jogos e mantenha outro dia planejado como referência.', 'warning');
        return;
      }
      // ⛔ NÃO COPIAR POR ÍNDICE. Isso ignorava a organização real do sorteio:
      // ao trocar a ordem dos cards, Fem Light poderia herdar o lugar de Power
      // e um confronto Venom × Blast cair no slot de outro adversário. O molde
      // é o próprio confronto: rodada + categoria equivalente + dois times.
      var sourceByStructure = {}, ambiguous = {};
      source.forEach(function (slot) {
        var key = structuralKey(slot);
        if (!key) return;
        if (sourceByStructure[key]) { ambiguous[key] = true; return; }
        sourceByStructure[key] = slot;
      });
      var usedSource = {}, unmatched = [], assignments = target.map(function (targetSlot) {
        var key = structuralKey(targetSlot), slot = key && !ambiguous[key] ? sourceByStructure[key] : null;
        if (!slot || usedSource[String(slot.matchId)]) { unmatched.push(targetSlot); return null; }
        var date = new Date(slot.scheduledAt || ''), clock = isNaN(date.getTime()) ? '' : String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
        var when = window._scheduleIsoOnDay && window._scheduleIsoOnDay(activeDay, clock);
        if (!when) { unmatched.push(targetSlot); return null; }
        usedSource[String(slot.matchId)] = true;
        return { matchId:targetSlot.matchId, slot:{ court:slot.court, scheduledAt:when } };
      });
      if (unmatched.length || !applySlots(assignments)) {
        if (window.showNotification) window.showNotification('Estrutura não copiada', unmatched.length + ' jogo(s) não têm um equivalente de categoria, rodada e confronto no outro dia. Nada foi alterado.', 'warning');
        return;
      }
      if (window.showNotification) window.showNotification('Estrutura copiada', 'Cada confronto equivalente recebeu a mesma quadra e o mesmo horário relativo do outro dia. Salve os ajustes para confirmar.', 'success');
      render();
    };
    Array.prototype.forEach.call(overlay.querySelectorAll('[data-pis-match]'), function (card) {
      card.ondragstart = function (event) { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', card.getAttribute('data-pis-match')); };
      card.ondragover = function (event) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; };
      card.ondrop = function (event) {
        event.preventDefault(); var fromId = event.dataTransfer.getData('text/plain'), toId = card.getAttribute('data-pis-match');
        var from = p.items.find(function (x) { return String(x.matchId) === String(fromId); }), to = p.items.find(function (x) { return String(x.matchId) === String(toId); });
        if (!from || !to || from.matchId === to.matchId) return;
        manual[from.matchId] = { matchId:from.matchId, court:to.court, scheduledAt:to.scheduledAt };
        manual[to.matchId] = { matchId:to.matchId, court:from.court, scheduledAt:from.scheduledAt };
        render();
      };
    });
    /* A grade da revisão precisa aceitar soltar no vazio, não só sobre outro
       * card. Sem isso as quadras disponíveis ficavam visualmente e operacionalmente
       * inutilizáveis, mesmo quando o organizador tentava preenchê-las à mão. */
    Array.prototype.forEach.call(overlay.querySelectorAll('[data-pis-empty-slot]'), function (empty) {
      empty.ondragover = function (event) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; };
      empty.ondrop = function (event) {
        event.preventDefault(); var fromId = event.dataTransfer.getData('text/plain');
        var from = p.items.find(function (x) { return String(x.matchId) === String(fromId); });
        if (!from) return;
        manual[from.matchId] = { matchId:from.matchId, court:empty.getAttribute('data-pis-court'), scheduledAt:new Date(Number(empty.getAttribute('data-pis-time'))).toISOString() };
        render();
      };
    });
    overlay.querySelector('[data-pis-apply]').onclick = function (event) {
      var button = event.currentTarget, latest = plan();
      if (!latest.cabe) { if (window.showNotification) window.showNotification('Agenda incompleta', 'Há jogos sem horário dentro dos dias configurados.', 'error'); return; }
      button.disabled = true; button.textContent = 'Salvando agenda…';
      saveSchedule(latest)
        .then(function () { if (window.showNotification) window.showNotification('Agenda do rascunho salva', 'A chave continua em revisão até você publicar.', 'success'); returnToPendingDetail(); })
        .catch(function (e) { button.disabled=false; button.textContent='Salvar ajustes'; if (window.showNotification) window.showNotification('Agenda não salva', (e && e.message) || 'Tente novamente.', 'error'); });
    };
    Array.prototype.forEach.call(overlay.querySelectorAll('[data-pis-publish]'), function (publishButton) {
      publishButton.onclick = function (event) {
        var button = event.currentTarget, latest = plan();
        // Decisão explícita da organização (17/out/2026): não publicar jogos
        // fora dos dias/horários do torneio só porque quadras ficaram livres.
        if (!latest.cabe) { if (window.showNotification) window.showNotification('Publicação bloqueada', 'Há jogos sem horário dentro dos dias configurados.', 'error'); return; }
        button.disabled = true; button.textContent = 'Publicando…';
        saveSchedule(latest)
          .then(function () { return window._publishPendingDraw(tId); })
          .then(function (published) { if (published) overlay.remove(); else { button.disabled = false; button.textContent = '🚀 Publicar'; } })
          .catch(function (e) {
            button.disabled = false; button.textContent = '🚀 Publicar';
            if (window.showNotification) window.showNotification('Sorteio não publicado', (e && e.message) || 'Não foi possível salvar a agenda e publicar o sorteio.', 'error');
          });
      };
    });
  }
  document.body.appendChild(overlay); render();
  window._finishDrawTransition(tId);
};

  /* ⛔ REGRESSÃO CRÍTICA — NÃO REMOVER NEM VOLTAR A DEPENDER SÓ DE `t.pendingDraw`.
 * O mesmo defeito reapareceu diversas vezes: a Function já tinha gravado o sorteio
 * privado e a UI exibia o toast “Sorteio em revisão”, mas o listener ainda carregava
 * o retrato anterior. Resultado inaceitável: o organizador ficava sem Ver, Planejar,
 * Anular e Publicar, embora fosse o único que pudesse concluir o fluxo.
 *
 * Invariável: enquanto o servidor informar revisão pendente, o detalhe do organizador
 * SEMPRE expõe os quatro controles. O marcador é a única coisa que o cliente guarda;
 * times, confrontos e agenda continuam exclusivamente no cofre privado da Function. */
window._rememberPendingDrawMarker = function (tId, marker) {
  if (!tId || !marker) return;
  var all = window.__pendingDrawMarkers || (window.__pendingDrawMarkers = {});
  all[String(tId)] = marker;
};
window._invalidatePendingDrawReview = function (tId) {
  var id = String(tId);
  var generations = window.__pendingDrawMarkerGeneration || (window.__pendingDrawMarkerGeneration = {});
  generations[id] = (Number(generations[id]) || 0) + 1;
  if (window.__pendingInitialDraws) delete window.__pendingInitialDraws[id];
  if (window.__pendingDrawMarkers) delete window.__pendingDrawMarkers[id];
  if (window.__pendingDrawMarkerLoads) delete window.__pendingDrawMarkerLoads[id];
};
window._pendingDrawMarkerFor = function (t) {
  if (!t) return null;
  var cached = window.__pendingDrawMarkers && window.__pendingDrawMarkers[String(t.id)];
  return cached || t.pendingDraw || null;
};
/* Leitura estreita, autenticada e só para organização. Ela recupera o MARCADOR
 * quando o snapshot local ainda está velho; a chave continua no cofre privado. */
window._hydratePendingDrawMarker = function (tId) {
  var id = String(tId || '');
  if (!id || !(window._callCF)) return Promise.resolve(null);
  var state = window.__pendingDrawMarkerLoads || (window.__pendingDrawMarkerLoads = {});
  if (state[id] && state[id].promise) return state[id].promise;
  var generation = Number((window.__pendingDrawMarkerGeneration || {})[id]) || 0;
  var promise = window._callCF('getPendingDrawReviewState', { tournamentId:id, sandbox:id.indexOf('sb_')===0 }, 'Entre na sua conta para revisar o sorteio.')
    .then(function (res) {
      if ((Number((window.__pendingDrawMarkerGeneration || {})[id]) || 0) !== generation) return null;
      var out = (res && res.data) || res || {}, marker = out.pendingDraw || null;
      if (marker) window._rememberPendingDrawMarker(id, marker);
      else if (window.__pendingDrawMarkers) delete window.__pendingDrawMarkers[id];
      /* Não depender de uma atualização genérica/assíncrona: acabamos de obter o
       * marcador que torna os controles visíveis. Re-renderiza explicitamente o
       * detalhe que está aberto, no mesmo fluxo e com o mesmo id. */
      var currentHash = window.location.hash || '', container = document.getElementById('view-container');
      if (container && String(window.__openingPendingInitialScheduleFromDraw || '') !== id && currentHash.indexOf('#tournaments/' + encodeURIComponent(id)) === 0 && typeof window.renderTournaments === 'function') {
        window.renderTournaments(container, id);
      }
      return marker;
    })
    .catch(function () {
      if ((Number((window.__pendingDrawMarkerGeneration || {})[id]) || 0) !== generation) return null;
      return null;
    });
  state[id] = { promise: promise };
  return promise;
};

window._openPendingDrawReview = function (tId, markerRetry) {
  var getTournament = window._findTournamentById || function (id) {
    return window.AppStore && (window.AppStore.tournaments || []).find(function (x) { return String(x.id) === String(id); });
  };
  var t = getTournament(tId), marker = window._pendingDrawMarkerFor(t);
  if (!t) {
    window._finishDrawTransition(tId);
    if (window._phaseGridDrawFinished) window._phaseGridDrawFinished(tId, 'Torneio indisponível após o sorteio.');
    return;
  }
  if (!marker) {
    if (markerRetry) {
      window._finishDrawTransition(tId);
      if (window._phaseGridDrawFinished) window._phaseGridDrawFinished(tId, 'O servidor ainda não confirmou o sorteio.');
      if (window.showNotification) window.showNotification('Revisão indisponível', 'O servidor ainda não confirmou o sorteio. Abra o torneio novamente.', 'error');
      var container = document.getElementById('view-container');
      if (container && typeof window.renderTournaments === 'function') window.renderTournaments(container, tId);
      else window.location.hash = '#tournaments/' + encodeURIComponent(String(tId));
      return;
    }
    if (window.__pendingDrawMarkerLoads) delete window.__pendingDrawMarkerLoads[String(tId)];
    window._hydratePendingDrawMarker(tId).then(function () { window._openPendingDrawReview(tId, true); });
    return;
  }
  var cache = window.__pendingInitialDraws || (window.__pendingInitialDraws = {}), draft = cache[String(tId)];
  if (!draft && marker.kind === 'initial') {
    if (window.showNotification) window.showNotification('Abrindo revisão…', 'Carregando a chave protegida da organização.', 'info');
    window._callCF('getPendingInitialDraw', { tournamentId:String(tId), sandbox:String(tId).indexOf('sb_')===0 }, 'Entre na sua conta para revisar o sorteio.')
      .then(function (res) { var out = (res && res.data) || res || {}; if (!out.pendingDraw) throw new Error('Rascunho indisponível.'); cache[String(tId)] = out.pendingDraw; window._openPendingDrawReview(tId); })
      .catch(function (e) {
        window._finishDrawTransition(tId);
        if (window._phaseGridDrawFinished) window._phaseGridDrawFinished(tId, (e && e.message) || 'Rascunho indisponível.');
        if (window.showNotification) window.showNotification('Revisão indisponível', (e && e.message) || 'Tente novamente.', 'error');
        var container = document.getElementById('view-container');
        if (container && typeof window.renderTournaments === 'function') window.renderTournaments(container, tId);
        else window.location.hash = '#tournaments/' + encodeURIComponent(String(tId));
      });
    return;
  }
  var old = document.getElementById('pending-draw-review-overlay'); if (old) old.remove();
  var overlay = document.createElement('div');
  overlay.id = 'pending-draw-review-overlay'; overlay.className = 'modal-overlay active';
  var formedOpening=typeof window._hasFormedOpening==='function' && window._hasFormedOpening(t);
  /* ⛔ Área, não viewport: `.modal-overlay` ocupa o retângulo fixo e `.modal` usa
   * porcentagem por contrato. Não reintroduza vh aqui: sob zoom do body ele escapa da área. */
  overlay.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-label="'+(formedOpening?'Revisar jogos gerados':'Revisar sorteio')+'" style="width:min(920px,96vw);max-height:88%;display:flex;flex-direction:column;">' +
    '<div style="display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:10px;"><h2 style="margin:0;font-size:1.15rem;">'+(formedOpening?'👁️ Jogos gerados em revisão':'👁️ Chave sorteada em revisão')+'</h2><button class="btn btn-outline" data-close>Voltar</button></div>' +
    '<div style="color:var(--text-muted);font-size:.86rem;margin-bottom:12px;">Ainda privada: participantes não veem nem recebem notificações.</div>' +
    '<div style="overflow:auto;padding-right:4px;">' + (window._renderPendingDrawPreview ? window._renderPendingDrawPreview(t) : '') + '</div>' +
    '<div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:14px;">' +
      (marker.kind === 'initial' ? '<button class="btn btn-outline" data-plan' + (!(draft && draft.draft && Array.isArray(draft.draft.matches) && draft.draft.matches.length) ? ' disabled' : '') + '>📍 Planejar quadras e horários</button>' : '') +
      '<button class="btn btn-outline" style="color:var(--sp-c-f87171,#f87171);border-color:rgba(248,113,113,.5);" data-annul>✕ Anular</button>' +
      '<button class="btn btn-shine" style="background:#10b981;color:#fff;" data-publish>🚀 '+(formedOpening?'Publicar jogos':'Publicar sorteio')+'</button>' +
      '<button class="btn btn-outline" data-close>Voltar</button></div></div>';
  overlay.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = function () { overlay.remove(); }; });
  overlay.querySelectorAll('[data-draw-pdf]').forEach(function (button) {
    window._bindInitialDrawPdfButton(button, t, (window.__pendingInitialDraws || {})[String(tId)] || t.pendingDraw);
  });
  var plan = overlay.querySelector('[data-plan]'); if (plan) plan.onclick = function () { overlay.remove(); window._openPendingInitialSchedule(tId); };
  var annul = overlay.querySelector('[data-annul]'); if (annul) annul.onclick = function () { overlay.remove(); window._annulPendingDraw(tId); };
  var publish = overlay.querySelector('[data-publish]'); if (publish) publish.onclick = function () { overlay.remove(); window._publishPendingDraw(tId); };
  document.body.appendChild(overlay);
  window._finishDrawTransition(tId);
  if (window._phaseGridDrawFinished) window._phaseGridDrawFinished(tId);
};

window._renderPendingDrawBanner = function (t) {
  var marker = window._pendingDrawMarkerFor(t);
  if (!t || !marker) return '';
  /* ⛔ Aqui a chamada era por APELIDO (`store.isOrganizer`) e escapou das minhas duas
   * primeiras contagens, que procuravam o nome do objeto. Por isso o portão desta leva
   * olha a ÁRVORE e o nome do MÉTODO, não o receptor. */
  if (!window._souOrganizador(t)) return '';
  var esc = window._safeHtml || function (s) { return String(s == null ? '' : s); };
  var formedOpening=typeof window._hasFormedOpening==='function' && window._hasFormedOpening(t);
  return '<div style="border:2px solid #f59e0b;background:rgba(245,158,11,0.10);border-radius:14px;padding:14px 16px;margin:0 0 1rem;">' +
    '<div style="font-size:1rem;font-weight:800;color:var(--sp-c-fbbf24,#fbbf24);margin-bottom:4px;">'+(formedOpening?'🔒 Jogos gerados em revisão':'🔒 Sorteio em revisão')+'</div>' +
    '<div style="font-size:0.82rem;color:var(--text-main);line-height:1.45;margin-bottom:10px;">'+(formedOpening?'Confira os grupos e os confrontos fixos. Você pode ajustar quadras e horários, publicar ou anular estes jogos.':'Confira os grupos e os confrontos. Você pode ajustar quadras e horários, publicar ou anular este sorteio.')+'</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
      (marker.kind === 'initial' ? '<button class="btn btn-outline" onclick="event.stopPropagation(); window._openPendingDrawReview(\'' + esc(t.id) + '\')">'+(formedOpening?'👁️ Conferir jogos':'👁️ Resultado do sorteio')+'</button><button class="btn btn-outline" onclick="event.stopPropagation(); window._openPendingInitialSchedule(\'' + esc(t.id) + '\')">📍 Ajustar torneio</button>' : '<button class="btn btn-outline" onclick="event.stopPropagation(); window._openPendingDrawReview(\'' + esc(t.id) + '\')">👁️ Conferir torneio</button>') +
      '<button class="btn btn-outline" style="color:var(--sp-c-f87171,#f87171);border-color:rgba(248,113,113,0.5);" onclick="event.stopPropagation(); window._annulPendingDraw(\'' + esc(t.id) + '\')">✕ Anular</button>' +
    '</div>' +
  '</div>';
};

window._publishPendingDraw = async function (tId) {
  try {
    var res=await window._callCF('resolvePendingDraw',{ tournamentId:String(tId), sandbox:String(tId).indexOf('sb_')===0, action:'publish' },'Entre na sua conta para publicar o sorteio.');
    var out=(res&&res.data)||{};
    if(!out.changed) return false;
    window._invalidatePendingDrawReview(tId);
    if(window.showNotification) window.showNotification(
      out.publishedPublicly === true ? '🚀 Chave publicada!' : '✓ Chave privada finalizada',
      out.publishedPublicly === true
        ? 'A chave e os horários estimados foram liberados aos inscritos. Os horários podem mudar conforme o andamento.'
        : 'A chave e a agenda foram finalizadas somente para a organização. Nenhum participante foi avisado.',
      'success'
    );
    if(window._rerenderBracket) window._rerenderBracket(tId);
    return true;
  } catch(e) { if(window._warn) window._warn('[publishPendingDraw] CF falhou',e); if(window.showNotification) window.showNotification('Sorteio não publicado','Não foi possível publicar o sorteio. Tente novamente.','error'); return false; }
};
window._annulPendingDraw = function (tId) {
  var go=function(){ return window._callCF('resolvePendingDraw',{ tournamentId:String(tId), sandbox:String(tId).indexOf('sb_')===0, action:'annul' },'Entre na sua conta para anular o sorteio.').then(function(res){
    var out=(res&&res.data)||{};
    window._invalidatePendingDrawReview(tId);
    // Anular devolve o torneio ao ponto anterior ao primeiro sorteio. A aprovação
    // local da tela também precisa sumir, ou uma segunda tentativa pula as escolhas
    // obrigatórias de dias/ordem e de estruturado/livre.
    if(window._teamDrawReviewApproved) delete window._teamDrawReviewApproved[String(tId)];
    if(window.showNotification) window.showNotification(out.changed ? 'Sorteio anulado' : 'Sorteio já anulado', out.changed ? 'O rascunho foi descartado e o torneio voltou ao estado anterior ao sorteio.' : 'Não havia um rascunho pendente para descartar.', 'info');
    // A chave vazia não é uma tela útil após anular. Volta ao detalhe canônico do
    // MESMO torneio, inclusive quando já estamos nessa hash (caso em que hashchange
    // não dispara e a renderização explícita é necessária).
    var targetHash='#tournaments/'+encodeURIComponent(String(tId));
    if(window.location.hash!==targetHash) window.location.hash=targetHash;
    var container=document.getElementById('view-container');
    if(container&&typeof window.renderTournaments==='function') window.renderTournaments(container,String(tId));
  }).catch(function(e){
    if(window._warn) window._warn('[annulPendingDraw] CF falhou',e);
    var detail=(e&&(e.message||(e.details&&e.details.message)))||'Tente novamente.';
    if(window.showNotification) window.showNotification('Sorteio não anulado',String(detail),'error');
  }); };
  if(window.showConfirmDialog) window.showConfirmDialog('Anular sorteio?','O sorteio em revisão será descartado.',go,null,{confirmText:'Anular',cancelText:'Cancelar',danger:true}); else go();
};

// ÚNICA fonte de "classificatória com sorteio AUTOMÁTICO agendado". Definido AQUI
// (e não em store.js) de propósito: bracket-logic.js é vendored pra Cloud Function
// autoDraw, que não carrega store.js — assim cliente e CF compartilham a MESMA regra.
//
// Um torneio multifase pode conservar `format: 'Liga'` como ponte histórica mesmo
// estando numa eliminatória. Portanto, havendo `phases[]`, a decisão é SEMPRE da
// fase atual: só classificatória sem grupos pode ser agendada. Os campos de agenda
// também pertencem à fase; a fase 0 só herda os campos do topo quando é um documento
// projetado antigo que ainda não os copiou. Documento sem `phases[]` mantém a ponte
// legada. Lista vazia é documento projetado sem fase, não licença para reanimar o
// rótulo antigo.
// Sem drawFirstDate o auto está mal configurado e cai no fluxo manual. Usado por
// tournaments.js, participants.js e _ligaScheduled abaixo.
window._isLigaAutoDraw = function (t) {
  var autoCfg = window._autoDrawScheduleForCurrentPhase && window._autoDrawScheduleForCurrentPhase(t);
  var schedule = autoCfg && autoCfg.schedule;
  return !!(schedule && schedule.drawManual !== true && schedule.drawFirstDate);
};

// v1.2.11: _fireLigaAutoDraw REMOVIDA — o sorteio agendado da Liga é do SERVIDOR.
// Ficou com ZERO chamadas quando _checkLigaAutoDraws parou de sortear (fim da corrida
// cliente×CF). Apagada em vez de mantida dormente: uma função de sorteio viva no
// cliente é a corrida a uma linha de voltar. Quem sorteia: functions-autodraw
// (autoDraw, cron 1min) via draw-core.generateLigaRound — o MESMO motor, vendored.

/* ⛔⛔ A DECISÃO DO ORGANIZADOR SOBRE TARDIO EM CHAVE DE FOLGA.
 *
 * No desenho de folga a rodada de entrada é dimensionada pela potência de 2 abaixo do número de
 * inscritos: admitir mais um MUDA QUEM ESTREIA — medido em 60 dos 60 incrementos entre 4 e 64. Por
 * isso a inscrição tardia não redesenha nada sozinha; ela grava uma pendência no torneio e quem
 * decide é a organização. Este é o gesto.
 *
 * ⛔ A DECISÃO ACONTECE NO SERVIDOR, não aqui. A Function relê o torneio, confere que quem pede é da
 * organização, que a pendência ainda existe, que a REVISÃO bate e que nenhum confronto afetado já tem
 * resultado — e só então redesenha, tudo na mesma transação. Este cliente só transporta a intenção:
 * decidir no navegador seria decidir sobre o retrato que a aba tinha, que pode já estar velho.
 *
 * ⚠️ "Manter como está" também é decisão e também é GRAVADA: a pendência sai do documento. Decisão
 * que não fica registrada faz a mesma pergunta voltar amanhã.
 */
window._decidirTardioNaFolga = async function (linha, revisaoDaChave, acao) {
  var tId = (window._currentTournament && window._currentTournament.id) ||
            (window._tAberto && window._tAberto.id) || null;
  if (!tId) { if (window._warn) window._warn('[tardioNaFolga] sem torneio aberto'); return; }
  var confirmar = String(acao) === 'confirmar';
  if (confirmar && typeof window.confirm === 'function') {
    /* ⛔ pergunta antes porque isto MUDA CONFRONTO JÁ PUBLICADO — é o oposto de um clique reversível */
    if (!window.confirm('Refazer a chave vai mudar confrontos da estreia que já estão publicados. Continuar?')) return;
  }
  try {
    var res = await window._callCF('resolvePendingLateBye', {
      tournamentId: String(tId),
      linha: String(linha == null ? '' : linha),
      revisaoDaChave: String(revisaoDaChave || ''),
      acao: confirmar ? 'confirmar' : 'cancelar'
    }, 'Entre na sua conta para decidir sobre a chave.');
    var out = (res && res.data) || {};
    if (!out.changed) {
      if (window.showNotification) window.showNotification('Nada a decidir', 'Este pedido já tinha sido resolvido.', 'info');
    } else if (confirmar) {
      if (window.showNotification) window.showNotification('Chave refeita', 'Os confrontos da estreia foram redesenhados com o novo inscrito.', 'success');
    } else {
      if (window.showNotification) window.showNotification('Chave mantida', 'O pedido foi arquivado e a chave não mudou.', 'info');
    }
    if (window._rerenderBracket) window._rerenderBracket(tId);
  } catch (e) {
    if (window._warn) window._warn('[tardioNaFolga] CF falhou', e);
    /* ⛔ a mensagem do servidor é a útil aqui: "a chave mudou desde o pedido" e "há jogo já lançado"
     * dizem o que fazer. Trocá-la por um genérico esconde exatamente a informação que resolve. */
    var msg = (e && (e.message || (e.details && e.details.message))) || 'Tente novamente.';
    if (window.showNotification) window.showNotification('Decisão não aplicada', String(msg), 'error');
  }
};
