'use strict';

// Desempate esportivo da fronteira entre destinos. Os jogos daqui não pontuam na
// classificatória que já terminou: ordenam somente os atletas ainda empatados.
function key(row) {
  if (!row) return '';
  return row.uid ? 'uid:' + String(row.uid) : 'name:' + String(row.name || '');
}

function validateRankingCriteria(config) {
  const count = config.fmt2?.rankingScoringCount;
  if (count == null && config.rankingPrimary !== 'criteria') return;
  const list = config.tiebreakers;
  const criteria = require('./vendor/standings-core').CRITERIOS;
  if (config.rankingPrimary !== 'criteria' || !Array.isArray(list) ||
      !Number.isInteger(count) || count < 1 || count > list.length ||
      new Set(list).size !== list.length || list.some((item, index) =>
        !Object.hasOwn(criteria, item) || (item === 'sorteio' && (index !== list.length - 1 || index < count))) ||
      (list.includes('antiguidade') && list.includes('juventude'))) {
    throw new Error('Revise as listas de pontuação e desempate.');
  }
}

function canonicalizeTieFallback(config) {
  if (!config || !config.fmt2 || !['draw_order', 'singles_then_draw', 'singles_draw_two', 'referee_draw'].includes(config.fmt2.tieResolution)) return config;
  if (config.fmt2.tieResolution === 'singles_then_draw' && !config.fmt2.rankingScoringCount) {
    const extra = Array.isArray(config.tiebreakers) ? config.tiebreakers : [];
    const excluded = Array.isArray(config.tiebreakersExcluded) ? config.tiebreakersExcluded : [];
    config.tiebreakers = [];
    config.tiebreakersExcluded = [...new Set(excluded.concat(extra))];
    return config;
  }
  // Em `singles_draw_two`, a simples (com sorteio prévio se houver 3+) é a
  // decisão final depois dos critérios esportivos. Acrescentar `sorteio` à
  // lista faria o comparador desfazer o empate pela ordem original antes de
  // `resolvePhaseTies` ter a chance de criar a partida.
  if (config.fmt2.tieResolution === 'singles_then_draw' || config.fmt2.tieResolution === 'singles_draw_two' || config.fmt2.tieResolution === 'referee_draw') {
    const active = Array.isArray(config.tiebreakers) ? config.tiebreakers : [];
    const excluded = Array.isArray(config.tiebreakersExcluded) ? config.tiebreakersExcluded : [];
    config.tiebreakers = active.filter(item => item !== 'sorteio');
    if (!config.fmt2.rankingScoringCount && !excluded.includes('sorteio')) {
      config.tiebreakersExcluded = excluded.concat('sorteio');
    }
    return config;
  }
  if (Array.isArray(config.tiebreakers) && config.tiebreakers.length) {
    config.tiebreakers = config.tiebreakers.filter(item => item !== 'sorteio').concat('sorteio');
  }
  if (Array.isArray(config.tiebreakersExcluded) && Array.isArray(config.tiebreakers) && config.tiebreakers.length) {
    config.tiebreakersExcluded = config.tiebreakersExcluded.filter(item => item !== 'sorteio');
  }
  return config;
}

// Build an execution-only view of persisted tie rules. Tournament documents
// may be read by scoring transactions; keep normalization from mutating the
// live object that the same transaction can write back.
function canonicalTieFallbackView(config) {
  if (!config || typeof config !== 'object') return config;
  const view = Object.assign({}, config, {
    fmt2: config.fmt2 && typeof config.fmt2 === 'object'
      ? Object.assign({}, config.fmt2) : config.fmt2,
    tiebreakers: Array.isArray(config.tiebreakers) ? config.tiebreakers.slice() : config.tiebreakers,
    tiebreakersExcluded: Array.isArray(config.tiebreakersExcluded)
      ? config.tiebreakersExcluded.slice() : config.tiebreakersExcluded
  });
  return canonicalizeTieFallback(view);
}

function originalDrawMatches(phaseGames) {
  return (phaseGames || []).filter(entry => entry && entry.match).map((entry, index) =>
    Object.assign({}, entry.match, {
      round: entry.roundIdx != null ? Number(entry.roundIdx) + 1 : (entry.match.round || 1),
      gameNumber: index + 1
    }));
}

function baseGameNumber(groupMatches, numberedPhaseGames) {
  const numbers = new Map();
  (numberedPhaseGames || []).forEach(entry => {
    const match = entry && entry.match;
    const number = Number(match && (match._gameNum || match.scheduledGameNumber));
    if (match && match.id != null && Number.isInteger(number) && number > 0) {
      numbers.set(String(match.id), number);
    }
  });
  const groupNumbers = (groupMatches || []).map(match => match && match.id != null
    ? numbers.get(String(match.id)) : null).filter(number => Number.isInteger(number) && number > 0);
  return groupNumbers.length ? Math.max(...groupNumbers) : null;
}

function letterIndex(index) {
  if (!Number.isInteger(index) || index < 0) throw new Error('índice do jogo extra inválido');
  let remaining = index + 1, label = '';
  while (remaining > 0) {
    remaining--;
    label = String.fromCharCode(65 + remaining % 26) + label;
    remaining = Math.floor(remaining / 26);
  }
  return label;
}

function drawPosition(row, originalOrder) {
  if (!row || !originalOrder) return null;
  const uid = row.uid && originalOrder[String(row.uid)];
  if (uid != null) return uid;
  const name = row.name && originalOrder[String(row.name)];
  return name == null ? null : name;
}

function rankInitialRows(rows, compare, originalOrder, useOriginalOrder = true) {
  return rows.map((row, index) => ({ row, index })).sort((a, b) => {
    const merit = compare(a.row, b.row);
    if (merit) return merit;
    if (!useOriginalOrder) return a.index - b.index;
    const ia = drawPosition(a.row, originalOrder), ib = drawPosition(b.row, originalOrder);
    if (ia != null && ib != null && ia !== ib) return ia - ib;
    if (ia != null && ib == null) return -1;
    if (ia == null && ib != null) return 1;
    return a.index - b.index;
  }).map(item => item.row);
}

function findBoundaryTie(rows, boundaries, compare) {
  if (!Array.isArray(rows) || typeof compare !== 'function') return null;
  const cuts = (boundaries || []).filter(n => Number.isInteger(n) && n > 0 && n < rows.length);
  for (const cut of cuts) {
    let from = cut - 1, to = cut;
    if (compare(rows[from], rows[to]) !== 0) continue;
    while (from > 0 && compare(rows[from - 1], rows[from]) === 0) from--;
    while (to + 1 < rows.length && compare(rows[to], rows[to + 1]) === 0) to++;
    const players = rows.slice(from, to + 1);
    if (players.some(p => !key(p)) || new Set(players.map(key)).size !== players.length) {
      throw new Error('identidade ambígua no desempate');
    }
    return { from, to, cut, players: players.map(p => ({ uid: p.uid || null, name: String(p.name || ''), key: key(p) })) };
  }
  return null;
}

function allBoundaryTies(rows, boundaries, compare) {
  const found = [];
  (boundaries || []).forEach(cut => {
    const tie = findBoundaryTie(rows, [cut], compare);
    if (!tie) return;
    const previous = found.find(item => item.from === tie.from && item.to === tie.to);
    if (previous) previous.cut = Math.max(previous.cut, tie.cut);
    else found.push(tie);
  });
  return found;
}

function boundariesFor(nextPhase, count) {
  const source = (nextPhase && nextPhase.source) || {};
  const mapping = Array.isArray(source.mapping) ? source.mapping : [];
  const limitRaw = mapping.reduce((max, m) => Math.max(max, Number(m.rankTo) || 0), 0);
  const limit = !limitRaw || limitRaw >= 999 ? count : Math.min(count, limitRaw);
  const cuts = [];
  const lines = mapping.length;
  if (source.lineAssignment === 'rank_ranges') {
    const destination = rank => {
      const route = mapping.find(m => rank >= Number(m.rankFrom || 1) && rank <= Number(m.rankTo || 0));
      return route ? String(route.dest) : '__excluded__';
    };
    for (let cut = 1; cut < limit; cut++) {
      if (destination(cut) !== destination(cut + 1)) cuts.push(cut);
    }
    if (limit < count) cuts.push(limit);
    return Array.from(new Set(cuts)).sort((a, b) => a - b);
  }
  if (lines > 1 && limit > 1) {
    const strategy = nextPhase.pairingStrategy || 'top';
    const fixedPairs = nextPhase.fixedPairs !== false && source.rankingBasis !== 'team';
    const teamCount = fixedPairs ? Math.ceil(limit / 2) : limit;
    const perLine = Math.max(Math.ceil(teamCount / lines), 1);
    const destination = rank => {
      if (strategy === 'draw_among') return null;
      if (strategy === 'seed') return rank < lines ? rank : null;
      const teamIndex = fixedPairs
        ? strategy === 'balanced' ? Math.min(rank, limit - 1 - rank) : Math.floor(rank / 2)
        : rank;
      return Math.min(Math.floor(teamIndex / perLine), lines - 1);
    };
    for (let cut = 1; cut < limit; cut++) {
      const before = destination(cut - 1), after = destination(cut);
      if (before !== null && after !== null && before !== after) cuts.push(cut);
      if (strategy === 'seed' && cut === lines) cuts.push(cut);
    }
  }
  if (limit < count) cuts.push(limit);
  return Array.from(new Set(cuts)).sort((a, b) => a - b);
}

function matchesFor(tie, idPrefix, baseNumber, suffixOffset) {
  if (!tie || ![2, 3].includes(tie.players.length)) throw new Error('simples exige dois ou três atletas');
  const pairs = tie.players.length === 2 ? [[0, 1]] : [[0, 1], [0, 2], [1, 2]];
  return pairs.map((pair, index) => ({
    id: String(idPrefix) + '-' + index,
    displayGameNumber: Number.isInteger(baseNumber) && baseNumber > 0
      ? String(baseNumber) + letterIndex((suffixOffset || 0) + index) : null,
    p1: tie.players[pair[0]], p2: tie.players[pair[1]],
    sets: [], winnerKey: null
  }));
}

function drawTwo(players, randomInt) {
  if (!Array.isArray(players) || players.length < 2) throw new Error('sorteio exige dois atletas empatados');
  const pick = max => {
    if (typeof randomInt === 'function') {
      const value = Number(randomInt(max));
      if (!Number.isInteger(value) || value < 0 || value >= max) throw new Error('sorteio de atletas inválido');
      return value;
    }
    return Math.floor(Math.random() * max);
  };
  const pool = players.slice();
  const first = pool.splice(pick(pool.length), 1)[0];
  const second = pool.splice(pick(pool.length), 1)[0];
  return [first, second];
}

function scoreMatch(match, sets, setsToWin, pointsToWin, pointMargin) {
  if (!match || !Array.isArray(sets) || !sets.length) throw new Error('placar da simples ausente');
  const target = Number.isInteger(setsToWin) && setsToWin >= 1 && setsToWin <= 5 ? setsToWin : 1;
  if (sets.length > target * 2 - 1) throw new Error('sets demais para o formato escolhido');
  let w1 = 0, w2 = 0;
  const clean = sets.map((set, index) => {
    if (!set || (typeof set.p1 !== 'number' && typeof set.p1 !== 'string') ||
        (typeof set.p2 !== 'number' && typeof set.p2 !== 'string')) {
      throw new Error('placar inválido no set ' + (index + 1));
    }
    const p1 = Number(set.p1), p2 = Number(set.p2);
    if (!Number.isSafeInteger(p1) || !Number.isSafeInteger(p2) || p1 < 0 || p2 < 0 ||
        (!Number.isInteger(pointsToWin) && (p1 > 99 || p2 > 99)) || p1 === p2) {
      throw new Error('placar inválido no set ' + (index + 1));
    }
    if (Number.isInteger(pointsToWin)) {
      const winner = Math.max(p1, p2), loser = Math.min(p1, p2);
      const margin = pointMargin === 2 ? 2 : 1;
      // Sem vantagem, a partida termina no primeiro ponto que alcança a meta.
      // Portanto 5–4 é válido, mas 6–5 jamais pode ser um placar final.
      const finalPoint = margin === 1 ? pointsToWin : Math.max(pointsToWin, loser + margin);
      if (winner !== finalPoint || (margin === 1 && loser >= pointsToWin)) {
        throw new Error('placar inválido: desempate até ' + pointsToWin +
          (margin === 2 ? ' com dois pontos de vantagem' : ', sem vantagem de dois pontos'));
      }
    }
    if (w1 >= target || w2 >= target) throw new Error('set após a partida já estar decidida');
    if (p1 > p2) w1++; else w2++;
    return { p1, p2 };
  });
  if (Math.max(w1, w2) !== target) throw new Error('partida incompleta');
  return Object.assign({}, match, { sets: clean, winnerKey: w1 > w2 ? match.p1.key : match.p2.key });
}

function rankPlayers(tie, matches) {
  if (!tie || !Array.isArray(matches) || matches.some(m => !m.winnerKey)) throw new Error('desempate ainda incompleto');
  const stats = new Map(tie.players.map((p, i) => [p.key, { key: p.key, original: i, wins: 0, setDiff: 0, gameDiff: 0 }]));
  matches.forEach(m => {
    const a = stats.get(m.p1.key), b = stats.get(m.p2.key);
    if (!a || !b || a === b || (m.winnerKey !== a.key && m.winnerKey !== b.key)) throw new Error('jogo fora do empate');
    stats.get(m.winnerKey).wins++;
    (m.sets || []).forEach(s => {
      a.setDiff += s.p1 > s.p2 ? 1 : -1;
      b.setDiff += s.p2 > s.p1 ? 1 : -1;
      a.gameDiff += s.p1 - s.p2;
      b.gameDiff += s.p2 - s.p1;
    });
  });
  return Array.from(stats.values()).sort((a, b) =>
    b.wins - a.wins || b.setDiff - a.setDiff || b.gameDiff - a.gameDiff || a.original - b.original
  ).map(s => s.key);
}

function validatedTieSegment(rows, tie) {
  if (!Array.isArray(rows) || !tie || !Number.isInteger(tie.from) || !Number.isInteger(tie.to) ||
      tie.from < 0 || tie.to < tie.from || tie.to >= rows.length || !Array.isArray(tie.players))
    throw new Error('empate do desempate inválido');
  const segment = rows.slice(tie.from, tie.to + 1);
  const byKey = new Map(segment.map(p => [key(p), p]));
  if (byKey.size !== segment.length || segment.length !== tie.players.length ||
      tie.players.some(player => !player || !byKey.has(player.key)))
    throw new Error('atletas do desempate mudaram');
  return { segment, byKey };
}

function applyOrder(rows, tie, orderKeys) {
  if (!tie || !Array.isArray(orderKeys) || orderKeys.length !== tie.players.length ||
      new Set(orderKeys).size !== orderKeys.length) throw new Error('ordem do desempate inválida');
  const { segment, byKey } = validatedTieSegment(rows, tie);
  if (orderKeys.some(k => !byKey.has(k))) throw new Error('atletas do desempate mudaram');
  return rows.slice(0, tie.from).concat(orderKeys.map(k => byKey.get(k)), rows.slice(tie.to + 1));
}

function applySelectedChoice(rows, tie, selectedKeys) {
  const { segment, byKey } = validatedTieSegment(rows, tie);
  const chosen = Array.isArray(selectedKeys) ? selectedKeys : [selectedKeys];
  if (chosen.length !== Number(tie.qualifierSlots) || new Set(chosen).size !== chosen.length ||
      chosen.some(selectedKey => typeof selectedKey !== 'string' || !byKey.has(selectedKey) ||
        !tie.players.some(player => player.key === selectedKey)))
    throw new Error('escolha presencial desatualizada ou inválida');
  const selectedSet = new Set(chosen);
  return rows.slice(0, tie.from).concat(chosen.map(selectedKey => byKey.get(selectedKey)),
    segment.filter(player => !selectedSet.has(key(player))), rows.slice(tie.to + 1));
}

function archivePoolDecisions(t, phaseIndex, poolId, nowIso) {
  const book = t.phaseTieDecisions && t.phaseTieDecisions[String(phaseIndex)];
  if (!book) return false;
  let changed = false;
  Object.keys(book).forEach(decisionId => {
    if (!decisionId.startsWith(poolId + ':')) return;
    // Uma decisão publicada continua válida se o placar base for reaberto e,
    // depois da correção, a fronteira permanecer igual. Decisões ainda não
    // confirmadas deixam de estar operáveis enquanto o grupo está incompleto.
    if (book[decisionId] && book[decisionId].status === 'complete' &&
        book[decisionId].tieMode !== 'referee_draw') return;
    if (!Array.isArray(t.history)) t.history = [];
    t.history.push({ date: String(nowIso || new Date().toISOString()),
      message: 'Decisão de desempate arquivada após reabertura de jogo da fase ' + (Number(phaseIndex) + 1),
      phaseTieDecision: JSON.parse(JSON.stringify(book[decisionId])) });
    delete book[decisionId];
    changed = true;
  });
  return changed;
}

// O servidor chama esta função dentro de sua transação. `action` é uma intenção
// administrativa; a classificação e os atletas sempre vêm do documento fresco.
function resolvePhaseTies(t, phaseIndex, pools, nextPhase, compareForPool, action, setsToWin, autoDraw, numberForPool, nowIso, options) {
  const opts = options || {};
  const tieRule = t.fmt2 && t.fmt2.tieResolution;
  const refereeDraw = tieRule === 'referee_draw';
  const automaticDrawTwo = tieRule === 'singles_draw_two';
  const automaticSingles = (opts.autoPlay === true && tieRule === 'singles_then_draw') || automaticDrawTwo;
  const automaticDraw = !refereeDraw && autoDraw && (!t.fmt2 || t.fmt2.tieResolution !== 'singles_then_draw');
  const book = t.phaseTieDecisions || {};
  const phaseBook = book[String(phaseIndex)] || {};
  let changed = false, usedAction = false;
  const activeDecisionIds = new Set();
  const orderedPools = [];
  for (const pool of pools) {
    const compare = compareForPool(pool);
    let rows = rankInitialRows(pool.rows, compare, compare.originalOrder, !refereeDraw);
    const ties = allBoundaryTies(rows, boundariesFor(pool.nextPhase || nextPhase, rows.length), compare);
    for (const tie of ties) {
      if (!refereeDraw && tie.players.some(player => drawPosition(player, compare.originalOrder) == null)) {
        throw new Error('ordem do sorteio original ausente para atleta empatado');
      }
      const decisionId = pool.id + ':' + tie.from + ':' + tie.to;
      activeDecisionIds.add(decisionId);
      const baseNumber = !refereeDraw && !autoDraw && numberForPool ? numberForPool(pool) : null;
      if (!refereeDraw && !autoDraw && numberForPool && (!Number.isInteger(baseNumber) || baseNumber <= 0)) {
        throw new Error('número canônico do último jogo do grupo indisponível');
      }
      const activeSuffixes = Object.values(phaseBook).filter(item => item && item.baseGameNumber === baseNumber)
        .reduce((sum, item) => sum + ((item.matches || []).length), 0);
      const suffixKey = String(phaseIndex) + ':' + String(baseNumber);
      const suffixOffset = Math.max(activeSuffixes, Number((t.phaseTieNextSuffix || {})[suffixKey] || 0));
      const firstExtraGameNumber = Number.isInteger(baseNumber) && baseNumber > 0
        ? String(baseNumber) + letterIndex(suffixOffset) : null;
      let decision = phaseBook[decisionId];
      const keys = tie.players.map(p => p.key);
      if (decision && (decision.contenders.length !== keys.length ||
          decision.contenders.some((key, index) => key !== keys[index]))) {
        // W.O. e outros ajustes de fase podem alterar a fronteira por fora do
        // placar. A escolha antiga deixa de valer, mas seus jogos e placares
        // ficam no histórico antes de pedir uma nova decisão.
        if (!Array.isArray(t.history)) t.history = [];
        t.history.push({ date: String(nowIso || new Date().toISOString()),
          message: 'Decisão de desempate invalidada após mudança na classificação da fase ' + (Number(phaseIndex) + 1),
          phaseTieDecision: JSON.parse(JSON.stringify(decision)) });
        delete phaseBook[decisionId];
        book[String(phaseIndex)] = phaseBook;
        t.phaseTieDecisions = book;
        if (Number.isInteger(baseNumber) && baseNumber > 0) {
          t.phaseTieNextSuffix = t.phaseTieNextSuffix || {};
          t.phaseTieNextSuffix[suffixKey] = suffixOffset;
        }
        decision = null;
        changed = true;
      }
      if (!decision) {
        const type = action && action.decisionId === decisionId && !usedAction ? action.type
          : !action && automaticSingles ? 'play' : !action && automaticDraw ? 'draw' : null;
        if (!type) {
          if (action && !usedAction) throw new Error('decisão de desempate desatualizada');
          // Sorteio presencial é uma decisão que precisa sobreviver ao recálculo
          // da classificatória e aparecer para a organização e para a TV. Antes,
          // o placar apenas devolvia `choice` e descartava o empate no commit.
          if (refereeDraw && opts.persistRefereeDraw === true) {
            decision = { contenders: keys, players: tie.players.map(p => ({ key:p.key, name:p.name })),
              groupName:pool.group && pool.group.name || null,
              category:pool.group && pool.group.category || null, poolId:pool.id,
              cutRank:tie.from + 1, createdAt:String(nowIso || new Date().toISOString()),
              qualifiedPlayers:rows.slice(0,tie.from).map(player => ({ key:key(player), name:String(player.name || '') })),
              qualifierSlots:tie.cut - tie.from, tieMode:'referee_draw', baseGameNumber:null,
              originalOrder:keys.slice(), choice:'draw', status:'pending', order:null,
              matches:[], setsToWin:1, pointsToWin:null, pointMargin:1,
              reason:'awaiting-referee-draw' };
            phaseBook[decisionId] = decision;
            book[String(phaseIndex)] = phaseBook;
            t.phaseTieDecisions = book;
            changed = true;
          } else {
            if (changed) { book[String(phaseIndex)] = phaseBook; t.phaseTieDecisions = book; }
            return { status: 'choice', tie: Object.assign({ decisionId, poolId: pool.id,
              baseGameNumber: baseNumber, firstExtraGameNumber }, tie), changed, orderedPools };
          }
        }
        if (!decision && action) usedAction = true;
        if (!decision) {
          if (type !== 'play' && type !== 'draw') throw new Error('escolha de desempate inválida');
          if (refereeDraw && (type !== 'draw' || !action || !Array.isArray(action.orderedKeys)))
            throw new Error('informe a ordem completa do sorteio presencial');
          if (refereeDraw) applyOrder(rows, tie, action.orderedKeys);
          if (type === 'play' && !(automaticDrawTwo ? keys.length >= 2 : [2, 3].includes(keys.length))) throw new Error('simples disponível só para dois ou três atletas');
          const selectedPair = type === 'play' && automaticDrawTwo ? drawTwo(tie.players, opts.randomInt) : null;
          const tieIdPrefix = 'tie-' + phaseIndex + '-' + decisionId.replace(/[^a-zA-Z0-9_-]/g, '-');
          const initialMatches = type !== 'play' ? [] : automaticDrawTwo
            ? [matchesFor({ players: selectedPair }, tieIdPrefix, baseNumber, suffixOffset)[0]]
            : matchesFor(tie, tieIdPrefix, baseNumber, suffixOffset).slice(0, keys.length === 3 ? 1 : undefined);
          decision = { contenders: keys, players: tie.players.map(p => ({ key: p.key, name: p.name })),
            groupName: pool.group && pool.group.name || null,
            category:pool.group && pool.group.category || null, poolId:pool.id, cutRank: tie.from + 1,
            qualifiedPlayers:rows.slice(0,tie.from).map(player => ({ key:key(player), name:String(player.name || '') })),
            createdAt: String(nowIso || new Date().toISOString()),
            qualifierSlots: tie.cut - tie.from,
            tieMode: refereeDraw ? 'referee_draw' : type === 'play' && automaticDrawTwo ? 'draw_two_then_repeat'
              : type === 'play' && keys.length === 3 ? 'three_player_playoff' : null,
            baseGameNumber: baseNumber,
            originalOrder: keys.slice(), choice: type,
            status: type === 'draw' ? 'complete' : 'pending',
            order: type === 'draw' ? (refereeDraw ? action.orderedKeys.slice() : keys.slice()) : null,
            confirmedAt: refereeDraw ? String(nowIso || new Date().toISOString()) : null,
            matches: initialMatches,
            drawnPair: selectedPair ? selectedPair.map(player => player.key) : null,
            setsToWin: 1,
            pointsToWin: Number.isInteger(Number(t.fmt2 && t.fmt2.tieSinglesPoints)) &&
              Number(t.fmt2 && t.fmt2.tieSinglesPoints) >= 1 && Number(t.fmt2 && t.fmt2.tieSinglesPoints) <= 99
              ? Number(t.fmt2.tieSinglesPoints) : 5,
            pointMargin: t.fmt2 && t.fmt2.tieSinglesMargin === 2 ? 2 : 1,
            reason: type === 'draw' ? (refereeDraw ? 'referee-in-person-draw' : automaticDraw ? 'rule-original-draw-order' : 'organizer-used-original-draw-order')
              : automaticSingles && !action ? 'rule-automatic-singles' : 'organizer-chose-singles' };
          phaseBook[decisionId] = decision;
          if (decision.matches.length && Number.isInteger(baseNumber) && baseNumber > 0) {
            t.phaseTieNextSuffix = t.phaseTieNextSuffix || {};
            t.phaseTieNextSuffix[suffixKey] = suffixOffset + decision.matches.length;
          }
          changed = true;
        }
      }
      if (decision && refereeDraw && action && action.decisionId === decisionId && action.type === 'draw' &&
          decision.status === 'pending' && decision.reason === 'awaiting-referee-draw') {
        const orderedKeys = action.orderedKeys;
        if (!Array.isArray(orderedKeys) || orderedKeys.length !== keys.length ||
            new Set(orderedKeys).size !== keys.length || orderedKeys.some(key => !keys.includes(key)))
          throw new Error('informe a ordem completa do sorteio presencial');
        decision.order = orderedKeys.slice();
        decision.status = 'complete';
        decision.reason = 'referee-in-person-draw';
        decision.confirmedAt = String(action.at || nowIso || new Date().toISOString());
        usedAction = true;
        changed = true;
      }
      if (decision && refereeDraw && action && action.decisionId === decisionId && action.type === 'choice' &&
          decision.status === 'pending') {
        const qualifierSlots = Number(decision.qualifierSlots);
        const selectedKeys = Array.isArray(action.chosenKeys) ? action.chosenKeys : [action.chosenKey];
        if (decision.reason !== 'awaiting-referee-draw' ||
            qualifierSlots !== tie.cut - tie.from || !Array.isArray(decision.contenders) ||
            decision.contenders.length !== keys.length ||
            decision.contenders.some((key, index) => key !== keys[index]) ||
            new Set(decision.contenders).size !== decision.contenders.length ||
            selectedKeys.length !== qualifierSlots || new Set(selectedKeys).size !== selectedKeys.length ||
            selectedKeys.some(selectedKey => typeof selectedKey !== 'string' ||
              !decision.contenders.includes(selectedKey))) {
          throw new Error('escolha presencial desatualizada ou inválida');
        }
        // Salve apenas as vagas classificatórias, em ordem. Quem ficou fora
        // conserva a posição relativa e não recebe uma ordem sorteada fictícia.
        delete decision.order;
        decision.choice = 'choice';
        decision.status = 'complete';
        decision.origin = 'referee_choice';
        decision.selectedKeys = selectedKeys.slice();
        decision.selectedKey = selectedKeys[0];
        decision.reason = 'referee-in-person-choice';
        decision.confirmedAt = String(action.at || nowIso || new Date().toISOString());
        usedAction = true;
        changed = true;
      }
      // Um retry da mesma intenção não cria outro jogo nem confirma duas vezes.
      if (action && action.decisionId === decisionId && !usedAction &&
          ((action.type === 'play' && decision.choice === 'play') ||
           (refereeDraw && action.type === 'draw' && decision.choice === 'draw' &&
             JSON.stringify(action.orderedKeys) === JSON.stringify(decision.order)) ||
           (refereeDraw && action.type === 'choice' && decision.choice === 'choice' &&
             JSON.stringify(Array.isArray(decision.selectedKeys) ? decision.selectedKeys : [decision.selectedKey]) ===
               JSON.stringify(Array.isArray(action.chosenKeys) ? action.chosenKeys : [action.chosenKey])) ||
           (action.type === 'confirm' && decision.status === 'complete'))) {
        usedAction = true;
      }
      if (decision.status === 'pending' || decision.status === 'review' ||
          (decision.status === 'complete' && action && action.decisionId === decisionId &&
            (action.type === 'score' || action.type === 'wo'))) {
        const matchIndex = action && action.decisionId === decisionId && !usedAction
          ? decision.matches.findIndex(m => m.id === action.matchId) : -1;
        if (action && ['court', 'call', 'score', 'point', 'wo', 'postpone', 'cancel-call', 'release', 'restore', 'clock'].includes(action.type) && action.decisionId === decisionId && !usedAction && matchIndex < 0) {
          throw new Error('partida de desempate não encontrada');
        }
        if (matchIndex >= 0 && action.type === 'postpone') {
          usedAction = true;
          const current = decision.matches[matchIndex];
          if (current.courtCalledAt || current.winnerKey ||
              (current.livePoints && (current.livePoints.p1 || current.livePoints.p2)) ||
              (current.sets && current.sets.length))
            throw new Error('partida iniciada não pode ser pulada');
          const postponedAt = String(action.at || nowIso || '');
          if (current.postponedAt !== postponedAt) {
            current.postponedAt = postponedAt;
            changed = true;
          }
        }
        if (matchIndex >= 0 && action.type === 'court') {
          usedAction = true;
          const court = String(action.court || '').trim();
          if (court.length > 80) throw new Error('nome da quadra inválido');
          if (decision.matches[matchIndex].courtCalledAt) throw new Error('chamada da quadra já confirmada');
          decision.matches[matchIndex].court = court || null;
          changed = true;
        }
        if (matchIndex >= 0 && action.type === 'call') {
          usedAction = true;
          if (!decision.matches[matchIndex].court || decision.matches[matchIndex].winnerKey) throw new Error('partida sem quadra ou já concluída');
          if (!decision.matches[matchIndex].courtCalledAt) {
            decision.matches[matchIndex].courtCalledAt = String(action.at || '');
            if (!decision.matches[matchIndex].courtCalledAt) throw new Error('horário da chamada ausente');
            delete decision.matches[matchIndex].postponedAt;
            delete decision.matches[matchIndex].callCancelledAt;
            delete decision.matches[matchIndex].courtReleasedAt;
            changed = true;
          }
        }
        if (matchIndex >= 0 && ['cancel-call', 'release', 'restore', 'clock'].includes(action.type)) {
          usedAction = true;
          const current = decision.matches[matchIndex];
          let localChanged = true;
          if (!current.courtCalledAt || current.winnerKey) throw new Error('partida sem chamada ativa');
          if (action.type === 'cancel-call') {
            if (current.courtReleasedAt || (current.livePoints && (current.livePoints.p1 || current.livePoints.p2)))
              throw new Error('partida iniciada não pode ter chamada cancelada');
            delete current.courtCalledAt;
            delete current.courtClockBaseAt;
            current.callCancelledAt = String(action.at || '');
          } else if (action.type === 'release') {
            if (current.courtReleasedAt) throw new Error('quadra já liberada');
            current.courtReleasedAt = String(action.at || '');
          } else if (action.type === 'restore') {
            if (!current.courtReleasedAt) throw new Error('quadra não estava liberada');
            const paused = Date.parse(current.courtReleasedAt);
            const anchor = Date.parse(current.courtClockBaseAt || current.courtCalledAt);
            const now = Date.parse(action.at || '');
            if (Number.isFinite(paused) && Number.isFinite(anchor) && Number.isFinite(now))
              current.courtClockBaseAt = new Date(anchor + Math.max(0, now - paused)).toISOString();
            delete current.courtReleasedAt;
          } else {
            if (current.courtReleasedAt || !action.clockBaseAt) throw new Error('relógio indisponível');
            if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(action.clockActionId || '')))
              throw new Error('identidade da operação do relógio inválida');
            const recent = Array.isArray(current.clockActionIds) ? current.clockActionIds : [];
            if (recent.includes(action.clockActionId)) {
              localChanged = false;
            } else {
              current.courtClockBaseAt = String(action.clockBaseAt);
              current.clockActionIds = recent.concat(action.clockActionId).slice(-32);
            }
          }
          changed = changed || localChanged;
        }
        let scoreSets = action && action.type === 'score' ? action.sets : null;
        let woWinnerKey = null;
        if (matchIndex >= 0 && action.type === 'point') {
          usedAction = true;
          const current = decision.matches[matchIndex];
          if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(action.pointId || '')))
            throw new Error('identidade do ponto inválida');
          const recent = Array.isArray(current.pointIds) ? current.pointIds : [];
          if (!recent.includes(action.pointId)) {
            if (!current.courtCalledAt || current.courtReleasedAt || current.winnerKey || !Number.isInteger(decision.pointsToWin))
              throw new Error('placar ao vivo indisponível');
            if (action.side !== 'p1' && action.side !== 'p2') throw new Error('lado do ponto inválido');
            const points = current.livePoints || { p1: 0, p2: 0 };
            points[action.side] = Number(points[action.side] || 0) + 1;
            if (!Number.isSafeInteger(points[action.side]) || points[action.side] > 999) throw new Error('placar inválido');
            current.livePoints = points;
            current.pointIds = recent.concat(action.pointId).slice(-32);
            const winner = Math.max(points.p1, points.p2);
            if (winner >= decision.pointsToWin && (decision.pointMargin !== 2 || Math.abs(points.p1 - points.p2) >= 2)) {
              scoreSets = [points];
            } else changed = true;
          }
        }
        if (matchIndex >= 0 && action.type === 'wo') {
          usedAction = true;
          const current = decision.matches[matchIndex];
          if (action.winner !== 'p1' && action.winner !== 'p2') throw new Error('vencedor do W.O. inválido');
          if (current.winnerKey && current.woWinnerKey === current[action.winner].key) {
            scoreSets = null;
          } else {
            if (current.winnerKey || (current.livePoints && (current.livePoints.p1 || current.livePoints.p2)))
              throw new Error('W.O. indisponível após início do jogo');
            const target = Number.isInteger(decision.pointsToWin) ? decision.pointsToWin : 6;
            scoreSets = Array.from({ length:Math.max(1, Number(decision.setsToWin) || 1) }, () =>
              ({ p1: action.winner === 'p1' ? target : 0, p2: action.winner === 'p2' ? target : 0 }));
            woWinnerKey = current[action.winner].key;
          }
        }
        if (scoreSets && matchIndex >= 0) {
          const current = decision.matches[matchIndex];
          if (current.winnerKey && JSON.stringify(current.sets) === JSON.stringify(scoreSets) &&
              String(current.woWinnerKey || '') === String(woWinnerKey || '')) {
            usedAction = true;
            scoreSets = null;
          }
        }
        if (scoreSets && matchIndex >= 0 && action.decisionId === decisionId) {
          usedAction = true;
          const previous = decision.matches[matchIndex];
          const scored = scoreMatch(previous, scoreSets, decision.setsToWin,
            decision.pointsToWin, decision.pointMargin);
          scored.resultAt = String(action.at || '');
          delete scored.livePoints;
          if (woWinnerKey) scored.woWinnerKey = woWinnerKey;
          else delete scored.woWinnerKey;
          if (previous.winnerKey) {
            decision.corrections = Array.isArray(decision.corrections) ? decision.corrections : [];
            decision.corrections.push({ matchId: previous.id, previousSets: previous.sets,
              previousWinnerKey: previous.winnerKey, at: String(action.at || '') });
            if (['three_player_playoff', 'draw_two_then_repeat'].includes(decision.tieMode) && matchIndex < decision.matches.length - 1) {
              decision.corrections[decision.corrections.length - 1].invalidatedMatches =
                decision.matches.slice(matchIndex + 1);
              decision.matches.length = matchIndex + 1;
            }
          }
          decision.matches[matchIndex] = scored;
          changed = true;
          if (decision.matches.every(m => m.winnerKey)) {
            if (decision.tieMode === 'draw_two_then_repeat') {
              const ranked = [];
              decision.matches.forEach(m => { if (m && m.winnerKey && !ranked.includes(m.winnerKey)) ranked.push(m.winnerKey); });
              const remaining = tie.players.filter(player => !ranked.includes(player.key));
              const needed = Math.min(Math.max(1, Number(decision.qualifierSlots) || 1), Math.max(0, tie.players.length - 1));
              decision.rankedKeys = ranked.slice();
              decision.remainingKeys = remaining.map(player => player.key);
              if (ranked.length < needed && remaining.length >= 2) {
                const nextPair = drawTwo(remaining, opts.randomInt);
                const suffixKey = String(phaseIndex) + ':' + String(decision.baseGameNumber);
                const suffix = Number((t.phaseTieNextSuffix || {})[suffixKey] || decision.matches.length);
                const prefix = decision.matches[0].id.replace(/-0$/, '') + '-extra-' + suffix;
                const nextMatch = matchesFor({ players: nextPair }, prefix, decision.baseGameNumber, suffix)[0];
                decision.matches.push(nextMatch);
                decision.drawnPair = nextPair.map(player => player.key);
                t.phaseTieNextSuffix = t.phaseTieNextSuffix || {};
                t.phaseTieNextSuffix[suffixKey] = suffix + 1;
                decision.status = 'pending';
                delete decision.confirmedAt;
              } else {
                decision.order = ranked.concat(remaining.map(player => player.key));
                decision.status = 'complete';
                decision.confirmedAt = String(action.at || nowIso || new Date().toISOString());
              }
            } else if (decision.tieMode === 'three_player_playoff') {
              const first = decision.matches[0];
              const firstWinner = tie.players.find(p => p.key === first.winnerKey);
              const firstLoser = tie.players.find(p => p.key !== first.winnerKey && p.key !== tie.players[2].key);
              const third = tie.players[2];
              let nextPair = null;
              if (decision.matches.length === 1) nextPair = [firstWinner, third];
              else {
                const second = decision.matches[1];
                if (decision.matches.length === 2 && decision.qualifierSlots === 2 &&
                    second.winnerKey === firstWinner.key) nextPair = [firstLoser, third];
                else if (decision.matches.length === 2) {
                  decision.order = second.winnerKey === firstWinner.key
                    ? [firstWinner.key, third.key, firstLoser.key]
                    : [third.key, firstWinner.key, firstLoser.key];
                } else {
                  const thirdMatch = decision.matches[2];
                  decision.order = [firstWinner.key, thirdMatch.winnerKey,
                    thirdMatch.winnerKey === firstLoser.key ? third.key : firstLoser.key];
                }
              }
              if (nextPair) {
                const suffixKey = String(phaseIndex) + ':' + String(decision.baseGameNumber);
                const suffix = Number((t.phaseTieNextSuffix || {})[suffixKey] || decision.matches.length);
                const prefix = first.id.replace(/-0$/, '');
                const nextMatch = matchesFor({ players: nextPair }, prefix + '-extra-' + suffix,
                  decision.baseGameNumber, suffix)[0];
                decision.matches.push(nextMatch);
                t.phaseTieNextSuffix = t.phaseTieNextSuffix || {};
                t.phaseTieNextSuffix[suffixKey] = suffix + 1;
                decision.order = null;
                decision.status = 'pending';
                delete decision.confirmedAt;
              } else {
                decision.status = 'complete';
                decision.confirmedAt = String(action.at || nowIso || new Date().toISOString());
              }
            } else {
              decision.order = rankPlayers(tie, decision.matches);
              decision.status = 'complete';
              decision.confirmedAt = String(action.at || nowIso || new Date().toISOString());
            }
          }
        }
        if (action && action.type === 'confirm' && action.decisionId === decisionId && !usedAction) {
          if (decision.status !== 'review') throw new Error('confirmação antes de concluir todos os jogos');
          usedAction = true;
          decision.status = 'complete';
          decision.confirmedAt = String(action.at || '');
          changed = true;
        }
        if (decision.status === 'pending' || decision.status === 'review') {
          if (action && !usedAction) throw new Error('decisão de desempate desatualizada');
          t.phaseTieDecisions = book;
          book[String(phaseIndex)] = phaseBook;
          return { status: decision.status, tie: Object.assign({ decisionId, poolId: pool.id, baseGameNumber: baseNumber }, tie), decision, changed, orderedPools };
        }
      }
      if (decision.reason === 'referee-in-person-choice') {
        // Uma decisão antiga pode
        // conter uma ordem técnica gravada; ela não representa sorteio e não
        // pode desempatar os atletas que ficaram fora da vaga.
        if (Object.prototype.hasOwnProperty.call(decision, 'order')) {
          delete decision.order;
          changed = true;
        }
        rows = applySelectedChoice(rows, Object.assign({}, tie, { qualifierSlots:decision.qualifierSlots }),
          Array.isArray(decision.selectedKeys) ? decision.selectedKeys : decision.selectedKey);
      } else {
        rows = applyOrder(rows, tie, decision.order);
      }
    }
    orderedPools.push({ id: pool.id, rows });
  }
  if (action && !usedAction) throw new Error('decisão de desempate desatualizada');
  // A fronteira pode deixar de existir após uma correção de resultado. Decisões
  // antigas não podem bloquear o título; os jogos ficam preservados no histórico.
  Object.keys(phaseBook).forEach(decisionId => {
    if (activeDecisionIds.has(decisionId) ||
        (opts.retainOtherDecisions && !pools.some(pool => decisionId.startsWith(pool.id + ':')))) return;
    if (!Array.isArray(t.history)) t.history = [];
    t.history.push({ date: String(nowIso || new Date().toISOString()),
      message: 'Decisão de desempate arquivada após mudança na classificação da fase ' + (Number(phaseIndex) + 1),
      phaseTieDecision: JSON.parse(JSON.stringify(phaseBook[decisionId])) });
    delete phaseBook[decisionId];
    changed = true;
  });
  if (changed) { book[String(phaseIndex)] = phaseBook; t.phaseTieDecisions = book; }
  return { status: 'ready', orderedPools, changed };
}

module.exports = { key, validateRankingCriteria, canonicalizeTieFallback, canonicalTieFallbackView, originalDrawMatches, baseGameNumber, letterIndex,
  drawPosition, rankInitialRows, findBoundaryTie, allBoundaryTies, boundariesFor, matchesFor, drawTwo,
  scoreMatch, rankPlayers, applyOrder, applySelectedChoice, archivePoolDecisions, resolvePhaseTies };
