// ─── Unified Bracket Model ─────────────────────────────────────────────────
// Read-only adapter. Takes a tournament in any of the 3 storage shapes
// (t.matches, t.rounds, t.groups) and returns a single canonical shape
// representing "columns of the unified horizontal strip".
//
// Purpose: let renderers, generators and analytics read ONE shape instead of
// branching on t.format / t.currentStage. No data migration — legacy fields
// are preserved in meta.raw so callers can fall back when needed.
//
// Canonical shape:
// {
//   columns: [
//     {
//       id:        'swiss-r1' | 'elim-r2' | 'groups' | 'monarch-r1' | ...
//       phase:     'swiss-past' | 'swiss' | 'elim' | 'groups' | 'monarch' |
//                  'liga' | 'playin' | 'repechage' | 'thirdplace' | 'grandfinal'
//       label:     'Suíço R1' | 'Oitavas' | 'Grupos' | 'Final' | ...
//       round:     1,
//       status:    'done' | 'active' | 'pending',
//       historical: boolean,     // true = past round, renderer may compact
//       matches:   [m, m, ...],
//       subgroups: [{ name, players, matches }] | undefined,
//       category:  'fem-a' | null,
//       meta:      { raw: <original round/matches object> }
//     }
//   ],
//   format:   t.format,
//   stage:    t.currentStage,
//   context: {
//     categories:     string[],
//     hasDoubleElim:  boolean,
//     hasThirdPlace:  boolean,
//     hasPlayIn:      boolean,
//     hasRepechage:   boolean,
//     hasSwissRecap:  boolean,
//   }
// }
//
// NOTE: This MVP covers the 3 primary shapes (elim, swiss/liga, groups) and
// the monarch sub-case. Double-elim lower bracket is flagged in context but
// not yet split into its own columns here.

(function () {
  'use strict';
  // 2.0.3: este arquivo também é carregado em Node puro (harness headless, `require` direto
  // do phases-engine) pra alcançar a regra única de "quem venceu". Sem este shim o próprio
  // `require` estourava em `window is not defined` e o chamador ficava sem a regra — que é o
  // caminho de volta pra uma segunda cópia dela.
  var window = (typeof globalThis !== 'undefined' && typeof globalThis.window !== 'undefined')
    ? globalThis.window
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  // One scoring resolver shared by the browser store and the server result boundary.
  window._phaseScoringForMatch = function(t, match) {
    if (!t || !Array.isArray(t.phases) || !t.phases.length) return (t && t.scoring) || null;
    var ph = t.phases[(match && match.phaseIndex) || 0] || t.phases[0] || {};
    // Fase com scoring PRÓPRIO (type) vence; senão cai pro scoring do TORNEIO. Antes retornava null
    // → a fase virava "simples" e o card NÃO renderizava sets/tie-break mesmo o torneio sendo GSM
    // (bug: 6-5 não abria o tie-break em torneio multi-fase). Ver [[project_live_scoring_canonical]].
    if (ph.scoring && ph.scoring.type) return ph.scoring;
    return (t && t.scoring) || null;
  };

/* ⛔⛔⛔ QUE ROTAS MOSTRAM A CHAVE DESTE TORNEIO — PORTA ÚNICA.
 *
 * ⭐ NASCEU DE UM DEFEITO MEDIDO em 26/set/2026, relatado pelo dono no jogo 20: _"lancei o resultado,
 * dei confirmar, ele recarregou mas voltou 0-0, dei refresh e dai apareceu"_.
 *
 * A CAUSA, medida: depois de a Function gravar, o cliente APAGA a marca de hidratação dos resultados
 * (`_resultsHydrated`) e força uma repintura. A repintura acontece ANTES de a hidratação terminar, então
 * ela pinta o espelho AINDA VAZIO — o 0-0. Quem deveria repintar de novo é o `.then()` da hidratação —
 * e ele estava guardado por `hash.split('/')[0] !== '#bracket'`. A chave é desenhada em DUAS rotas:
 * `#bracket/:id` e o DETALHE `#tournaments/:id` (`renderBracket` em tournaments.js). Quem lançou pelo
 * detalhe nunca recebia a segunda repintura, e a tela ficava no 0-0 até o refresh à mão.
 *
 * ⛔ É de novo [[feedback_enumerar_todos_os_caminhos_antes_de_dar_por_pronto]]: a guarda nomeava UMA
 * rota e a coisa acontece em duas. Por isso a pergunta virou FUNÇÃO, com teste, em vez de um `if`
 * copiado em cada lugar — quem acrescentar uma terceira rota que desenha chave muda aqui, num lugar só.
 * ⚠️ A comparação é pelo ID do torneio também: repintar a tela de OUTRO torneio é repintura errada. */
window._rotaMostraAChaveDeste = function (hash, id) {
  var h = String(hash || '');
  if (h.charAt(0) === '#') h = h.slice(1);
  h = h.split('?')[0];
  var partes = h.split('/');
  var rota = partes[0] || '';
  var alvo = String(partes[1] || '');
  if (!id) return false;
  if (rota !== 'bracket' && rota !== 'tournaments') return false;
  return alvo === String(id);
};

  var LABELS = {
    final: 'Final',
    semi: 'Semifinais',
    quarter: 'Quartas de Final',
    r16: 'Oitavas de Final',
    playin: 'Play-in',
    repechage: 'Repescagem',
    thirdplace: '3º Lugar',
    grandfinal: 'Grande Final',
    grupos: 'Grupos',
    swissShort: 'Suíço R'
  };

  function _tr(key, fallback, params) {
    var _t = window._t;
    if (typeof _t === 'function') {
      var v = _t(key, params);
      if (v && v !== key) return v;
    }
    return fallback;
  }

  /* ⛔⛔ O NOME DA RODADA É CONCEITO, NÃO DISTÂNCIA ATÉ A FINAL.
   *
   * O conceito, como a literatura usa e como o número no nome diz:
   *   FINAL              1 jogo   — define o campeão
   *   SEMIFINAIS         2 jogos  — definem quem vai à final (e os perdedores, o 3º lugar)
   *   QUARTAS DE FINAL   4 jogos  — antecedem as semifinais
   *   OITAVAS DE FINAL   8 jogos  — antecedem as quartas
   *   qualquer outra     RODADA X
   *
   * ⛔ E SÃO DUAS CONDIÇÕES, não uma: a rodada precisa TER aquele número de jogos **e** ser a que
   * antecede a rodada nomeada seguinte. Faltando qualquer uma, o nome é "Rodada X".
   *
   * ⭐ ANTES AQUI SE CONTAVA SÓ A DISTÂNCIA ATÉ O FIM (1ª do fim = Final, 2ª = Semifinais, 3ª =
   * Quartas, 4ª = Oitavas), e isso MENTE em toda chave que não é potência de 2 exata. Exemplo medido:
   * numa chave de 36 equipes pela sobra única, os jogos por rodada são 18 · 9 · 4 · 2 · 2 · 1 — a
   * antepenúltima tem DOIS jogos e era anunciada como "Quartas de Final". Quartas com dois jogos não
   * existe: aquilo é a Rodada 4.
   * ⚠️ A folga NÃO é jogo e a disputa de 3º lugar NÃO entra na conta da final: a final tem 1 jogo, o
   * do campeão. Contar os dois faria a final virar "Semifinais" pelo próprio critério. */
  var _NOMES_POR_JOGOS = [
    { jogos: 1, chave: 'bracket.final', txt: LABELS.final },
    { jogos: 2, chave: 'bracket.semiFinal', txt: LABELS.semi },
    { jogos: 4, chave: 'bracket.quarterFinal', txt: LABELS.quarter },
    { jogos: 8, chave: 'bracket.roundOf16', txt: LABELS.r16 }
  ];

  /** Jogos DE VERDADE da rodada: folga não conta, e o 3º lugar não conta para nomear a final. */
  function _jogosDeVerdade(matches) {
    if (!Array.isArray(matches)) return 0;
    return matches.filter(function (m) {
      return m && !m.isBye && !m.isSitOut && !m.isThirdPlace &&
        m.p1 !== 'BYE' && m.p2 !== 'BYE' && m.p1 !== 'FOLGA' && m.p2 !== 'FOLGA';
    }).length;
  }

  function _labelElimRound(roundNum, positiveRounds, byRound, allowFutureNotMaterialized) {
    if (roundNum === 0) return _tr('bracket.playIn', LABELS.playin);
    if (roundNum < 0) return _tr('bracket.repechage', LABELS.repechage) +
      (Math.abs(roundNum) > 1 ? ' ' + Math.abs(roundNum) : '');
    var idx = positiveRounds.indexOf(roundNum);
    var fromEnd = positiveRounds.length - idx;          // 1 = última
    var generico = _tr('bracket.round', 'Rodada ' + roundNum, { n: roundNum });
    if (allowFutureNotMaterialized) {
      // Em fase progressiva a próxima coluna pode ainda não existir. O número de
      // jogos desta coluna já permite nomeá-la; colunas seguintes EXISTENTES
      // precisam continuar a cadeia (8→4→2→1). Não chamar 17/16 de Oitavas,
      // nem chamar 8→2 de Oitavas quando as quartas foram puladas.
      var count = _jogosDeVerdade(byRound && byRound[roundNum]);
      var candidate = _NOMES_POR_JOGOS.find(function (n) { return n.jogos === count; });
      if (!candidate) return generico;
      for (var next = idx + 1; next < positiveRounds.length; next++) {
        var expected = count / Math.pow(2, next - idx);
        if (_jogosDeVerdade(byRound && byRound[positiveRounds[next]]) !== expected) return generico;
      }
      return _tr(candidate.chave, candidate.txt);
    }
    if (fromEnd < 1 || fromEnd > _NOMES_POR_JOGOS.length) return generico;
    /* ⛔ AS DUAS CONDIÇÕES: a posição desde o fim E o número de jogos. E a cadeia não pode ter
     * buraco — se a rodada mais próxima da final já não merecia o nome dela, esta também não merece,
     * porque ela deixa de ser "a que antecede as semifinais". */
    for (var k = 0; k < fromEnd; k++) {
      var alvo = _NOMES_POR_JOGOS[k];
      var rod = positiveRounds[positiveRounds.length - 1 - k];
      if (_jogosDeVerdade(byRound && byRound[rod]) !== alvo.jogos) return generico;
    }
    var meu = _NOMES_POR_JOGOS[fromEnd - 1];
    return _tr(meu.chave, meu.txt);
  }

  function _matchComplete(m) {
    // v2.3.9: sit-out (folga) e BYE não são jogos a disputar — contam como
    // "resolvidos" pra fins de rodada completa, mesmo sem winner.
    return !!(m && (m.winner || (m.isBye && !m.sobraAguardaDecisao) || m.isSitOut));
  }

  function _roundStatus(matches) {
    if (!matches || matches.length === 0) return 'pending';
    var anyWinner = matches.some(_matchComplete);
    var allDone = matches.every(_matchComplete);
    if (allDone) return 'done';
    if (anyWinner) return 'active';
    return 'pending';
  }

  // Uma classificatória por rodadas que alimenta uma eliminatória precisa ser
  // distinguida da chave seguinte. Isso NÃO cria um terceiro tipo de fase:
  // "suíço" é só uma política de pareamento por clusters.
  function _isClassificationQualifierTournament(t) {
    if (!t) return false;
    // No contrato canônico, Suíço é uma configuração de pareamento da fase
    // classificatória — não um terceiro tipo de fase nem o rótulo do torneio.
    // Assim, só chamamos as rodadas de "suíças" quando a fase atual usa
    // clusters de ranking E existe uma eliminatória posterior configurada.
    if (Array.isArray(t.phases) && t.phases.length) {
      var phaseIndex = Number(t.currentPhaseIndex || 0);
      var phase = t.phases[phaseIndex];
      if (phase && phase.kind) {
        if (phase.kind !== 'classification') return false;
        var classification = phase.classification || {};
        var pairing = classification.pairing || {};
        var strategy = String(pairing.strategy || classification.pairingStrategy || '').toLowerCase();
        var phaseCode = String(phase.formatCode || phase.format || '').toLowerCase();
        var isClusterPairing = strategy === 'ranking_clusters' || /su[ií]ç/.test(phaseCode);
        if (!isClusterPairing) return false;
        return t.phases.slice(phaseIndex + 1).some(function (next) {
          return next && next.kind === 'elimination';
        });
      }
    }
    var fmt = t.format || '';
    if (fmt === 'Suíço' || fmt === 'Suíço Clássico' || fmt === 'Liga' || fmt === 'Ranking') return false;
    return true;
  }

  // ── Rodadas classificatórias históricas (transição legada) ───────────────
  function _buildSwissPastColumns(t) {
    if (!Array.isArray(t.swissRoundsData) || t.swissRoundsData.length === 0) return [];
    var total = (t.swissRounds ? parseInt(t.swissRounds) : 0) || t.swissRoundsData.length;
    return t.swissRoundsData.map(function (rd, ri) {
      var matches = (rd && rd.matches) ? rd.matches : [];
      var label = _tr('bracket.classificationRoundFull', 'RODADA CLASSIFICATÓRIA ' + (ri + 1) + '/' + total,
        { n: ri + 1, total: total });
      return {
        id: 'swiss-past-r' + (ri + 1),
        phase: 'swiss-past',
        label: label,
        round: ri + 1,
        status: 'done',
        historical: true,
        matches: matches.slice(),
        subgroups: undefined,
        category: null,
        meta: { raw: rd }
      };
    });
  }

  // ── Rodadas classificatórias / Rei-Rainha de t.rounds[] ─────────────────
  function _buildSwissColumns(t) {
    if (!Array.isArray(t.rounds) || t.rounds.length === 0) return [];
    var isClassificationQualifier = _isClassificationQualifierTournament(t);

    // v2.5.1: agrupa as entradas de t.rounds pelo número da RODADA (r.round).
    // Liga multi-categoria emite UMA entrada de t.rounds POR CATEGORIA no mesmo
    // sorteio (C e D ambas round 1). Antes este adapter rotulava cada entrada
    // pelo índice do array (ri+1) → a categoria D virava "Rodada 2" e o card de
    // rodada atual (currentRound = rounds.length) só mostrava a última. Agora
    // fundimos entradas de mesma rodada numa única coluna cujos subgrupos
    // abrangem todas as categorias. Single-categoria não muda (1 entrada/round).
    var buckets = [];          // [{round, entries:[r,...]}] em ordem de descoberta
    var idxByRound = {};
    t.rounds.forEach(function (r, ri) {
      var rn = (r && typeof r.round === 'number') ? r.round : (ri + 1);
      if (idxByRound[rn] === undefined) {
        idxByRound[rn] = buckets.length;
        buckets.push({ round: rn, entries: [] });
      }
      buckets[idxByRound[rn]].entries.push(r);
    });
    buckets.sort(function (a, b) { return a.round - b.round; });

    var classificationTotal = (t.swissRounds ? parseInt(t.swissRounds) : 0) || buckets.length;

    return buckets.map(function (grp) {
      var rn = grp.round;
      var entries = grp.entries;
      var isMonarchRound = entries.some(function (r) { return r && r.format === 'rei_rainha'; });

      var label;
      if (isMonarchRound) {
        label = _tr('bracket.round', 'Rodada ' + rn, { n: rn }) +
          ' • ' + _tr('bracket.monarchShort', 'Rei/Rainha');
      } else if (isClassificationQualifier) {
        label = _tr('bracket.classificationRoundFull', 'RODADA CLASSIFICATÓRIA ' + rn + '/' + classificationTotal,
          { n: rn, total: classificationTotal });
      } else {
        label = _tr('bracket.round', 'Rodada ' + rn, { n: rn });
      }

      // Funde matches de todas as categorias desta rodada.
      var matches = [];
      entries.forEach(function (r) {
        (r && r.matches ? r.matches : []).forEach(function (m) { matches.push(m); });
      });

      // Funde os monarchGroups (subgrupos) de todas as categorias. Cada grupo já
      // carrega a categoria nos labels dos seus jogos ("... (C)" / "... (D)").
      var subgroups;
      if (isMonarchRound) {
        subgroups = [];
        entries.forEach(function (r) {
          if (Array.isArray(r.monarchGroups)) {
            r.monarchGroups.forEach(function (g) {
              // v2.4.61: preserva TODOS os campos do grupo (W.O./substituição:
              // woAbsent, subStatus, subName, subIsGuest, pendingInviteId).
              subgroups.push(Object.assign({}, g, {
                players: (g.players || []).slice(),
                playersSlotIds: (g.playersSlotIds || []).slice(),
                matches: (g.matches || []).slice()
              }));
            });
          }
        });
      }

      var allDone = entries.every(function (r) {
        return (r.status === 'complete') || _roundStatus((r && r.matches) || []) === 'done';
      });
      var anyActive = entries.some(function (r) { return r.status && r.status !== 'complete'; });

      return {
        id: 'swiss-r' + rn,
        phase: isMonarchRound ? 'monarch' : 'swiss',
        label: label,
        round: rn,
        status: allDone ? 'done' : (anyActive ? 'active' : _roundStatus(matches)),
        historical: allDone,
        matches: matches,
        subgroups: subgroups,
        category: null,
        // Quando a rodada tem 1 só entrada (single-categoria), expõe o raw
        // legado. Fundido (multi-cat) marca merged — o consumidor cai em
        // col.subgroups/col.status (que setamos acima).
        meta: { raw: entries.length === 1 ? entries[0] : { merged: true, entries: entries } }
      };
    });
  }

  // ── Single-elim columns from t.matches[] ─────────────────────────────────
  // For double-elim, columns are emitted once per (bracket, round) combo —
  // ordered: all 'upper' by round, then all 'lower' by round, then 'grand'.
  // For single-elim (no m.bracket field), bracket === null and columns are
  // ordered by round only (identical to the pre-v0.12.62 behavior).
  function _buildElimColumns(t) {
    var matches = Array.isArray(t.matches) ? t.matches : [];
    if (matches.length === 0) return [];

    // Bucket by bracket (null for single-elim) then by round.
    var buckets = {}; // bracket -> byRound
    var bracketsSeen = {};
    matches.forEach(function (m) {
      var b = m.bracket || null;
      bracketsSeen[b === null ? '__single' : b] = true;
      if (!buckets[b]) buckets[b] = {};
      var k = m.round;
      if (!buckets[b][k]) buckets[b][k] = [];
      buckets[b][k].push(m);
    });

    // Determine bracket iteration order
    var bracketOrder;
    if (bracketsSeen.__single) {
      bracketOrder = [null];
    } else {
      bracketOrder = ['upper', 'lower', 'grand'].filter(function (b) { return bracketsSeen[b]; });
    }

    var allPositiveRounds = Object.keys(buckets).reduce(function (acc, b) {
      Object.keys(buckets[b]).forEach(function (k) {
        var n = Number(k);
        if (n >= 1 && acc.indexOf(n) === -1) acc.push(n);
      });
      return acc;
    }, []).sort(function (a, b) { return a - b; });

    var result = [];
    bracketOrder.forEach(function (br) {
      var byRound = buckets[br];
      var keys = Object.keys(byRound).map(Number).sort(function (a, b) {
        var aKey = a < 0 ? 1.5 + (Math.abs(a) * 0.01) : a;
        var bKey = b < 0 ? 1.5 + (Math.abs(b) * 0.01) : b;
        return aKey - bKey;
      });
      // For single-elim labeling, positiveRounds drives naming (Final/Semi/…).
      // For double-elim upper bracket we keep the round-number labeling since
      // the legacy renderer just uses "Rodada N".
      var positiveRounds = br === null
        ? keys.filter(function (r) { return r >= 1; })
        : allPositiveRounds;
      keys.forEach(function (roundNum) {
        var rMatches = byRound[roundNum];
        var phase;
        if (br === 'grand') phase = 'grandfinal';
        else if (roundNum === 0) phase = 'playin';
        else if (roundNum < 0) phase = 'repechage';
        else phase = 'elim';

        var label;
        if (br === null) {
          label = _labelElimRound(roundNum, positiveRounds, byRound);
        } else if (br === 'grand') {
          label = _tr('bracket.grandFinal', LABELS.grandfinal);
        } else if (roundNum < 0) {
          // Repechage (power-of-2 resolution): negative round = pre-qualifier between R1 and R2
          label = _tr('bracket.repechage', LABELS.repechage) +
            (Math.abs(roundNum) > 1 ? ' ' + Math.abs(roundNum) : '');
        } else {
          // upper/lower bracket: keep simple round label
          label = _tr('bracket.round', 'Rodada ' + roundNum, { n: roundNum });
        }

        result.push({
          id: 'elim-' + (br || 'r') + '-r' + roundNum,
          phase: phase,
          label: label,
          round: roundNum,
          status: _roundStatus(rMatches),
          historical: _roundStatus(rMatches) === 'done',
          matches: rMatches.slice(),
          subgroups: undefined,
          category: null,
          bracket: br,
          meta: { raw: { round: roundNum, matches: rMatches, bracket: br } }
        });
      });
    });

    return result;
  }

  // ── Group-stage column (one column, groups as subgroups) ─────────────────
  function _buildGroupsColumn(t) {
    if (!Array.isArray(t.groups) || t.groups.length === 0) return [];
    // Flatten each group's matches. Each group may have .matches or .rounds[].matches.
    // When .rounds[] exists we also preserve it as subgroup.rounds so renderers
    // that need per-round structure (status/labels/ordering) don't have to
    // re-read t.groups.
    var subgroups = t.groups.map(function (g, gi) {
      var gMatches = [];
      var gRounds;
      if (Array.isArray(g.rounds) && g.rounds.length) {
        gRounds = g.rounds.map(function (r) {
          return {
            round: r.round != null ? r.round : undefined,
            status: r.status || _roundStatus(r.matches || []),
            matches: (r.matches || []).slice()
          };
        });
        gRounds.forEach(function (r) { gMatches = gMatches.concat(r.matches); });
      }
      if (Array.isArray(g.matches) && g.matches.length > 0) {
        gMatches = g.matches.slice();
      }
      /* [[regression_neon_all_planned_rounds_visible]]
       * A competição por times salva a agenda estruturada numa lista PLANA em
       * `group.matches`: cada jogo já carrega `round: 1..4`, mas não há
       * `group.rounds`. Não materializar essas rodadas fazia o renderer inventar
       * “Grupo A” e mostrar apenas a primeira coluna. A agenda é o contrato
       * publicado: R1, R2, R3 e R4 têm de sair dela, na ordem já decidida.
       * Só respeitamos `g.rounds` quando ele cobre a mesma quantidade de jogos;
       * um snapshot parcial nunca pode apagar rodadas futuras da chave. */
      var roundsCoverMatches = gRounds && gRounds.reduce(function (n, r) {
        return n + ((r && r.matches && r.matches.length) || 0);
      }, 0) >= gMatches.length;
      if (gMatches.length && !roundsCoverMatches) {
        var byRound = {}, order = [];
        gMatches.forEach(function (m) {
          var round = Number(m && m.round);
          if (!isFinite(round) || round < 1) round = 1;
          round = Math.floor(round);
          if (!byRound[round]) { byRound[round] = []; order.push(round); }
          byRound[round].push(m);
        });
        order.sort(function (a, b) { return a - b; });
        gRounds = order.map(function (round) {
          var matches = byRound[round];
          return { round: round, status: _roundStatus(matches), matches: matches };
        });
      }
      /* ⛔ PRESERVA TODOS OS CAMPOS DO GRUPO — este literal já apagou dois.
       * Aqui havia `{ name, players, matches, rounds }` e mais nada. Tudo o que o grupo
       * carrega além disso — `classifCongelada` à frente de todos, mas também `playersUids`,
       * `playersSlotIds`, `category` e os campos de W.O./substituição — sumia na travessia.
       * ⭐ MEDIDO em 01/set/2026: `_renderMonarchStage` passa `sg.classifCongelada` pro motor
       * de classificação desde a 2.1.2, e nesta rota o campo NUNCA chegava — a correção do
       * retrato congelado era INERTE em todo torneio cujos grupos moram em `t.groups`. O
       * irmão desta função (a rota `t.rounds[].monarchGroups`, ~linha 196) sempre usou
       * `Object.assign({}, g, …)` e por isso nunca teve o problema.
       * A regra: copie o grupo INTEIRO e sobrescreva só o que esta coluna precisa mudar.
       * `rounds` fica de fora quando não foi montado — `rounds: undefined` num Object.assign
       * APAGA o `g.rounds` original, que é o oposto de preservar. */
      var col = Object.assign({}, g, {
        name: window._groupDisplayName(g, gi),
        players: (g.players || g.participants || []).slice(),
        matches: gMatches
      });
      if (gRounds) col.rounds = gRounds;
      return col;
    });

    // Flattened matches for aggregate status
    var allMatches = subgroups.reduce(function (acc, sg) {
      return acc.concat(sg.matches || []);
    }, []);

    var isMonarchFormat = window._isMonarchFormat(t);
    return [{
      id: isMonarchFormat ? 'monarch-groups' : 'groups',
      phase: isMonarchFormat ? 'monarch' : 'groups',
      label: _tr('bracket.groups', LABELS.grupos),
      round: 1,
      status: _roundStatus(allMatches),
      historical: _roundStatus(allMatches) === 'done',
      matches: allMatches,
      subgroups: subgroups,
      category: null,
      meta: { raw: { groups: t.groups } }
    }];
  }

  // ── Third-place + grand final (special terminal cards) ──────────────────
  function _buildTerminalColumns(t) {
    var cols = [];
    if (t.thirdPlaceMatch && (t.thirdPlaceMatch.p1 || t.thirdPlaceMatch.p2)) {
      var m3 = t.thirdPlaceMatch;
      cols.push({
        id: 'thirdplace',
        phase: 'thirdplace',
        label: _tr('bracket.thirdPlace', LABELS.thirdplace),
        round: 0,
        status: _matchComplete(m3) ? 'done' : 'pending',
        historical: _matchComplete(m3),
        matches: [m3],
        subgroups: undefined,
        category: null,
        meta: { raw: m3 }
      });
    }
    if (t.grandFinal && (t.grandFinal.p1 || t.grandFinal.p2)) {
      var gf = t.grandFinal;
      cols.push({
        id: 'grandfinal',
        phase: 'grandfinal',
        label: _tr('bracket.grandFinal', LABELS.grandfinal),
        round: 0,
        status: _matchComplete(gf) ? 'done' : 'pending',
        historical: _matchComplete(gf),
        matches: [gf],
        subgroups: undefined,
        category: null,
        meta: { raw: gf }
      });
    }
    return cols;
  }

  // ── FONTE ÚNICA Rei/Rainha: normalizador de escrita (persistência) ─────────
  // v4.4.70: casa canônica ÚNICA do fold. Remove `group.matches` do payload e
  // deixa só `matchIds` — round.matches continua a única lista de jogos gravada.
  // Sem isto o Firestore grava cada jogo Rei/Rainha DUAS vezes (round.matches +
  // monarchGroups[i].matches) e as cópias divergem ao carregar.
  //
  // Roda no deep-clone do save (NÃO na memória, que mantém group.matches como
  // referências hidratadas). Idempotente. Trata `data.rounds[]` (Fase 0) E
  // `data.phaseRounds[k].rounds[]` (Liga multi-fase) — a mesma duplicação
  // acontece nas rodadas de fase posterior.
  //
  // Vive aqui (bracket-model.js, arquivo vendored p/ functions-autodraw) para ser
  // FONTE ÚNICA: tanto o cliente (firebase-db.js) quanto o servidor (autoDraw,
  // via draw-core shim) chamam ESTA função antes de gravar. Zero drift, zero
  // segundo lugar pra esquecer de foldar.
  function _foldRoundsArray(rounds) {
    if (!Array.isArray(rounds)) return;
    rounds.forEach(function (r) {
      if (!r || !Array.isArray(r.monarchGroups)) return;
      r.monarchGroups.forEach(function (g) {
        if (!g || !Array.isArray(g.matches)) return;
        if (!Array.isArray(g.matchIds) || !g.matchIds.length) {
          g.matchIds = g.matches
            .map(function (m) { return m && m.id; })
            .filter(function (x) { return x != null; })
            .map(String);
        }
        delete g.matches; // fonte única = round.matches
      });
    });
  }
  window._foldMonarchGroups = function _foldMonarchGroups(data) {
    if (!data) return data;
    _foldRoundsArray(data.rounds);
    // phaseRounds: objeto { [phaseIndex]: { rounds: [...] } } — Liga incremental
    // de fase posterior. Mesma duplicação Rei/Rainha; folda também.
    if (data.phaseRounds && typeof data.phaseRounds === 'object') {
      Object.keys(data.phaseRounds).forEach(function (k) {
        var slot = data.phaseRounds[k];
        if (slot && Array.isArray(slot.rounds)) _foldRoundsArray(slot.rounds);
      });
    }
    return data;
  };

  // v4.4.69 FONTE ÚNICA Rei/Rainha (schema, sem gambiarra): o jogo mora UMA vez em
  // round.matches. Os grupos guardam só `matchIds` — o Firestore NUNCA mais grava
  // cópia do jogo (o fold em saveTournament/mutateTournament/_saveToCache remove
  // group.matches do payload). Esta função HIDRATA a leitura: reconstrói
  // group.matches como REFERÊNCIAS aos objetos de round.matches (o MESMO objeto,
  // nunca cópia) — divergência é impossível por construção, sem sync perpétuo.
  // Idempotente. MIGRA docs legados com group.matches embutido: dobra em matchIds,
  // garante o objeto no plano (fundindo resultado se só a cópia do grupo tinha) e
  // relinka. Roda no ingest (onSnapshot/cache), no topo do render e na transação.
  window._hydrateMonarchGroups = function (t) {
    if (!t || !Array.isArray(t.rounds)) return t;
    t.rounds.forEach(function (rd) {
      if (!rd || !Array.isArray(rd.monarchGroups) || !rd.monarchGroups.length) return;
      if (!Array.isArray(rd.matches)) rd.matches = [];
      var byId = {};
      rd.matches.forEach(function (m) { if (m && m.id != null) byId[String(m.id)] = m; });
      rd.monarchGroups.forEach(function (g) {
        if (!g) return;
        // (a) LEGADO: cópias embutidas sem matchIds → dobra em matchIds + migra pro plano.
        if (!Array.isArray(g.matchIds) && Array.isArray(g.matches)) {
          g.matchIds = [];
          g.matches.forEach(function (gm) {
            if (!gm || gm.id == null) return;
            g.matchIds.push(String(gm.id));
            var flat = byId[String(gm.id)];
            if (!flat) { rd.matches.push(gm); byId[String(gm.id)] = gm; } // só no grupo → adota no plano
            else if (flat !== gm && gm.winner && !flat.winner) {          // placar salvo só na cópia → funde
              flat.winner = gm.winner; flat.scoreP1 = gm.scoreP1; flat.scoreP2 = gm.scoreP2; flat.draw = gm.draw;
              if (!flat.startedAt) flat.startedAt = gm.startedAt; if (!flat.resultAt) flat.resultAt = gm.resultAt;
            }
          });
        }
        // (b) reconstrói group.matches como REFERÊNCIAS do plano (fonte única).
        if (Array.isArray(g.matchIds)) {
          g.matches = g.matchIds.map(function (id) { return byId[String(id)]; }).filter(Boolean);
        }
      });
    });
    return t;
  };

  // ── Canonical write helper ────────────────────────────────────────────────
  // Append matches (and optional monarchGroups) into the correct legacy field
  // on t based on the column's phase. Generators should prefer this over
  // directly manipulating t.rounds / t.matches so the write discipline lives
  // in one place. Idempotent on re-append to the same round: matches are
  // concatenated into the existing round entry.
  //
  // desc: {
  //   phase:         'swiss' | 'monarch' | 'liga' | 'elim' | 'grandfinal' | 'thirdplace'
  //   round:         number (1-based; for t.rounds lookup)
  //   matches:       match[] (required; for thirdplace, matches[0] is the single match)
  //   status?:       'active' | 'complete' | 'pending'  (swiss-like only; defaults 'active')
  //   format?:       'rei_rainha'                       (swiss-like only; tags round)
  //   monarchGroups?: group[]                            (monarch only)
  //   bracket?:      'upper' | 'lower' | 'grand'         (elim only; tags m.bracket)
  // }
  window._appendCanonicalColumn = function _appendCanonicalColumn(t, desc) {
    if (!t || !desc || !Array.isArray(desc.matches)) return;
    var phase = desc.phase;

    // Thirdplace → single-field t.thirdPlaceMatch
    if (phase === 'thirdplace') {
      if (desc.matches[0]) t.thirdPlaceMatch = desc.matches[0];
      return;
    }

    // Elim / grand → flat t.matches[]
    if (phase === 'elim' || phase === 'grandfinal') {
      if (!Array.isArray(t.matches)) t.matches = [];
      desc.matches.forEach(function (m) {
        if (desc.bracket && !m.bracket) m.bracket = desc.bracket;
        t.matches.push(m);
      });
      return;
    }

    // ── STORAGE CANÔNICO PARA TORNEIO NOVO (meio-termo pedido pelo dono, 14/ago/2026) ──
    // A fase classificatória nasceu em `t.rounds` e a chave em `t.matches`. O canônico é
    // `t.matches` taggeado por `phaseIndex` — é o que `prevPhaseGroups` já lê e o que o
    // render agora desenha igual (`_matchesDeClassificatoria`).
    //
    // ⚠️ MIGRAR O QUE JÁ EXISTE ESTÁ PROIBIDO: o Confra é o único torneio no storage antigo
    // e mover os 104 jogos e 33 grupos dele significaria reescrever sorteio feito e placares
    // lançados de um torneio ao vivo. Então a chave é POR TORNEIO: quem já nasceu continua
    // onde está; quem nascer daqui pra frente vai pro canônico. A limpeza do resto está
    // agendada pra 15/nov/2026, quando o Confra tiver terminado.
    //
    // O sinal é EXPLÍCITO no doc (`t.storageCanonico`), nunca uma data ou heurística: doc
    // sem a marca é legado, e legado nunca muda de lugar sozinho.
    if (t.storageCanonico === true) {
      if (!Array.isArray(t.matches)) t.matches = [];
      var _fase = t.currentPhaseIndex || 0;
      var _ehMonarch = (phase === 'monarch');
      var _porNome = {};
      (desc.monarchGroups || []).forEach(function (g, gi) {
        (g && g.matches || []).forEach(function (gm) { if (gm && gm.id != null) _porNome[String(gm.id)] = { gi: gi, nome: g.name }; });
      });
      desc.matches.forEach(function (m) {
        if (!m) return;
        // o jogo precisa se DECLARAR classificatório — é assim que o leitor o reconhece
        if (m.phaseIndex == null) m.phaseIndex = _fase;
        if (m.round == null) m.round = desc.round;
        if (_ehMonarch) m.isMonarch = true;
        var g = _porNome[String(m.id)];
        if (g) { if (m.monarchGroup == null) m.monarchGroup = g.gi; if (!m.groupName && g.nome) m.groupName = g.nome; }
        else if (!_ehMonarch && m.monarchGroup == null && m.bracket == null) m.bracket = 'group';
        // não duplica em re-geração (mesma guarda do caminho legado, por id)
        var jaTem = t.matches.some(function (x) { return x && m.id != null && String(x.id) === String(m.id); });
        if (!jaTem) t.matches.push(m);
      });
      return;
    }

    // Swiss / liga / monarch → t.rounds[round-1]  (LEGADO — torneios que já existem)
    if (!Array.isArray(t.rounds)) t.rounds = [];
    var idx = desc.round - 1;
    var existing = t.rounds[idx];
    if (!existing) {
      var col = {
        round: desc.round,
        status: desc.status || 'active',
        matches: desc.matches.slice()
      };
      if (desc.format) col.format = desc.format;
      if (Array.isArray(desc.monarchGroups)) col.monarchGroups = desc.monarchGroups.slice();
      t.rounds[idx] = col;
    } else {
      // v4.4.113: GUARDA contra re-append — se a rodada for re-gerada (auto-draw
      // disparando 2×, re-sorteio, race), NÃO duplica jogos já presentes. Sem isto,
      // o concat criava cópias do mesmo jogo com IDs diferentes → games/participação
      // DOBRAVAM nos Pontos Avançados. Chave: id OU (rodada + grupo + times ordenados).
      var _lk = function (m) {
        if (!m) return '';
        var s1 = Array.isArray(m.team1) ? m.team1.slice().sort().join(',') : String(m.p1 || '');
        var s2 = Array.isArray(m.team2) ? m.team2.slice().sort().join(',') : String(m.p2 || '');
        // v4.4.114: SEM monarchGroup — a re-geração põe os mesmos times num índice de grupo
        // diferente; os times já identificam o jogo dentro da rodada.
        return String(m.round || 0) + '|' + (m.category || '') + '|' + (m.isSitOut ? ('so:' + (m.p1 || '')) : [s1, s2].sort().join('__'));
      };
      var _have = {};
      (existing.matches || []).forEach(function (m) { if (m) { if (m.id != null) _have['id:' + m.id] = 1; _have['lk:' + _lk(m)] = 1; } });
      var _fresh = (desc.matches || []).filter(function (m) {
        if (!m) return false;
        if (m.id != null && _have['id:' + m.id]) return false;
        if (_have['lk:' + _lk(m)]) return false;
        return true;
      });
      existing.matches = existing.matches.concat(_fresh);
      if (Array.isArray(desc.monarchGroups)) {
        // dedup grupos monarca por assinatura dos jogadores (grupo re-gerado = mesmos 4).
        var _haveG = {};
        (existing.monarchGroups || []).forEach(function (g) { if (g) _haveG[(g.players || []).slice().sort().join(',')] = 1; });
        var _freshG = desc.monarchGroups.filter(function (g) {
          var sig = (g && g.players || []).slice().sort().join(',');
          if (_haveG[sig]) return false; _haveG[sig] = 1; return true;
        });
        existing.monarchGroups = (existing.monarchGroups || []).concat(_freshG);
      }
      if (desc.format) existing.format = desc.format;
    }
  };

  // ── Canonical read helper: flatten every match across legacy shapes ───────
  // Returns a flat array of all matches attached to t, regardless of which
  // legacy storage field holds them (t.matches, t.rounds[].matches,
  // t.groups[].matches, t.groups[].rounds[].matches, t.thirdPlaceMatch, and
  // legacy t.rodadas). Preserves the match objects by reference — callers may
  // mutate or simply scan. Used by helpers that need "every match in the
  // tournament" semantics (W.O. detection, share-by-id, attendance scan).
  window._collectAllMatches = function _collectAllMatches(t) {
    if (!t || typeof t !== 'object') return [];
    var out = [];
    if (Array.isArray(t.matches)) out = out.concat(t.matches);
    if (Array.isArray(t.rounds)) {
      t.rounds.forEach(function (r) {
        if (r && Array.isArray(r.matches)) out = out.concat(r.matches);
      });
    }
    if (Array.isArray(t.groups)) {
      t.groups.forEach(function (g) {
        if (g && Array.isArray(g.matches)) out = out.concat(g.matches);
        if (g && Array.isArray(g.rounds)) {
          g.rounds.forEach(function (gr) {
            if (gr && Array.isArray(gr.matches)) out = out.concat(gr.matches);
            else if (Array.isArray(gr)) out = out.concat(gr);
          });
        }
      });
    }
    // v3.1.16 (inc 8): Liga incremental de fase posterior — rodadas em t.phaseRounds[idx]
    // .rounds[].matches (mesma forma de t.rounds, namespaced por fase). Result-entry/W.O./
    // share-by-id precisam enxergar esses jogos.
    if (t.phaseRounds && typeof t.phaseRounds === 'object') {
      Object.keys(t.phaseRounds).forEach(function (k) {
        var slot = t.phaseRounds[k];
        if (slot && Array.isArray(slot.rounds)) {
          slot.rounds.forEach(function (r) {
            if (r && Array.isArray(r.matches)) out = out.concat(r.matches);
          });
        }
      });
    }
    if (t.thirdPlaceMatch) out.push(t.thirdPlaceMatch);
    if (Array.isArray(t.rodadas)) {
      t.rodadas.forEach(function (r) {
        if (!r) return;
        if (Array.isArray(r.matches)) out = out.concat(r.matches);
        if (Array.isArray(r.jogos)) out = out.concat(r.jogos);
        if (Array.isArray(r)) out = out.concat(r);
      });
    }
    return out;
  };

  // Algum resultado já lançado? (vencedor OU placar OU sets em qualquer jogo). Usado p/ omitir
  // o botão "Iniciar Torneio": lançar resultado É iniciar o torneio (regra do dono). BYEs
  // (isBye) não contam como "resultado lançado" (avançam automático no sorteio).
  window._hasAnyMatchResult = function _hasAnyMatchResult(t) {
    var all = window._collectAllMatches(t);
    for (var i = 0; i < all.length; i++) {
      var m = all[i];
      if (!m || m.isBye) continue;
      if (m.winner || m.scoreP1 != null || m.scoreP2 != null || (Array.isArray(m.sets) && m.sets.length) ||
          (Array.isArray(m.team1Games) && m.team1Games.length)) return true;
    }
    return false;
  };

  // ── Main entry ────────────────────────────────────────────────────────────
  // Separa de `t.matches` os jogos que são de FASE CLASSIFICATÓRIA (Rei/Rainha ou
  // Liga/Suíço gravados no storage canônico) e os devolve no shape de `t.rounds` —
  // reconstruindo `monarchGroups` a partir do `monarchGroup` que o gerador carimba em cada
  // jogo. Um jogo só entra aqui se se declara classificatório: `isMonarch`, `monarchGroup`
  // definido, ou `bracket === 'group'`. Chave eliminatória NUNCA entra (ela não tem nenhum
  // desses), então torneio de eliminação direta segue exatamente como era.
  function _matchesDeClassificatoria(t) {
    var vazio = { matches: [], rounds: [], ids: {} };
    if (!t || !Array.isArray(t.matches) || !t.matches.length) return vazio;
    var alvo = t.matches.filter(function (m) {
      if (!m) return false;
      return m.isMonarch === true || m.monarchGroup != null || m.bracket === 'group';
    });
    if (!alvo.length) return vazio;
    var ids = {}; alvo.forEach(function (m) { if (m.id != null) ids[String(m.id)] = true; });
    // Categoria e fase fazem parte da identidade do grupo: A1 do Diamante e
    // A2 do Ouro podem compartilhar monarchGroup=0, mas nunca a classificação.
    // O índice isolado juntava os três quartetos e seus placares no mesmo grupo.
    var porRodada = {};
    alvo.forEach(function (m) {
      var r = (m.round == null) ? 1 : m.round;
      var fase = Number(m.phaseIndex) || 0;
      var key = fase + '|' + r;
      (porRodada[key] = porRodada[key] || []).push(m);
    });
    var rounds = Object.keys(porRodada).sort(function (a, b) {
      var aa = a.split('|').map(Number), bb = b.split('|').map(Number);
      return aa[0] - bb[0] || aa[1] - bb[1];
    }).map(function (roundKey) {
        var r = Number(roundKey.split('|')[1]);
        var ms = porRodada[roundKey];
        var porGrupo = {};
        ms.forEach(function (m) {
          var g = (m.monarchGroup == null) ? 0 : m.monarchGroup;
          var key = String(m.category || '') + '|' + g;
          (porGrupo[key] = porGrupo[key] || []).push(m);
        });
        var grupos = Object.keys(porGrupo).sort(function (a, b) {
          var aa = a.lastIndexOf('|'), bb = b.lastIndexOf('|');
          return a.slice(0, aa).localeCompare(b.slice(0, bb)) || Number(a.slice(aa + 1)) - Number(b.slice(bb + 1));
        }).map(function (groupKey) {
            var g = Number(groupKey.slice(groupKey.lastIndexOf('|') + 1));
            var jogos = porGrupo[groupKey];
            // elenco do grupo: união posicional dos slots (uid manda, nome só de reserva)
            var nomes = [], uids = [], slotIds = [], visto = {};
            jogos.forEach(function (m) {
              [[m.team1, m.team1Uids, m.team1SlotIds], [m.team2, m.team2Uids, m.team2SlotIds]].forEach(function (par) {
                var N = par[0] || [], U = par[1] || [], S = par[2] || [];
                for (var i = 0; i < Math.max(N.length, U.length); i++) {
                  // O coringa não tem uid e seu nome pode repetir. O slotId é a
                  // identidade da vaga; sem ele, mantém a chave legada por nome.
                  var k = U[i] || S[i] || N[i]; if (!k || visto[k]) continue;
                  visto[k] = 1; nomes.push(N[i] || ''); uids.push(U[i] || null); slotIds.push(S[i] || null);
                }
              });
            });
            return {
              name: jogos[0].groupName || ('Grupo ' + String.fromCharCode(65 + g)),
              category: jogos[0].category || '', groupIdx: g, players: nomes, playersUids: uids, playersSlotIds: slotIds, matches: jogos
            };
          });
        var ehMonarch = ms.some(function (m) { return m.isMonarch === true; });
        var col = { round: r, matches: ms, status: 'active' };
        if (ehMonarch) { col.format = 'rei_rainha'; col.monarchGroups = grupos; }
        else if (grupos.length > 1 || ms.some(function (m) { return m.bracket === 'group'; })) col.monarchGroups = grupos;
        return col;
      });
    return { matches: alvo, rounds: rounds, ids: ids };
  }
  window._matchesDeClassificatoria = _matchesDeClassificatoria;

  window._getUnifiedRounds = function _getUnifiedRounds(t) {
    if (!t || typeof t !== 'object') {
      return { columns: [], format: null, stage: null, context: {} };
    }

    // TAG "BYE" (display): quem VENCEU um jogo-bye na rodada r leva a tag âmbar SÓ na rodada r+1
    // (some quando avança por vitória). Antes isto só rodava em _renderPhaseBracket (single-elim);
    // a Dupla Eliminatória renderiza por outro caminho (renderDoubleElimBracket) e a tag NÃO
    // aparecia consistente — o novo modelo bye/play-in tem MAIS byes (a árvore-mínima não tinha).
    // Rodar aqui, no processador ÚNICO, cobre TODOS os renders. Idempotente; não sobrescreve flag.
    if (typeof window._isByeMatch === 'function' && Array.isArray(t.matches) && t.matches.length) {
      var _byeNext = {};
      t.matches.forEach(function (m) {
        if (window._isByeMatch(m) && m.winner) {
          var _r = (m.round == null) ? 1 : m.round;
          _byeNext[(m.bracket || 'main') + '|' + m.winner] = _r + 1;
        }
      });
      t.matches.forEach(function (m) {
        if (window._isByeMatch(m)) return;
        var _r = (m.round == null) ? 1 : m.round, _bk = (m.bracket || 'main');
        if (m.p1 && m.p1FromBye == null && _byeNext[_bk + '|' + m.p1] === _r) m.p1FromBye = true;
        if (m.p2 && m.p2FromBye == null && _byeNext[_bk + '|' + m.p2] === _r) m.p2FromBye = true;
      });
    }

    var cols = [];
    // Depois da projeção de legado, `phases/currentPhaseIndex` é o contrato
    // primário. `currentStage` continua apenas como fallback para snapshots que
    // ainda não foram traduzidos. Depender só dele aqui fazia a chave omitir a
    // classificatória histórica de um torneio já avançado e os grupos de um
    // torneio canônico — ambos podem não carregar esse marcador legado.
    var currentPhase = Array.isArray(t.phases) ? t.phases[Number(t.currentPhaseIndex) || 0] : null;
    var hasCanonicalCurrentPhase = !!(currentPhase && currentPhase.kind);
    var currentIsElimination = hasCanonicalCurrentPhase
      ? currentPhase.kind === 'elimination'
      : t.currentStage === 'elimination';
    var currentIsGroups = hasCanonicalCurrentPhase
      ? currentPhase.kind === 'classification' &&
        !!(currentPhase.classification && currentPhase.classification.structure === 'groups')
      : t.currentStage === 'groups';
    var currentIsMonarch = hasCanonicalCurrentPhase
      // Reaproveita a única porta que interpreta o modo de sorteio, mas recebe
      // a CONFIGURAÇÃO da fase atual — nunca o documento do torneio, cujo topo
      // ainda pode descrever uma fase classificatória já encerrada.
      ? !!(window._isMonarchFormat && window._isMonarchFormat(currentPhase))
      : window._isMonarchFormat(t);

    // 1) Swiss past (p2 resolution recap) — only when we're in the elim phase
    //    and there's preserved swiss data.
    var hasSwissRecap = Array.isArray(t.swissRoundsData) && t.swissRoundsData.length > 0;
    if (hasSwissRecap && currentIsElimination) {
      cols = cols.concat(_buildSwissPastColumns(t));
    }

    // 2) Primary phase
    var hasRounds = Array.isArray(t.rounds) && t.rounds.length > 0;
    var hasMatches = Array.isArray(t.matches) && t.matches.length > 0;
    var hasGroups = Array.isArray(t.groups) && t.groups.length > 0;

    // Groups phase comes before the elim strip when the current canonical phase
    // is a classificatória por grupos. Legacy `currentStage` is fallback only.
    if (hasGroups && (currentIsGroups || currentIsMonarch)) {
      cols = cols.concat(_buildGroupsColumn(t));
    }

    // ── A FASE CLASSIFICATÓRIA PODE MORAR NOS DOIS STORAGES ─────────────────────
    // Historicamente: Liga/Suíço/Rei-Rainha em `t.rounds`, chave em `t.matches`. O storage
    // CANÔNICO é `t.matches` taggeado por `phaseIndex` (é o que `prevPhaseGroups` já lê via
    // `_groupsFromTaggedMatches`), e a leitura LÓGICA já dá resultado idêntico nos dois —
    // medido: prevPhaseGroups, phaseComplete, pendingMatches e a classificação batem.
    //
    // ⚠️ O RENDER NÃO BATIA. Um torneio Rei/Rainha com os jogos em `t.matches` caía direto
    // em `_buildElimColumns` e era desenhado como CHAVE ELIMINATÓRIA: medido no harness,
    // 4.815 bytes contra 33.401, SEM os jogadores na tela. Era o que impedia torneio novo de
    // nascer no storage canônico. Aqui os jogos de fase CLASSIFICATÓRIA são separados dos de
    // chave e reconstruídos no shape de `t.rounds`, para todo o resto do render (colunas,
    // grupos, rodadas anteriores, H2H) continuar consumindo o formato que já conhece.
    var _classif = _matchesDeClassificatoria(t);
    var _temClassifEmMatches = _classif.matches.length > 0;
    var _sobra = hasMatches
      ? t.matches.filter(function (m) { return _classif.ids[String(m && m.id)] !== true; })
      : [];

    if (hasRounds && !hasMatches) {
      cols = cols.concat(_buildSwissColumns(t));
    } else if (_temClassifEmMatches) {
      // storage canônico: sintetiza as colunas da classificatória a partir dos matches
      var _tSint = Object.assign({}, t, { rounds: _classif.rounds, matches: [] });
      cols = cols.concat(_buildSwissColumns(_tSint));
      if (hasRounds) cols = cols.concat(_buildSwissColumns(t));   // legado + canônico convivem
    } else if (hasRounds) {
      cols = cols.concat(_buildSwissColumns(t));
    }

    // Elim tournaments use t.matches. Grupos+Elim after advance also falls here.
    if (hasMatches && (!_temClassifEmMatches || _sobra.length)) {
      cols = cols.concat(_buildElimColumns(_temClassifEmMatches ? Object.assign({}, t, { matches: _sobra }) : t));
    }

    // 3) Terminal (third-place + grand final)
    cols = cols.concat(_buildTerminalColumns(t));

    // ── Context flags ──
    var hasDoubleElim = hasMatches && t.matches.some(function (m) {
      return m.bracket === 'upper' || m.bracket === 'lower';
    });
    var hasThirdPlace = !!(t.thirdPlaceMatch && (t.thirdPlaceMatch.p1 || t.thirdPlaceMatch.p2));
    var hasPlayIn = hasMatches && t.matches.some(function (m) { return m.round === 0; });
    var hasRepechage = hasMatches && t.matches.some(function (m) { return m.round < 0; }) || !!t.hasRepechage;

    var cats = {};
    (hasMatches ? t.matches : []).forEach(function (m) { if (m.category) cats[m.category] = true; });
    (hasRounds ? t.rounds : []).forEach(function (r) {
      (r.matches || []).forEach(function (m) { if (m.category) cats[m.category] = true; });
    });

    return {
      columns: cols,
      format: t.format || null,
      stage: t.currentStage || null,
      context: {
        categories: Object.keys(cats),
        hasDoubleElim: hasDoubleElim,
        hasThirdPlace: hasThirdPlace,
        hasPlayIn: hasPlayIn,
        hasRepechage: hasRepechage,
        hasSwissRecap: hasSwissRecap
      }
    };
  };

  // Porta pública para qualquer superfície que precise nomear UMA partida eliminatória.
  // Dashboard, agenda e chave não podem voltar a manter regras paralelas baseadas em
  // `format` ou no ordinal cru da rodada: uma classificatória seguida de eliminatória
  // ainda pode carregar `format: 'Liga'`, como a Confra. A coluna canônica já sabe se
  // a partida é eliminatória e aplica a cadeia 8/4/2/1 corretamente.
  window._canonicalElimLabelsByMatchId = function _canonicalElimLabelsByMatchId(t) {
    var labels = {};
    if (!t) return labels;
    var model = window._getUnifiedRounds(t);
    var columns = (model && model.columns) || [];
    for (var i = 0; i < columns.length; i++) {
      var col = columns[i];
      if (!col || !col.label || !Array.isArray(col.matches)) continue;
      if (col.phase !== 'elim' && col.phase !== 'playin' &&
          col.phase !== 'repechage' && col.phase !== 'grandfinal') continue;
      for (var j = 0; j < col.matches.length; j++) {
        if (col.matches[j] && col.matches[j].id != null) labels[String(col.matches[j].id)] = col.label;
      }
    }
    // REGRESSÃO CONFRA R4/R5: torneios multifase guardam Ouro/Prata em `matches`
    // com `phaseIndex` e `bracket`. A chave exibe uma coluna POR LINHA; o modelo
    // unificado pode classificar essas partidas como Liga (formato da fase inicial)
    // ou misturar as linhas. Dashboard, resultados e chave devem nomear a MESMA
    // coluna: 8 jogos = Oitavas, 4 = Quartas, 2 = Semifinais, 1 = Final, sempre
    // exigindo a cadeia completa até a final. Nunca inferir pelo ordinal R4/R5.
    if (Array.isArray(t.phases) && Array.isArray(t.matches)) {
      var tiers = {};
      t.matches.forEach(function (m) {
        if (!m || m.id == null || m.isThirdPlace) return;
        var phaseIndex = Number(m.phaseIndex || 0);
        var phase = t.phases[phaseIndex];
        if (!phase || phase.kind !== 'elimination') return;
        var bracket = m.bracket || 'main';
        if (bracket === 'grandfinal' || bracket === 'thirdplace' ||
            bracket === 'upper' || bracket === 'lower' || bracket === 'grand') return;
        var key = phaseIndex + '|' + bracket;
        if (!tiers[key]) tiers[key] = { phaseIndex: phaseIndex, byRound: {} };
        var round = (m.round == null) ? 1 : Number(m.round);
        if (!Number.isFinite(round)) return;
        if (!tiers[key].byRound[round]) tiers[key].byRound[round] = [];
        tiers[key].byRound[round].push(m);
      });
      Object.keys(tiers).forEach(function (key) {
        var tier = tiers[key];
        var rounds = Object.keys(tier.byRound).map(Number).filter(function (r) { return r > 0; })
          .sort(function (a, b) { return a - b; });
        rounds.forEach(function (round, idx) {
          var label = _labelElimRound(round, rounds, tier.byRound, true);
          if (label === _tr('bracket.round', 'Rodada ' + round, { n: round })) {
            var globalRound = (typeof window._numeroGlobalDaRodada === 'function')
              ? window._numeroGlobalDaRodada(t, tier.phaseIndex, idx) : round;
            label = _tr('bracket.round', 'Rodada ' + globalRound, { n: globalRound });
          }
          tier.byRound[round].forEach(function (m) { labels[String(m.id)] = label; });
        });
      });
    }
    return labels;
  };

  window._canonicalElimLabelForMatch = function _canonicalElimLabelForMatch(t, match) {
    if (!match || match.id == null) return '';
    return window._canonicalElimLabelsByMatchId(t)[String(match.id)] || '';
  };

  // ── Sanity checks (runs once in dev when ?debug=bracket-model is set) ────
  function _runSanityChecks() {
    try {
      var fixtures = [
        {
          name: 'empty tournament',
          t: {},
          expectColumns: 0
        },
        {
          name: 'single elim, 4 players, R1 done, R2 pending',
          t: {
            format: 'Eliminatórias',
            matches: [
              { id: 'm1', round: 1, p1: 'A', p2: 'B', winner: 'A' },
              { id: 'm2', round: 1, p1: 'C', p2: 'D', winner: 'C' },
              { id: 'm3', round: 2, p1: 'A', p2: 'C', winner: null }
            ]
          },
          expectColumns: 2,
          expectPhases: ['elim', 'elim'],
          expectStatuses: ['done', 'pending']
        },
        {
          name: 'swiss, 2 rounds',
          t: {
            format: 'Suíço',
            rounds: [
              { round: 1, status: 'complete', matches: [{ id: 'sm1', p1: 'A', p2: 'B', winner: 'A' }] },
              { round: 2, status: 'active', matches: [{ id: 'sm2', p1: 'A', p2: 'C', winner: null }] }
            ]
          },
          expectColumns: 2,
          expectPhases: ['swiss', 'swiss']
        },
        {
          name: 'groups phase',
          t: {
            format: 'Fase de Grupos + Eliminatórias',
            currentStage: 'groups',
            groups: [
              { name: 'Grupo A', players: ['A', 'B'], rounds: [{ round: 1, matches: [{ id: 'g1', p1: 'A', p2: 'B', winner: 'A' }] }] }
            ]
          },
          expectColumns: 1,
          expectPhases: ['groups'],
          expectSubgroups: 1
        },
        {
          name: 'swiss-as-p2 + elim',
          t: {
            format: 'Eliminatórias',
            currentStage: 'elimination',
            swissRoundsData: [
              { round: 1, matches: [{ p1: 'A', p2: 'B', winner: 'A' }] },
              { round: 2, matches: [{ p1: 'A', p2: 'C', winner: 'A' }] }
            ],
            matches: [
              { id: 'em1', round: 1, p1: 'A', p2: 'D', winner: null }
            ]
          },
          expectColumns: 3, // 2 swiss-past + 1 elim
          expectPhases: ['swiss-past', 'swiss-past', 'elim']
        }
      ];

      fixtures.forEach(function (fx) {
        var out = window._getUnifiedRounds(fx.t);
        var ok = true;
        var msgs = [];
        if (fx.expectColumns !== undefined && out.columns.length !== fx.expectColumns) {
          ok = false; msgs.push('columns=' + out.columns.length + ' expected=' + fx.expectColumns);
        }
        if (fx.expectPhases) {
          fx.expectPhases.forEach(function (p, i) {
            if (!out.columns[i] || out.columns[i].phase !== p) {
              ok = false; msgs.push('col[' + i + '].phase=' + (out.columns[i] && out.columns[i].phase) + ' expected=' + p);
            }
          });
        }
        if (fx.expectStatuses) {
          fx.expectStatuses.forEach(function (s, i) {
            if (!out.columns[i] || out.columns[i].status !== s) {
              ok = false; msgs.push('col[' + i + '].status=' + (out.columns[i] && out.columns[i].status) + ' expected=' + s);
            }
          });
        }
        if (fx.expectSubgroups !== undefined) {
          var sg = out.columns[0] && out.columns[0].subgroups ? out.columns[0].subgroups.length : 0;
          if (sg !== fx.expectSubgroups) {
            ok = false; msgs.push('subgroups=' + sg + ' expected=' + fx.expectSubgroups);
          }
        }
        if (ok) {
          window._log('%c[bracket-model ✓] ' + fx.name, 'color:var(--sp-c-4ade80,#4ade80);');
        } else {
          window._warn('[bracket-model ✗] ' + fx.name, msgs.join(' | '), out);
        }
      });
    } catch (e) {
      window._error('[bracket-model] sanity check error:', e);
    }
  }

  // ============================================================================
  // SET SCORE FORMATTING + TIE-BREAK: UMA forma de gravar, UM leitor
  //
  // GRAVAR → SEMPRE `set.tiebreak = { pointsP1, pointsP2 }` (window._tbPoints).
  //   Escolhido por ser AUTODESCRITIVO ao lado de gamesP1/gamesP2, que moram no
  //   mesmo objeto: "points" diz que são os PONTOS do tie-break, e não games.
  //   `{p1,p2}` ali é ambíguo. Também já era a forma do doc do TORNEIO, que é o
  //   registro autoritativo da partida.
  // LER → SEMPRE window._setTiebreak(set), que devolve {p1,p2} NORMALIZADO
  //   (forma interna, em memória — nunca gravada).
  //
  // ⚠️ O leitor aceita as DUAS formas e isso NÃO é indecisão: é compatibilidade
  // com o que JÁ ESTÁ GRAVADO. Medido em produção (ago/2026): matchHistory tinha
  // 100% `{p1,p2}`, casualMatches quase tudo `{p1,p2}`, e o doc do torneio
  // `{pointsP1,pointsP2}`. Reescrever o passado exigiria migração; tolerar na
  // LEITURA custa duas linhas. O que foi unificado é a ESCRITA — nenhum caminho
  // novo grava a forma curta.
  // opts.html=true → <sup style="…">(n)</sup>; else Unicode superscript digits.
  // ============================================================================
  var _SUP = { '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹','-':'⁻' };
  function _supDigits(n) {
    return String(n == null ? '' : n).split('').map(function(c){ return _SUP[c] || c; }).join('');
  }
  function _getSetTB(set) {
    if (!set || !set.tiebreak) return null;
    var tb = set.tiebreak;
    var p1 = tb.pointsP1 != null ? tb.pointsP1 : tb.p1;
    var p2 = tb.pointsP2 != null ? tb.pointsP2 : tb.p2;
    if (p1 == null && p2 == null) return null;
    return { p1: p1 == null ? 0 : p1, p2: p2 == null ? 0 : p2 };
  }
  // LEITOR ÚNICO (exposto): todo lugar que precisa dos pontos do TB passa por aqui,
  // em vez de ler `set.tiebreak.p1` cru — era assim que uma forma "não existia" pro
  // outro lado do app.
  window._setTiebreak = _getSetTB;
  // ESCRITOR ÚNICO: a forma canônica de gravar, num lugar só.
  window._tbPoints = function (p1, p2) {
    if (p1 == null || p2 == null || isNaN(p1) || isNaN(p2)) return null;
    return { pointsP1: Number(p1), pointsP2: Number(p2) };
  };
  /* ⛔ A COR DO PLACAR É DO SET, NÃO DA PARTIDA — e é a MESMA régua do e-mail.
   * Relato do dono (11/set/2026, jogo 168): ele perdeu a partida e a linha dele saiu inteira
   * vermelha, incluindo o set 2, que ele GANHOU por 6-3. No e-mail isso foi corrigido em
   * `_digestScoreboard` (2.2.70); aqui ficava a outra metade do mesmo defeito.
   * Devolve o HEX; quem desenha passa por `window._spCor` — é ele que adapta ao tema, e sem
   * isso o verde claro fica ilegível no tema claro (o defeito que acabou de sair do e-mail).
   * Set não empata; se vier igual, ou se a partida não tem vencedor, fica neutro. */
  window._corDoSetLado = function (set, playerNum, temVencedor) {
    var a = Number(set && set.gamesP1), b = Number(set && set.gamesP2);
    if (!isFinite(a) || !isFinite(b) || a === b || !temVencedor) return '#94a3b8';
    return ((playerNum === 1) ? (a > b) : (b > a)) ? '#4ade80' : '#f87171';
  };
  window._formatSetForPlayer = function(set, playerNum, opts) {
    opts = opts || {};
    if (!set) return '';
    var g = playerNum === 1 ? set.gamesP1 : set.gamesP2;
    var out = (g == null ? '' : String(g));
    var tb = _getSetTB(set);
    if (tb) {
      var myPts = playerNum === 1 ? tb.p1 : tb.p2;
      if (opts.html) {
        out += '<sup class="sp-tb-points" style="font-size:0.58em;font-weight:700;">(' + myPts + ')</sup>';
      } else {
        out += '⁽' + _supDigits(myPts) + '⁾';
      }
    }
    return out;
  };
  window._formatSetCombined = function(set, opts) {
    opts = opts || {};
    if (!set) return '';
    var p1 = window._formatSetForPlayer(set, 1, opts);
    var p2 = window._formatSetForPlayer(set, 2, opts);
    return p1 + '-' + p2;
  };
  // ─── ⭐ PLANO DE SETS DA PARTIDA — a FONTE ÚNICA do "melhor de N" ────────────────
  //
  // ORDEM DO DONO (23/ago/2026): _"esses cards de jogos estão perfeitos para disputas de
  // 1 set, mas aqui temos melhor de 3. nesse caso precisava de mais uma linha indicando
  // melhor de 3 - set 1 entre os botões e os nomes/placares. confirmou o placar do 1º set,
  // esses números ficam na esquerda do box para o placar do set 2 que fica zerado até
  // receber o placar do set 2. empatou em 1-1 os sets, o placar do set 1 na esquerda do
  // placar do set 2 que por sua vez fica na esquerda do box para o Super Tie Break. Em cima
  // dos box de placar deve aparecer set 1, set 2, super tie-break (10), conforme o caso."_
  // E logo depois: _"já escreva também o código canônico para a melhor de 5"_.
  //
  // POR QUE UMA FUNÇÃO SÓ, e não um `if setsToWin===2` no render: **quatro** lugares
  // precisam da MESMA resposta e nenhum deles pode divergir —
  //   1. o card desenha as COLUNAS (quais existem, qual está em disputa, que largura);
  //   2. o card desenha os RÓTULOS em cima delas (têm de casar coluna a coluna);
  //   3. o Confirmar decide se fecha UM SET ou fecha O JOGO;
  //   4. a validação sabe se o box em disputa é um set (6-4, tie-break em 6-6) ou um
  //      SUPER TIE-BREAK (vai a 10 pontos, sem games e sem tie-break dentro).
  // Duas leituras da mesma regra divergem na primeira mudança — e aqui divergir significa
  // rótulo em cima de uma coluna que é outra coisa. [[feedback_resolution_one_logic]]
  //
  // ⛔ 1 SET NÃO PASSA POR AQUI (`multi:false`). O card de 1 set está do jeito que o dono
  // quer; a coluna nova é só pra melhor de 3/5. Beach Tennis (`fixedSet`) idem.
  //
  // A CONTA (vale pra 3 e pra 5, sem caso especial):
  //   bestOf   = setsToWin*2 - 1     → 2 ⇒ melhor de 3 · 3 ⇒ melhor de 5
  //   super TB = o ÚLTIMO SET POSSÍVEL (índice bestOf-1), quando `scoring.superTiebreak`
  //
  // ⛔ "ÚLTIMO POSSÍVEL" NÃO É "DECISIVO", E A DIFERENÇA IMPORTA (correção do dono,
  // 23/ago/2026): _"em melhor de 3 se ganhar 2 não tem super tie-break; em melhor de 5 se
  // ganhar 3 não tem STB; assim, nem sempre o STB é o set decisivo e às vezes nem tem STB."_
  // O set que DECIDE a partida é o que leva alguém a `setsToWin` — pode ser o Set 2 (2×0
  // na de 3) ou o Set 4 (3×1 na de 5), e esses são sets COMUNS. O super tie-break só
  // acontece quando a partida CHEGA ao último set, ou seja quando os sets empatam em
  // `setsToWin-1`. Na maioria dos jogos ele nunca existe.
  //
  // É por isso que as colunas são só "o que JÁ FOI JOGADO + a que está EM DISPUTA": assim
  // a régua nunca desenha, nem promete, um Super Tie-Break que talvez não aconteça. Quem
  // vence 2×0 fecha com duas colunas (Set 1 · Set 2) e a de super tie-break não nasce.
  //
  // LARGURA POR TIPO, nunca por estado: a mesma coluna mede igual confirmada, em disputa
  // ou em edição — é isso que mantém o rótulo em cima do box em TODOS os modos. Largura por
  // estado quebraria o alinhamento no instante em que o set fosse confirmado.
  //
  // `sc` é o scoring EFETIVO do jogo (window._effectiveScoring — a fase manda,
  // [[project_formato_da_partida_por_fase]]). opts.sets sobrepõe `m.sets` (o card usa isso
  // pra desenhar a proposta PENDENTE, que carrega o array dela). opts.done força "acabou".
  // Largura da coluna, em px, POR TIPO. Apertado de propósito: na melhor de 5 são CINCO
  // colunas dividindo a linha com o nome da dupla, e cada px aqui sai do nome.
  // Medido a 430px: set=34 + stb=56 deixa ~150px pro nome no pior caso (2-2 na de 5), que
  // é onde o `.sp-name-fit` ainda encolhe a fonte sem cortar. Mexer aqui é mexer no nome.
  // ⭐ 2.0.35 · ESTREITADA A PEDIDO DO DONO, e o teto é MEDIDO. Olhando o melhor de 5 na
  // coluna da chave no desktop (280px), a grade de 5 sets comia 186px dos 232px úteis da
  // linha: sobravam 8px pro nome e ele descia pro piso de 0,34rem — virava textura.
  // Ordem: _"diminui a largura dos box dos números"_.
  // ⛔ QUEM AMARRA A LARGURA É O TIE-BREAK, não o dígito. O pior conteúdo de uma coluna não é
  // "11": é `7⁽⁵⁾` — o set decidido no tie-break, com o subplacar em sobrescrito, que mede
  // 31px a 1rem. Varrido largura × tamanho do número: com o número a 1rem a coluna não passa
  // de 30px (nome fica com 28px); a 0,78rem ela desce a 24px e o nome sobe pra 58px. Abaixo
  // de 24 corta o tie-break em qualquer tamanho. Ficou o par que devolve mais nome sem cortar.
  // ⭐ 2.0.35 · E A ESCALA É POR QUANTAS COLUNAS EXISTEM. Ordem do dono: _"conforme os sets
  // vão avançando e ocupando mais espaço, os números poderiam ser maiores antes, ocupando
  // mais altura, e ir diminuindo conforme necessário — assim no set único ficam maiores, no
  // melhor de 3 entre um e outro, e no melhor de 5 ficam como no exemplo"_.
  // Ou seja: o placar usa o espaço que TEM. Com 2 colunas sobra largura, então o número
  // cresce; com 5 ele encolhe até caber. Cada degrau traz junto a largura da coluna, porque
  // as duas coisas andam amarradas pelo mesmo limite (o `7⁽⁵⁾` do tie-break).
  // ⚠️ ISTO É LARGURA POR ESTADO — e o cânone dizia "largura por TIPO, nunca por estado".
  // A razão daquele ⛔ era o RÓTULO sair de cima do box quando UMA coluna mudasse de tamanho
  // ao ser confirmada. Aqui não é uma coluna que muda: é a GRADE INTEIRA que troca de degrau,
  // rótulos e boxes juntos, lendo o mesmo `--w` do mesmo plano. O alinhamento é por
  // construção e o teste da tela o cobra em todos os degraus.
  // ⛔ Os pares (largura, fonte) são MEDIDOS contra o pior conteúdo de uma coluna, que não é
  // "11" e sim `7⁽⁵⁾` — set decidido no tie-break, com o subplacar em sobrescrito, nos DOIS
  // lados. Mexer em um sem re-medir o outro corta o tie-break.
  // MEDIDO (desenho real do número, não estimativa): o pior conteúdo de uma coluna é `6⁽⁷⁾`
  // — dois caracteres mais o sobrescrito do tie-break. Ele mede 33px a 1,15rem, 29px a 1rem e
  // 23px a 0,78rem. Cada largura abaixo é o pior + 2px de FOLGA: sem essa folga o número
  // encosta na borda da coluna e a primeira mudança de fonte do sistema o corta.
  // ── ⭐ A GEOMETRIA DO NOME NO CARD DE JOGO, NUM LUGAR SÓ (2.0.35) ────────────────────
  // Ordem do dono: _"implemente em todos os cards de forma canônica — não só no Novidades,
  // ou nos Últimos Resultados, ou nas chaves. Em TODOS os cards de torneio."_
  // Existem dois desenhos legítimos de card de jogo, e eles vão continuar existindo porque
  // mostram coisas diferentes (o da chave tem coroa, substituição e BYE; o da dashboard tem
  // "(você)" e "Ir para o torneio"). O que NÃO pode existir em dois lugares são os NÚMEROS:
  // era assim que a dashboard ficava com foto de 28px e nome de 0,8rem cravados — e com
  // `text-overflow:ellipsis`, ou seja CORTANDO o nome, que é justamente o que o cânone da
  // caixa invisível proíbe. Agora os dois leem daqui.
  // [[project_name_fit_box_canonical]] · [[feedback_unify_dual_entry_points]]
  window._cardNomeGeo = function (nMembros) {
    var dupla = (parseInt(nMembros, 10) || 1) > 1;
    // A caixa nasce com duas linhas para o motor decidir se a quebra é necessária.
    // Depois do ajuste, nome curto usa só uma linha; nome longo preserva duas. Assim a
    // dupla não ganha uma linha vazia entre integrantes em Novidades/chave.
    var teto = dupla ? 0.86 : 0.94;
    var umaLinha = +(teto * 1.2).toFixed(2);
    var duasLinhas = +(teto * 2.2).toFixed(2);
    return {
      avatar: dupla ? '22px' : '26px',
      // `boxH` mantém compatibilidade com renderizadores antigos; os canônicos usam
      // as duas alturas explícitas e o motor escolhe a final depois de medir o texto.
      boxH: duasLinhas,
      oneLineBoxH: umaLinha,
      twoLineBoxH: duasLinhas,
      maxRem: teto,
      // O teto próprio da forma em duas linhas impede que "Lucia Helena Silva Cerri"
      // pareça do mesmo tamanho que "Leila Arida" quando ela realmente precisar quebrar.
      twoLineMaxRem: +(teto * 0.82).toFixed(2),
      /* ⭐ O PISO DESCE ANTES DE QUEBRAR. Relato do dono (12/set/2026, jogos 112 e 159):
       * _"Fernando Bernacchi poderia ter fonte menor ou quebrar em 2 linhas"_ e _"nomes duplos
       * cortados"_.
       * MEDIDO no navegador com o motor real, caixa de 73px: "Lucia Helena Silva Cerri 💬"
       * parava em 0,51rem — o piso de então —, não cabia em UMA linha e caía na quebra em
       * DUAS; duas linhas pedem 15px numa caixa de 13,6, e o que sobra é corte. A 0,44rem o
       * mesmo nome cabe inteiro numa linha só.
       * ⛔ O piso existe pra o nome não virar textura, e continua existindo — só desceu o
       * bastante pra caber o nome duplo mais longo do Confra com o balãozinho junto. */
      minRem: dupla ? 0.44 : 0.50,
      // Piso móvel decidido pelo proprietário em 22/dez/2026. A caixa cresce e
      // quebra; o motor converte 12px para rem em função do root vigente.
      mobileMaxRem: 1,
      mobileMinPx: 12,
      mobileTwoLineMaxRem: 1
    };
  };

  /* ⭐ 2.1.101 — O NÚMERO SOBE ATÉ ONDE A COLUNA DEIXA.
   * Relato do dono (02/set/2026): _"havíamos aumentado os números do placar na rodada
   * passada. isso deve ser canônico e vejo que voltou a ficar pequeno (número e campo).
   * tínhamos fechado 1 set / melhor de 3 / melhor de 5 tudo de forma canônica."_
   *
   * O QUE ELE VIU, e por que não era impressão: o caminho de UM SET usa `--sp-num-fs`
   * (1,45rem — o tamanho que ele mandou aumentar na 2.0.47). O caminho de SETS usa esta
   * escada, que estava em 1,15/1,00/0,78. A Fase 1 da Confra era 1 set e a Fase 2 é melhor
   * de 3: mudar de fase fez o número encolher quase pela metade. O cânone tinha ficado só
   * na metade do app.
   *
   * ⛔ O TETO CONTINUA MEDIDO, e o que ele mede é a COLUNA: a largura (35/31/25px) NÃO
   * muda, porque é ela que divide espaço com o nome — subir a fonte não rouba nada do nome.
   * O limite é caber DOIS DÍGITOS (o tie-break passa de 9): a régua de referência é a do
   * `.sp-mc-inp`, "dois dígitos a 1,45rem ≈ 36px". Daí 1,30 / 1,20 / 0,95 — cada degrau
   * o maior que cabe em 35 / 31 / 25px sem estourar a coluna.
   * ⛔ NÃO subir mais sem alargar a coluna primeiro; e alargar a coluna É roubar do nome. */
  /* ⭐ `tb`: O QUANTO A COLUNA CRESCE QUANDO O SET TEM TIE-BREAK.
   * Relato do dono (12/set/2026, jogo 122): _"entre o set 2 e 3, quando tem tie-break, está
   * colando. entre o set 1 e 2, quando o set 1 deu tie, não cola e tem um espaço bacana.
   * esse espaço precisa existir sempre"_.
   * MEDIDO no navegador, com o placar real dele (6 · 5⁽⁵⁾ · 14, três colunas, fonte 1,20rem):
   *   · coluna de 1 dígito → texto 13,6px em 31px = 8,7px de folga de cada lado;
   *   · coluna com tie-break → texto 32,2px em 31px = ESTOURA 1,2px à direita e come o vão de
   *     3px que separa da coluna seguinte;
   *   · coluna de 2 dígitos → texto 23,8px em 33px = 4,6px de cada lado.
   * O subponto custa ~18,6px (o `<sup>` a 0,58em mais as margens). Devolver os 18,6 inteiros
   * engordaria a grade em quase 20px — e largura de coluna é largura roubada do NOME. Estes
   * valores devolvem o estouro mais a mesma folga da coluna de 2 dígitos: o espaço existe,
   * o nome não paga a conta inteira. Escalam com a fonte de cada degrau. */
  /* ⭐ `digito` e `piso`: A COLUNA MEDE O NÚMERO QUE ELA MOSTRA. Ordem do dono (12/set/2026):
   * _"pode ter menos espaço entre os placares de cada set (espaço mínimo entre eles para não
   * colar)"_.
   * As larguras fixas (35/31/25) foram dimensionadas pelo PIOR caso — dois dígitos mais o
   * tie-break — e cobravam esse preço de TODA coluna: um `6` sozinho ficava com 8,7px de folga
   * de cada lado (medido), e o placar inteiro ocupava largura que o NOME queria.
   * Agora a largura sai do dado: `digito` é quanto ocupa um algarismo naquele degrau de fonte
   * (MEDIDO no navegador, root 17px: um "6" sozinho a 1,20rem ocupa 13,6px — o algarismo no
   * meio de "14" sai mais estreito, 11,9; a régua usa o caso largo, senão a coluna aperta) e `piso` é o mínimo que a coluna nunca perde —
   * que NÃO é o número, é o RÓTULO — e o rótulo de um set é só o ALGARISMO ("1", "2"), que é
   * estreito; quem precisa de largura é o "STB", ~17px, que quebra em duas linhas se não couber
   * e engorda o cabeçalho (o defeito "cards de alturas diferentes" da 2.0.35).
   * ⭐ 2.2.78 — os pisos de SET caíram (22/20/18 → 18/16/14) pelo mesmo pedido do dono: _"dá pra
   * ter menos espaço entre os placares dos sets em melhor de 3; isso dará mais espaço para os
   * nomes nas duplas"_. O piso do STB não se mexe: lá o limite continua sendo o rótulo.
   * ⛔ As duas linhas continuam casadas: a conta é por COLUNA e lê o mesmo set dos dois lados. */
  /* ⭐ 13/set/2026 — O NÚMERO DO SET ALCANÇA O NÚMERO SIMPLES (1,45rem), E A COLUNA ABRE.
   * Relato do dono, comparando as DUAS seções da tela inicial na mesma foto: _"no novidades
   * os números dos placares estão menores do que os números dos meus últimos resultados. e
   * olha que ali tem apenas 2 sets enquanto aqui tem 3 com tiebreak"_ — e a ordem:
   * _"use o tamanho do de baixo na seção de cima e dê um pouco mais de folga no espaçamento
   * entre os placares dos sets quando isso for possível"_.
   *
   * ⛔ ELE ESTAVA VENDO DOIS RENDERIZADORES, não uma variação de tamanho. MEDIDO no Chromium
   * a 375px, antes de mexer: a GRADE (próximo/novidades) desenhava a 19,2px e "Seus últimos
   * resultados" a 23,2px — porque aquele caminho herda `--sp-num-fs` (1,45rem) e este lia a
   * escada aqui (1,30/1,20). Ou seja, o card com MENOS sets saía com a fonte MENOR.
   *
   * ⭐ E 1,45rem não é número escolhido: é o `--sp-num-fs`, o tamanho do número simples, que
   * é o cânone que o próprio dono fixou em 2.0.47 (_"em todos os cards de jogos, em qualquer
   * fase"_) e que a 2.1.101 já tinha unificado no caminho de 1 set.
   *
   * ⛔ OS PISOS SUBIRAM JUNTO, E ISSO É A "FOLGA". A coluna é `text-align:right`, então
   * largura sobrando vira ar ANTES do número — a folga que o olho vê é entre os DÍGITOS, não
   * entre as caixas. MEDIDO, dígito a dígito, no navegador:
   *     hoje      2 sets 11,4px · 3 sets 13,8px
   *     só a fonte 12,4px · 15,4px     (quase nada a mais)
   *     ESTE       14,4px · 17,4px     ⟵ "um pouco mais"
   *     mais aberto 17,4px · 20,4px    (é o que ele REJEITOU no outro caminho, em 12/set)
   *
   * ⚠️ 4-5 COLUNAS SOBEM MENOS (1,20), de propósito: lá o que divide espaço com o nome são
   * cinco colunas, não duas. MEDIDO a 375px: 2 sets 50px · 3 sets 115px · 5 sets 142px de
   * placar — e quem diz se cabe é o teste de nome, não esta conta. */
  window._SET_COL_ESCALA = [
    { ate: 2, digito: 15.4, piso: 26, pisoStb: 30, tb: 23, fs: 1.55 },   // 1 ou 2 colunas
    /* REGRESSÃO (29/set/2026): aumentar o piso do STB para 48/42 resolveu o
     * campo de dois dígitos, mas sequestrou a largura dos nomes nos cards
     * estreitos. Dois dígitos a 1.45rem cabem em 34px; a reserva maior deve
     * ser usada pelo campo editável lateral, não pelo placar já confirmado. */
    { ate: 3, digito: 15.4, piso: 24, pisoStb: 34, tb: 22, fs: 1.55 },   // 3 colunas (melhor de 3)
    { ate: 5, digito: 12.2, piso: 14, pisoStb: 30, tb: 18, fs: 1.23 }    // 4 ou 5 colunas
  ];
  window._setColEscala = function (nCols) {
    var e = window._SET_COL_ESCALA;
    for (var i = 0; i < e.length; i++) if (nCols <= e[i].ate) return e[i];
    return e[e.length - 1];
  };
  // O AVISO DA MARGEM, escrito UMA vez. Margem 1 (morte súbita) não avisa nada — anunciar
  // "dif 1 pt" seria ruído sobre a regra que a pessoa já espera.
  // A MARGEM EFETIVA, resolvida num lugar só. Nasceu porque eu tinha deixado DOIS defaults
  // pra ela — a régua caía em 2 quando o campo não vinha gravado (que é o caso de todo
  // torneio de hoje) e o card caía em "sem margem". Resultado MEDIDO: a linha de cima
  // anunciava "(dif 2 pts)" no super tie-break e o aviso do tie-break de SET não aparecia
  // nunca. Dois defaults pra mesma regra é a mesma doença de duas regras.
  // [[feedback_resolution_one_logic]]
  window._tbMargem = function (sc) {
    var n = parseInt(sc && sc.tiebreakMargin, 10);
    return (n >= 1) ? n : 2;
  };
  window._difPtsAviso = function (margem) {
    var n = parseInt(margem, 10); if (!(n >= 2)) return '';
    var _tr = null;
    try { var v = (typeof window._t === 'function') ? window._t('bracket.difPts') : null; if (v && v !== 'bracket.difPts') _tr = v; } catch (e) {}
    return _tr ? _tr.replace('{n}', n) : ('dif ' + n + ' pts');
  };
  window._matchSetPlan = function (sc, m, opts) {
    opts = opts || {};
    var _tr = function (k, fb) {
      try { var v = (typeof window._t === 'function') ? window._t(k) : null; return (v && v !== k) ? v : fb; }
      catch (e) { return fb; }
    };
    var setsToWin = parseInt(sc && sc.setsToWin, 10); if (!(setsToWin >= 1)) setsToWin = 1;
    var usesSets = (typeof window._scoringUsesSets === 'function')
      ? !!window._scoringUsesSets(sc) : !!(sc && (sc.type === 'sets' || sc.type === 'gsm'));
    var multi = !!(usesSets && setsToWin > 1 && (!(sc && sc.fixedSet) || sc.customRulesVersion===1));
    var bestOf = setsToWin * 2 - 1;
    var stbOn = (multi || sc && sc.customRulesVersion===1) && !!(sc && sc.superTiebreak);
    var stbPts = parseInt(sc && sc.superTiebreakPoints, 10); if (!(stbPts >= 1)) stbPts = 10;
    // ⭐ A MARGEM DE 2 PONTOS SE ANUNCIA ANTES. Ordem do dono (23/ago/2026): _"quando for
    // tie-break ou STB que tenha diferença de 2 pontos para vencer, vamos indicar isso antes
    // (dif 2 pts)."_ Quem entra pra jogar um tie-break precisa saber que 10-9 não acaba —
    // saber depois, na hora de lançar o placar, é tarde. A margem sai daqui (régua única) e
    // vai pros TRÊS leitores: a linha que anuncia, o campo do tie-break e a validação.
    var margem = window._tbMargem(sc);

    var played = Array.isArray(opts.sets) ? opts.sets.slice()
      : (m && Array.isArray(m.sets) ? m.sets.slice() : []);
    // Sets ganhos saem SEMPRE do array — nunca de m.setsWonP1/P2. Aqueles são espelho
    // gravado; num jogo em curso o espelho pode estar meia-gravação atrás do array.
    var wonP1 = 0, wonP2 = 0;
    played.forEach(function (s) {
      if (!s) return;
      var a = Number(s.gamesP1) || 0, b = Number(s.gamesP2) || 0;
      if (a > b) wonP1++; else if (b > a) wonP2++;
    });

    var kindAt = function (i) { return (stbOn && i === bestOf - 1) ? 'stb' : 'set'; };
    // ⛔ O RÓTULO DO BOX É "STB", NÃO O NOME POR EXTENSO. Ordem do dono (23/ago/2026):
    // _"super tie-break já está escrito antes, pode colocar STB em cima do box do placar"_ —
    // a linha de cima anuncia "Super Tie-Break" inteiro, então repetir aqui só serve pra
    // quebrar o rótulo em 3 linhas e roubar largura do nome da dupla. MEDIDO: "SUPER
    // TIE-BREAK (10)" ocupava 56px de coluna e 3 linhas de altura; "STB (10)" cabe em 38.
    // ⭐ 2.0.35 · A PALAVRA "SET" NÃO SE REPETE COLUNA A COLUNA. Ordem do dono, olhando o
    // melhor de 5: _"coloca sets 1, 2, 3, 4, 5 apenas, sem repetir a palavra set toda vez"_.
    // Numa de 5 sets, "SET" aparecia CINCO vezes numa linha de 136px — e era ela que fazia a
    // linha dos rótulos quebrar em duas. Agora a coluna leva só o NÚMERO; quem diz que são
    // sets é a linha de cima ("Melhor de 5 · Set 3"), que já está ali do lado.
    // ⛔ O super tie-break MANTÉM a palavra: ele não é "o set 5", é outra coisa — e os pontos
    // ("(10)") só existem aqui, a linha de cima não os carrega. [[project_placar_por_sets_no_card]]
    // ⛔ O RÓTULO DA COLUNA CABE EM UMA LINHA, SEMPRE. Medido: "STB (10)" quer 34px e a
    // coluna do degrau apertado tem 27 — ele quebrava em duas linhas e engordava o cabeçalho
    // em 8px. Resultado: card COM super tie-break ficava mais alto que card sem, e o dono
    // viu: _"no melhor de 3 e de 5 os cards têm alturas diferentes sem qualquer motivo"_.
    // Os PONTOS saíram daqui e foram pro título, que desde a 2.0.35 tem a linha inteira só
    // pra ele — lá cabem sobrando. A coluna fica com "STB" (17px), que cabe em qualquer
    // degrau, e todos os cabeçalhos passam a medir a mesma coisa.
    var labelAt = function (i) {
      return kindAt(i) === 'stb' ? _tr('bracket.stbCurto', 'STB') : String(i + 1);
    };

    var done = !!(opts.done || (m && m.winner) ||
      wonP1 >= setsToWin || wonP2 >= setsToWin || played.length >= bestOf);

    // ⭐ O DEGRAU SAI DO FORMATO, NÃO DO ANDAMENTO. Correção do dono: _"no melhor de 3 pode
    // haver STB e precisa de espaço para isso"_. Eu tinha escolhido o degrau pelas colunas
    // JÁ desenhadas — então uma partida de melhor de 3 começava com números grandes e os
    // via encolher quando o super tie-break entrasse, e o placar mudava de tamanho no meio
    // do jogo. O tamanho agora é do FORMATO: `bestOf` é o máximo de colunas que aquele jogo
    // pode ter (o STB incluído), então o espaço dele já está reservado desde o primeiro set.
    // 1 set não passa por aqui (não tem grade); melhor de 3 fica no meio; melhor de 5 no
    // degrau mais apertado — exatamente a escada que o dono descreveu.
    // Enquanto nenhum set foi lançado, a grade mostra só o Set 1 com a escala de jogo
    // de um set. Ao gravar o primeiro set, passa a reservar a escala do melhor de N.
    // Assim o cartão vazio não encolhe antes de haver placar a comparar.
    var esc = window._setColEscala(multi ? (played.length ? bestOf : 1) : 1);
    /* ⛔ A COLUNA COM TIE-BREAK É MAIS LARGA — senão o subponto cola no número seguinte.
     * O subponto é do SET, então as duas linhas crescem juntas e a grade segue casada. */
    var larg = function (k, set, escala) {
      escala = escala || esc;
      var piso = (k === 'stb') ? escala.pisoStb : escala.piso;
      var dig = 1;
      if (set) {
        var _n = function (v) { var x = String(v == null ? '' : v); return x.length || 1; };
        dig = Math.max(_n(set.gamesP1), _n(set.gamesP2));
      }
      /* ⛔ A COLUNA DO STB NASCE COM DOIS DÍGITOS, mesmo VAZIA. Relato do dono (13/set/2026):
       * _"o campo do STB tem que ser mais largo por receber 2 dígitos de um lado pelo menos.
       * pode até terminar em 22-20"_. A largura já saía do DADO, e é por isso que o defeito
       * só aparecia na hora de digitar: com a caixa vazia `dig` é 1, e o piso (dimensionado
       * para o RÓTULO "STB") não cobre dois algarismos. Só que um super tie-break termina em
       * `stbPts` ou mais POR DEFINIÇÃO — o mínimo não é um dígito, é o tamanho do alvo. E se
       * a disputa esticar (22-20), o `dig` acima já cresce sozinho. */
      if (k === 'stb') dig = Math.max(dig, String(stbPts).length);
      var tb = (set && typeof window._setTiebreak === 'function') ? window._setTiebreak(set) : null;
      var extraTb = 0;
      if (tb) {
        // o subponto sai num `<sup>` a 0,58em — `escala.tb` é o custo dele com UM algarismo,
        // medido no navegador. Dois algarismos ("(10)") pedem mais: meio dígito a mais.
        var _t = function (v) { var x = String(v == null ? '' : v); return x.length || 1; };
        var digTb = Math.max(_t(tb.p1), _t(tb.p2));
        extraTb = (escala.tb || 0) + Math.ceil((digTb - 1) * escala.digito * 0.6);
      }
      /* 6px de respiro (3 de cada lado) + o vão de 2px da grade. MEDIDO na régua do dono
       * (root 17px): 3px davam 3,8px entre dois números (perto demais de colar), 4px davam
       * 4,8px e ele pediu _"um pouco mais do que está agora, mas não o que estava antes"_ —
       * 6px levam o vão a ~7px, contra os ~15px do desenho original. */
      return Math.max(piso, Math.ceil(dig * escala.digito) + 10) + extraTb;
    };

    var cols = [], i;
    for (i = 0; i < played.length; i++) {
      cols.push({ i: i, kind: kindAt(i), label: labelAt(i), points: kindAt(i) === 'stb' ? stbPts : null,
        state: 'done', set: played[i], w: larg(kindAt(i), played[i]) });
    }
    var live = null;
    if (multi && !done && played.length < bestOf) {
      var li = played.length;
      live = { i: li, kind: kindAt(li), label: labelAt(li), points: kindAt(li) === 'stb' ? stbPts : null,
        state: 'live', set: null, w: larg(kindAt(li)) };
      cols.push(live);
      // Deixe os próximos sets normais acessíveis no mesmo card. O STB só surge
      // depois de confirmado o empate; a edição mantém apenas o set em curso.
      if (!opts.editing) {
        var initialVisible = setsToWin === 2 ? 2 : 3;
        for (var oi = cols.length; oi < Math.min(initialVisible, bestOf); oi++) {
          if (kindAt(oi) === 'stb') break;
          cols.push({ i: oi, kind: kindAt(oi), label: labelAt(oi), points: null,
            state: 'open', set: null, w: larg(kindAt(oi)) });
        }
      }
    }

    // A prévia pertence só ao editor. Ela não entra em columns antes do empate:
    // o plano e o título continuam descrevendo apenas os sets em disputa.
    var previewStb = stbOn && bestOf === 3 && !done && !opts.editing && played.length < 2
      ? { i: 2, kind: 'stb', label: labelAt(2), points: stbPts,
          state: 'open', previewStb: true, set: null, w: larg('stb') }
      : null;

    // Reserva a largura máxima do melhor de 3 desde o primeiro set. Só a coluna
    // em disputa é editável, mas o placar não desloca os nomes quando surge o STB.
    var esc3 = window._setColEscala(3);
    // Melhor de 5 mantém a grade progressiva existente: reservar cinco colunas
    // no card vazio sacrificaria a largura dos nomes nas chaves estreitas.
    var reservedGridW = multi && bestOf === 3
      ? 2 * larg('set', null, esc3) + larg(stbOn ? 'stb' : 'set', null, esc3) + 20
      : null;

    // ⭐ A LINHA DE CIMA ANUNCIA O SUPER TIE-BREAK ASSIM QUE EMPATA. Ordem do dono
    // (23/ago/2026), corrigindo a minha 1ª versão que dizia "Set 3": _"não pode ser set 3
    // ou set 5. tem que estar super tie break assim que empata para as pessoas saberem que
    // o próximo set é STB"_. O aviso tem que chegar ANTES de a pessoa entrar na quadra.
    // Os PONTOS ficam de fora daqui ("Super Tie-Break", sem o "(10)"): o rótulo em cima do
    // box, na mesma linha, já os mostra — e é o que faz o texto caber. Quando não cabe, a
    // linha QUEBRA em duas (nunca reticências): perder metade do aviso é perder o aviso.
    var head = _tr('bracket.bestOf', 'Melhor de') + ' ' + bestOf;
    // os pontos do super tie-break, no título — só quando a coluna dele existe neste card
    var _temStbCol = false;
    var _avisoDif = window._difPtsAviso(margem);
    var atual = live
      ? (live.kind === 'stb'
          ? (_tr('bracket.superTiebreak', 'Super Tie-Break') + (_avisoDif ? ' (' + _avisoDif + ')' : ''))
          : (_tr('bracket.setN', 'Set') + ' ' + (live.i + 1)))
      : (wonP1 + ' × ' + wonP2);
    for (var _c = 0; _c < cols.length; _c++) if (cols[_c].kind === 'stb') _temStbCol = true;
    var _stbNoTitulo = (!done && _temStbCol && !(live && live.kind === 'stb'))
      ? (' · ' + _tr('bracket.stbCurto', 'STB') + ' ' + stbPts) : '';
    return {
      multi: multi, setsToWin: setsToWin, bestOf: bestOf,
      superTiebreak: stbOn, superTiebreakPoints: stbPts, tiebreakMargin: margem,
      // No melhor de 3, as três grades reservam a escala completa desde o início.
      // O STB mantém a largura mínima para dois dígitos quando chega a 1×1.
      // [[regressao_stb_dois_digitos_e_tb_lateral]]
      reservedGridW: reservedGridW,
      numFs: esc.fs,      // tamanho do número desta grade (degrau da escala)
      difPtsAviso: _avisoDif,
      played: played, setsWonP1: wonP1, setsWonP2: wonP2,
      done: done, columns: cols, live: live, previewStb: previewStb,
      headline: head + ' · ' + atual + _stbNoTitulo
    };
  };

  /* BYE não é jogo: ninguém entra em quadra, e por isso ele NÃO consome número.
   * Veio de bracket.js junto do `_assignGlobalGameNumbers`, que a usa. */
window._isByeMatch = function(m) {
  if (!m) return false;
  if (m.isBye) return true;
  var p2 = m.p2;
  return p2 === 'BYE' || p2 === 'BYE (Avança Direto)';
};

  /* ── A NUMERAÇÃO "JOGO N" — FONTE ÚNICA, E AGORA TAMBÉM NO SERVIDOR ────────────────
   * Veio de bracket.js (03/set/2026). Mora aqui porque este arquivo é VENDORIZADO pro
   * servidor: a CF `tournamentSummary` monta o torneio completo das subcoleções e pode
   * carimbar `_gameNum` no conjunto INTEIRO. A tela inicial então LÊ o número em vez de
   * recalcular sobre o resumo — que é o que produzia 168 na tela inicial e 169 na chave. */
window._assignGlobalGameNumbers = function (t) {
  if (!t) return;
  // A chave pode abrir por blocos visíveis. Nesse momento ela já traz o carimbo
  // persistido de cada jogo, porém não traz todos os `_nJogos` do torneio. Recontar
  // sobre esse bloco troca números certos por uma sequência curta (Confra: Ouro R2
  // virou 124 antes de a Prata R1 entrar). Só calculamos localmente quando a coleção
  // estrutural inteira está presente; antes disso preservamos o número do servidor.
  var _idsConhecidos = {};
  function _contarEstrutura(lista) {
    (lista || []).forEach(function (m) {
      if (m && m.id != null) _idsConhecidos[String(m.id)] = true;
    });
  }
  _contarEstrutura(t.matches);
  (t.rounds || []).forEach(function (rd) {
    _contarEstrutura(rd && rd.matches);
    (rd && rd.monarchGroups || []).forEach(function (g) { _contarEstrutura(g && g.matches); });
  });
  // O carimbo persistido é a autoridade quando esta rota abre sem `_nJogos`.
  // A tela recebe alguns cards já numerados antes da coleção inteira; recontar
  // localmente substitui o número verdadeiro por outro. Não há escrita de
  // `_gameNum` no cliente: se ele já veio do servidor, apenas o exibimos.
  var _temCarimboServidor = false;
  var _temJogoRealSemNumero = false;
  function _acharCarimbo(lista) {
    (lista || []).forEach(function (m) {
      if (m && Number.isInteger(m._gameNum) && m._gameNum > 0) _temCarimboServidor = true;
      // Um carimbo existente protege um LOTE PARCIAL, mas não pode impedir a
      // fase seguinte de receber números. A travessia abaixo é global (rodadas
      // classificatórias antes de matches eliminatórios), portanto um jogo novo
      // sem carimbo só é numerado quando a estrutura completa estiver disponível.
      if (m && !m.isSitOut && !window._isByeMatch(m) &&
          !(Number.isInteger(m._gameNum) && m._gameNum > 0)) _temJogoRealSemNumero = true;
    });
  }
  _acharCarimbo(t.matches);
  (t.rounds || []).forEach(function (rd) {
    _acharCarimbo(rd && rd.matches);
    (rd && rd.monarchGroups || []).forEach(function (g) { _acharCarimbo(g && g.matches); });
  });
  // Depois de a agenda operacional ser aplicada, ela é a fonte de ordem mais
  // específica: a sequência segue horário e prioridade da quadra. Só a aceitamos
  // quando cobre TODOS os jogos reais e forma 1..N sem repetição; um plano parcial
  // nunca pode renumerar uma chave já válida.
  var _scheduled = [], _scheduledById = {};
  function _coletarPlanejado(lista) {
    (lista || []).forEach(function (m) {
      if (!m || m.isSitOut || window._isByeMatch(m) || m.id == null) return;
      var id = String(m.id);
      if (_scheduledById[id]) return;
      _scheduledById[id] = m;
      _scheduled.push(m);
    });
  }
  _coletarPlanejado(t.matches);
  (t.rounds || []).forEach(function (rd) { _coletarPlanejado(rd && rd.matches); });
  var _planNumbers = _scheduled.map(function (m) { return Number(m.scheduledGameNumber); });
  var _reservedGames = Number(t.scheduleWindow && t.scheduleWindow.interleavedPlan &&
    t.scheduleWindow.interleavedPlan.totalGames);
  var _planMaximum = Number.isInteger(_reservedGames) && _reservedGames > 0
    ? _reservedGames : _scheduled.length;
  var _validPlanNumbers = _scheduled.length > 0 && _planNumbers.length === _scheduled.length &&
    _planNumbers.every(function (n) { return Number.isInteger(n) && n > 0 && n <= _planMaximum; }) &&
    (new Set(_planNumbers)).size === _scheduled.length;
  if (_validPlanNumbers) {
    _scheduled.forEach(function (m) { m._gameNum = Number(m.scheduledGameNumber); });
    return;
  }
  if (_temCarimboServidor && !_temJogoRealSemNumero) return;
  // `phaseRounds` e `groups` podem conter cópias já carregadas para desenhar a
  // tela, mas não são as fontes que este numerador percorre abaixo. Contá-las aqui
  // liberaria um recálculo sobre `t.matches` ainda parcial — exatamente o segundo
  // caminho que manteve Ouro R2 em 124. A condição precisa medir as MESMAS fontes
  // usadas na travessia canônica: `rounds` e `matches`.
  var _esperados = Number(t._nJogos);
  if (Number.isFinite(_esperados) && _esperados > 0 && Object.keys(_idsConhecidos).length < _esperados) return;
  /* ⛔ TORNEIO INCOMPLETO NÃO SE NUMERA. Esta função conta 1,2,3… na ordem do render,
   * então o número de um jogo depende de QUANTOS jogos vieram antes dele. Rodar sobre um
   * torneio a que faltam partes (banco dividido: os jogos moram em subcoleções e chegam
   * DEPOIS) devolve um número menor com toda a cara de certo — MEDIDO no Confra: 110 jogos
   * na cópia da tela inicial contra 170+ na chave, e o mesmo jogo saindo `168` numa tela e
   * `169` na outra. Ordem do dono (03/set/2026): _"o número que aparece na chave é o número
   * que tem que aparecer sempre sem divergência"_.
   * `_marcaPartesQueFaltam` (store.js) já marca `_faltamPesados` e já dispara a busca das
   * partes; quando elas chegam a tela repinta e a numeração roda completa. Até lá o jogo
   * fica SEM número — que é a resposta honesta ("ainda não sei"), não um número errado.
   * [[project_derivado_nao_se_guarda_standings]] */
  // A montagem das subcoleções substitui os arrays no mesmo objeto. Um eco anterior
  // pode deixar `_faltamPesados` nele mesmo DEPOIS de os 213 jogos já terem chegado;
  // confiar cegamente nesse carimbo congela os `_gameNum` antigos na tela. Revalida pela
  // contagem canônica antes de recusar a numeração. Se algo de fato ainda faltar, segue
  // sem número — nunca numera um subconjunto.
  if (t._faltamPesados && typeof window._marcaPartesQueFaltam === 'function') {
    try { window._marcaPartesQueFaltam(t); } catch (e) {}
  }
  // A numeração depende apenas da chave: jogos e, no Rei/Rainha, grupos. Inscritos,
  // histórico de adversários e outras partes podem carregar em seguida sem congelar
  // um número já determinável. Antes essa dependência indevida fez a Confra continuar
  // mostrando 156 mesmo com todos os 213 jogos no objeto.
  var _faltasDeChave = (t._faltaOQue || []).filter(function (nome) {
    return nome === 'matches' || nome === 'grupos';
  });
  if (t._faltamPesados && _faltasDeChave.length) return;
  if (typeof window._hydrateMonarchGroups === 'function') window._hydrateMonarchGroups(t); // FONTE ÚNICA
  var isBye = window._isByeMatch || function () { return false; };
  var n = 0;
  // v4.4.69: id→número. Após _hydrateMonarchGroups, group.matches[j] É o MESMO objeto de
  // round.matches (ref compartilhada, fonte única). `stamp` carimba pelo id: a 1ª ocorrência
  // ganha ++n; visitar o mesmo objeto de novo (grupo e depois plano) reaproveita numById —
  // idempotente. Rei/Rainha numera POR GRUPO (ordem dos grupos), depois o plano confirma pelas
  // MESMAS ids. Zero cópia, zero colisão, zero fallback.
  // A travessia abaixo só COLETA a ordem cronológica; o número é atribuído no FIM
  // (_emitir), depois de aplicar a única inversão que existe: a FINAL é o último
  // jogo de cada linha e o 3º/4º lugar fica um número abaixo dela — mesmo a final
  // aparecendo ACIMA do 3º na tela. Coletar antes de numerar é o que permite essa
  // garantia sem um segundo contador.
  var ordem = [];        // 1ª ocorrência de cada jogo, em ordem cronológica
  var copiasPorId = {};  // id -> todos os objetos com esse id (grupo + array plano)
  var seriePorId = {};   // id -> categoria cuja sequência este jogo integra
  var serieAtual = '__sem_categoria__';
  function stamp(m) {
    if (!m) return;
    if (m.isSitOut || isBye(m)) { m._gameNum = null; return; }
    var k = (m.id != null) ? String(m.id) : null;
    if (k == null) { ordem.push(m); return; }
    if (!copiasPorId[k]) { copiasPorId[k] = []; seriePorId[k] = serieAtual; ordem.push(m); }
    copiasPorId[k].push(m);   // cópias do MESMO jogo recebem o MESMO número
  }
  function _ehTerceiro(m) {
    return !!(m && (m.isThirdPlace || m.bracket === 'thirdplace' || m.bracket === 'grand3'));
  }
  function _ehExtra(m) { return !!(m && (m.isExtra || m.condicional)); }
  // IDs das chaves carregam a posição visível do confronto como sufixo `-P<n>`.
  // O Firestore devolve IDs em ordem lexical (P1, P10, ..., P2), que não é a
  // ordem do torneio. Só reordenamos quando há esse sufixo explícito; os demais
  // formatos preservam exatamente a ordem que o organizador definiu.
  function _ordemDaPosicao(m) {
    var hit = String((m && m.id) || '').match(/-P(\d+)$/i);
    return hit ? Number(hit[1]) : null;
  }
  function _ordenarJogosDaChave(lista) {
    return (lista || []).map(function (m, indice) { return { m: m, indice: indice, pos: _ordemDaPosicao(m) }; })
      .sort(function (a, b) {
        if (a.pos != null && b.pos != null && a.pos !== b.pos) return a.pos - b.pos;
        if (a.pos != null && b.pos == null) return -1;
        if (a.pos == null && b.pos != null) return 1;
        return a.indice - b.indice;
      }).map(function (item) { return item.m; });
  }
  function _emitir() {
    // 3º/4º vem imediatamente antes da final da MESMA LINHA e fase. Ouro e Prata
    // compartilham categoria; inserir todos os terceiros antes da última final
    // da categoria invertia a final e o terceiro da Ouro na Confra.
    var porSerie = {}, ordemSeries = [];
    ordem.forEach(function (m) {
      var k = (m && m.id != null && seriePorId[String(m.id)]) || '__sem_categoria__';
      if (!porSerie[k]) { porSerie[k] = []; ordemSeries.push(k); }
      porSerie[k].push(m);
    });
    ordem = [];
    ordemSeries.forEach(function (serie) {
      var bloco = porSerie[serie];
      var terceiros = bloco.filter(_ehTerceiro);
      var semTerceiro = bloco.filter(function (m) { return !_ehTerceiro(m); });
      terceiros.forEach(function (terceiro) {
        var fase = Number(terceiro.phaseIndex) || 0;
        // O terceiro canônico de uma linha carrega o próprio bracket (gold/silver).
        // grand3 pertence à grande final. Um `thirdplace` legado não identifica
        // a linha; quando houver tierLabel, ele é a evidência estrutural restante.
        var linha = terceiro.bracket === 'grand3' ? 'grand' :
          (terceiro.bracket && terceiro.bracket !== 'thirdplace' ? terceiro.bracket : null);
        var tier = !linha && terceiro.tierLabel ? String(terceiro.tierLabel) : null;
        var iFinal = -1;
        for (var z = semTerceiro.length - 1; z >= 0; z--) {
          var candidato = semTerceiro[z];
          if (_ehExtra(candidato) || (Number(candidato.phaseIndex) || 0) !== fase) continue;
          if (linha && (candidato.bracket || 'main') !== linha) continue;
          if (tier && String(candidato.tierLabel || '') !== tier) continue;
          iFinal = z;
          break;
        }
        if (iFinal < 0) {
          // Se a final da linha ainda não existe, mantém o destino histórico
          // na fase, em vez de empurrar o terceiro para depois da outra final.
          for (var k = semTerceiro.length - 1; k >= 0; k--) {
            if (!_ehExtra(semTerceiro[k]) &&
                (Number(semTerceiro[k].phaseIndex) || 0) === fase) { iFinal = k; break; }
          }
          if (iFinal < 0) for (var l = semTerceiro.length - 1; l >= 0; l--) {
            if (!_ehExtra(semTerceiro[l])) { iFinal = l; break; }
          }
        }
        if (iFinal < 0) iFinal = semTerceiro.length;
        semTerceiro.splice(iFinal, 0, terceiro);
      });
      ordem = ordem.concat(semTerceiro);
    });
    ordem.forEach(function (m, i) {
      var num = i + 1;
      var k = (m.id != null) ? String(m.id) : null;
      if (k && copiasPorId[k]) copiasPorId[k].forEach(function (o) { o._gameNum = num; });
      else m._gameNum = num;
    });
    n = ordem.length;
  }
  // (1) Classificatória Liga/Suíço (t.rounds) — rodada asc (ordem do array), índice do array.
  //     Rei/Rainha numera POR GRUPO na ordem do array de grupos (A, B, C…), jogos dentro do grupo
  //     em ordem (a1 antes de b2) — a fonte de ordem é o GRUPO, não o array plano rd.matches (que a
  //     inscrição tardia deixa fora de ordem). Depois carimba o array plano pelas MESMAS ids
  //     (reaproveita numById) pra as duas cópias baterem.
  (t.rounds || []).forEach(function (rd) {
    if (rd && Array.isArray(rd.monarchGroups) && rd.monarchGroups.length) {
      rd.monarchGroups.forEach(function (g) { (((g && g.matches) || [])).forEach(stamp); });
      (((rd && rd.matches) || [])).forEach(stamp); // cópias plano por id (num já definido acima)
    } else {
      (((rd && rd.matches) || [])).forEach(stamp);
    }
  });
  // (2) Fases canônicas (t.matches). A sequência do torneio é categoria
  // por categoria: termina a mais baixa antes de iniciar a seguinte. Dentro de
  // cada uma, é rodada → linha (ouro, prata, ...), nunca linha → todas rodadas.
  var phaseMatches = (t.matches || []).slice();
  if (t.thirdPlaceMatch && phaseMatches.indexOf(t.thirdPlaceMatch) === -1) phaseMatches.push(t.thirdPlaceMatch);
  var categoriesPresentes = {};
  phaseMatches.forEach(function (m) {
    var cat = (m && m.category != null) ? String(m.category) : '';
    categoriesPresentes[cat] = true;
  });
  var categorias = Object.keys(categoriesPresentes);
  // A configuração enumera habilidade da mais alta para a mais baixa (A, B, C,
  // D, FUN). Para a numeração, a linha mais baixa abre o torneio e a mais alta
  // fecha; categorias sem habilidade respeitam a ordem declarada pelo organizador.
  var categoriasConfiguradas = Array.isArray(t.combinedCategories) && t.combinedCategories.length
    ? t.combinedCategories.slice()
    : (Array.isArray(t.categories) ? t.categories.slice() : []);
  var habilidades = Array.isArray(t.skillCategories) && t.skillCategories.length
    ? t.skillCategories.slice() : ['A', 'B', 'C', 'D', 'FUN'];
  function _rankCategoria(cat) {
    var texto = String(cat || '');
    var skill = -1;
    var tokens = texto.split(/[\s/]+/).map(function (v) { return v.toLocaleLowerCase(); });
    habilidades.forEach(function (h, i) {
      if (tokens.indexOf(String(h).toLocaleLowerCase()) !== -1) skill = Math.max(skill, i);
    });
    var declarada = categoriasConfiguradas.indexOf(texto);
    return { skill: skill, declarada: declarada < 0 ? 9999 : declarada, texto: texto.toLocaleLowerCase() };
  }
  categorias.sort(function (a, b) {
    var ra = _rankCategoria(a), rb = _rankCategoria(b);
    if (ra.skill !== rb.skill) return rb.skill - ra.skill; // D antes de C, B, A
    if (ra.declarada !== rb.declarada) return ra.declarada - rb.declarada;
    return ra.texto < rb.texto ? -1 : (ra.texto > rb.texto ? 1 : 0);
  });
  categorias.forEach(function (cat) {
    serieAtual = 'categoria:' + cat;
    var catMatches = phaseMatches.filter(function (m) {
      return String((m && m.category != null) ? m.category : '') === cat;
    });
    var byPhase = {};
    catMatches.forEach(function (m) {
      var p = (m && m.phaseIndex) || 0;
      (byPhase[p] = byPhase[p] || []).push(m);
    });
    Object.keys(byPhase).map(Number).sort(function (a, b) { return a - b; }).forEach(function (p) {
      var ms = byPhase[p];
      var hasDE = ms.some(function (m) { return m.bracket === 'upper' || m.bracket === 'lower' || m.bracket === 'grand'; });
      if (hasDE) {
        var _rnd = function (m) { return (m.round == null) ? 1 : m.round; };
        var _distinct = function (br) {
          var seen = {}, out = [];
          ms.forEach(function (m) {
            if (m.bracket === br && !_ehTerceiro(m)) {
              var r = _rnd(m); if (!seen[r]) { seen[r] = 1; out.push(r); }
            }
          });
          return out.sort(function (a, b) { return a - b; });
        };
        var upRounds = _distinct('upper'), loRounds = _distinct('lower');
        var maxCols = Math.max(upRounds.length, loRounds.length);
        for (var i = 0; i < maxCols; i++) {
          if (upRounds[i] != null) _ordenarJogosDaChave(ms.filter(function (m) { return m.bracket === 'upper' && !_ehTerceiro(m) && _rnd(m) === upRounds[i]; })).forEach(stamp);
          if (loRounds[i] != null) _ordenarJogosDaChave(ms.filter(function (m) { return m.bracket === 'lower' && !_ehTerceiro(m) && _rnd(m) === loRounds[i]; })).forEach(stamp);
        }
        ms.filter(_ehTerceiro).forEach(stamp);
        ms.filter(function (m) { return m.bracket === 'grand'; }).forEach(stamp);
        return;
      }
      var tierOrder = ['gold', 'silver', 'main', 'line3', 'line4'];
      var present = {};
      ms.forEach(function (m) {
        var bk = m.bracket || 'main';
        if (bk !== 'grandfinal' && bk !== 'thirdplace' && bk !== 'finalstage' && !_ehTerceiro(m)) present[bk] = 1;
      });
      var tierKeys = tierOrder.filter(function (k) { return present[k]; });
      Object.keys(present).forEach(function (k) { if (tierKeys.indexOf(k) === -1) tierKeys.push(k); });
      var porLinhaERodada = {}, rodadas = {};
      tierKeys.forEach(function (bk) {
        porLinhaERodada[bk] = {};
        ms.filter(function (m) { return (m.bracket || 'main') === bk && !_ehTerceiro(m); }).forEach(function (m) {
          var r = (m.round == null) ? 1 : m.round;
          (porLinhaERodada[bk][r] = porLinhaERodada[bk][r] || []).push(m);
          rodadas[r] = true;
        });
      });
      // Rodada é o eixo externo: R2 Ouro → R2 Prata → R3 Ouro → R3 Prata.
      Object.keys(rodadas).map(Number).sort(function (a, b) { return a - b; }).forEach(function (rn) {
        tierKeys.forEach(function (bk) {
          _ordenarJogosDaChave((porLinhaERodada[bk][rn] || [])).filter(function (m) { return !isBye(m); }).forEach(stamp);
        });
      });
      ms.filter(_ehTerceiro).forEach(stamp);
      ms.filter(function (m) { return (m.bracket || '') === 'finalstage'; })
        .sort(function (a, b) { return (a.round || 0) - (b.round || 0); }).forEach(stamp);
      ms.filter(function (m) { return (m.bracket || '') === 'grandfinal'; }).forEach(stamp);
    });
  });


  // `thirdPlaceMatch` entrou em phaseMatches acima para receber a posição da
  // própria categoria, em vez de ser empurrado para o fim do torneio.

  _emitir();
};

  /* ── DESENHO DOS SETS — A MESMA GRADE NA CHAVE E NA TELA INICIAL ─────────────────────
   * Ordem do dono (03/set/2026): _"o que for na chave deve ser mostrado sempre que o jogo
   * for mostrado na dashboard para qualquer sessão. próximo, novidade e seus últimos"_.
   *
   * A régua (`_matchSetPlan`) já era única, mas o DESENHO não: a chave tinha os construtores
   * como closures locais do `renderMatchCard` e a tela inicial (`_miniBracketCard`) não
   * desenhava set nenhum — nem o "Melhor de 3 · Set 1", nem as colunas. Dois desenhos do
   * mesmo jogo divergem na primeira mudança, que é exatamente o que aconteceu.
   *
   * Aqui ficam os dois construtores READ-ONLY, que é o que a tela inicial precisa. A chave
   * segue com a versão dela porque ali a coluna é INTERATIVA (input do set em disputa,
   * clique pra corrigir set confirmado) — mas as duas leem o MESMO `plan` e escrevem as
   * MESMAS classes (`sp-set-*`, em css/components.css), então pintam igual.
   * [[project_placar_por_sets_no_card]] */

  /** Uma célula de número de set, do ponto de vista de um lado (1 ou 2). */
  function _spSetNum(c, side, italico) {
    var g = Number(side === 1 ? c.set.gamesP1 : c.set.gamesP2) || 0;
    var o = Number(side === 1 ? c.set.gamesP2 : c.set.gamesP1) || 0;
    var cor = g > o ? '#4ade80' : (o > g ? '#f87171' : 'var(--text-muted)');
    var txt = (typeof window._formatSetForPlayer === 'function')
      ? window._formatSetForPlayer(c.set, side, { html: true })
      : String(g);
    var _cor = (typeof window._spCor === 'function') ? window._spCor(cor, 'color') : cor;
    return '<span class="sp-set-num" style="color:' + _cor + (italico ? ';font-style:italic;' : '') + '">' + txt + '</span>';
  }

  /** A linha de rótulos: "SETS" + o rótulo de cada coluna (Set 1, Set 2, STB…). */
  window._setHeadHtml = function (plan, opts) {
    opts = opts || {};
    if (!plan || !plan.multi || !plan.columns || !plan.columns.length) return '';
    var _sf = window._safeHtml || function (x) { return String(x == null ? '' : x); };
    var _tr = function (k, fb) {
      try { var v = (typeof window._t === 'function') ? window._t(k) : null; return (v && v !== k) ? v : fb; }
      catch (e) { return fb; }
    };
    var fsVar = plan.numFs ? ('--sp-num-fs-set:' + plan.numFs + 'rem;') : '';
    var reserve = plan.reservedGridW ? ('min-width:' + plan.reservedGridW + 'px;justify-content:flex-end;') : '';
    var countAttr = ' data-sp-set-count="' + plan.columns.length + '"';
    var formatAttr = plan.bestOf ? (' data-sp-best-of="' + plan.bestOf + '"') : '';
    var labels = plan.columns.map(function (c) {
      return '<div class="sp-set-col" style="--w:' + c.w + 'px;">' +
        '<span class="sp-set-lbl' + (c.state === 'live' ? ' sp-set-lbl--live' : '') + '">' +
        _sf(c.label) + '</span></div>';
    }).join('');
    return '<div class="sp-set-head"' + (opts.id ? ' id="' + _sf(opts.id) + '"' : '') + '>' +
        (opts.firstLine != null ? String(opts.firstLine) : (opts.hideHeadline ? '' : '<span class="sp-set-head-ttl">' + _sf(plan.headline) + '</span>')) +
        '<div class="sp-set-head-linha2">' +
          '<span class="sp-set-head-sets">' + _sf(_tr('bracket.setsLabel', 'SETS')) + '</span>' +
          '<div class="sp-set-grid"' + countAttr + formatAttr + ' style="' + fsVar + reserve + '">' + labels + '</div>' +
        '</div>' +
      '</div>';
  };

  /** A grade de números de UM lado. A coluna EM DISPUTA não mostra placar (read-only).
   * ⛔ ZERO É UM PLACAR, NÃO UM VAZIO. Relato do dono (11/set/2026, jogo 112 do Confra): o jogo
   * estava 1×1 esperando o super tie-break e o card mostrava `6 4 0` contra `3 6 0` — ele leu
   * como "o STB deu 0×0 e o meu 10-8 não apareceu". Conferido no dado: `sets: [6-3, 4-6]`,
   * `winner: null` — o STB simplesmente ainda não fora lançado. O travessão diz isso; o zero
   * mentia. ⚠️ O zero REAL (set perdido por 0×6) continua aparecendo — a diferença entre "não
   * jogado" e "jogado e perdi de zero" é exatamente o que se estava apagando. */
  window._setGridHtml = function (plan, side, opts) {
    opts = opts || {};
    if (!plan || !plan.multi || !plan.columns || !plan.columns.length) return '';
    var fsVar = plan.numFs ? ('--sp-num-fs-set:' + plan.numFs + 'rem;') : '';
    var reserve = plan.reservedGridW ? ('min-width:' + plan.reservedGridW + 'px;justify-content:flex-end;') : '';
    var countAttr = ' data-sp-set-count="' + plan.columns.length + '"';
    var formatAttr = plan.bestOf ? (' data-sp-best-of="' + plan.bestOf + '"') : '';
    var cels = plan.columns.map(function (c) {
      var pending = c.state === 'live' || c.state === 'open';
      var dentro = pending ? '<span class="sp-set-zero">\u2013</span>' : _spSetNum(c, side, !!opts.italico);
      if (pending && opts.editable && opts.matchId) {
        var mid = String(opts.matchId);
        var suffix = c.state === 'open' ? '-' + c.i : '';
        var handler = 'window._highlightWinner(\'' + mid.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + '\',this.closest(\'[data-sp-dashboard-card]\'))';
        dentro = '<span class="sp-set-score-entry"><input type="number" min="0" inputmode="numeric" placeholder="0"' +
          ' class="sp-set-inp sp-set-inp--live" id="s' + side + '-' + mid + suffix + '" oninput="' + handler + '">';
        if (c.kind === 'set' && opts.tiebreakEnabled !== false) dentro += '<input type="number" min="0" inputmode="numeric"' +
          ' class="sp-set-tb" style="display:none" placeholder="tb" id="tb' + side + '-' + mid + suffix + '" oninput="' + handler + '">';
        dentro += '</span>';
      }
      return '<div class="sp-set-col" data-sp-set-index="' + c.i + '" style="--w:' + c.w + 'px;">' + dentro + '</div>';
    }).join('');
    return '<div class="sp-set-grid"' + countAttr + formatAttr + ' style="' + fsVar + reserve + '">' + cels + '</div>';
  };

  /* ── ⭐ CADA SET É UMA COLUNA — TAMBÉM NO PLACAR JÁ ENCERRADO ──────────────────
   * Relato do dono (12/set/2026, "Seus últimos resultados", jogo 168): _"os números dos
   * placares na coluna não estão alinhados. set 1 deve ficar alinhado na coluna; set 2, 3, 4
   * e 5 (quando for o caso), sempre alinhados na coluna"_. Ali o placar saía como TEXTO
   * CORRIDO (`sets.map(...).join(' ')`): sem coluna, quem mandava era a largura de cada
   * número — o `10` do super tie-break é mais largo que o `7`, então a linha de baixo
   * empurrava TODOS os números dela pra esquerda e nenhum set casava com o de cima.
   *
   * A LARGURA SAI DO DADO E É A MESMA NOS DOIS LADOS: a coluna mede o maior número que ela
   * pode mostrar (os dois lados do MESMO set), mais o subponto do tie-break. Por isso alinha
   * sem as duas linhas se conhecerem — elas leem o mesmo set e chegam ao mesmo número.
   * ⚠️ EM `ch`, NÃO EM px: a fonte muda de tela pra tela (1,45rem no card de resultado, a
   * escada de `_setColEscala` na chave) e px cravado aqui só acertaria uma delas. `ch` é a
   * largura do "0" da fonte corrente — a coluna acompanha o tamanho do número sozinha.
   * ⛔ NÃO confundir com `_setGridHtml`: aquela é a grade do jogo EM ANDAMENTO, que precisa da
   * régua do formato (`_matchSetPlan`) pra saber quantas colunas ainda vêm e qual está em
   * disputa. Aqui o jogo já acabou — as colunas são os sets jogados, e só isso.
   * [[project_placar_por_sets_no_card]] */
  window._larguraDaColunaDoSet = function (set) {
    var dig = function (v) { var s = String(v == null ? '' : v); return s.length || 1; };
    var w = Math.max(dig(set && set.gamesP1), dig(set && set.gamesP2));
    var tb = (typeof window._setTiebreak === 'function') ? window._setTiebreak(set) : null;
    // o subponto sai em <sup> a 0,58em: "(7)" são 3 caracteres nesse tamanho.
    if (tb) w += (Math.max(dig(tb.p1), dig(tb.p2)) + 2) * 0.62;
    /* ⭐ RESPIRO. Ordem do dono (12/set/2026), olhando "Seus últimos resultados": _"pode ter
     * menos espaço entre os placares dos sets… isso dará mais espaço para os nomes nas
     * duplas"_ — e, vendo o resultado: _"um pouco mais do que está agora, mas não o que estava
     * antes"_. Eram 0,45ch de cada lado (quase um algarismo inteiro de ar); 0,18 ficou apertado
     * demais; 0,28 é o meio que ele pediu. */
    return (w + 0.28).toFixed(2) + 'ch';
  };
  /** Uma célula da grade de placar encerrado: mesma classe da chave, largura do dado. */
  window._colunaDeSetHtml = function (dentro, set) {
    return '<div class="sp-set-col" style="--w:' + window._larguraDaColunaDoSet(set) + ';">' +
      dentro + '</div>';
  };

  // ── SIMULAR UMA PARTIDA INTEIRA (dev) — pela MESMA régua que desenha o card ──────
  // Ordem do dono (23/ago/2026): _"o simular fase (dev) está simulando 1 set e entregando o
  // ganhador do jogo com apenas 1 set. O certo seria simular o melhor de 3 ou de 5 quando
  // for o caso."_ E estava: o simulador cravava `6 × aleatório` direto em scoreP1/scoreP2,
  // sem nunca olhar o formato da fase — melhor de 3, melhor de 5 e super tie-break passavam
  // batido, e um jogo fechava com um set só.
  //
  // ⛔ NÃO EXISTE UMA SEGUNDA REGRA DE FORMATO AQUI. Quem diz quantos sets a partida tem, e
  // qual set é super tie-break, é `_matchSetPlan` — a mesma régua das colunas, do Confirmar e
  // da validação. O simulador só SORTEIA dentro do que ela permite.
  // [[project_placar_por_sets_no_card]] · [[feedback_resolution_one_logic]]
  //
  // `rnd` é injetável pra o teste poder cravar a sequência (sem ela, Math.random).
  // Devolve null quando a partida NÃO é melhor de N — aí o chamador segue com o caminho de
  // 1 set que ele já tinha, intocado.
  window._simularPartida = function (sc, opts) {
    opts = opts || {};
    var rnd = (typeof opts.rnd === 'function') ? opts.rnd : Math.random;
    var plan = window._matchSetPlan(sc, null, {});
    if (!plan || !plan.multi) return null;

    var g = parseInt(sc && sc.gamesPerSet, 10); if (!(g >= 1)) g = 6;
    var tbLigado = !(sc && sc.tiebreakEnabled === false);
    var perdedorNoTB = (typeof window._tbLoserGames === 'function')
      ? window._tbLoserGames(sc, opts.sport) : g;
    var margem = parseInt(sc && sc.tiebreakMargin, 10); if (!(margem >= 1)) margem = 2;
    var ptsTB = parseInt(sc && sc.tiebreakPoints, 10); if (!(ptsTB >= 1)) ptsTB = 7;

    var sets = [], v1 = 0, v2 = 0, i = 0;
    while (v1 < plan.setsToWin && v2 < plan.setsToWin && i < plan.bestOf) {
      var ehSTB = plan.superTiebreak && i === plan.bestOf - 1;
      var p1Venceu = rnd() < 0.5;
      var set;
      if (ehSTB) {
        // Super tie-break: o vencedor chega aos pontos configurados e abre a margem.
        var alvo = plan.superTiebreakPoints;
        var perdeu = Math.floor(rnd() * Math.max(1, alvo - margem + 1));   // 0 .. alvo-margem
        set = p1Venceu ? { gamesP1: alvo, gamesP2: perdeu } : { gamesP1: perdeu, gamesP2: alvo };
        set.superTiebreak = true;
      } else if (tbLigado && rnd() < 0.22) {
        // Set decidido no tie-break: o placar de GAMES é (perdedorNoTB+1) × perdedorNoTB e o
        // subplacar de PONTOS vai junto — é o que o card desenha como 7⁽⁵⁾.
        var pv = ptsTB + Math.floor(rnd() * 3);                            // 7, 8 ou 9
        var pp = (pv > ptsTB) ? pv - margem : Math.floor(rnd() * Math.max(1, ptsTB - margem + 1));
        set = p1Venceu ? { gamesP1: perdedorNoTB + 1, gamesP2: perdedorNoTB }
                       : { gamesP1: perdedorNoTB, gamesP2: perdedorNoTB + 1 };
        var tb = (typeof window._tbPoints === 'function')
          ? window._tbPoints(p1Venceu ? pv : pp, p1Venceu ? pp : pv) : null;
        if (tb) set.tiebreak = tb;
      } else {
        var perdeuG = Math.floor(rnd() * Math.max(1, g - 1));              // 0 .. g-2
        set = p1Venceu ? { gamesP1: g, gamesP2: perdeuG } : { gamesP1: perdeuG, gamesP2: g };
      }
      sets.push(set);
      if (p1Venceu) v1++; else v2++;
      i++;
    }

    var tg1 = 0, tg2 = 0;
    sets.forEach(function (x) { tg1 += Number(x.gamesP1) || 0; tg2 += Number(x.gamesP2) || 0; });
    return {
      sets: sets, setsWonP1: v1, setsWonP2: v2,
      scoreP1: v1, scoreP2: v2,                 // no melhor de N o PLACAR do jogo é em sets
      totalGamesP1: tg1, totalGamesP2: tg2,
      p1Venceu: v1 > v2
    };
  };

  // v1.8.79: "quantos pontos viram 0/15/30/40/AD" saiu de dentro do overlay do
  // placar ao vivo e virou função PURA aqui, porque o REPLAY precisa da MESMA
  // conversão pra redesenhar uma partida gravada. Duas implementações da mesma
  // regra divergem na primeira mudança (e aí o replay mostraria um placar que
  // nunca existiu) — por isso o overlay passou a delegar pra cá em vez de manter
  // a cópia dele. `cfg` traz o que antes vinha do closure: countingType,
  // isFixedSet e deuceRule.
  window._formatGamePoint = function(pts, oppPts, isTb, cfg) {
    cfg = cfg || {};
    if (isTb) return String(pts);
    if (cfg.countingType === 'tennis' && !cfg.isFixedSet) {
      if (pts >= 3 && oppPts >= 3) {
        if (cfg.deuceRule) {
          if (pts === oppPts) return '40';
          if (pts > oppPts) return 'AD';
          return '40';
        }
        return '40'; // sem vantagem: ponto de ouro no 40-40
      }
      var map = [0, 15, 30, 40];
      return String(pts < 4 ? map[pts] : 40);
    }
    return String(pts);
  };

  // ══ ⭐ QUEM VENCEU ESTE JOGO — REGRA ÚNICA (2.0.1) ═══════════════════════════════
  // Devolve 1 (p1), 2 (p2), 0 (empate) ou null (sem resultado).
  //
  // 🔴 O QUE ISTO CONSERTA, medido nos documentos REAIS da Confra (21/ago/2026):
  // o vencedor é gravado como uma STRING DE NOMES composta ("Fulano / Ciclano"), e ela deixa
  // de bater com o slot quando a composição da dupla muda depois do resultado (substituição,
  // troca de parceiro, nome editado). Três jogos do torneio estavam assim — exemplo real:
  //     winner "Pessoa 53 / Pessoa 52"   p1 "Pessoa 49 / Pessoa 51"   p2 "Pessoa 50 / Pessoa 52"
  //     scoreP1 1 · scoreP2 6
  // Como `winner === p1` e `winner === p2` davam FALSO nos dois lados, a tela pintava os DOIS
  // números de vermelho e nenhuma tarja verde — foi o que o dono viu na dashboard: um 1 e um 6
  // ambos como perdedores. Comparar NOME é frágil por natureza; a identidade do slot é o uid
  // (ver project_match_slot_uid_identity / project_uid_primary_identity).
  //
  // A ordem abaixo vai do mais forte pro mais fraco, e NUNCA inventa vencedor onde não há
  // resultado (`m.winner` vazio → null, e ponto).
  window._matchWinnerSide = function (m) {
    if (!m) return null;
    if (m.draw || m.winner === 'draw') return 0;
    if (!m.winner) return null;
    // 1. UID antes de texto: dois lados homônimos não podem escolher o primeiro.
    var wu = m.winnerUids || m.winnerUid;
    if (wu) {
      var lista = (Array.isArray(wu) ? wu : [wu]).filter(Boolean);
      var t1 = (m.team1Uids || (m.p1Uid ? [m.p1Uid] : [])).filter(Boolean);
      var t2 = (m.team2Uids || (m.p2Uid ? [m.p2Uid] : [])).filter(Boolean);
      var ladoCompleto = function (n, ids) {
        var team = m['team' + n];
        var obj = m['team' + n + 'Obj'];
        var raw = m['team' + n + 'Uids'];
        var expected = Array.isArray(team) && team.length ? team.length
          : obj && Array.isArray(obj.participants) && obj.participants.length ? obj.participants.length
          : obj && (obj.p1Uid || obj.p2Uid || obj.p1Name || obj.p2Name) ? 2 : 0;
        return ids.length > 0 && (!expected || ids.length === expected) &&
          !(Array.isArray(raw) && raw.some(function (u) { return !u; }));
      };
      var bate = function (t, n) { return lista.length > 0 && ladoCompleto(n, t) &&
        lista.every(function (u) { return t.indexOf(u) !== -1; }); };
      var one = bate(t1, 1), two = bate(t2, 2);
      if (one && two) return null;
      if (one) return 1;
      if (two) return 2;
      // UID do vencedor sem slot estrutural completo: leitura legada por texto
      // ainda decide quando os rótulos distinguem os lados.
      if ((!ladoCompleto(1, t1) || !ladoCompleto(2, t2)) && m.p1 !== m.p2) {
        if (m.winner === m.p1) return 1;
        if (m.winner === m.p2) return 2;
      }
    }
    // 2. Texto só quando distingue exatamente um lado e não há UID vencedor.
    if (!wu && m.p1 !== m.p2) {
      if (m.winner === m.p1) return 1;
      if (m.winner === m.p2) return 2;
    }
    // 3. Pelo PLACAR, que está no mesmo documento e é inequívoco. Sets primeiro (é o placar
    //    que decide a partida quando o formato usa sets), games/pontos depois.
    var a = m.setsWonP1, b = m.setsWonP2;
    if (!(a > 0 || b > 0)) { a = m.scoreP1; b = m.scoreP2; }
    if (typeof a === 'number' && typeof b === 'number' && a !== b) return a > b ? 1 : 2;
    // 4. Há `winner` mas nada o resolve: NÃO chutar. Quem chama decide o que mostrar.
    return null;
  };

  // ══ ⭐ CARIMBAR O VENCEDOR — o lado de quem ESCREVE (2.0.1) ══════════════════════
  // `m.winner` é uma STRING DE NOMES e isso é dívida conhecida: a campanha de identidade por
  // uid (project_match_slot_uid_identity) parou no ITEM 3 · FASE 3 — a FASE 4, que migraria o
  // storage do slot pra uid, nunca foi feita. Enquanto o slot for nome, TODA mudança legítima
  // na composição (substituição, W.O., rename) ORFANIZA o vencedor gravado: o nome continua
  // apontando pra dupla que venceu e o slot já é outro. Foi assim que 3 jogos da Confra
  // ficaram com "dois perdedores" na tela.
  //
  // Aqui a sangria PARA na origem: quem decide o vencedor SEMPRE sabe o lado (1 ou 2), então
  // grava junto a identidade ESTRUTURAL do lado. Daí em diante a leitura resolve por uid e
  // nome nenhum pode envelhecer. Os jogos antigos (sem `winnerUids`) continuam resolvidos
  // pelo placar, no `_matchWinnerSide` acima — é a ponte até a migração.
  window._stampWinner = function (m, side) {
    if (!m || (side !== 1 && side !== 2)) return;
    m.winner = (side === 1) ? m.p1 : m.p2;
    m.draw = false;
    // `_slotUids` recebe o nome estrutural do slot, não o ordinal da tela.
    // Passar `1`/`2` fazia todo vencedor carimbar o lado 2 porque o helper só
    // reconhece `p1`; a projeção por UID detectou a inversão antes de ela virar
    // estatística persistida.
    var uids = (typeof window._slotUids === 'function')
      ? window._slotUids(m, side === 1 ? 'p1' : 'p2') : null;
    // Guest sem conta não tem uid, e a string É a identidade legítima dele — nesse caso não
    // há o que carimbar (e um array vazio mentiria dizendo "resolvi por uid").
    if (uids && uids.length) m.winnerUids = uids.slice();
    else delete m.winnerUids;
  };

  // ══ ⭐ QUEM VENCEU no placar PROPOSTO (2.0.3) ════════════════════════════════════
  // Mesmo problema, um degrau antes: `pendingResult.winner` também é NOME. Um placar
  // proposto antes de uma substituição ficava órfão do mesmo jeito, e o card do jogo
  // pendente pintava dois perdedores. Resolve pela MESMA regra, montando o jogo hipotético
  // com o placar proposto — o `winnerUids` do pendente, quando existe, manda em tudo.
  window._pendingWinnerSide = function (m, pr) {
    if (!m || !pr) return null;
    return window._matchWinnerSide({
      winner: pr.winner, draw: pr.draw,
      p1: m.p1, p2: m.p2,
      winnerUids: pr.winnerUids,
      team1Uids: m.team1Uids, team2Uids: m.team2Uids,
      p1Uid: m.p1Uid, p2Uid: m.p2Uid,
      setsWonP1: pr.setsWonP1, setsWonP2: pr.setsWonP2,
      scoreP1: pr.scoreP1, scoreP2: pr.scoreP2
    });
  };

  // 2.0.3: Node também (harness headless / vendor da CF carregado direto). Sem isto, um
  // arquivo que roda fora do browser não alcança a regra única e teria que reimplementá-la —
  // que é exatamente o defeito que ela existe pra matar. Mesmo padrão do standings-core.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      matchWinnerSide: window._matchWinnerSide,
      pendingWinnerSide: window._pendingWinnerSide,
      stampWinner: window._stampWinner
    };
  }

  // Expose for manual invocation: window._bracketModelSanityChecks()
  window._bracketModelSanityChecks = _runSanityChecks;

  // Auto-run when ?debug=bracket-model in URL
  if (typeof location !== 'undefined' && location.search &&
      location.search.indexOf('debug=bracket-model') !== -1) {
    setTimeout(_runSanityChecks, 500);
  }
})();
