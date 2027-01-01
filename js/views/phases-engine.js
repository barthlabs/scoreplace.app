/* phases-engine.js — Construtor de Fases (motor multi-fase)
 *
 * Roda torneios com t.phases[] (≥2 fases). A fase 0 é o formato do topo do form
 * (origem: inscrição + sorteio). Fases 1+ puxam participantes da fase anterior
 * por colocação de grupo, opcionalmente formando duplas fixas, e semeiam em
 * uma ou duas chaves (ex.: Ouro/Prata) que convergem numa grande final.
 *
 * Este arquivo concentra a LÓGICA PURA (seeding, pareamento, geração de chaves,
 * convergência) para ser testável headless (Node).
 *
 * Convenção de campos novos em matches:
 *   bracket: 'gold' | 'silver' | 'grandfinal' | 'thirdplace' | 'main'
 *   tierLabel: rótulo legível da chave ('🥇 Ouro', '🥈 Prata', ...)
 *   nextMatchId / nextSlot          → para onde vai o VENCEDOR (já suportado por _advanceWinner)
 *   loserNextMatchId / loserNextSlot → para onde vai o PERDEDOR (aditivo; _advanceWinner estendido)
 *   phaseIndex: índice da fase a que o match pertence
 */
(function () {
  'use strict';

  function isMultiPhase(t) {
    return !!(t && Array.isArray(t.phases) && t.phases.length > 1);
  }

  // Constrói objeto de time a partir de membros (standings/participant objects).
  // Mantém p{N}Name/Uid/Email/Photo + participants[] como o resto do app espera.
  function mkTeam(members) {
    var names = members.map(function (m) { return m.name; });
    var obj = { displayName: names.join(' / '), name: names.join(' / ') };
    members.forEach(function (m, i) {
      obj['p' + (i + 1) + 'Name'] = m.name;
      if (m.uid) obj['p' + (i + 1) + 'Uid'] = m.uid;
      if (m.manualParticipantId) obj['p' + (i + 1) + 'ManualId'] = m.manualParticipantId;
      if (m.email) obj['p' + (i + 1) + 'Email'] = m.email;
      if (m.photoURL) obj['p' + (i + 1) + 'Photo'] = m.photoURL;
    });
    obj.participants = members.slice();
    obj.fixedPair = members.length > 1;
    return obj;
  }

  // Uma colocação já É um time (dupla fixa que veio formada da fase anterior)?
  // Detecta 3 formas: participants[], campos p{N}Name/fixedPair, ou nome "X / Y"
  // (convenção canônica de dupla no app — Fase de Grupos de duplas).
  function _isTeamEntry(s) {
    return !!(s && ((Array.isArray(s.participants) && s.participants.length > 1) || s.p2Name || s.p2Uid || s.fixedPair || (typeof s.name === 'string' && /\s\/\s/.test(s.name))));
  }
  // Normaliza uma colocação-que-é-time num teamObj canônico, preservando membros
  // (uids/emails/fotos quando existem). Usado no carry-forward ('keep') — a dupla
  // SEGUE junta. Quando só há o nome "X / Y", divide pelos nomes (sem uid).
  function _asTeam(s) {
    // A classificação de grupos carrega a dupla vencedora como uma linha de
    // standings. Essa linha precisa conservar os membros estruturados: cair no
    // fallback "A / B" abaixo descartaria os UIDs e faria a repescagem recusar
    // corretamente uma escolha por nome.
    if (Array.isArray(s.participants) && s.participants.length > 1) return mkTeam(s.participants);
    if (s.p2Name || s.p2Uid || s.fixedPair) {
      var members = [];
      for (var k = 1; k <= 4; k++) {
        var _uk = s['p' + k + 'Uid'], _mk = s['p' + k + 'ManualId'], _nk = s['p' + k + 'Name'];
        if (!_nk && !_uk && !_mk) break;
        // FASE 2: nome do membro pelo uid (perfil ao vivo); nome gravado só fallback (guest/cache frio)
        var nm = (_uk && typeof window !== 'undefined' && window._displayNameForUid) ? window._displayNameForUid(_uk, _nk) : (_nk || _uk || '');
        var mem = { name: nm };
        if (_uk) mem.uid = _uk;
        if (_mk) mem.manualParticipantId = _mk;
        if (s['p' + k + 'Email']) mem.email = s['p' + k + 'Email'];
        if (s['p' + k + 'Photo']) mem.photoURL = s['p' + k + 'Photo'];
        members.push(mem);
      }
      if (members.length > 1) return mkTeam(members);
    }
    if (typeof s.name === 'string' && /\s\/\s/.test(s.name)) {
      var byName = s.name.split('/').map(function (n) { return { name: n.trim() }; }).filter(function (m) { return m.name; });
      if (byName.length > 1) return mkTeam(byName);
    }
    return mkTeam([s]);
  }
  // Fisher-Yates (Math.random). Injetável via opts.shuffle para teste determinístico.
  function _defaultShuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }
  // Ranking AGREGADO (escopo 'overall'): mescla as standings de todos os grupos e
  // reordena por critério global (vitórias → saldo de sets → games → pontos). Sort
  // estável — empate total preserva a ordem de concatenação dos grupos.
  // A ordem de QUEM SOBE pra próxima fase. Junta as classificações de todos os grupos e
  // ordena por mérito — é este resultado que vira o pool da eliminatória.
  //
  // ⚠️ ESTA CADEIA ERA PRÓPRIA, e por isso divergia da que a pessoa VÊ na tabela: parava em
  // pointsDiff e, empatando ali, devolvia 0 — mantendo a ordem em que os grupos foram
  // varridos. MEDIDO no sandbox do Confra com a R1 completa: 132 classificados e **80
  // posições** em que as duas ordens discordavam. No placar simulado o topo coincidia (a 1ª
  // divergência caía na 40ª posição), então o corte do Confra não teria mudado — mas isso é
  // sorte do dado, não garantia: com outro placar, ou com mais classificados, a divergência
  // sobe. A tabela dizer uma ordem e a chave usar outra não se defende.
  // Agora as duas perguntam ao MESMO comparador (bracket-logic._standingsCompare).
  // Regra única de "quem venceu" (bracket-model.js). Este arquivo roda em DOIS contextos —
  // browser/vendor da CF (window) e Node puro (harness headless, `require` direto) — e o
  // padrão da casa é perguntar à MESMA regra nos dois, nunca manter uma cópia. Ver o
  // _globalStandings logo acima, que faz igual com o comparador de classificação.
  function _winnerSide(m) {
    var f = (typeof window !== 'undefined' && typeof window._matchWinnerSide === 'function')
      ? window._matchWinnerSide : null;
    if (!f && typeof require === 'function') {
      try { f = require('./bracket-model.js').matchWinnerSide; } catch (e) { f = null; }
    }
    if (!f) throw new Error('[quem venceu] bracket-model.js não carregado — a regra única sumiu');
    return f(m);
  }

  function _globalStandings(prevGroups, computeStandings, opts) {
    var all = [];
    (prevGroups || []).forEach(function (g) { (computeStandings(g) || []).forEach(function (s) { all.push(s); }); });
    // window (browser / vendor da CF) OU require (Node) — a MESMA regra nos dois, nunca
    // uma cópia. Sem isto, um contexto que carregue só este arquivo perdia a ordenação em
    // silêncio: dois testes existentes acusaram exatamente isso.
    var cmp = (typeof window !== 'undefined' && typeof window._standingsCompare === 'function')
      ? window._standingsCompare : null;
    if (!cmp && typeof require === 'function') {
      try { cmp = require('./standings-core.js').standingsCompare; } catch (e) { cmp = null; }
    }
    if (!cmp) {
      // Sem o comparador canônico não há como ordenar por mérito SEM inventar uma segunda
      // regra — que é o defeito que este bloco existe pra matar. Preserva a ordem de
      // chegada (estável) e avisa; nunca desempata por conta própria.
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[phases] _standingsCompare ausente — ordem de classificação preservada como veio');
      }
      return all;
    }
    all.sort(function (a, b) {
      var tieOrder = opts && opts.tieOrder;
      var ka = a && (a.uid ? 'uid:' + a.uid : 'name:' + a.name);
      var kb = b && (b.uid ? 'uid:' + b.uid : 'name:' + b.name);
      var pa = tieOrder && tieOrder[ka], pb = tieOrder && tieOrder[kb];
      if (pa && pb && pa.decisionId === pb.decisionId) return pa.rank - pb.rank;
      return cmp(a, b, false);
    });
    return all;
  }

  // A partir dos grupos da fase anterior + mapping, devolve { dest: [teamObjs] }.
  // mapping: [{ dest:'upper'|'lower'|'main', rankFrom, rankTo }]
  // fixedPairs=true → os jogadores das colocações viram dupla (2 a 2).
  // pairingStrategy: 'top' (1º+2º, 3º+4º…), 'balanced' (1º+último, 2º+penúltimo…)
  //                  ou 'draw_among' (sorteio entre os classificados).
  // opts (NOVO, opcional): {
  //   scope: 'per_group' (default — colocação dentro de CADA grupo)
  //        | 'overall'   (top-N no ranking agregado, ignorando grupo),
  //   rankingBasis: 'individual' (default) | 'team' (colocações já são duplas → keep),
  //   shuffle: fn (injetável p/ draw_among determinístico no teste)
  // }
  // Carry-forward ('keep') implícito: se as colocações já SÃO times (dupla veio
  // formada da fase anterior), elas seguem juntas — fixedPairs/pairingStrategy são
  // ignorados, ninguém é re-pareado.
  // v4.4.109: a linha "de baixo" (pior) de um byDest — pra onde inativos incluídos vão e
  // pra onde a contagem do medidor deve somá-los. Preferência lower → main → última chave.
  function _lowestDestKey(bd) {
    if (!bd) return null;
    if (bd.lower) return 'lower';
    if (bd.main) return 'main';
    var ks = Object.keys(bd);
    return ks.length ? ks[ks.length - 1] : null;
  }
  // v4.4.111: a linha "de cima" (melhor) — destino de quem é promovido da linha de baixo.
  function _highestDestKey(bd) {
    if (!bd) return null;
    if (bd.upper) return 'upper';
    if (bd.main) return 'main';
    var ks = Object.keys(bd);
    return ks.length ? ks[0] : null;
  }

  // Comparador CANÔNICO de classificação — a MESMA regra do ranking geral, resolvida do
  // mesmo jeito que o _globalStandings faz (window no navegador / require no Node). Sem
  // ele não há como ordenar por mérito SEM inventar uma segunda régua, que é o defeito
  // que este projeto já pagou caro. Ausente → devolve null e quem chama preserva a ordem.
  function _cmpCanonico() {
    var cmp = (typeof window !== 'undefined' && typeof window._standingsCompare === 'function')
      ? window._standingsCompare : null;
    if (!cmp && typeof require === 'function') {
      try { cmp = require('./standings-core.js').standingsCompare; } catch (e) { cmp = null; }
    }
    return cmp || null;
  }

  function _cmpConfigurado() {
    var cmp = (typeof window !== 'undefined' && typeof window._standingsCompareConfig === 'function')
      ? window._standingsCompareConfig : null;
    if (!cmp && typeof require === 'function') {
      try { cmp = require('./standings-core.js').standingsCompareConfig; } catch (e) { cmp = null; }
    }
    return cmp || null;
  }

  function _thirdPlaceAllowed(cfg) {
    var policy=typeof window!=='undefined' && window.ScoreplaceGroupAlternation;
    if (!policy && cfg && cfg.thirdPlacePolicy==='optional_super8' && typeof require==='function') {
      try {policy=require('./group-alternation.js');}
      catch(error) {try {policy=require('../domain/group-alternation.js');} catch(missing) {}}
    }
    return policy ? policy.thirdPlace(cfg) : true;
  }

  function _numero(v) { return (typeof v === 'number' && isFinite(v)) ? v : 0; }

  // A promoção é de uma DUPLA JÁ FORMADA. A régua, portanto, é o desempenho COMBINADO:
  // vitórias, saldo de sets/games, pontos, Buchholz etc. somam os dois membros; o
  // aproveitamento é vitórias/jogos da dupla. Não se promove uma dupla porque SÓ um
  // integrante foi bem enquanto o outro derrubou seu saldo.
  function _metricasDaDupla(tm) {
    var membros = (tm && Array.isArray(tm.participants) && tm.participants.length) ? tm.participants : [tm || {}];
    var out = { name: (tm && (tm.displayName || tm.name)) || '', _temMetricaCombinada: false };
    var campos = ['points', 'advancedPoints', 'wins', 'losses', 'draws', 'pointsDiff', 'played',
      'setsWon', 'setsLost', 'gamesWon', 'gamesLost', 'tiebreaksWon', 'tiebreaksLost',
      'tbPointsWon', 'tbPointsLost', 'pointsFor', 'pointsAgainst', 'buchholz', 'sonnebornBerger'];
    campos.forEach(function (campo) {
      var tem = false, total = 0;
      membros.forEach(function (m) {
        if (m && m[campo] != null) { tem = true; total += _numero(m[campo]); }
      });
      if (tem) { out[campo] = total; out._temMetricaCombinada = true; }
    });
    if (out.played != null) out.winRate = out.played ? _numero(out.wins) / out.played : 0;
    // Chave interna estável da dupla: sempre pelos dois membros, nunca pela posição deles.
    out.uid = 'pair:' + membros.map(function (m) {
      return (m && m.uid) ? ('uid:' + m.uid) : ('name:' + ((m && (m.name || m.displayName)) || ''));
    }).sort().join('|');
    return out;
  }

  // Ordena cada linha (Ouro, Prata…) pelo desempenho COMBINADO da dupla. É a regra ÚNICA
  // tanto para escolher a promoção quanto para definir todas as cabeças de chave. Se o
  // organizador configurou desempates, aplica a mesma ordem configurada; confronto direto
  // é neutro porque a dupla fixa ainda não existia na fase classificatória. Empate total
  // preserva a ordem de formação, isto é, a ordem já publicada da classificação.
  function _ordenaDuplasPorMeritoCombinado(byDest, opts) {
    opts = opts || {};
    var cmpPadrao = _cmpCanonico(), cmpConfigurado = _cmpConfigurado();
    if (!cmpPadrao && !cmpConfigurado) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[phases] comparador de classificação ausente — linhas mantidas na ordem dos grupos');
      }
      return;
    }
    Object.keys(byDest).forEach(function (k) {
      if (!Array.isArray(byDest[k])) return;
      var ordem = {}, nascimentos = {};
      var birth = opts.pairBirthByName || opts.promotionBirthByName || {};
      var tiebreakers = opts.pairTiebreakers || opts.promotionTiebreakers || null;
      byDest[k] = byDest[k]
        .map(function (tm, i) {
          var metrica = _metricasDaDupla(tm);
          ordem[metrica.uid] = i;
          // A idade só é um dado de dupla se AMBOS os membros a preencheram. Com os dois
          // valores, a média representa a dupla inteira sem premiar perfil incompleto.
          var ms = (tm && tm.participants) || [];
          var datas = ms.map(function (m) { return m && birth[m.uid || m.name]; });
          if (datas.length && datas.every(function (d) { return d != null; })) {
            nascimentos[metrica.uid] = datas.reduce(function (s, d) { return s + _numero(d); }, 0) / datas.length;
          }
          return { tm: tm, metrica: metrica, i: i };
        })
        .sort(function (a, b) {
          var d;
          // Fixtures e legados sem estatística não podem ser "ranqueados" por uma soma de
          // zeros. Aí preservamos a régua anterior (melhor integrante), exclusivamente
          // como compatibilidade. Com placar/estatística real nos dois lados, SEMPRE vale
          // a campanha combinada da dupla.
          if (!a.metrica._temMetricaCombinada || !b.metrica._temMetricaCombinada) {
            var melhorA = (a.tm && a.tm.participants && a.tm.participants[0]) || a.tm || {};
            var melhorB = (b.tm && b.tm.participants && b.tm.participants[0]) || b.tm || {};
            d = cmpPadrao ? cmpPadrao(melhorA, melhorB, false) : 0;
          } else if (cmpConfigurado && Array.isArray(tiebreakers)) {
            d = cmpConfigurado(a.metrica, b.metrica, {
              tiebreakers: tiebreakers,
              primaryField: ['games_diff', 'wins', 'criteria'].indexOf(opts.promotionRankingPrimary) >= 0 ? opts.promotionRankingPrimary : 'points',
              h2h: {}, birth: nascimentos, ordem: ordem
            });
          } else d = cmpPadrao ? cmpPadrao(a.metrica, b.metrica, false) : 0;
          return d || (a.i - b.i);
        })
        .map(function (x) { return x.tm; });
    });
  }

  /* ── A PORTA DO AVANÇO: A CLASSIFICAÇÃO PUBLICADA VIAJA JUNTO  (CONFRA.P1) ───────────
   * ⛔ O DEFEITO QUE ISTO FECHA, medido no sandbox da Confra em 01/set/2026: o avanço
   * montava um grupo SINTÉTICO — `{ players, matches }` — e entregava isso ao motor de
   * classificação. `classifCongelada` ficava de fora, e `_computeMonarchStandings` só honra
   * o retrato publicado quando o grupo o CARREGA (bracket-logic.js:308). Resultado: a TELA
   * mostrava a ordem congelada e o AVANÇO recalculava outra — no Grupo D o Jogador X subia
   * e o 3º caía, então a dupla que a Prata deveria ter (3º+4º) não se formava.
   * ⭐ Esta função é a porta ÚNICA: leva a congelada, a IDENTIDADE (uids e slots — sem eles
   * o retrato casa por nome, e nome não é identidade) e os jogos das duas formas
   * (`g.matches` da fase posterior e `g.rounds[].matches` da Fase 0 standalone).
   * ⛔ Ela NÃO escreve nada: monta um objeto novo e passa a congelada por referência só pra
   * LEITURA. Congelada legada, sem `classifCongeladaAt`, vale igual e não é regravada.
   * É exportada porque o teste tem que exercitar a PORTA, não uma imitação dela. */
  /* ── LEGADO DA CONFRA: `rankTo: 999` NAQUELE arranjo quer dizer TOP-4 ─────────────────
   * ⛔ ESTREITO DE PROPÓSITO. "Todos avançam" é escolha legítima em quase todo formato e
   * NÃO pode mudar. O que não existe é "todos avançam" quando a fase seguinte FORMA DUPLAS
   * em DUAS linhas a partir dos classificados de cada grupo: aí o grupo inteiro entra no
   * pool e, num grupo de 5, sobra alguém sem par — foi o que deixou o 3º do Grupo D
   * sozinho na Prata (medido em 01/set/2026).
   * As QUATRO condições têm que valer JUNTAS; qualquer uma faltando, nada é reinterpretado:
   *   ① a fase anterior é Rei/Rainha (grupos rotativos);
   *   ② esta fase FORMA duplas (`fixedPairs`);
   *   ③ são DUAS ou mais linhas (Ouro/Prata) — com uma linha só não há o que separar;
   *   ④ TODAS as faixas são "1..todos" (é a assinatura do legado, não uma faixa de verdade).
   * O corte vira 2 posições por linha: Ouro 1–2, Prata 3–4. A ESTRATÉGIA do organizador
   * (Performance/Equilíbrio) continua sendo quem forma os pares dentro desse recorte. */
  /* ⛔ "TER GRUPOS REI/RAINHA" NÃO BASTA — tem que ser REI/RAINHA DE RODADA ÚNICA.
   * Uma primeira versão disto olhava os JOGOS (`m.isMonarch`) e concluía "é Rei/Rainha".
   * Heurística insuficiente: Rei/Rainha de VÁRIAS rodadas também carimba `isMonarch` em
   * todo jogo, e ali `rankTo:999` continua querendo dizer "todos avançam" — reinterpretar
   * cortaria gente de um formato legítimo. O arranjo legado da Confra é especificamente
   * RODADA ÚNICA por grupo; com mais de uma rodada, nada é reinterpretado.
   * ⭐ Por isso a condição é lida da CONFIGURAÇÃO DA FASE ANTERIOR (`t.phases[cur]`), que é
   * quem sabe `reiRainha`/`drawMode` e o `rounds` que o compilador gravou, e não do formato
   * dos jogos. Quem chama calcula e passa; na dúvida (ninguém passou), NÃO reinterpreta. */
  function ehReiRainhaRodadaUnica(prevCfg) {
    if (!prevCfg || !isMonarchDraw(prevCfg)) return false;
    return (parseInt(prevCfg.rounds, 10) || 1) === 1;
  }

  function _mappingLegadoConfra(mapping, fixedPairs, prevRRRodadaUnica) {
    if (!fixedPairs || prevRRRodadaUnica !== true) return null;
    if (!Array.isArray(mapping) || mapping.length < 2) return null;
    var todasAbertas = mapping.every(function (mp) {
      return mp && (parseInt(mp.rankFrom, 10) || 1) === 1 && (parseInt(mp.rankTo, 10) || 0) >= 999;
    });
    if (!todasAbertas) return null;
    var rank = 1;
    return mapping.map(function (mp) {
      var faixa = { dest: mp.dest, rankFrom: rank, rankTo: rank + 1, label: mp.label || '' };
      rank += 2;
      return faixa;
    });
  }

  /* ── USA O RANKING GERAL? — a regra ÚNICA de "quem classifica" ────────────────────────
   * Ela existia SOLTA dentro de buildEntrantsByDest e COPIADA à mão em bracket.js. Duas
   * cópias da mesma pergunta = duas respostas na primeira mudança; foi exatamente o que
   * aconteceu (ver o teste duas-portas-um-classificado).
   *
   * `flatOverall` é a EXCEÇÃO Rei/Rainha: os "grupos" são rotativos de 4, então o ranking
   * geral é uma lista plana de verdade e não degenera. Fora dela, escopo Geral com 2+
   * linhas vindas de 2+ grupos DEGENERA (cada linha receberia 1 time só) → cai pra
   * por-grupo, que é o que produz chaves de verdade.
   *
   * ⛔ E `flatOverall` GRAVADO NUM DOC DE REI/RAINHA DE RODADA ÚNICA É LEGADO — vale
   * `false`. Mesma condição, mesmo motivo do `_mappingLegadoConfra` logo acima: com UMA
   * rodada os grupos NÃO rotacionam, então "1º do grupo" significa alguma coisa e o
   * compilador de hoje (format2.js) grava `scope:'per_group', flatOverall:false` pra esse
   * arranjo. Os docs criados ANTES dessa correção ficaram com `flatOverall:true` no disco
   * (é o caso do Confra, medido em 01/set/2026) — reinterpretar aqui é ler o legado pela
   * mesma régua que o resto do motor já lê.
   *
   * ⭐ DECISÃO REGISTRADA (01/set/2026): o campo é lido LITERALMENTE — "o ranking da fase
   * anterior é plano" — e não exige uma 2ª prova de que a fase anterior era Rei/Rainha.
   * Pode, porque quem escreve o campo é `format2.compileToPhases`, e ele só escreve `true`
   * quando `parceria === 'rei_rainha'` (duas ocorrências, ambas travadas por teste): num doc
   * gerado pelos seletores, `flatOverall:true` JÁ implica Rei/Rainha. Exigir um segundo sinal
   * significaria enfiá-lo em 3 call-sites, e um call-site que esquecesse de passá-lo
   * DESLIGARIA o achatamento em silêncio — falha pior que a que este bloco conserta. */
  function usaRankingGeral(scope, nLines, nGroups, flatOverall, prevRRRodadaUnica) {
    if (scope !== 'overall') return false;
    var flat = (flatOverall === true) && (prevRRRodadaUnica !== true);
    return flat || !((nLines || 0) >= 2 && (nGroups || 0) >= 2);
  }

  /* O MAPPING da transição — mesmo default nas duas portas.
   * ⛔ Aqui havia a SEGUNDA divergência do mesmo par (medida em 01/set/2026): sem
   * `source.mapping`, o pré-cheque assumia `rankTo:999` ("todos avançam") e o
   * materializador `rankTo:2` — 16 entrantes contra 8 no MESMO cenário. Quem manda é o
   * materializador, porque é ele que publica; o pré-cheque existe pra DESCREVER o que vai
   * nascer, então adota o default dele. (Config vinda dos seletores sempre traz mapping —
   * `format2.compileToPhases` grava; o default só alcança doc incompleto/legado.) */
  function mappingDaTransicao(cfg) {
    var src = (cfg && cfg.source) || {};
    return (src.mapping && src.mapping.length) ? src.mapping : [{ dest: 'main', rankFrom: 1, rankTo: 2 }];
  }

  /* ── OS OPTS DA TRANSIÇÃO, UM LUGAR SÓ ───────────────────────────────────────────────
   * Quem responde "quem classifica" são DUAS portas: `selectQualifiers` (o pré-cheque do
   * painel "promover linha") e `buildPhaseBrackets` (quem MATERIALIZA a fase). Cada uma
   * montava os opts à mão, e elas divergiam: o pré-cheque repassava `flatOverall`, o
   * materializador não. Medido no Confra (01/set/2026): pré-cheque via Ouro=1/Prata=1, a
   * fase nascia com 35/35. Com 35 (ímpar) o painel de promoção NÃO era oferecido, porque o
   * gate lia `size <= 1` — o organizador perdia a decisão sem nunca saber que existia.
   * Daqui pra frente as duas leem ESTA função: divergir exige editar um lugar só. */
  function optsDaTransicao(cfg, ctx) {
    ctx = ctx || {};
    var src = (cfg && cfg.source) || {};
    /* ⭐ o embaralhador da transição sai do PRNG da operação quando ela existe. Sem `det`,
     * `buildEntrantsByDest` cai no `_defaultShuffle` (Math.random), como sempre. */
    var _det = (cfg && cfg._det) || (ctx && ctx._det) || {};
    var _shuffleDet = _det.rnd ? function (arr) {
      var a = arr.slice();
      for (var i = a.length - 1; i > 0; i--) {
        var j = Math.floor(_det.rnd() * (i + 1));
        var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
      }
      return a;
    } : null;
    return {
      shuffle: _shuffleDet || undefined,
      perGroupQuota:src.perGroupQuota,
      scope: src.scope || 'per_group',
      lineAssignment: src.lineAssignment === 'rank_ranges' ? 'rank_ranges' : 'strategy',
      bestNextByGroup: src.bestNextByGroup || null,
      rankingBasis: src.rankingBasis || 'individual',
      flatOverall: src.flatOverall === true,
      includeInactive: (cfg && cfg._includeInactive) || null,
      promoteLines: (cfg && cfg._promoteLines) || 0,
      // A promoção compara DUPLAS, não pessoas. Estes valores pertencem ao torneio
      // (não à configuração persistida da fase), portanto chegam só pelo contexto.
      promotionTiebreakers: ctx.tiebreakers || (cfg && cfg._promotionTiebreakers) || null,
      promotionRankingPrimary: ctx.rankingPrimary || (cfg && cfg._promotionRankingPrimary) || 'points',
      promotionBirthByName: ctx.birthByName || (cfg && cfg._promotionBirthByName) || null,
      tieOrder: (cfg && cfg._tieOrder) || null,
      // quem chama é que sabe qual era a fase ANTERIOR; sem essa informação não se
      // reinterpreta nada (ver ehReiRainhaRodadaUnica).
      prevRRRodadaUnica: (ctx.prevRRRodadaUnica === true) || (cfg && cfg._prevRRRodadaUnica) === true
    };
  }

  function standingsDaFaseAnterior(g, t, tbOpts, isMonarch, phaseIdx) {
    if (!isMonarch) return _groupTeamStandings(g, Object.assign({}, tbOpts || {}, {
      tournament: t,
      advancedScoring: effectiveAdvancedScoring(t, phaseIdx != null ? phaseIdx : (t && t.currentPhaseIndex || 0))
    }));
    if (typeof window._computeMonarchStandings !== 'function') return (g && g.standings) || [];
    var ms = ((g && g.matches) || []).concat(
      ((g && g.rounds) || []).reduce(function (a, r) { return a.concat((r && r.matches) || []); }, []));
    var entrada = { players: (g && g.players) || [], matches: ms };
    // ⭐ só repassa o que EXISTE — campo ausente não vira `undefined` no objeto, pra o
    // leitor distinguir "não tem retrato" de "retrato vazio".
    if (g && Array.isArray(g.classifCongelada)) entrada.classifCongelada = g.classifCongelada;
    if (g && Array.isArray(g.playersUids)) entrada.playersUids = g.playersUids;
    if (g && Array.isArray(g.playersSlotIds)) entrada.playersSlotIds = g.playersSlotIds;
    // v4.1.70: pareamento POR PERFORMANCE usa os MESMOS pontos da tela — passa `t` pra
    // aplicar advancedScoring quando ligado (ordem = classificação exibida).
    return window._computeMonarchStandings(entrada, t, (g && g.category) || null);
  }

  // A fase configurada prevalece sobre o topo, inclusive quando desliga PA.
  // Torneios sem fases mantêm a configuração única do torneio.
  function effectiveAdvancedScoring(t, phaseIndex) {
    if (!t || !Array.isArray(t.phases) || !t.phases.length) return (t && t.advancedScoring) || null;
    var ph = t.phases[phaseIndex || 0] || t.phases[0] || {};
    return (ph.advancedScoring && typeof ph.advancedScoring === 'object') ? ph.advancedScoring : null;
  }

  function buildEntrantsByDest(prevGroups, mapping, fixedPairs, computeStandings, pairingStrategy, opts) {
    opts = opts || {};
    var scope = opts.scope || 'per_group';
    var basis = opts.rankingBasis || 'individual';
    var shuffle = opts.shuffle || _defaultShuffle;
    // ⭐ o legado da Confra é reinterpretado AQUI, uma vez só, antes de qualquer uso do
    // mapping — assim `byDest`, `destKeys` e a profundidade enxergam todos a mesma faixa.
    mapping = _mappingLegadoConfra(mapping, fixedPairs, opts.prevRRRodadaUnica) || mapping;
    var byDest = {};
    mapping.forEach(function (mp) { if (!byDest[mp.dest]) byDest[mp.dest] = []; });

    // v2.7.15: distribuição DIRIGIDA PELA ESTRATÉGIA. Forma os times (duplas ou
    // indivíduos) de um POOL de classificados e distribui nas N linhas EM ORDEM.
    // O destino da dupla vem da ESTRATÉGIA + ordem, não mais da faixa de rank:
    //   • 'top' (Performance): duplas adjacentes 1+2, 3+4… (fortes primeiro) →
    //     tiered: as duplas mais fortes na linha 0 (Ouro), as fracas na linha 1.
    //   • 'balanced' (Equilíbrio): duplas 1+último, 2+penúltimo (forte+fraco) →
    //     distribuídas em ordem (1+4→linha0, 2+3→linha1).
    //   • 'draw_among' (Sorteio): embaralha, pareia adjacente, distribui em ordem.
    // keep (duplas já formadas) passa direto, distribuído tiered.
    var unpaired = new Map();
    function routeGroup(pool, destinations) {
      if (opts.perGroupQuota && fixedPairs && pool.length % 2 && basis !== 'team' && !_isTeamEntry(pool[0])) {
        var key = destinations.join('|'), pending = unpaired.get(key) || [];
        pending.push(pool[pool.length - 1]);
        unpaired.set(key,pending);
        pool = pool.slice(0,-1);
      }
      _distributePool(pool,destinations);
    }
    function finishPairing() {
      unpaired.forEach(function (pool,key) {
        if (pool.length % 2) throw new Error('O corte deixa um classificado sem parceiro.');
        _distributePool(pool,key.split('|'));
      });
    }
    function _distributePool(pool, destKeys) {
      var nLines = destKeys.length;
      if (!pool || !pool.length || !nLines) return;
      var alreadyTeams = (basis === 'team' || _isTeamEntry(pool[0]));

      // ── Cabeças de chave (v2.7.17): espalha os N melhores 1 por linha (cabeça =
      // topo da chave → só se cruzam tarde) e SORTEIA o resto entre as linhas.
      //   • dupla já formada (fase anterior c/ dupla fixa): cabeças = N melhores
      //     DUPLAS; demais duplas sorteadas.
      //   • indivíduos + duplas fixas nesta fase: cabeças = N melhores JOGADORES;
      //     o parceiro de cada cabeça E as demais duplas são sorteados.
      //   • indivíduos sem duplas: cabeças = N melhores; resto sorteado.
      if (pairingStrategy === 'seed') {
        var seedTeams, restTeams, i2;
        if (alreadyTeams) {
          var tms = pool.map(function (s) { return _asTeam(s); });
          seedTeams = tms.slice(0, nLines);
          restTeams = shuffle(tms.slice(nLines));
        } else if (fixedPairs) {
          var seedsInd = pool.slice(0, nLines);
          var poolRest = shuffle(pool.slice(nLines));
          seedTeams = seedsInd.map(function (s) { var p = poolRest.shift(); return mkTeam(p ? [s, p] : [s]); });
          restTeams = [];
          for (i2 = 0; i2 < poolRest.length; i2 += 2) restTeams.push(mkTeam(poolRest.slice(i2, i2 + 2)));
        } else {
          var ind = pool.map(function (s) { return mkTeam([s]); });
          seedTeams = ind.slice(0, nLines);
          restTeams = shuffle(ind.slice(nLines));
        }
        seedTeams.forEach(function (tm, k) { byDest[destKeys[k % nLines]].push(tm); }); // 1 cabeça por linha, no topo
        restTeams.forEach(function (tm, idx) { byDest[destKeys[idx % nLines]].push(tm); });
        return;
      }

      // ── keep (duplas já formadas, estratégia não-seed): distribui tiered ──
      if (alreadyTeams) {
        pool.forEach(function (s, k) {
          var ln = Math.min(Math.floor(k * nLines / pool.length), nLines - 1);
          byDest[destKeys[ln]].push(_asTeam(s));
        });
        return;
      }
      // ── forma times por estratégia (top/balanced/draw) e distribui tiered ──
      var teams = [];
      if (!fixedPairs) {
        teams = pool.map(function (s) { return mkTeam([s]); });
      } else if (pairingStrategy === 'draw_among') {
        var l = shuffle(pool.slice());
        for (var i = 0; i < l.length; i += 2) teams.push(mkTeam(l.slice(i, i + 2)));
      } else if (pairingStrategy === 'balanced') {
        var lo = 0, hi = pool.length - 1;
        while (lo < hi) { teams.push(mkTeam([pool[lo], pool[hi]])); lo++; hi--; }
        if (lo === hi) teams.push(mkTeam([pool[lo]]));
      } else { // 'top'/'performance'
        for (var j = 0; j < pool.length; j += 2) teams.push(mkTeam(pool.slice(j, j + 2)));
      }
      var per = Math.max(Math.ceil(teams.length / nLines), 1);
      teams.forEach(function (tm, k) {
        var ln = Math.min(Math.floor(k / per), nLines - 1);
        byDest[destKeys[ln]].push(tm);
      });
    }

    // v2.7.15/17: profundidade (quantos avançam) = maior rankTo do mapping
    // (>=999 ou ausente = todos). O destino (linha) vem da ESTRATÉGIA, não da faixa.
    var destKeys = mapping.map(function (mp) { return mp.dest; });
    var maxRankTo = mapping.reduce(function (mx, mp) { return Math.max(mx, parseInt(mp.rankTo, 10) || 0); }, 0);
    // A regra mora em `usaRankingGeral` (logo acima) — é a MESMA que a tela lê pra decidir
    // se mostra a classificação geral. Aqui só se pergunta.
    var _useOverall = usaRankingGeral(scope, destKeys.length, (prevGroups || []).length,
      opts.flatOverall, opts.prevRRRodadaUnica);
    // v4.4.110: INATIVOS "incluídos" (opts.includeInactive = objetos de participante).
    // Entram POR CLASSIFICAÇÃO — a MESMA régua dos ativos. Não jogaram → 0 pts naquelas
    // rodadas; quem jogou antes guarda os pontos. Ver project_phase_inactive_resolution.
    var _ina = (opts.includeInactive || []).filter(Boolean);
    // Contrato novo: o organizador pode atribuir faixas de colocação a cada
    // linha. O recorte acontece ANTES da formação das duplas; assim 1º+2º
    // nunca acaba misturado com 3º+4º por uma redistribuição posterior.
    // Ausência de lineAssignment mantém exatamente a distribuição histórica.
    if (opts.lineAssignment === 'rank_ranges') {
      function routeRanges(standings) {
        mapping.forEach(function (mp) {
          var from = Math.max(1, parseInt(mp.rankFrom, 10) || 1);
          var to = Math.max(from, parseInt(mp.rankTo, 10) || from);
          routeGroup(standings.slice(from - 1, to >= 999 ? undefined : to), [mp.dest]);
        });
      }
      if (_useOverall) routeRanges(_globalStandings(prevGroups || [], computeStandings, opts));
      else (prevGroups || []).forEach(function (g) { routeRanges(computeStandings(g) || []); });
      if (_ina.length) {
        var lowest = _lowestDestKey(byDest);
        if (lowest) {
          var step = fixedPairs ? 2 : 1;
          for (var ii = 0; ii < _ina.length; ii += step) {
            byDest[lowest].push(mkTeam(_ina.slice(ii, ii + step).map(function (p) {
              return { name: (p && (p.displayName || p.name)) || '', uid: p && p.uid,
                manualParticipantId: p && p.manualParticipantId };
            })));
          }
        }
      }
      finishPairing();
      if (pairingStrategy === 'top') _ordenaDuplasPorMeritoCombinado(byDest, opts);
      return byDest;
    }
    if (_useOverall) {
      // ESCOPO GERAL: monta um grupo SINTÉTICO só com os inativos + TODOS os jogos da
      // fase, e joga no _globalStandings — assim eles são ranqueados junto com todo mundo
      // (0 pts cai embaixo naturalmente; com pontos, pode SUBIR). Nunca destino fixo.
      var _pgForGlobal = prevGroups || [];
      if (_ina.length) {
        var _allMs = [];
        (prevGroups || []).forEach(function (g) {
          (g.matches || []).forEach(function (m) { _allMs.push(m); });
          (g.rounds || []).forEach(function (r) { (r.matches || []).forEach(function (m) { _allMs.push(m); }); });
        });
        var _inaNames = _ina.map(function (p) { return (p && (p.displayName || p.name)) || ''; }).filter(Boolean);
        _pgForGlobal = (prevGroups || []).concat([{ name: '__inativos__', players: _inaNames, matches: _allMs }]);
      }
      var global = _globalStandings(_pgForGlobal, computeStandings, opts);
      var gdepth = (maxRankTo >= 999 || maxRankTo <= 0) ? global.length : Math.min(maxRankTo, global.length);
      _distributePool(global.slice(0, gdepth), destKeys);
    } else {
      var _nextCandidates = [];
      (prevGroups || []).forEach(function (g) {
        var standings = computeStandings(g) || [];
        var depth = (maxRankTo >= 999 || maxRankTo <= 0) ? standings.length : Math.min(maxRankTo, standings.length);
        routeGroup(standings.slice(0, depth), destKeys);
        if (opts.bestNextByGroup && standings[depth]) {
          _nextCandidates.push({ entry: standings[depth], groupIndex: _nextCandidates.length,
            played: Number(standings[depth].played || 0) });
        }
      });
      finishPairing();
      var _bestNext = opts.bestNextByGroup;
      if (_bestNext && Number(_bestNext.count) > 0) {
        if (['points_per_game', 'win_rate', 'total_points'].indexOf(_bestNext.metric) < 0) {
          throw new Error('Critério das vagas extras inválido.');
        }
        if (!byDest[_bestNext.dest]) throw new Error('Destino das vagas extras não pertence às chaves configuradas.');
        if (_nextCandidates.length < Number(_bestNext.count)) throw new Error('Não há colocados seguintes suficientes para as vagas extras.');
        if (_bestNext.metric === 'total_points' && _nextCandidates.some(function (x) {
          return x.played !== _nextCandidates[0].played;
        })) throw new Error('Pontos totais entre grupos exigem o mesmo número de jogos disputados.');
        function _metricCandidate(x) {
          var e = x.entry || {}, played = x.played;
          if (_bestNext.metric === 'win_rate') return played ? Number(e.wins || 0) / played : 0;
          var points = Number(e.points != null ? e.points : (e.advancedPoints != null ? e.advancedPoints : e.wins || 0));
          return _bestNext.metric === 'total_points' ? points : (played ? points / played : 0);
        }
        var cmpConfigured = _cmpConfigurado(), cmpStandard = _cmpCanonico();
        _nextCandidates.sort(function (a, b) {
          var d = _metricCandidate(b) - _metricCandidate(a);
          if (d) return d;
          if (cmpConfigured && Array.isArray(opts.promotionTiebreakers))
            d = cmpConfigured(a.entry, b.entry, { tiebreakers: opts.promotionTiebreakers,
              primaryField: ['games_diff', 'wins', 'criteria'].indexOf(opts.promotionRankingPrimary) >= 0 ? opts.promotionRankingPrimary : 'points',
              h2h: {}, birth: {}, ordem: {} });
          else if (cmpStandard) d = cmpStandard(a.entry, b.entry, false);
          if (d) return d;
          var order = opts.tieOrder || null;
          var ka = a.entry && (a.entry.uid ? 'uid:' + a.entry.uid : 'name:' + a.entry.name);
          var kb = b.entry && (b.entry.uid ? 'uid:' + b.entry.uid : 'name:' + b.entry.name);
          var pa = order && order[ka], pb = order && order[kb];
          if (pa && pb && pa.decisionId === pb.decisionId) return pa.rank - pb.rank;
          // Último desempate previsto: ordem dos grupos do sorteio original.
          return a.groupIndex - b.groupIndex;
        });
        _distributePool(_nextCandidates.slice(0, Number(_bestNext.count)).map(function (x) { return x.entry; }), [_bestNext.dest]);
      }
      // ESCOPO POR GRUPO: os inativos não pertencem a nenhum grupo → não há como entrar
      // na formação {1º,2º}/{3º,4º} de um grupo. Como são os piores classificados (0 pts),
      // entram como duplas entre si no FIM da PIOR linha. É a mesma consequência de
      // classificação — só que aqui não há caminho pra linha de cima (o dono confirmou:
      // "aqui não ocorreria por ser formada a dupla dentro de cada grupo").
      if (_ina.length) {
        var _lo = _lowestDestKey(byDest);
        if (_lo) {
          if (!byDest[_lo]) byDest[_lo] = [];
          var _members = _ina.map(function (p) {
            return { name: (p && (p.displayName || p.name)) || '', uid: p && p.uid, manualParticipantId: p && p.manualParticipantId };
          }).filter(function (m) { return m.name; });
          var _step = (fixedPairs ? 2 : 1);
          for (var _k = 0; _k < _members.length; _k += _step) byDest[_lo].push(mkTeam(_members.slice(_k, _k + _step)));
        }
      }
      // ⭐ CABEÇAS DE CHAVE: a linha sai daqui na ordem dos GRUPOS (A, B, C…), que é ordem
      // de sorteio, não de mérito. Em Performance ('top'), a campanha que semeia é a da
      // DUPLA: soma de vitórias, saldo de games e os desempates escolhidos pelo organizador.
      // O adaptador transforma essa lista em espelho 1×N, afastando as melhores até as
      // rodadas finais. Em Equilíbrio a ordem carrega forte+fraco, e em Sorteio a ordem É
      // o sorteio — reordenar destruiria os dois.
      if (pairingStrategy === 'top') _ordenaDuplasPorMeritoCombinado(byDest, opts);
    }
    // v4.4.111: PROMOVER LINHA — sobe os N MELHORES da pior linha pra melhor, rebalanceando
    // o resto (cima +N, baixo −N). Depois, as duas linhas são semeadas de novo pela MESMA
    // campanha combinada: a promovida não recebe uma posição arbitrária na Ouro. Se ainda
    // sobrar degrau de potência de 2, o organizador resolve no painel
    // normal (BYE/repescagem). Nunca esvazia a linha de baixo (guard length>1).
    var _promote = parseInt(opts.promoteLines, 10) || 0;
    if (_promote > 0) {
      var _hiK = _highestDestKey(byDest), _loK2 = _lowestDestKey(byDest);
      if (_hiK && _loK2 && _hiK !== _loK2 && Array.isArray(byDest[_loK2]) && Array.isArray(byDest[_hiK])) {
        for (var _pm = 0; _pm < _promote && byDest[_loK2].length > 1; _pm++) {
          // Ordenar uma cópia nos dá a melhor dupla e a removemos do array original.
          var _rankingPromocao = {}; _rankingPromocao[_loK2] = byDest[_loK2].slice();
          _ordenaDuplasPorMeritoCombinado(_rankingPromocao, opts);
          var _duplaPromovida = _rankingPromocao[_loK2][0];
          var _idxPromovida = byDest[_loK2].indexOf(_duplaPromovida);
          if (_idxPromovida >= 0) byDest[_loK2].splice(_idxPromovida, 1);
          // Fato de ENTRADA da chave. O gerador copia a marca para o primeiro jogo; as
          // vitórias seguintes não levam a etiqueta adiante (mesma regra visual da REP).
          if (_duplaPromovida) {
            _duplaPromovida.promotedFromLower = true;
            _duplaPromovida.promotedFromDest = _loK2;
            byDest[_hiK].push(_duplaPromovida);
          }
        }
      }
    }
    // A promoção altera a composição da linha de cima. Reaplica a mesma régua que escolheu
    // a dupla promovida para que Ouro e Prata entreguem ao espelhamento cabeças coerentes.
    if (pairingStrategy === 'top') _ordenaDuplasPorMeritoCombinado(byDest, opts);
    return byDest;
  }

  // Gera uma chave de eliminatória simples a partir de uma lista de times semeada.
  // Seeding 1×N, 2×(N-1)… Quando NÃO é potência de 2, `resolution` decide como
  // resolver (canonização — espelha o painel da fase única):
  //   'bye' (default): padding com BYE até a potência ACIMA (cabeças folgam) — comportamento legado.
  //   'exclusion': corta os piores colocados até a potência ABAIXO → chave limpa.
  //   'playin': classificatória (round 0) entre os últimos → reduz pra potência abaixo;
  //             os melhores entram direto, os vencedores do play-in completam a chave.
  // v1.3.77: ÁRVORE MÍNIMA de eliminação a partir dos jogos da 1ª rodada (FONTE ÚNICA usada pelo
  // sorteio inicial playin E pela integração tardia). Regra do dono (matemática): NUNCA manda
  // repescado pra rodada seguinte enquanto há "a definir" na rodada; arredonda pra PAR puxando o
  // melhor derrotado (repFill srcRound = rodada-fonte) OU dando folga (useByes). O 3º lugar é
  // canônico: match isThirdPlace ligado pelos loserNextMatchId das 2 semis. Não força potência de 2.
  // `firstRound` = matches da 1ª rodada (round 0), cada um produz 1 vencedor. Muta `matches`.
  // REGRA DO DONO: o MELHOR derrotado pega a vaga que exige MENOS jogos até a final (avança mais);
  // repescar numa rodada mais baixa = mais jogos, então fica pros PIORES. Reordena o `rank` dos
  // repFill de uma MESMA rodada-fonte por ALTURA da rodada de DESTINO (rodada mais alta = menos jogos
  // = rank 0). Sem isto, o satout (rodada 0, mais jogos) pegava o rank 0 (melhor) — invertido.
  // Ver [[project_minimal_elim_formula_canon]]. Roda no fim de _buildMinimalTree (todos os caminhos).
  function _rankRepFillsByAdvancement(matches) {
    var bySrc = {};
    (matches || []).forEach(function (m) {
      if (!m || !Array.isArray(m.repFill)) return;
      m.repFill.forEach(function (rf) {
        if (!rf || !rf.tagRep) return; // só vagas que REPESCAM de verdade (sobem); chave inferior não
        var key = (rf.srcBracket || '') + '|' + rf.srcRound + '|' + (rf.cat == null ? '' : rf.cat);
        (bySrc[key] = bySrc[key] || []).push({ m: m, rf: rf });
      });
    });
    Object.keys(bySrc).forEach(function (key) {
      var list = bySrc[key];
      // v1.5.3: normaliza SEMPRE (inclusive vaga única) — os ranks são índices na lista de
      // derrotados AINDA NÃO repescados (o resolveRepFills filtra quem já subiu). Uma vaga
      // sobrevivente com rank 1 herdado apontava pra fora dessa lista encurtada e ficava
      // pendurada pra sempre (vaga morta medida em tests/draw-sweep-wo-late).
      // rodada de destino MAIOR (menos jogos até a final) primeiro → rank 0 (melhor derrotado).
      list.sort(function (a, b) { return (b.m.round || 0) - (a.m.round || 0); });
      list.forEach(function (item, i) { item.rf.rank = i; });
    });
  }
  function _buildMinimalTree(matches, firstRound, mkId, bracketKey, tierThird, useByes, rankBySrc, firstRoundNum) {
    var byeLabel = (typeof _t === 'function') ? _t('bui.byeLabel') : 'BYE (Avança Direto)';
    // rankBySrc[srcRound] = quantos repescados JÁ saíram dos derrotados daquela rodada (o próximo
    // pega o rank seguinte = 2º/3º melhor). Seed: o jogo do satout já usou o rank 0 da sua rodada.
    // firstRoundNum = nº da 1ª rodada (0 no sorteio inicial; pode ser >0 na integração tardia legada).
    rankBySrc = rankBySrc || {};
    firstRoundNum = firstRoundNum || 0;
    var prev = firstRound, roundNum = firstRoundNum + 1;
    var semisRound = (firstRound.length === 2) ? firstRound : null, finalMatch = null;
    while (prev.length > 1) {
      var _n = prev.length, _srcRound = roundNum - 1, _games = Math.ceil(_n / 2), next = [];
      for (var i = 0; i < _games; i++) { var nm = { id: mkId(), round: roundNum, bracket: bracketKey, p1: 'TBD', p2: 'TBD', winner: null }; matches.push(nm); next.push(nm); }
      for (var l = 0; l < _n; l++) { prev[l].nextMatchId = next[Math.floor(l / 2)].id; prev[l].nextSlot = (l % 2 === 0) ? 'p1' : 'p2'; }
      if (_n % 2 === 1) {
        var repM = next[_games - 1];
        if (useByes) { repM.p2 = byeLabel; repM.isBye = true; }
        else {
          var _rk = (rankBySrc[_srcRound] || 0); rankBySrc[_srcRound] = _rk + 1; // rank incremental por rodada-fonte
          repM.repFill = (Array.isArray(repM.repFill) ? repM.repFill : []).concat([{ slot: 'p2', srcBracket: bracketKey, srcRound: _srcRound, rank: _rk, tagRep: true }]);
          repM.isRepechageSlot = true;
        }
      }
      if (next.length === 1) { semisRound = prev; finalMatch = next[0]; }
      prev = next; roundNum++;
    }
    if (tierThird && semisRound && semisRound.length === 2 && finalMatch) {
      var third = { id: mkId(), round: finalMatch.round, bracket: bracketKey, isThirdPlace: true, p1: 'TBD', p2: 'TBD', winner: null };
      matches.push(third);
      semisRound[0].loserNextMatchId = third.id; semisRound[0].loserNextSlot = 'p1';
      semisRound[1].loserNextMatchId = third.id; semisRound[1].loserNextSlot = 'p2';
    }
    // melhor derrotado → vaga com menos jogos até a final (regra do dono). Reordena os ranks.
    _rankRepFillsByAdvancement(matches);
    return { finalId: prev[0] ? prev[0].id : null, totalRounds: roundNum - 1 };
  }
  if (typeof window !== 'undefined') window._buildMinimalElimTree = _buildMinimalTree;

  // v2.0.75: CONTADOR da eliminatória mínima — quantos jogos a repescagem gera pra N entrantes,
  // ANTES de existir chave. Quem pergunta é o painel de resolução (o organizador escolhe olhando
  // "quantos jogos / quanto tempo"). Não é uma 2ª fórmula: MONTA a árvore de verdade (descartável,
  // sem times) com o MESMO _buildMinimalTree do sorteio e conta os jogos. Espelha o que
  // _countRepechageDoubleElim (tournaments-draw.js) faz do lado da DUPLA eliminatória.
  // Sem 3º lugar e sem BYE — a conta é da CHAVE (pow2 → N−1: 8→7, 16→15, 64→63), e ninguém joga
  // um BYE. Ver [[project_minimal_elim_formula_canon]]: uma fórmula só, sempre a mesma.
  function _countMinimalElimGames(n) {
    n = parseInt(n, 10) || 0;
    if (n <= 1) return 0;
    // 1ª rodada do sorteio 'playin': ⌊n/2⌋ jogos reais + (n ímpar) o jogo do satout = ⌈n/2⌉.
    var matches = [], seq = 0, mkId = function () { return 'cnt' + (++seq); }, firstRound = [];
    for (var i = 0, g0 = Math.ceil(n / 2); i < g0; i++) {
      var m = { id: mkId(), round: 0, bracket: 'main', p1: 'TBD', p2: 'TBD', winner: null };
      matches.push(m); firstRound.push(m);
    }
    _buildMinimalTree(matches, firstRound, mkId, 'main', false, false, {}, 0);
    return matches.filter(function (mm) { return !mm.isBye && !mm.isThirdPlace; }).length;
  }
  if (typeof window !== 'undefined') window._countMinimalElimGames = _countMinimalElimGames;

  // v1.3.78: FÓRMULA DO BYE (própria, diferente da repescagem). A partir de W vencedores da 1ª
  // rodada: arredonda pra próxima POTÊNCIA DE 2 (T); as (T−W) FOLGAS vão pros MELHORES colocados
  // (semente 1×T → o topo pega o slot alto vazio = BYE). Chave pow2 limpa daí pra frente; semis
  // REAIS (2 jogos) → 3º lugar com 2 perdedores. Mesma fórmula do sorteio inicial bye (genTierBracket).
  function _buildByeTree(matches, firstRound, mkId, bracketKey, tierThird, firstRoundNum) {
    var byeLabel = (typeof _t === 'function') ? _t('bui.byeLabel') : 'BYE (Avança Direto)';
    firstRoundNum = firstRoundNum || 0;
    var W = firstRound.length;
    var pow = 1; while (pow < W) pow *= 2;   // próxima potência de 2 >= W
    var roundNum = firstRoundNum + 1;
    var r2 = [];
    for (var j = 0; j < pow / 2; j++) {
      var s1 = j, s2 = pow - 1 - j;           // semente 1×T: topo × base (base vazia = BYE)
      var m = { id: mkId(), round: roundNum, bracket: bracketKey, p1: 'TBD', p2: 'TBD', winner: null };
      if (s1 < W) { firstRound[s1].nextMatchId = m.id; firstRound[s1].nextSlot = 'p1'; } else { m.p1 = byeLabel; m.isBye = true; }
      if (s2 < W) { firstRound[s2].nextMatchId = m.id; firstRound[s2].nextSlot = 'p2'; } else { m.p2 = byeLabel; m.isBye = true; }
      matches.push(m); r2.push(m);
    }
    var prev = r2; roundNum++;
    var semisRound = (r2.length === 2) ? r2 : null, finalMatch = null;
    while (prev.length > 1) {
      var games = prev.length / 2, next = [];
      for (var i = 0; i < games; i++) { var nm = { id: mkId(), round: roundNum, bracket: bracketKey, p1: 'TBD', p2: 'TBD', winner: null }; matches.push(nm); next.push(nm); }
      for (var l = 0; l < prev.length; l++) { prev[l].nextMatchId = next[Math.floor(l / 2)].id; prev[l].nextSlot = (l % 2 === 0) ? 'p1' : 'p2'; }
      if (next.length === 1) { semisRound = prev; finalMatch = next[0]; }
      prev = next; roundNum++;
    }
    if (tierThird && semisRound && semisRound.length === 2 && finalMatch) {
      var third = { id: mkId(), round: finalMatch.round, bracket: bracketKey, isThirdPlace: true, p1: 'TBD', p2: 'TBD', winner: null };
      matches.push(third);
      semisRound[0].loserNextMatchId = third.id; semisRound[0].loserNextSlot = 'p1';
      semisRound[1].loserNextMatchId = third.id; semisRound[1].loserNextSlot = 'p2';
    }
    return { finalId: prev[0] ? prev[0].id : null, totalRounds: roundNum - 1 - firstRoundNum };
  }
  if (typeof window !== 'undefined') window._buildByeElimTree = _buildByeTree;

  function genTierBracket(teams, bracketKey, idPrefix, resolution, tierThird, seedMode) {
    teams = teams || [];
    resolution = resolution || 'bye';
    // v4.4.x: seedMode = REGRA GERAL do torneio (cabeças de chave × equilíbrio dos
    // confrontos). 'seed' (default) = espelho 1×N (cabeças protegidas); 'balanced' =
    // colocações adjacentes (1×2, 3×4…) — jogos parelhos desde a R1. Só afeta o caminho
    // padrão (bye/pow2 e o pós-corte de exclusão/espera); a repescagem (playin) tem
    // semeadura própria (todos jogam a R1) e ignora o modo.
    seedMode = (seedMode === 'balanced') ? 'balanced' : 'seed';
    var n = teams.length;
    if (n === 0) return { matches: [], finalMatchId: null, soleWinner: null };
    if (n === 1) return { matches: [], finalMatchId: null, soleWinner: teams[0].displayName };

    var counter = 0;
    function mkId() { return idPrefix + '-' + (counter++); }
    var matches = [];

    // v2.8.14: disputa de 3º/4º POR LINHA — os 2 perdedores das semifinais (round
    // totalR-1, que tem exatamente 2 jogos) jogam pela 3ª colocação. Sai 1 jogo,
    // numerado logo ANTES da final. Só quando há semifinais (chave ≥ 4). O loser de
    // cada semi é roteado via loserNextMatchId/loserNextSlot (já tratado no _advanceWinner).
    function _addTierThird(rmap, totalR) {
      if (!tierThird || totalR < 2) return null;
      var semis = rmap[totalR - 1];
      if (!semis || semis.length !== 2) return null;
      var third = { id: mkId(), round: totalR, bracket: bracketKey, isThirdPlace: true, p1: 'TBD', p2: 'TBD', winner: null };
      matches.push(third);
      semis[0].loserNextMatchId = third.id; semis[0].loserNextSlot = 'p1';
      semis[1].loserNextMatchId = third.id; semis[1].loserNextSlot = 'p2';
      return third;
    }

    var isPow2 = (n & (n - 1)) === 0;
    var lo = 1; while (lo * 2 <= n) lo *= 2; // maior potência de 2 <= n

    // EXCLUSÃO / LISTA DE ESPERA — corta os piores até a potência abaixo (chave
    // limpa, sem BYE). 'exclusion' descarta; 'standby' GUARDA os cortados (vão pra
    // lista de espera — disponíveis pra substituir num W.O.).
    var waitlistTeams = [];
    if (!isPow2 && (resolution === 'exclusion' || resolution === 'standby')) {
      if (resolution === 'standby') waitlistTeams = teams.slice(lo);
      teams = teams.slice(0, lo); n = lo; isPow2 = true;
    }

    // REPESCAGEM (v2.7.69) — substitui o antigo "play-in" (que era BYE disfarçado:
    // os melhores entravam de graça). Agora TODOS jogam a R1 (round 0). O PIOR
    // colocado fica de fora se n é ímpar e disputa a repescagem. Os g=floor(n/2)
    // vencedores entram na chave de T (=lo) como sementes ALTAS; as (T-g) vagas
    // restantes são preenchidas pelos MELHORES PERDEDORES (rankeados pela R1 +
    // critérios de desempate) como sementes BAIXAS. A escolha dos perdedores só dá
    // pra fazer DEPOIS da R1 → as vagas nascem como repFill (vaga de repescagem) e são
    // preenchidas por window._resolveRepFills quando a R1 fecha (no _advanceWinner).
    if (!isPow2 && resolution === 'playin') {
      // v1.3.77: repescagem MÍNIMA (regra do dono). O satout (a ímpar) joga contra UM repescado
      // (melhor derrotado da 1ª rodada) — NÃO manda repescados diretos pra rodada seguinte. Os
      // g vencedores + o vencedor do jogo do satout vão à árvore MÍNIMA (_buildMinimalTree):
      // 11 equipes → R0:6 (5 reais + jogo do satout), R1:3, semis:2 (3 venc + 1 repescado), final.
      // Antes fazia pow2 (T=lo, repescados diretos) → over-repescagem + conflito com o tardio.
      var g = Math.floor(n / 2);
      var hasSat = (n % 2) === 1;
      var satTeam = hasSat ? teams[n - 1] : null;                 // pior semente fica de fora
      var playing = hasSat ? teams.slice(0, n - 1) : teams.slice();
      var firstRound = [];
      // 1ª rodada: g jogos reais (round 0), semente 1×2g, 2×(2g-1)…
      for (var gi = 0; gi < g; gi++) {
        var ra = playing[gi], rb = playing[playing.length - 1 - gi];
        var rm = { id: mkId(), round: 0, bracket: bracketKey, isPhaseRepR1: true,
          p1: ra.displayName, p2: rb.displayName, team1Obj: ra, team2Obj: rb,
          p1Seed: gi, p2Seed: (playing.length - 1 - gi), winner: null };
        firstRound.push(rm); matches.push(rm);
      }
      // jogo do satout: satout × MELHOR derrotado da 1ª rodada (repFill srcRound 0, rank 0). UM repescado.
      var _rankSeed = {};
      if (hasSat) {
        var repGame = { id: mkId(), round: 0, bracket: bracketKey, isPhaseRepGame: true,
          p1: satTeam.displayName, team1Obj: satTeam, p2: 'TBD', winner: null,
          repFill: [{ slot: 'p2', srcBracket: bracketKey, srcRound: 0, rank: 0, tagRep: true }] };
        matches.push(repGame); firstRound.push(repGame);
        _rankSeed[0] = 1; // o satout já consumiu o rank 0 dos derrotados da round 0
      }
      var _mt = _buildMinimalTree(matches, firstRound, mkId, bracketKey, tierThird, false, _rankSeed);
      return { matches: matches, finalMatchId: _mt.finalId, soleWinner: null, totalRounds: _mt.totalRounds, waitlist: [] };
    }

    var slots = teams.map(function (tm) { return { team: tm }; });

    var pow = 1; while (pow < slots.length) pow *= 2; // 'bye' → pow > n; senão pow == lo
    var totalRounds = Math.round(Math.log(pow) / Math.log(2));

    // v4.4.x: pareamento da R1 conforme seedMode.
    //   'seed' (Cabeças de chave): espelho 1×N — o melhor pega o pior, o 2º o penúltimo…;
    //     os BYEs (fora de pow2) caem sobre os melhores colocados (folga merecida) e os
    //     cabeças só se cruzam nas fases finais.
    //   'balanced' (Equilíbrio dos confrontos): colocações ADJACENTES (1×2, 3×4…) — jogos
    //     parelhos desde a R1, sem proteger os melhores. Os BYEs vão pros melhores; o
    //     restante pareia adjacente por rank. Mesmo nº de jogos (pow/2) → árvore idêntica.
    var _r1Pairs = [];
    if (seedMode === 'balanced') {
      var _byeN = pow - slots.length;
      for (var _bi = 0; _bi < _byeN; _bi++) _r1Pairs.push([slots[_bi] || null, null]);
      var _restS = slots.slice(_byeN);
      for (var _rj = 0; _rj + 1 < _restS.length; _rj += 2) _r1Pairs.push([_restS[_rj], _restS[_rj + 1]]);
      if (_restS.length % 2 === 1) _r1Pairs.push([_restS[_restS.length - 1], null]); // guarda (2n-pow é par → não ocorre)
    } else {
      for (var _si = 0; _si < pow / 2; _si++) _r1Pairs.push([slots[_si] || null, slots[pow - 1 - _si] || null]);
    }

    var roundsMap = {};
    var r1 = [];
    for (var i = 0; i < _r1Pairs.length; i++) {
      var s1 = _r1Pairs[i][0], s2 = _r1Pairs[i][1];
      var t1 = (s1 && s1.team) ? s1.team : null, t2 = (s2 && s2.team) ? s2.team : null;
      var pi1 = (s1 && s1.fromPlayIn) ? s1.fromPlayIn : null, pi2 = (s2 && s2.fromPlayIn) ? s2.fromPlayIn : null;
      var isBye = !s1 || !s2;
      var p1 = t1 ? t1.displayName : (pi1 ? 'TBD' : 'BYE');
      var p2 = t2 ? t2.displayName : (pi2 ? 'TBD' : 'BYE');
      var m = {
        id: mkId(), round: 1, bracket: bracketKey, p1: p1, p2: p2,
        winner: isBye ? (s1 ? p1 : (s2 ? p2 : null)) : null, isBye: isBye
      };
      if (t1) m.team1Obj = t1; if (t2) m.team2Obj = t2;
      // A promoção é uma condição de entrada, não uma propriedade eterna da dupla.
      // Portanto o marcador vive no SLOT do jogo inicial, como pXFromRepechage.
      if (t1 && t1.promotedFromLower) m.p1PromotedFromLower = true;
      if (t2 && t2.promotedFromLower) m.p2PromotedFromLower = true;
      r1.push(m); matches.push(m);
      if (pi1) { pi1.nextMatchId = m.id; pi1.nextSlot = 'p1'; }
      if (pi2) { pi2.nextMatchId = m.id; pi2.nextSlot = 'p2'; }
    }
    roundsMap[1] = r1;

    for (var r = 2; r <= totalRounds; r++) {
      var prev = roundsMap[r - 1];
      var cnt = prev.length / 2;
      roundsMap[r] = [];
      for (var j = 0; j < cnt; j++) {
        var mm = { id: mkId(), round: r, bracket: bracketKey, p1: 'TBD', p2: 'TBD', winner: null };
        roundsMap[r].push(mm); matches.push(mm);
      }
      prev.forEach(function (pm, idx) {
        var nm = roundsMap[r][Math.floor(idx / 2)];
        pm.nextMatchId = nm.id;
        pm.nextSlot = (idx % 2 === 0) ? 'p1' : 'p2';
      });
    }

    // Propaga BYEs da R1 para o slot correspondente da R2
    if (totalRounds >= 2) {
      r1.forEach(function (m) {
        if (m.isBye && m.winner && m.nextMatchId) {
          var nm = matches.filter(function (x) { return x.id === m.nextMatchId; })[0];
          // v2.8.87: marca pXFromBye no slot que recebeu o vencedor do BYE → a chave
          // mostra a tag âmbar "BYE" SÓ nessa rodada (some quando avança por vitória).
          if (nm) {
            if (m.nextSlot === 'p1') { nm.p1 = m.winner; nm.p1FromBye = true; }
            else { nm.p2 = m.winner; nm.p2FromBye = true; }
          }
        }
      });
    }

    _addTierThird(roundsMap, totalRounds);
    var finalMatchId = roundsMap[totalRounds][0].id;
    return { matches: matches, finalMatchId: finalMatchId, soleWinner: null, totalRounds: totalRounds, waitlist: waitlistTeams };
  }

  var DEST_BRACKET = { upper: 'gold', lower: 'silver', main: 'main', line3: 'line3', line4: 'line4' };
  function markFinalSeries(matches, finalId, count) {
    if (!(count > 1) || !finalId) return;
    var final = (matches || []).filter(function (m) { return m && m.id === finalId && !m.isBye; })[0];
    if (!final) return;
    final.seriesBestOf = count;
    final.seriesRootId = final.id;
    final.seriesGameNumber = 1;
  }
  // v2.6.79: sem rótulos Ouro/Prata hardcoded — o nome de cada linha/chave vem do
  // que o organizador digitou (mapping[].label); fallback genérico "Chave N".
  var DEST_LABEL = { main: 'Eliminatória' };

  // Liga o match final de uma chave (tier) à grande final (vencedor) e à disputa
  // de 3º/4º (perdedor). Se a chave tem 1 time só (soleWinner), preenche direto.
  function linkTierToFinal(tier, gf, gfSlot, third, thirdSlot, allMatches) {
    if (!tier) return;
    if (tier.soleWinner) {
      if (gf) gf[gfSlot] = tier.soleWinner;
      return;
    }
    if (!tier.finalMatchId) return;
    var fm = allMatches.filter(function (x) { return x.id === tier.finalMatchId; })[0];
    if (!fm) return;
    if (gf) { fm.nextMatchId = gf.id; fm.nextSlot = gfSlot; }
    if (third) { fm.loserNextMatchId = third.id; fm.loserNextSlot = thirdSlot; }
  }

  // Monta TODAS as chaves de uma fase a partir dos grupos da fase anterior.
  // Devolve { matches:[...], tiers:{dest:res}, converge:{gf,third} }.
  function buildPhaseBrackets(prevGroups, phaseCfg, computeStandings, idPrefix, det) {
    det = det || (phaseCfg && phaseCfg._det) || {};
    // O nome exibido da fase é livre e não identifica partidas. Todos os
    // chamadores de produção fornecem um prefixo estrutural estável.
    if (!idPrefix) throw new Error('Prefixo estável de IDs obrigatório para gerar a chave.');
    idPrefix = String(idPrefix).replace(/[^A-Za-z0-9_-]+/g, '_') || 'ph-x';
    var mapping = mappingDaTransicao(phaseCfg);
    var fixedPairs = phaseCfg ? (phaseCfg.fixedPairs !== false) : true;
    var pairingStrategy = (phaseCfg && phaseCfg.pairingStrategy) || 'top';
    var bracketSeeding = (phaseCfg && ['balanced', 'draw'].indexOf(phaseCfg.bracketSeeding) >= 0)
      ? phaseCfg.bracketSeeding : 'seed';

    // v4.4.110: inativos "incluídos" (phaseCfg._includeInactive) entram POR CLASSIFICAÇÃO
    // dentro de buildEntrantsByDest — escopo geral ranqueia junto; por-grupo cai na pior
    // linha. Ver project_phase_inactive_resolution.
    // ⭐ OS MESMOS OPTS DO PRÉ-CHEQUE (`selectQualifiers`) — montados por `optsDaTransicao`,
    // não à mão. Enquanto eram dois blocos parecidos, o `flatOverall` chegava num e no
    // outro não, e o painel de promoção decidia sobre um conjunto que não era este.
    var byDest = phaseCfg && phaseCfg._entrantsByDest || buildEntrantsByDest(prevGroups, mapping, fixedPairs, computeStandings, pairingStrategy,
      optsDaTransicao(phaseCfg, null));

    // v4.1.29: DUPLA ELIMINATÓRIA CLÁSSICA como fase (pedido do dono: "escolhi dupla
    // eliminatória e parece simples"). Linha ÚNICA ('main', sem Ouro/Prata) + formato dupla
    // → gera SÓ a R1 do upper (pares na ordem semeada) + sinaliza needsDoubleElim; o upper
    // R2+, o lower e a grande final são montados por _buildDoubleElimBracket (phase-aware),
    // chamado no advanceMultiPhase após storePhase. (Duas linhas Ouro/Prata continua sendo
    // a semântica de "chaves independentes que convergem" — só a linha única vira clássica.)
    var _duplaClassic = !!(phaseCfg && ((phaseCfg.elimination && phaseCfg.elimination.bracketType === 'double') ||
      (phaseCfg.kind !== 'elimination' && (phaseCfg.formatCode === 'elim_dupla' || /dupla/i.test(String(phaseCfg.format || '')))))) &&
      byDest.main && !byDest.upper && !byDest.lower;
    if (_duplaClassic) {
      // Fonte única compartilhada com a Fase 0 (_genElimFromPool) — inclui a repescagem
      // (playin) fora de potência de 2. Ver _duplaR1FromPool / project_dupla_elim_repechage.
      // MESMO motor da Fase 0 (_genElimFromPool → _genElimFromChaves): a chave
      // inteira (superior + inferior + grande final) sai de chave(N, 'dupla').
      // Um gerador só nos dois caminhos — é o que tests/phase-identity trava.
      return _genElimFromChaves(byDest.main, phaseCfg, idPrefix, true);
    }

    var allMatches = [];
    var tiers = {};
    var phaseWaitlist = []; // v2.7.25: cortados que vão pra lista de espera (resolution 'standby')
    // ordem estável: upper(Ouro) antes de lower(Prata)
    var destOrder = ['upper', 'lower', 'main'].filter(function (d) { return byDest[d] && byDest[d].length; });
    Object.keys(byDest).forEach(function (d) { if (byDest[d] && byDest[d].length && destOrder.indexOf(d) === -1) destOrder.push(d); });

    // v2.8.14: 3º/4º POR LINHA só quando a linha é INDEPENDENTE (sem grande final).
    // Com convergência (grande final entre 2/4 linhas), o 3º/4º é o do nível da
    // convergência (perdedores das finais das linhas), não interno a cada linha.
    var _wgf = phaseCfg ? (phaseCfg.grandFinal !== false) : true;
    // Só fases compiladas a partir da intenção explícita Super 8/Fast 8
    // podem omitir a disputa. A flag legada isolada continua sem efeito.
    var _wth = _thirdPlaceAllowed(phaseCfg);
    // Com três linhas há só uma semifinal na convergência: não existem dois
    // perdedores de semifinais para formar 3º/4º geral. Cada linha conserva
    // sua própria disputa de 3º/4º.
    var _tierThird = _wth && !(_wgf && (destOrder.length === 2 || destOrder.length >= 4));

    destOrder.forEach(function (dest) {
      var bracketKey = DEST_BRACKET[dest] || dest;
      // v2.7.23: resolução de potência-de-2 escolhida pelo organizador (uma só pra
      // todas as linhas). Default 'bye' = comportamento legado. Setado pelo painel.
      // Resolução de pow2 é da LÓGICA, não do organizador (menor intervenção):
      // phaseCfg.bracketResolution é ignorado, como na Fase 0.
      /* ⛔⛔ A POLÍTICA DA CHAVE TAMBÉM PASSA AQUI — achado na 2ª revisão do plano do bloco 7, e é o
       * MESMO erro meu duas vezes seguidas. Eu já havia consertado o caminho direto e deixei ESTE:
       * as chaves POR LINHA/CATEGORIA nasciam com `{ thirdPlace }` e mais nada, então um torneio com
       * linha Ouro e Prata ignorava a escolha do organizador e desenhava repescagem — inclusive no
       * vendor que a Cloud Function do sorteio roda.
       * ⚠️ `bracketResolution` da fase continua IGNORADO de propósito (resolução de pow2 é da lógica,
       * não do organizador). Não confundir: aquilo é outra coisa, e o comentário acima explica.
       * [[feedback_enumerar_todos_os_caminhos_antes_de_dar_por_pronto]] — terceira vez nesta leva. */
      var res = _genElimFromChaves(byDest[dest],
        { _terceiroNestaChave: _tierThird, politicaDaChave: (phaseCfg && phaseCfg.politicaDaChave) || null,
          source: phaseCfg && phaseCfg.source,
          bracketSeeding: bracketSeeding,
          _det: det,
          _prepareSurplusDecision: phaseCfg && phaseCfg._prepareSurplusDecision,
          _surplusPhaseIndex: phaseCfg && phaseCfg._surplusPhaseIndex,
          _surplusCategory: phaseCfg && phaseCfg._surplusCategory },
        idPrefix + '-' + bracketKey, false, bracketKey);
      // Nome da chave = o que o ORGANIZADOR digitou (mapping[].label). Sem nome, com 2+ chaves →
      // default POSICIONAL "Chave N" (ordem da chave). NUNCA Ouro/Prata (exemplo ≠ regra,
      // feedback_dont_canonize_examples). Com 1 chave só e SEM nome custom → NÃO grava tierLabel:
      // o inscrito não vê rótulo de chave (igual categoria única). O organizador renomeia quando quiser.
      var _mp = mapping.filter(function (m) { return m.dest === dest; })[0];
      var _custom = (_mp && _mp.label) ? String(_mp.label).trim() : '';
      var _label = _custom || (destOrder.length > 1 ? (DEST_LABEL[dest] || ('Chave ' + (destOrder.indexOf(dest) + 1))) : '');
      if (_label) res.matches.forEach(function (m) { m.tierLabel = _label; });
      allMatches = allMatches.concat(res.matches);
      if (res.waitlist && res.waitlist.length) phaseWaitlist = phaseWaitlist.concat(res.waitlist);
      tiers[dest] = res;
    });

    var converge = null;
    // v2.6.80: sem grande final → cada linha INDEPENDENTE (campeão por linha, sem convergência).
    // v2.6.93 (Motor Chunk 2): convergência de N linhas. 2 linhas → grande final direta
    // (campeão A × campeão B) + 3º; 4 linhas → 2 SEMIS + final + 3º, com as semis pareadas
    // pela estratégia (linhas em ordem de seed): performance/'top' = (L1×L4),(L2×L3);
    // equilíbrio/'balanced' = (L1×L3),(L2×L4). Sem grande final → nada disso (independentes).
    var withGF = phaseCfg ? (phaseCfg.grandFinal !== false) : true;
    var withThird = _wth;
    var tierKeys = destOrder.filter(function (d) { return tiers[d]; });
    function _mkConv(idSuffix, bracket, label) { return { id: idPrefix + idSuffix, bracket: bracket, round: 99, p1: 'TBD', p2: 'TBD', winner: null, tierLabel: label }; }
    if (withGF && tierKeys.length === 2) {
      var gf = _mkConv('-grandfinal', 'grandfinal', '🏆 Grande Final');
      var third = withThird ? _mkConv('-thirdplace', 'thirdplace', '🥉 Disputa de 3º/4º') : null;
      var convMatches = [gf]; if (third) convMatches.push(third);
      allMatches = allMatches.concat(convMatches);
      linkTierToFinal(tiers[tierKeys[0]], gf, 'p1', third, 'p1', allMatches);
      linkTierToFinal(tiers[tierKeys[1]], gf, 'p2', third, 'p2', allMatches);
      converge = { gf: gf, third: third, matches: convMatches };
    } else if (withGF && tierKeys.length === 4) {
      var pair = (pairingStrategy === 'balanced') ? [[0, 2], [1, 3]] : [[0, 3], [1, 2]];
      var semi1 = _mkConv('-semi1', 'semifinal', '🎾 Semifinal 1');
      var semi2 = _mkConv('-semi2', 'semifinal', '🎾 Semifinal 2');
      var gf4 = _mkConv('-grandfinal', 'grandfinal', '🏆 Grande Final');
      var third4 = withThird ? _mkConv('-thirdplace', 'thirdplace', '🥉 Disputa de 3º/4º') : null;
      semi1.nextMatchId = gf4.id; semi1.nextSlot = 'p1';
      semi2.nextMatchId = gf4.id; semi2.nextSlot = 'p2';
      if (third4) { semi1.loserNextMatchId = third4.id; semi1.loserNextSlot = 'p1'; semi2.loserNextMatchId = third4.id; semi2.loserNextSlot = 'p2'; }
      var conv4 = [semi1, semi2, gf4]; if (third4) conv4.push(third4);
      allMatches = allMatches.concat(conv4);
      linkTierToFinal(tiers[tierKeys[pair[0][0]]], semi1, 'p1', null, null, allMatches);
      linkTierToFinal(tiers[tierKeys[pair[0][1]]], semi1, 'p2', null, null, allMatches);
      linkTierToFinal(tiers[tierKeys[pair[1][0]]], semi2, 'p1', null, null, allMatches);
      linkTierToFinal(tiers[tierKeys[pair[1][1]]], semi2, 'p2', null, null, allMatches);
      converge = { gf: gf4, third: third4, semis: [semi1, semi2], matches: conv4 };
    } else if (withGF && tierKeys.length > 2) {
      // As linhas são entradas da etapa final. Semeadura padrão com folgas:
      // 3 linhas geram uma semifinal e uma final; 5-8 geram quartas quando
      // necessárias, duas semifinais, final e disputa entre os perdedores delas.
      // Mantém os caminhos históricos de 2/4 linhas acima sem alterá-los.
      var size = 2;
      while (size < tierKeys.length) size *= 2;
      var seeds = [1, 2];
      while (seeds.length < size) {
        var nextSize = seeds.length * 2 + 1;
        var expanded = [];
        seeds.forEach(function (s) { expanded.push(s, nextSize - s); });
        seeds = expanded;
      }
      var counter = 0, convN = [];
      function connect(source, match, slot) {
        if (!source) return;
        if (source.tier) linkTierToFinal(source.tier, match, slot, null, null, allMatches);
        else { source.match.nextMatchId = match.id; source.match.nextSlot = slot; }
      }
      function branch(start, span) {
        if (span === 1) {
          var key = tierKeys[seeds[start] - 1];
          return key ? { tier: tiers[key] } : null;
        }
        var left = branch(start, span / 2), right = branch(start + span / 2, span / 2);
        if (!left || !right) return left || right;
        var isFinal = span === size;
        var match = _mkConv('-convergence-' + (++counter), isFinal ? 'grandfinal' : 'finalstage',
          isFinal ? '🏆 Grande Final' : 'Etapa final');
        match.round = 99 - Math.log2(size / span);
        if (isFinal) match.id = idPrefix + '-grandfinal';
        connect(left, match, 'p1'); connect(right, match, 'p2');
        convN.push(match);
        return { match: match };
      }
      var root = branch(0, size);
      var gfN = root && root.match;
      var semisN = convN.filter(function (m) { return m.round === 98; });
      var thirdN = _wth && semisN.length === 2 ? _mkConv('-thirdplace', 'thirdplace', '🥉 Disputa de 3º/4º') : null;
      if (thirdN) {
        semisN[0].loserNextMatchId = thirdN.id; semisN[0].loserNextSlot = 'p1';
        semisN[1].loserNextMatchId = thirdN.id; semisN[1].loserNextSlot = 'p2';
        convN.push(thirdN);
      }
      allMatches = allMatches.concat(convN);
      converge = { gf: gfN, third: thirdN, semis: semisN, matches: convN };
    }

    var bestOf = Number(phaseCfg && phaseCfg.finalSeriesBestOf || 1);
    if (converge && converge.gf) markFinalSeries(allMatches, converge.gf.id, bestOf);
    else destOrder.forEach(function (dest) { markFinalSeries(allMatches, tiers[dest].finalMatchId, bestOf); });
    return { matches: allMatches, tiers: tiers, converge: converge, byDest: byDest, waitlist: phaseWaitlist };
  }

  function _groupCategory(g) {
    var first = g && Array.isArray(g.matches) && g.matches[0];
    return String((g && (g.category || g.categoryName)) ||
      (first && (first.category || first.categoryName)) || '').trim();
  }

  function _stampCategory(built, category) {
    (built.matches || []).forEach(function (m) {
      m.category = category;
      if (Array.isArray(m.repFill)) m.repFill.forEach(function (slot) { if (slot.cat == null) slot.cat = category; });
    });
    if (built.repMeta) built.repMeta.category = category;
    return built;
  }

  function _splitCategoryItems(items, categories, categoryOf) {
    return categories.map(function (category, index) {
      return { category: category, index: index, items: items.filter(function (item) {
        return String(categoryOf(item) || '') === String(category);
      }) };
    }).filter(function (bucket) { return bucket.items.length > 0; });
  }

  function categoryEndsInRanking(t, category) {
    var classification = t && t.phases && t.phases[0] && t.phases[0].classification;
    if (!classification || !classification.rotationCategoryRules) return false;
    var rule = window.FORMAT2.rotationRuleForCategory(classification, category, t.phases.length > 1 ? 'elimination' : 'ranking');
    return !!rule && rule.destination === 'ranking';
  }

  // Os títulos e o encerramento usam o mesmo ranking individual da categoria,
  // inclusive quando a última fase do torneio pertence às outras categorias.
  function rotationRankingPools(t) {
    var groups = prevPhaseGroups(t);
    var categories = t.combinedCategories || [];
    if (!categories.length && t.phases?.[0]?.classification?.partnerRotation === 'groups') categories = [''];
    return categories.flatMap(function (category, index) {
      if (!categoryEndsInRanking(t, category)) return [];
      var matches = groups.filter(function (g) { return _groupCategory(g) === category; })
        .flatMap(function (g) { return g.matches || []; });
      if (!matches.length) return [];
      var group = { category:category, matches:matches, players:[], playersUids:[] };
      matches.forEach(function (m) {
        group.players.push.apply(group.players, (m.team1 || []).concat(m.team2 || []));
        group.playersUids.push.apply(group.playersUids, (m.team1Uids || []).concat(m.team2Uids || []));
      });
      var rows = standingsDaFaseAnterior(group, t, {}, true, 0).filter(function (row) { return !row.isGhost; });
      var criteria = Array.isArray(t.tiebreakers) ? t.tiebreakers.filter(function (k) { return k !== 'sorteio'; }) : null;
      var options = { tiebreakers:criteria, primaryField:['games_diff', 'wins', 'criteria'].includes(t.rankingPrimary) ? t.rankingPrimary : 'points',
        birth:typeof window._tbBirthByName === 'function' ? window._tbBirthByName(t) : {} };
      if (criteria && criteria.includes('confronto_direto')) options.h2h = window._standingsBuildH2H(matches, function (m, side) {
        var ids = m[side === 'p1' ? 'team1Uids' : 'team2Uids'];
        return ids && ids.length ? ids : m[side === 'p1' ? 'team1' : 'team2'] || [];
      });
      var titleTie = rows.length > 1 && (criteria ? window._standingsCompareConfig(rows[0], rows[1], options) :
        window._standingsCompare(rows[0], rows[1], false)) === 0;
      return [{ id:'ranking-' + index, group:group, rows:rows, titleTie:titleTie }];
    });
  }

  function officialBracketForCategory(phase, category) {
    var order = phase && phase.officialGroupBracketOrder;
    if (!Array.isArray(order) || !order.includes(category)) return false;
    var rules = phase.source && phase.source.qualificationCategoryRules;
    if (!Array.isArray(rules) || !rules.some(rule=>Number(rule.perGroup)===4)) return true;
    // A edição valida toda a lista. A leitura de um documento já instalado
    // só usa vagas cuja categoria ainda tem um corte inequívoco.
    if (rules.filter(rule=>rule.category===category).length!==1) return false;
    var resolved = categoryQualification(phase,category);
    return Number(resolved.source?.perGroupQuota) === 2;
  }

  // O avanço real, o contador e a súmula usam este mesmo particionamento.
  function buildCategorizedPhaseBrackets(t, groups, phaseCfg, computeStandings, idPrefix, det, originalCategoryOrder) {
    groups = groups.filter(function (group) { return !categoryEndsInRanking(t, _groupCategory(group)); });
    if (!groups.length) return { matches:[], waitlist:[], categoryBuilds:[] };
    var loneCategory = t && Array.isArray(t.combinedCategories) && t.combinedCategories.length === 1
      ? String(t.combinedCategories[0]) : _groupCategory(groups[0]);
    var officialSingle = officialBracketForCategory(phaseCfg,loneCategory);
    var multi = !!(t && Array.isArray(t.combinedCategories) && t.combinedCategories.length > 1) || officialSingle || phaseCfg?.groupCrossSeeding===true;
    if (!multi) {
      var one = buildPhaseBrackets(groups, categoryQualification(phaseCfg,loneCategory), computeStandings, idPrefix, det);
      var lone = t && Array.isArray(t.combinedCategories) && t.combinedCategories.length === 1
        ? String(t.combinedCategories[0]) : '';
      if (lone) _stampCategory(one, lone);
      return Object.assign({}, one, {
        categoryBuilds: [{ category: lone || _groupCategory(groups[0]), groups: groups.length, built: one }]
      });
    }
    var seenCats = Object.create(null), order = [];
    for (var i = 0; i < groups.length; i++) {
      var cat = _groupCategory(groups[i]);
      if (!cat) return { error: 'Há grupos sem categoria identificada. Corrija antes de avançar.' };
      if (!seenCats[cat]) { seenCats[cat] = true; order.push(cat); }
    }
    var combined = { matches: [], waitlist: [], categoryBuilds: [], repMetaByCat: [] };
    _splitCategoryItems(groups, originalCategoryOrder || order, _groupCategory).forEach(function (bucket) {
      var cat = bucket.category, ci = bucket.index;
      var cfg = Object.assign({}, categoryQualification(phaseCfg,cat), { _surplusCategory: cat });
      if (phaseCfg.groupCrossSeeding===true) {
        if (cfg.elimination?.bracketType!=='single' || cfg.source?.scope!=='per_group' || cfg.pairingStrategy!=='top' || cfg.fixedPairs===false)
          throw new Error('Cruzamento por grupos incompatível com a formação da eliminatória.');
        var crossMapping=mappingDaTransicao(cfg);
        if(crossMapping.length!==1 || crossMapping[0].dest!=='main') throw new Error('Cruzar grupos exige uma única chave.');
        var crossEntrants=[];
        bucket.items.slice().sort(function(a,b){return Number(a.groupIdx || 0)-Number(b.groupIdx || 0);}).forEach(function(group) {
          var rows=computeStandings(group) || [], quota=Number(cfg.source?.qualifyTopN || cfg.gruposClassified);
          if(!Number.isInteger(quota) || quota<2 || quota%2 || rows.length<quota)
            throw new Error('Confira o número par de classificados e a população de cada grupo.');
          var one=buildEntrantsByDest([group],crossMapping,true,function(){return rows;},'top',optsDaTransicao(cfg,null));
          if(!one.main || one.main.length!==quota/2) throw new Error('O grupo não formou todas as duplas classificadas.');
          crossEntrants.push.apply(crossEntrants,one.main);
        });
        cfg._entrantsByDest={main:crossEntrants};cfg.bracketSeeding='seed';
      }
      if (officialBracketForCategory(phaseCfg,cat)) {
        // Planilha oficial: cada posição da chave corresponde ao vencedor do
        // grupo nessa ordem. O mérito decide a dupla dentro do grupo, não a
        // posição do grupo na árvore de eliminatórias.
        var mapping = mappingDaTransicao(cfg);
        var overrides = phaseCfg.officialGroupBracketOverrides && phaseCfg.officialGroupBracketOverrides[cat] || {};
        var entrants = bucket.items.map(function (group, index) {
          var expected = overrides[String(index + 1)];
          var ranked = function (g) {
            var rows = computeStandings(g) || [];
            if (!Array.isArray(expected)) return rows;
            if (expected.length !== 2 || !expected.every(function (name) {
              return rows.some(function (row) { return row.name === name; });
            })) throw new Error('Dupla oficial ausente do grupo ' + String(index + 1));
            return expected.map(function (name) { return rows.find(function (row) { return row.name === name; }); })
              .concat(rows.filter(function (row) { return expected.indexOf(row.name) < 0; }));
          };
          var one = buildEntrantsByDest([group], mapping, cfg.fixedPairs !== false,
            ranked, cfg.pairingStrategy || 'top', optsDaTransicao(cfg, null));
          if (!one.main || one.main.length !== 1) throw new Error('Grupo sem uma dupla classificada para a chave oficial: ' + String(group.name || ''));
          return one.main[0];
        });
        var groupOrder = phaseCfg.officialGroupBracketGroupOrder && phaseCfg.officialGroupBracketGroupOrder[cat];
        if (groupOrder != null) {
          var validator = typeof window !== 'undefined' && window.FORMAT2 && window.FORMAT2.officialGroupOrderError;
          if (typeof validator !== 'function') throw new Error('Validador de cruzamentos indisponível.');
          var orderIssue = validator({[cat]:groupOrder}, [cat], {[cat]:entrants.length});
          if (orderIssue) throw new Error(orderIssue);
          entrants = groupOrder.map(function (number) { return entrants[number - 1]; });
        }
        cfg._entrantsByDest = { main:entrants };
        cfg.bracketSeeding = 'balanced';
      }
      var part = _stampCategory(buildPhaseBrackets(bucket.items, cfg, computeStandings,
        idPrefix + '-c' + ci, det), cat);
      if (cfg._entrantsByDest && !phaseCfg.groupCrossSeeding) part.matches.forEach(function (m) {
        m.officialGroupBracket = true;
        if (Number(m.round) === 1 && !m.isThirdPlace) m.roundName = bucket.items.length === 16
          ? 'Oitavas de final' : bucket.items.length === 8 ? 'Quartas de final' : '';
      });
      combined.categoryBuilds.push({ category: cat, groups: bucket.items.length, built: part });
      combined.matches = combined.matches.concat(part.matches || []);
      combined.waitlist = combined.waitlist.concat(part.waitlist || []);
      if (part.needsDoubleElim) combined.needsDoubleElim = true;
      if (part.needsRepechageDoubleElim) combined.needsRepechageDoubleElim = true;
      if (part.repMeta) combined.repMetaByCat.push(part.repMeta);
      if (part.repMetaByCat) combined.repMetaByCat = combined.repMetaByCat.concat(part.repMetaByCat);
    });
    if (combined.repMetaByCat.length) combined.repMeta = combined.repMetaByCat[0];
    return combined;
  }

  // Prepara a geometria oficial antes de haver classificados. Os nomes fictícios
  // só alimentam o motor de chaves; nenhum deles é publicado como participante.
  function prepareOfficialGroupBracket(t, phaseIndex, idPrefix) {
    var phase = t && t.phases && t.phases[phaseIndex];
    if (!phase || phaseIndex < 1) return null;
    var cfg = projectPhaseCfg(phase, t, phaseIndex);
    if (!cfg || cfg.kind !== 'elimination' ||
        !Array.isArray(cfg.officialGroupBracketOrder) || !cfg.officialGroupBracketOrder.length) return null;
    var groups = phaseIndex === 1 ? prevPhaseGroups(t) : bracketPhaseGroups(t, phaseIndex - 1);
    if (!Array.isArray(groups) || !groups.length) return null;
    var sources = Object.create(null);
    function groupCode(group) {
      var name = String(group && (group.name || group.label) || '').trim();
      return name.replace(/^R\d+\s+/i, '').replace(/^Grupo\s+/i, '').trim();
    }
    function placeholder(group) {
      var code = groupCode(group);
      if (!code) throw new Error('Grupo sem nome para chave oficial.');
      var local = categoryQualification(cfg, _groupCategory(group));
      var mapping = mappingDaTransicao(local);
      if (mapping.length === 1 && Number(mapping[0].rankFrom) === 1 &&
          Number(mapping[0].rankTo) === 2) {
        return [1, 2].map(function (rank) {
          var label = 'Classificado ' + rank + ' do Grupo ' + code;
          sources[label] = code;
          return { name:label, displayName:label };
        });
      }
      var label = 'Vencedor do Grupo ' + code;
      sources[label] = code;
      return [{ name:label, displayName:label }];
    }
    // Overrides de atletas são aplicados quando o grupo se resolve; ainda não
    // podem decidir a vaga em uma chave desenhada antes da primeira partida.
    cfg = Object.assign({}, cfg, { officialGroupBracketOverrides:null });
    var originalCategoryOrder;
    var isMixed = cfg.source?.qualificationCategoryRules?.some(rule=>Number(rule.perGroup)===4);
    if (isMixed) {
      // O avanço ordinário calcula e agenda a parte de cota quatro após os resultados.
      if (t.scheduleWindow?.interleavedPlan?.schema !== 2) return null;
      originalCategoryOrder = Array.from(new Set(groups.map(_groupCategory)));
      groups = groups.filter(group=>officialBracketForCategory(cfg,_groupCategory(group)));
      if (!groups.length) return null;
    }
    var built = buildCategorizedPhaseBrackets(t, groups, cfg, placeholder, idPrefix,
      undefined, originalCategoryOrder);
    if (!built || built.error) throw new Error(built && built.error || 'Chave oficial indisponível.');
    var matches = (built.matches || []).map(function (original) {
      var m = Object.assign({}, original, { phaseIndex:phaseIndex });
      ['p1', 'p2'].forEach(function (slot) {
        var teamKey = slot === 'p1' ? 'team1Obj' : 'team2Obj';
        var team = m[teamKey];
        var source = sources[String(m[slot] || '')];
        if (!source && team && Array.isArray(team.participants) && team.participants.length) {
          var origins = team.participants.map(function (member) {
            return sources[String(member && (member.name || member.displayName) || '')] || '';
          });
          if (origins.some(Boolean)) {
            if (origins.some(function (code) { return !code || code !== origins[0]; }))
              throw new Error('Dupla provisória cruza origens de grupos diferentes.');
            source = origins[0];
          }
        }
        if (source) {
          m[slot + 'GroupSource'] = source;
          var sourceMapping = mappingDaTransicao(categoryQualification(cfg, _groupCategory(m)));
          if (sourceMapping.length === 1 && Number(sourceMapping[0].rankFrom) === 1 &&
              Number(sourceMapping[0].rankTo) === 2)
            m[slot + 'GroupSourceMembers'] = 2;
        }
        if (source || !m[slot] || m[slot] === 'TBD') m[slot] = 'TBD';
        if (team) delete m[teamKey];
      });
      delete m.p1Uid; delete m.p2Uid; delete m.team1Uids; delete m.team2Uids;
      m.winner = null; delete m.winnerUid; delete m.winnerUids;
      return m;
    });
    return { schema:1, fromPhaseIndex:phaseIndex - 1, phaseIndex:phaseIndex,
      operationalAtByCategory:{}, matches:matches };
  }

  // Lê uma vaga da mesma transição que gera a chave oficial. Grupo ainda em
  // disputa não produz equipe, mesmo que a tabela provisória tenha um líder.
  // A origem vazia é inválida tanto na preparação quanto na leitura do plano.
  function resolveOfficialGroupSlot(t, phaseIndex, category, groupSource, computeStandings) {
    if (!t || !Array.isArray(t.phases) || !Number.isInteger(phaseIndex) ||
        phaseIndex < 1 || !t.phases[phaseIndex]) return null;
    var code = String(groupSource || '').trim();
    if (!code) throw new Error('Origem do grupo obrigatória para resolver chave oficial.');
    var groups = phaseIndex === 1 ? prevPhaseGroups(t) : bracketPhaseGroups(t, phaseIndex - 1);
    var group = (groups || []).filter(function (g) {
      var name = String(g && (g.name || g.label) || '').trim()
        .replace(/^R\d+\s+/i, '').replace(/^Grupo\s+/i, '').trim();
      return name === code && (!category || _groupCategory(g) === String(category));
    });
    if (group.length !== 1) return null;
    var matches = group[0].matches || [];
    if (!matches.length || matches.some(function (m) { return m && !m.isBye && !m.winner && !m.wo; })) return null;
    if (t.phaseTieAutoError && Number(t.phaseTieAutoError.phaseIndex) === phaseIndex - 1) return null;
    var tieBook = t.phaseTieDecisions && t.phaseTieDecisions[String(phaseIndex - 1)] || {};
    var tiePrefix = 'group-' + (groups || []).indexOf(group[0]) + ':';
    if (Object.keys(tieBook).some(function (key) {
      return key.indexOf(tiePrefix) === 0 && tieBook[key] && tieBook[key].status !== 'complete';
    })) return null;
    var cfg = categoryQualification(projectPhaseCfg(t.phases[phaseIndex], t, phaseIndex), category);
    var mapping = mappingDaTransicao(cfg);
    var rows = computeStandings(group[0]) || [];
    // A tabela bruta mantém empatados na ordem técnica. Para preencher a chave,
    // a escolha presencial confirmada é a fonte da vaga, inclusive após reload.
    // A TV já aplicava essa decisão; sem ela o comando chamava outra pessoa.
    var groupIndex = (groups || []).indexOf(group[0]);
    var hasDecision = Object.keys(tieBook).some(function (key) {
      return key.indexOf('group-' + groupIndex + ':') === 0;
    });
    if (hasDecision) {
      var titles = typeof window !== 'undefined' && window.ScoreplaceTournamentTitles;
      if (!titles || typeof titles.orderedRowsAfterTies !== 'function')
        throw new Error('Motor de desempate indisponível para a chave oficial.');
      var decided = titles.orderedRowsAfterTies(rows, 'group-' + groupIndex, tieBook);
      if (decided.error) throw new Error('Decisão de desempate diverge do grupo ' + code);
      rows = decided.rows;
    }
    var overrides = cfg.officialGroupBracketOverrides && cfg.officialGroupBracketOverrides[category] || {};
    var allCategoryGroups = (groups || []).filter(function (g) { return _groupCategory(g) === String(category); });
    var expected = overrides[String(allCategoryGroups.indexOf(group[0]) + 1)];
    if (Array.isArray(expected)) {
      if (expected.length !== 2 || !expected.every(function (name) {
        return rows.some(function (row) { return row.name === name; });
      })) throw new Error('Dupla oficial ausente do grupo ' + code);
      rows = expected.map(function (name) { return rows.find(function (row) { return row.name === name; }); })
        .concat(rows.filter(function (row) { return expected.indexOf(row.name) < 0; }));
    }
    var one = buildEntrantsByDest([group[0]], mapping, cfg.fixedPairs !== false,
      function () { return rows; }, cfg.pairingStrategy || 'top', optsDaTransicao(cfg, null));
    return one.main && one.main.length === 1 ? one.main[0] : null;
  }

  // v3.1.9 (motor canônico, inc 7): agendador round-robin "MÉTODO DO CÍRCULO" — núcleo
  // PURO/determinístico (sem random/Date) COMPARTILHADO entre a Fase 0 (grupos, em
  // tournaments-draw.js) e a Fase N (buildPhaseGroupStage). Rodadas BALANCEADAS: antes do
  // 2º jogo de qualquer um, TODOS jogam o 1º; etc. Grupo ímpar → 1 folga por rodada
  // (rodízio via jogador fantasma null). Retorna [{ round, pairs:[{a,b}] }] 1-based, pulando
  // rodadas vazias; a/b são os PRÓPRIOS itens de `players` (nomes OU objetos — preserva uid).
  // Réplica EXATA da lógica inline que existia na Fase 0 → extração byte-idêntica (teste).
  function roundRobinSchedule(players) {
    var arr = players.slice();
    if (arr.length % 2 === 1) arr.push(null); // jogador fantasma = folga da rodada
    var m2 = arr.length, half = m2 / 2;
    var fixed = arr[0], rest = arr.slice(1);
    var out = [];
    for (var r = 0; r < m2 - 1; r++) {
      var lineup = [fixed].concat(rest);
      var pairs = [];
      for (var k = 0; k < half; k++) {
        var a = lineup[k], b = lineup[m2 - 1 - k];
        if (a === null || b === null) continue; // quem cai com o fantasma folga
        pairs.push({ a: a, b: b });
      }
      if (pairs.length > 0) out.push({ round: r + 1, pairs: pairs });
      rest.unshift(rest.pop()); // rotaciona (mantém o fixo, gira o resto)
    }
    return out;
  }

  // v3.1: FASE DE GRUPOS como fase posterior (≥1). Gera grupos round-robin a partir
  // das colocações da fase anterior — o organizador configurou a fase como "Fase de
  // Grupos" e o motor passa a HONRAR isso (antes sempre virava chave single-elim).
  // Forma 1 pool de classificados (buildEntrantsByDest, destino único), distribui em
  // N grupos em SERPENTINA por seed (espalha os fortes em grupos distintos) e gera
  // todos os jogos round-robin. Composável: pra eliminar depois, adiciona-se uma fase
  // de chave em seguida (buildPhaseBrackets puxa destes grupos via bracketPhaseGroups).
  // Cada match: { bracket:'group', groupIdx, groupName, p1, p2, team1Obj, team2Obj }.
  // Transição → pool: deriva o pool ÚNICO de classificados de prevGroups (standings
  // ranqueadas + distribuição por seed). É a ENTRADA da fase. A Fase 0 não usa isto
  // (o pool é a inscrição); a Fase N usa pra transformar a fase anterior em pool.
  function categoryQualification(cfg,category) {
    if (!cfg?.source?.qualificationCategoryRules?.length) return cfg;
    return _realFormat2().qualificationForCategory(cfg,category);
  }
  function _poolFromPrev(prevGroups, phaseCfg, computeStandings) {
    if (phaseCfg && phaseCfg.source && phaseCfg.source.qualificationCategoryRules) {
      return phaseCfg.source.qualificationCategoryRules.reduce(function (entries,rule) {
        var source = prevGroups.filter(function (group) {return _groupCategory(group) === rule.category;});
        return entries.concat(_poolFromPrev(source,categoryQualification(phaseCfg,rule.category),computeStandings));
      },[]);
    }
    var src = (phaseCfg && phaseCfg.source) || {};
    var fixedPairs = phaseCfg ? (phaseCfg.fixedPairs === true) : false; // grupos: individual por padrão
    var pairingStrategy = (phaseCfg && phaseCfg.pairingStrategy) || 'top';
    var scope = src.scope || 'per_group';
    var rankingBasis = src.rankingBasis || 'individual';
    var mapping = (src.mapping && src.mapping.length) ? src.mapping : [{ dest: 'main', rankFrom: 1, rankTo: 999 }];
    var maxRankTo = mapping.reduce(function (mx, m) { return Math.max(mx, parseInt(m.rankTo, 10) || 0); }, 0) || 999;
    // ⚠️ NÃO usa `optsDaTransicao` DE PROPÓSITO — não é a mesma pergunta. Aqui o destino é
    // UM só ('main'), então `flatOverall` e `promoteLines` são no-op (nada degenera com 1
    // linha, nada pra promover) e o legado da Confra também (exige 2+ faixas). O que
    // MUDARIA é `includeInactive`, e incluir inativo num pool de Liga/Grupos é outra
    // decisão — não se enfia num conserto de divergência.
    var byDest = buildEntrantsByDest(prevGroups, [{ dest: 'main', rankFrom: 1, rankTo: maxRankTo }],
      fixedPairs, computeStandings, pairingStrategy, { scope: scope, rankingBasis: rankingBasis, perGroupQuota:src.perGroupQuota });
    return byDest.main || [];
  }

  // GERADOR pool-based de Fase de Grupos (round-robin). Recebe o POOL (entrantes já
  // ranqueados/embaralhados) + cfg → estrutura. Usado em QUALQUER posição (Fase 0 com
  // pool=inscritos; Fase N com pool=transição). Esta é a forma canônica; o wrapper
  // buildPhaseGroupStage apenas deriva o pool da fase anterior e delega aqui.
  // ── CÂNONE DO SLOT: todo jogo criado se descreve por UID ─────────────────────
  // (v1.3.18, "item 10 do dono") TODO slot que um gerador cria carrega o UID EXPLÍCITO
  // (team*Uids/p*Uid), não só o team*Obj/nome. Deriva do objeto do slot via `_slotUids`
  // (uid-first); guest sem conta fica só com o nome — exceção legítima e a única.
  // Idempotente: pula slot que já tem uid.
  //
  // ⚠️ ERA UM BLOCO SOLTO dentro de materializeNextPhase, e por isso valia só pra QUEM
  // PASSA POR LÁ. A Fase de Grupos monta os jogos em genGroupsFromPool e saía com 12 de 12
  // slots sem uid nenhum (medido) — enquanto o Confra, que é a referência, grava
  // team1Uids/team2Uids desde o sorteio. É a mesma pergunta respondida em dois lugares:
  // agora é função, e todo gerador chama.
  //
  // ⚠️ E NÃO DEPENDE DE ORDEM DE CARGA. A versão original só agia se `window._slotUids`
  // existisse — e ele depende, por sua vez, de `window._participantUids`. Uma cadeia de dois
  // globais que, faltando, faz o carimbo virar no-op EM SILÊNCIO: o sorteio sai sem uid e
  // ninguém percebe até alguém trocar de nome. O caminho preferido continua sendo `_slotUids`
  // (é o cânone e cobre os 3 esquemas históricos); o fallback lê o `team*Obj` que o `mkTeam`
  // logo acima acabou de montar — não é regra nova, é ler o que o vizinho gravou.
  function _uidsDoTeamObj(obj) {
    if (!obj) return [];
    if (typeof window !== 'undefined' && typeof window._participantUids === 'function') {
      var u = window._participantUids(obj);
      if (u && u.length) return u.filter(Boolean);
    }
    if (Array.isArray(obj.participants) && obj.participants.length) {
      return obj.participants.map(function (p) { return p && p.uid; }).filter(Boolean);
    }
    return [obj.p1Uid, obj.p2Uid, obj.uid].filter(Boolean);
  }
  function _carimbaUidsNoSlot(m) {
    if (!m) return m;
    var viaCanon = (typeof window !== 'undefined' && typeof window._slotUids === 'function');
    ['p1', 'p2'].forEach(function (lado) {
      var chaveArr = lado === 'p1' ? 'team1Uids' : 'team2Uids';
      var chaveUm = lado === 'p1' ? 'p1Uid' : 'p2Uid';
      if (Array.isArray(m[chaveArr]) && m[chaveArr].length) return;   // idempotente
      var u = viaCanon ? (window._slotUids(m, lado) || []) : [];
      if (!u.length) u = _uidsDoTeamObj(lado === 'p1' ? m.team1Obj : m.team2Obj);
      if (u.length) { m[chaveArr] = u; m[chaveUm] = (u.length === 1 ? u[0] : null); }
    });
    return m;
  }
  // Os uids de um GRUPO, na ordem dos players — espelha `playersUids`, que é como o Confra
  // grava e o que faz a classificação nascer do uid (bracket-logic._ladoPares). Sem isto a
  // tabela do grupo depende do rótulo, que envelhece quando a pessoa troca de nome.
  function _uidsDoGrupo(players) {
    return (players || []).map(function (p) {
      if (!p) return null;
      if (p.uid) return p.uid;
      if (Array.isArray(p.participants) && p.participants.length === 1 && p.participants[0].uid) return p.participants[0].uid;
      return null;
    });
  }

  function genGroupsFromPool(pool, phaseCfg, idPrefix) {
    idPrefix = idPrefix || 'phg';
    pool = pool || [];
    if (!pool.length) return { matches: [], groups: [] };

    var rotationCfg = phaseCfg && phaseCfg.classification && ['unique_8','groups'].includes(phaseCfg.classification.partnerRotation)
      ? phaseCfg.classification : null;
    var flexible = rotationCfg && rotationCfg.partnerRotation === 'groups';
    var nGroups = rotationCfg ? Math.ceil(pool.length / 8) : (parseInt(phaseCfg && phaseCfg.gruposCount, 10) || 4);
    var classification = phaseCfg && phaseCfg.classification;
    var localPlan = classification && (classification.groupCategoryRules || typeof classification.schedule?.allowRepeat === 'boolean' ||
      classification.rotationAllowRepeatPartners === true || flexible) &&
      window.FORMAT2.groupPlanForCategory(phaseCfg, phaseCfg.category, pool.length, phaseCfg.gruposEqualOnly);
    if (localPlan && localPlan.error) throw new Error((phaseCfg.category ? phaseCfg.category + ': ' : '') + localPlan.error);
    if (localPlan && phaseCfg.maxDrawOperations && localPlan.matches > phaseCfg.maxDrawOperations) {
      throw new Error('A grade exige ' + localPlan.matches + ' partidas e excede a capacidade de publicação de um sorteio.');
    }
    var teamForm = phaseCfg?.teamCompetition?.schedule?.groupFormationByCategory?.[phaseCfg.category || ''];
    var formation = teamForm || (localPlan ? localPlan.formation : phaseCfg && phaseCfg.groupFormation);
    var explicitFormation = !!(formation && (formation.mode === 'count' || formation.mode === 'size'));
    if (explicitFormation) {
      var requested = Number(formation.value);
      if (!Number.isSafeInteger(requested) || requested < (formation.mode === 'count' ? 1 : 2) || requested > 128) throw new Error('Quantidade ou tamanho dos grupos inválido.');
      if (pool.length < 2) throw new Error('São necessários pelo menos dois participantes para formar grupos.');
      nGroups = formation.mode === 'count' ? requested : Math.ceil(pool.length / requested);
      if (nGroups < 1 || nGroups > Math.floor(pool.length / 2)) {
        throw new Error('A formação escolhida deixaria algum grupo com menos de duas unidades. Ajuste o número ou o tamanho dos grupos.');
      }
      var baseSize = Math.floor(pool.length / nGroups), extraSize = pool.length % nGroups;
      if (baseSize < 2) throw new Error('Cada grupo precisa ter pelo menos duas unidades.');
      if (rotationCfg && !flexible && (pool.length % 8 !== 0 || nGroups !== pool.length / 8 || baseSize !== 8 || extraSize !== 0)) {
        throw new Error('O rodízio A–H exige grupos completos com exatamente oito atletas.');
      }
    }
    if (rotationCfg && !flexible && pool.length % 8 !== 0) throw new Error('O rodízio de parceiros exige grupos completos de oito atletas em cada categoria.');
    if (nGroups < 1) nGroups = 1;
    // v1.3.88: NUNCA mais grupos que floor(N/2) — senão sobra grupo de 1 time (0 jogos → storePhase
    // 'no-entrants' → "diz que sorteou mas não mostra chave"). O bug apareceu no sweep com o default
    // gruposCount=4 e N pequeno (N=4 → 4 grupos de 1). Clampar a ≥2 times/grupo também mata os casos
    // degenerados (N=5,6,7 faziam grupos de 1 com o default). Cada grupo fica com ≥2 (o resto sobra
    // no maior). Não afeta config válida (4 grupos p/ 8 times = floor(8/2)=4 → inalterado).
    var _maxGroups = Math.max(1, Math.floor(pool.length / 2));
    if (explicitFormation && nGroups > _maxGroups) throw new Error('A formação escolhida deixaria algum grupo com menos de duas unidades.');
    if (!explicitFormation && nGroups > _maxGroups) nGroups = _maxGroups;

    // Grupos formados pela organização são o sorteio, não uma sugestão de seeding.
    // A posição no quarteto define todos os três confrontos Rei/Rainha.
    var officialRows = phaseCfg && phaseCfg._officialOpeningGroups && phaseCfg._officialOpeningGroups[phaseCfg.category];
    var officialNames = phaseCfg && phaseCfg._officialGroupNames && phaseCfg._officialGroupNames[phaseCfg.category];
    var officialPlaced = null;
    if (phaseCfg && phaseCfg._officialOpeningGroups) {
      if (!flexible || !Array.isArray(officialRows) || !officialRows.length ||
          !Array.isArray(officialNames) || officialNames.length !== officialRows.length)
        throw new Error('Grupos oficiais incompletos para a categoria ' + String(phaseCfg.category || '') + '.');
      var officialKey = function (value) { return String(value || '').trim().normalize('NFKC').toLocaleLowerCase('pt-BR'); };
      var byName = new Map();
      pool.forEach(function (entry) {
        var key = officialKey(typeof entry === 'string' ? entry : entry && (entry.displayName || entry.name));
        if (!key || byName.has(key)) throw new Error('Inscrições ausentes ou ambíguas na categoria ' + String(phaseCfg.category || '') + '.');
        byName.set(key, entry);
      });
      var used = new Set();
      officialPlaced = officialRows.map(function (row) {
        if (!Array.isArray(row) || row.length !== 4) throw new Error('Quarteto oficial incompleto.');
        return row.map(function (name) {
          var key = officialKey(name);
          if (!key || used.has(key) || !byName.has(key)) throw new Error('Grupos oficiais divergem das inscrições da categoria ' + String(phaseCfg.category || '') + '.');
          used.add(key);
          return byName.get(key);
        });
      });
      if (used.size !== byName.size || officialPlaced.length * 4 !== pool.length ||
          officialNames.some(function (name) { return typeof name !== 'string' || !name.trim(); }))
        throw new Error('Grupos oficiais divergem das inscrições da categoria ' + String(phaseCfg.category || '') + '.');
      nGroups = officialPlaced.length;
    }

    var groups = [];
    for (var gi = 0; gi < nGroups; gi++) groups.push({
      name: officialPlaced ? officialNames[gi] : rotationCfg && (rotationCfg.rotationTable === 'fixed_eight_ah' || rotationCfg.rotationTemplate === 'moveer-2026')
        ? 'Grupo ' + (gi + 1) : 'Grupo ' + String.fromCharCode(65 + gi),
      groupIdx: gi, players: [], matches: []
    });
    // "Apenas grupos de mesmo tamanho" (cfg.gruposEqualOnly): todos os grupos com o MESMO
    // tamanho (floor de pool/grupos); o excedente vira SUPLENTE (waitlist → storePhase manda
    // pra t.standbyParticipants). Eixo da fase, igual ao legado da Fase 0 — não se perde a função.
    var _placePool = pool, _waitlist = [];
    if (!explicitFormation && phaseCfg && phaseCfg.gruposEqualOnly && nGroups > 0) {
      var _eq = Math.floor(pool.length / nGroups);
      if (_eq >= 1) { _placePool = pool.slice(0, _eq * nGroups); _waitlist = pool.slice(_eq * nGroups); }
    }
    // A grade estruturada exige que a mesma identidade de time ocupe a mesma
    // posição em cada categoria. A permutação nasce UMA vez no sorteio e é
    // compartilhada pelas categorias: mantém os confrontos alinhados, sem
    // transformar novos sorteios em uma chave fixa. [[regression_structured_draw_is_random_per_draw]]
    var _tcForPlacement = phaseCfg && phaseCfg.teamCompetition;
    var _tcPlacementCore = (typeof window !== 'undefined') && window.ScoreplaceTeamCompetition;
    if (!_tcPlacementCore && typeof module !== 'undefined' && module.exports) {
      try { _tcPlacementCore = require('../domain/team-competition.js'); } catch (e) { _tcPlacementCore = null; }
    }
    var _tcPlacementCfg = _tcPlacementCore && typeof _tcPlacementCore.normalize === 'function' ? _tcPlacementCore.normalize(_tcForPlacement) : null;
    // Com mais de uma dupla do mesmo time na categoria (ex.: Light 2×), a
    // distribuição nos grupos técnicos precisa espalhar as cópias antes de
    // gerar confrontos. Caso contrário o bloqueio de confronto interno retiraria
    // jogos e quebraria o contrato "cada dupla joga N vezes". A serpentina
    // abaixo reparte entradas consecutivas do mesmo competitionTeamId por grupo.
    // No modo estruturado a ordem sorteada da edição continua prevalecendo; no
    // livre isso só equilibra a composição e o sorteio dos confrontos segue livre.
    if (_tcPlacementCfg && _tcPlacementCfg.enabled &&
      (_tcPlacementCfg.schedule.mode === 'structured' || _tcPlacementCfg.internalMatches === 'avoid')) {
      var _placementOrder = Array.isArray(_tcForPlacement && _tcForPlacement.structuredTeamOrder)
        ? _tcForPlacement.structuredTeamOrder.map(function (id) { return String(id); }) : [];
      _placePool = _placePool.slice().sort(function (a, b) {
        var aId = String(_tcPlacementCore.teamIdOf(a));
        var bId = String(_tcPlacementCore.teamIdOf(b));
        var aRank = _placementOrder.indexOf(aId);
        var bRank = _placementOrder.indexOf(bId);
        if (aRank < 0) aRank = Number.MAX_SAFE_INTEGER;
        if (bRank < 0) bRank = Number.MAX_SAFE_INTEGER;
        return aRank - bRank || aId.localeCompare(bId) || String(a.displayName).localeCompare(String(b.displayName));
      });
    }
    // Serpentina: ida 0..n-1, volta n-1..0 — cabeças (pool já ordenado por força) caem
    // em grupos distintos e o equilíbrio fica melhor que blocos contíguos.
    if (rotationCfg && !officialPlaced) {
      var random = phaseCfg._rotationRandom || Math.random;
      for (var ri = _placePool.length - 1; ri > 0; ri--) {
        var rj = Math.floor(random() * (ri + 1));
        var rs = _placePool[ri]; _placePool[ri] = _placePool[rj]; _placePool[rj] = rs;
      }
    }
    if (officialPlaced) officialPlaced.forEach(function (row, gi) { groups[gi].players = row.slice(); });
    else _placePool.forEach(function (tm, i) {
      var round = Math.floor(i / nGroups);
      var pos = i % nGroups;
      var gIdx = (round % 2 === 0) ? pos : (nGroups - 1 - pos);
      groups[gIdx].players.push(tm);
    });
    // O grupo também se descreve por uid (espelha `playersUids` do Confra) — é daí que a
    // classificação nasce do uid em vez do rótulo.
    groups.forEach(function (g) { g.playersUids = _uidsDoGrupo(g.players); });

    var counter = 0;
    function mkId() { return idPrefix + '-' + (counter++); }
    var allMatches = [];
    // TIMES REPRESENTADOS: o sorteio continua distribuindo DUPLAS dentro da categoria.
    // Quando o organizador veda confronto interno, só pulamos o par de duplas que leva o
    // mesmo `competitionTeamId`; não removemos nem reatribuímos nenhuma dupla do time.
    // A tabela agregada lê os ids gravados em cada jogo, não nomes. Sem configuração, o
    // comportamento histórico é idêntico (todos-contra-todos integral).
    var _teamCompetition = phaseCfg && phaseCfg.teamCompetition;
    var _teamCompetitionCore = (typeof window !== 'undefined') && window.ScoreplaceTeamCompetition;
    if (!_teamCompetitionCore && typeof module !== 'undefined' && module.exports) {
      try { _teamCompetitionCore = require('../domain/team-competition.js'); } catch (e) { _teamCompetitionCore = null; }
    }
    if (rotationCfg) {
      var rotationCore = (typeof window !== 'undefined') && window.ScoreplaceSuperEight;
      if (!rotationCore && typeof module !== 'undefined' && module.exports) {
        try { rotationCore = require('./super-eight-core.js'); } catch (e) { rotationCore = null; }
      }
      if (!rotationCore || typeof rotationCore.build !== 'function') throw new Error('Motor de rodízio para grupos de oito indisponível.');
      var rule = Array.isArray(rotationCfg.rotationCategoryRules)
        ? window.FORMAT2.rotationRuleForCategory(rotationCfg, phaseCfg.category) : null;
      var rotationRounds = rule ? rule.rounds : Math.max(1, Math.min(rotationCfg.rotationAllowRepeatPartners ? 128 : 7, parseInt(rotationCfg.rotationRounds, 10) || 5));
      var entryName = function (entry) { return typeof entry === 'string' ? entry : (entry.displayName || entry.name || ''); };
      var entryUid = function (entry) { return entry && typeof entry === 'object' ? (entry.uid || null) : null; };
      groups.forEach(function (g) {
        if (!flexible && g.players.length !== 8) throw new Error('Cada grupo de rodízio precisa ter exatamente oito atletas.');
        if (rotationCfg.rotationTable === 'fixed_eight_ah' && g.players.length !== 8)
          throw new Error('A tabela fixa A–H exige grupos de oito atletas.');
        var plan = rotationCfg.rotationTable === 'fixed_eight_ah'
          ? rotationCore.buildFixedEightTable(g.players, rotationRounds)
          : rotationCfg.rotationTemplate === 'moveer-2026' && g.players.length === 8
          ? rotationCore.buildFixedEightTable(g.players, rotationRounds)
          : flexible ? rotationCore.buildGroups(g.players, rule ? rule.rounds : rotationRounds, rule ? rule.allowRepeatPartners : rotationCfg.rotationAllowRepeatPartners, phaseCfg._rotationRandom)
          : rotationCfg.rotationAllowRepeatPartners === true
          ? rotationCore.buildWithRepeats(g.players, rotationRounds) : rotationCore.build(g.players, rotationRounds);
        if (g.players.length === 8) g.superEightLetters = g.players.map(function (entry, index) {
          return { letter: String.fromCharCode(65 + index), name: entryName(entry), uid: entryUid(entry) };
        });
        plan.rounds.forEach(function (round, roundIndex) {
          round.forEach(function (game, gameIndex) {
            var left = game[0], right = game[1];
            var leftNames = left.map(entryName), rightNames = right.map(entryName);
            var match = {
              id: mkId(), phaseIndex: Number(phaseCfg.phaseIndex) || 0,
              round: roundIndex + 1, roundIndex: roundIndex,
              bracket: 'group', groupIdx: g.groupIdx, groupName: g.name,
              p1: leftNames.join(' / '), p2: rightNames.join(' / '),
              team1: leftNames, team2: rightNames,
              team1Uids: left.map(entryUid), team2Uids: right.map(entryUid),
              winner: null, scoreP1: null, scoreP2: null, isMonarch: true,
              monarchGroup: flexible && !plan.series ? counter : g.groupIdx,
              label: g.name + ' • Rodada ' + (roundIndex + 1) + ' • Jogo ' + (gameIndex + 1)
            };
            if (flexible && left.concat(right).some(player=>player.manualParticipantId)) {
              var slotId=player=>player.manualParticipantId ? 'manual:'+player.manualParticipantId : null;
              match.team1SlotIds=left.map(slotId);match.team2SlotIds=right.map(slotId);
            }
            if (g.superEightLetters) match.groupLetterAssignments = g.superEightLetters;
            if (plan.series) { match.rotationSeries = true; match.category = phaseCfg.category || ''; }
            if (phaseCfg.category) match.category = phaseCfg.category;
            g.matches.push(match); allMatches.push(match);
          });
        });
      });
      var rotationResult = { matches: allMatches, groups: groups };
      if (_waitlist.length) rotationResult.waitlist = _waitlist;
      return rotationResult;
    }
    // Grade parcial da competição por times. Estruturado usa a permutação aleatória
    // criada para ESTE sorteio; assim Light/Power/Extreme repetem os adversários na
    // mesma ordem entre si, mas um novo sorteio realmente muda os confrontos.
    // [[regression_structured_draw_is_random_per_draw]]
    // Grade parcial de grupos: `wanted` é o número de jogos por UNIDADE que entra
    // em quadra. Não pertence à competição agregada por times. `identityOf` existe
    // apenas para o modo estruturado: ordem estável por UID/id, nunca por nome de
    // exibição, para que renomear uma pessoa não redesenhe uma fase já configurada.
    function _partialGroupSchedule(players, wanted, mode, identityOf) {
      var ordered = players.slice();
      identityOf = identityOf || function (entry) {
        if (!entry) return '';
        if (entry.uid) return String(entry.uid);
        if (entry.p1Uid || entry.p2Uid) return String(entry.p1Uid || '') + '|' + String(entry.p2Uid || '');
        return String(entry.id || '');
      };
      if (mode === 'structured') {
        ordered = ordered.map(function (entry, index) { return { entry: entry, index: index, id: String(identityOf(entry) || '') }; })
          .sort(function (a, b) { return a.id.localeCompare(b.id) || a.index - b.index; })
          .map(function (item) { return item.entry; });
      }
      else for (var i = ordered.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var swap = ordered[i]; ordered[i] = ordered[j]; ordered[j] = swap; }
      var all = roundRobinSchedule(ordered);
      var maxGames = Math.max(0, ordered.length - 1);
      wanted = Math.min(Math.max(1, parseInt(wanted, 10) || 1), maxGames);
      if (wanted >= maxGames) return all;

      // Seleciona uma grade parcial pelo GRAU de cada unidade, não por "primeiras
      // rodadas". Isso preserva exatamente `gamesPerUnit` quando a matemática
      // permite (N × jogos é par), inclusive em grupos ímpares: 5 unidades × 2
      // jogos = ciclo de 5 confrontos, não seis jogos acidentais. A ordem das
      // rodadas original continua, então ninguém aparece em dois jogos na mesma
      // rodada. Quando N × jogos é ímpar, uma igualdade perfeita é impossível;
      // o resultado fica equilibrado: uma unidade joga um jogo a menos, nunca a
      // mais do que o número escolhido.
      var indexOf = new Map();
      ordered.forEach(function (entry, index) { indexOf.set(entry, index); });
      var degrees = ordered.map(function () { return 0; });
      var selected = {};
      function edgeKey(a, b) { return a < b ? a + ':' + b : b + ':' + a; }
      function choose(a, b) {
        var key = edgeKey(a, b);
        if (selected[key] || degrees[a] >= wanted || degrees[b] >= wanted) return false;
        selected[key] = true; degrees[a]++; degrees[b]++; return true;
      }
      // Base regular de grau par: vizinhos circulares. Para grau ímpar e N par,
      // soma a oposição perfeita. Esses dois casos cobrem toda grade regular
      // possível de um grafo completo.
      var regular = (ordered.length * wanted) % 2 === 0;
      if (regular) {
        var half = Math.floor(wanted / 2);
        for (var distance = 1; distance <= half; distance++) {
          for (var i = 0; i < ordered.length; i++) choose(i, (i + distance) % ordered.length);
        }
        if (wanted % 2 === 1) {
          var opposite = ordered.length / 2;
          for (var j = 0; j < opposite; j++) choose(j, j + opposite);
        }
      } else {
        // Não existe grau ímpar igual para N ímpar. Começa no grau par inferior e
        // completa com um emparelhamento quase perfeito. A escolha gulosa das
        // rodadas deixava um confronto possível de fora (ex.: 23×19). O passo
        // (N−1)/2 é coprimo com N ímpar: percorre todos os vértices num ciclo e
        // fornece floor(N/2) arestas disjuntas fora da base circular.
        var base = wanted - 1;
        for (var d = 1; d <= Math.floor(base / 2); d++) {
          for (var x = 0; x < ordered.length; x++) choose(x, (x + d) % ordered.length);
        }
        var step = (ordered.length - 1) / 2;
        for (var k = 0; k + 1 < ordered.length; k += 2) {
          choose((k * step) % ordered.length, ((k + 1) * step) % ordered.length);
        }
      }
      return all.map(function (round) {
        var pairs = round.pairs.filter(function (pair) { return !!selected[edgeKey(indexOf.get(pair.a), indexOf.get(pair.b))]; });
        return pairs.length ? { round: round.round, pairs: pairs } : null;
      }).filter(Boolean);
    }
    function groupSchedule(players, schedule) {
      var degree = players.length - 1, wanted = schedule.gamesPerUnit;
      if (degree < 1 && schedule.allowRepeat === true) throw new Error('São necessárias duas unidades para montar confrontos.');
      if (schedule.allowRepeat !== true || wanted <= degree) return _partialGroupSchedule(players, wanted, schedule.mode);
      var total = [], offset = 0;
      var full = roundRobinSchedule(players);
      var cycles = Math.floor(wanted / degree);
      for (var cycle = 0; cycle < cycles; cycle++) {
        full.forEach(function (r) { total.push({round:offset + r.round, pairs:r.pairs}); });
        offset += full.length;
      }
      if (wanted % degree) _partialGroupSchedule(players, wanted % degree, schedule.mode).forEach(function (r) {
        total.push({round:offset + r.round, pairs:r.pairs});
      });
      return total;
    }
    // v4.4.x: ida-e-volta (turnos=2) — repete a grade com mando invertido.
    // O turno explícito da fase vence o sinal legado _doubleRR.
    var _turnos = (phaseCfg && phaseCfg.turnos === 'ida_volta') ? 2
      : (phaseCfg && phaseCfg.turnos === 'ida') ? 1
      : (phaseCfg && phaseCfg._doubleRR) ? 2 : 1;
    groups.forEach(function (g) {
      // O grupo é sempre composto pelas unidades que efetivamente jogam (uma dupla ou
      // um individual). `roundRobinSchedule` cria só jogos reais; BYE pertence somente
      // à eliminatória e não pode aparecer nem contar nesta fase.
      // v3.1.9: round-robin via núcleo compartilhado (método do círculo) → rodadas
      // BALANCEADAS dentro do grupo. Estático: todos os jogos existem de uma vez.
      var normalizedCompetition = _teamCompetitionCore && typeof _teamCompetitionCore.normalize === 'function'
        ? _teamCompetitionCore.normalize(_teamCompetition) : null;
      var teamSchedule = normalizedCompetition && normalizedCompetition.enabled && normalizedCompetition.schedule && normalizedCompetition.schedule.enabled ? normalizedCompetition.schedule : null;
      var classificationSchedule = localPlan ? localPlan.schedule : phaseCfg && phaseCfg.classification && phaseCfg.classification.schedule;
      var genericSchedule = classificationSchedule && parseInt(classificationSchedule.gamesPerUnit, 10) >= 1
        ? classificationSchedule : null;
      // Campo novo vence; campo de times permanece só como leitor de documentos
      // anteriores à separação entre agenda e classificação agregada.
      var sched = genericSchedule
        ? groupSchedule(g.players, genericSchedule)
        : (teamSchedule
          ? _partialGroupSchedule(g.players, _teamCompetitionCore && _teamCompetitionCore.gamesPerPairForCategory
              ? _teamCompetitionCore.gamesPerPairForCategory(_teamCompetition, phaseCfg && phaseCfg.category)
              : ((teamSchedule.gamesPerPairByCategory && teamSchedule.gamesPerPairByCategory[phaseCfg && phaseCfg.category]) || teamSchedule.gamesPerPair || teamSchedule.gamesPerTeam), teamSchedule.mode, function (entry) {
              return _teamCompetitionCore && _teamCompetitionCore.teamIdOf ? _teamCompetitionCore.teamIdOf(entry) : '';
            })
          : roundRobinSchedule(g.players));
      // Uma grade parcial pode ter lacunas nos números originais do método do
      // círculo. A volta começa APÓS a última rodada da ida, não após a
      // quantidade de rodadas ocupadas (que podia sobrepor ida e volta).
      var nRounds = sched.reduce(function (last, rd) { return Math.max(last, rd.round); }, 0);
      for (var turn = 0; turn < _turnos; turn++) {
        sched.forEach(function (rd) {
          rd.pairs.forEach(function (pr) {
            var A = (turn === 0) ? pr.a : pr.b;   // volta: inverte mando
            var B = (turn === 0) ? pr.b : pr.a;
            if (_teamCompetitionCore && typeof _teamCompetitionCore.allowsMatch === 'function' &&
              !_teamCompetitionCore.allowsMatch(A, B, _teamCompetition)) return;
            var m = {
              id: mkId(), round: rd.round + turn * nRounds, bracket: 'group', groupIdx: g.groupIdx, groupName: g.name, tierLabel: g.name,
              p1: A.displayName, p2: B.displayName, team1Obj: A, team2Obj: B,
              winner: null, scoreP1: null, scoreP2: null,
              label: (_turnos > 1 ? ((turn === 0 ? 'Ida' : 'Volta') + ' • ') : '') + g.name + ' • ' + A.displayName + ' vs ' + B.displayName
            };
            if (_teamCompetitionCore && typeof _teamCompetitionCore.teamIdOf === 'function') {
              m.p1CompetitionTeamId = _teamCompetitionCore.teamIdOf(A);
              m.p2CompetitionTeamId = _teamCompetitionCore.teamIdOf(B);
            }
            _carimbaUidsNoSlot(m);   // o slot se descreve por uid, como no Confra
            g.matches.push(m); allMatches.push(m);
          });
        });
      }
      if (teamForm) {
        var games = _teamCompetitionCore.gamesPerPairForCategory(_teamCompetition,phaseCfg.category);
        var counts = new Map(g.players.map(entry=>[entry,0]));
        g.matches.forEach(function (match) {
          counts.set(match.team1Obj,counts.get(match.team1Obj)+1); counts.set(match.team2Obj,counts.get(match.team2Obj)+1);
        });
        if (Array.from(counts.values()).some(n=>n!==games))
          throw new Error('A grade da categoria não comporta a quantidade de jogos por dupla com esses grupos e times.');
      }
    });
    var _ret = { matches: allMatches, groups: groups };
    if (_waitlist.length) _ret.waitlist = _waitlist;  // suplentes (grupos de mesmo tamanho) → storePhase → standbyParticipants
    return _ret;
  }

  function buildPhaseGroupStage(prevGroups, phaseCfg, computeStandings, idPrefix, det) {
    det = det || {};
    idPrefix = idPrefix || 'phg';
    if (phaseCfg.classification?.partnerRotation === 'groups') {
      var result = { matches:[], groups:[] };
      phaseCfg.classification.rotationCategoryRules.forEach(function (rule, ci) {
        var source = prevGroups.filter(function (group) { return _groupCategory(group) === rule.category; });
        if (!source.length) return;
        var entrants = _poolFromPrev(source, phaseCfg, computeStandings).map(function (entry) {
          var members = entry.participants || [];
          return members.length === 1 ? Object.assign({}, entry, members[0]) : entry;
        });
        if (!entrants.length) return;
        var built = genGroupsFromPool(entrants, Object.assign({},phaseCfg,{category:rule.category,_rotationRandom:det.rnd}), idPrefix+'-c'+ci);
        built.groups.forEach(function (group) {
          group.category=rule.category;
          if (rule.category) group.name=rule.category+' · '+group.name;
          group.matches.forEach(function (match) { match.groupName=group.name; });
        });
        result.matches.push.apply(result.matches,built.matches); result.groups.push.apply(result.groups,built.groups);
      });
      return result;
    }
    var pool = _poolFromPrev(prevGroups, phaseCfg, computeStandings);
    if (!pool.length) return { matches: [], groups: [] };
    return genGroupsFromPool(pool, phaseCfg, idPrefix);
  }

  // Uma config de fase é "Fase de Grupos" (round-robin, sem eliminação embutida)?
  // ── FORMATO CANÔNICO (fonte única) — os 3 formatos da visão do dono. ─────────
  // Rei/Rainha NÃO é um 4º formato: é um MODO DE SORTEIO (isMonarchDraw), ortogonal.
  // classifyPhaseFormat devolve o FORMATO; o roteamento do gerador dá precedência ao
  // modo de sorteio monarca. Os _phaseIs* abaixo são wrappers (compat) sobre estas.
  function isMonarchDraw(cfg) {
    if (!cfg) return false;
    // Rei/Rainha é MODO de sorteio, NUNCA formato: detecta SÓ por reiRainha/drawMode. O antigo
    // fallback por regex no cfg.format ('Rei/Rainha da Praia') foi APAGADO na campanha
    // kill-monarch-format (jul/2026) — nenhuma detecção lê o format string.
    return cfg.reiRainha === true || cfg.drawMode === 'rei_rainha';
  }
  function _copyPhaseValue(value) {
    if (Array.isArray(value)) return value.map(_copyPhaseValue);
    if (value && Object.prototype.toString.call(value) === '[object Object]') {
      var copy = {};
      Object.keys(value).forEach(function (key) { copy[key] = _copyPhaseValue(value[key]); });
      return copy;
    }
    return value;
  }
  function _validatedPhaseCfg(cfg) {
    if (!cfg || typeof cfg !== 'object') throw new Error('Configuração de fase ausente.');
    if (cfg.kind === 'classification') {
      if (!cfg.classification || (cfg.classification.structure !== 'groups' && cfg.classification.structure !== 'round_robin')) {
        throw new Error('Estrutura de fase classificatória inválida.');
      }
    } else if (cfg.kind === 'elimination') {
      if (!cfg.elimination || (cfg.elimination.bracketType !== 'single' && cfg.elimination.bracketType !== 'double')) {
        throw new Error('Tipo de chave eliminatória inválido.');
      }
    } else throw new Error('Domínio da fase ausente ou inválido.');
    return cfg;
  }
  var _nodeFormat2 = null;
  function _realFormat2() {
    if (typeof window !== 'undefined' && window.FORMAT2) return window.FORMAT2;
    // Testes Node isolados não têm o shell do navegador. Carregar o MESMO FORMAT2
    // em VM, sem criar um tradutor alternativo nem mexer no global.window dos testes.
    if (typeof require === 'function' && typeof module !== 'undefined' && module.exports) {
      if (!_nodeFormat2) {
        var fs = require('fs'), path = require('path'), vm = require('vm');
        var sandbox = { window: {} };
        vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'format2.js'), 'utf8'), sandbox);
        _nodeFormat2 = sandbox.window.FORMAT2;
      }
      return _nodeFormat2;
    }
    return null;
  }
  function projectPhaseCfg(cfg, context, index) {
    var marker = '__scoreplacePhaseProjectionMarker';
    if (cfg && Object.prototype.hasOwnProperty.call(cfg, marker)) throw new Error('Marcador de fase reservado.');
    if (!cfg || typeof cfg !== 'object') throw new Error('Configuração de fase inválida.');
    if (Object.prototype.hasOwnProperty.call(cfg, '_entrantsByDest')) {
      cfg = Object.assign({}, cfg);
      delete cfg._entrantsByDest; // plano de entradas é calculado, nunca aceito do documento
    }
    if (cfg.kind != null) {
      if (cfg.kind !== 'classification' && cfg.kind !== 'elimination') throw new Error('Domínio da fase ausente ou inválido.');
      var domain = cfg.kind === 'classification'
        ? cfg.classification && cfg.classification.structure
        : cfg.elimination && cfg.elimination.bracketType;
      if (domain != null) return _validatedPhaseCfg(_copyPhaseValue(cfg));
    }
    var projector = _realFormat2()?.projectLegacyPhases;
    if (typeof projector !== 'function') throw new Error('Tradutor de fases indisponível.');
    if (!context || !Number.isInteger(index) || index < 0) throw new Error('Contexto de fase obrigatório.');
    // O tradutor lê campos do topo e copia cada fase: não duplicar elenco/jogos
    // inteiros só para projetar uma configuração histórica em memória.
    var envelope = Object.assign({}, context, {
      phases: Array.isArray(context.phases) ? context.phases.map(function (phase) { return Object.assign({}, phase); }) : null
    });
    if (!Array.isArray(envelope.phases) || index >= envelope.phases.length) throw new Error('Índice de fase inválido.');
    envelope.phases[index] = Object.assign(_copyPhaseValue(cfg), { [marker]: true });
    var plan = projector(envelope);
    var matches = (plan && Array.isArray(plan.phases) ? plan.phases : []).filter(function (phase) { return phase && phase[marker] === true; });
    if (matches.length !== 1) throw new Error('Não foi possível identificar a fase traduzida.');
    var projected = _copyPhaseValue(matches[0]);
    delete projected[marker];
    if (cfg.kind != null && projected.kind !== cfg.kind) throw new Error('Domínio da fase traduzida diverge do original.');
    return _validatedPhaseCfg(projected);
  }
  function classifyPhaseFormat(cfg) {
    _validatedPhaseCfg(cfg);
    if (cfg.kind === 'elimination') return 'elim';
    if (cfg.kind === 'classification') {
      if (cfg.classification && cfg.classification.structure === 'groups') return 'groups';
      return 'league';
    }
    throw new Error('Domínio da fase inválido.');
  }
  function _readPhaseCfg(cfg, context, index) {
    try { return projectPhaseCfg(cfg, context, index); }
    catch (e) {
      // Erro de dado não vira fase concluída; registrar uma vez permite diagnosticar
      // a configuração sem registrar nomes, placares ou o documento do torneio.
      var key = String(index) + ':' + String(e && e.message);
      if (!_phaseReadWarnings[key]) {
        _phaseReadWarnings[key] = true;
        if (typeof console !== 'undefined' && console.warn) console.warn('[phases] fase ilegível no índice ' + index + ': ' + (e && e.message));
      }
      return null;
    }
  }
  var _phaseReadWarnings = {};
  function _readPhaseFormat(cfg) {
    try { return classifyPhaseFormat(cfg); } catch (e) { return null; }
  }
  function _phaseIsGroups(cfg) {
    return !isMonarchDraw(cfg) && _readPhaseFormat(cfg) === 'groups';
  }
  function _phaseIsMonarch(cfg) { return !!cfg && cfg.kind === 'classification' && _readPhaseFormat(cfg) !== null && isMonarchDraw(cfg); }

  // REI/RAINHA como fase (qualquer índice): NÃO tem gerador próprio — é MODO de
  // sorteio do formato Pontos Corridos. Fase 0: generatePhase → ramo league →
  // _generateNextRound com ligaRoundFormat='rei_rainha' (t.rounds[].monarchGroups).
  // Fase N: materializeNextPhase → league incremental (pool em t.phaseRounds[idx]) →
  // _phaseGenNextLeagueRound honra cfg.reiRainha. Os geradores de RODADA ÚNICA
  // (buildPhaseMonarchStage/genMonarchFromPool) foram REMOVIDOS na campanha
  // project_kill_monarch_format_campaign — a leitura dos dados ANTIGOS (matches
  // bracket:'monarch' em t.matches) segue em prevPhaseGroups/bracketPhaseGroups
  // (compat de torneios já sorteados em prod).

  // ── generatePhase — O GERADOR CANÔNICO ÚNICO (pool, cfg) → estrutura ──────────
  // Contrato project_unify_initial_phase_canonical: UM gerador recebe (pool, cfg) →
  // estrutura. A posição é só índice. generateDrawFunction (Fase 0, pool = inscritos) e
  // materializeNextPhase (Fase N, pool = transição via _poolFromPrev) chamam o MESMO.
  // Despacha por FORMATO (classifyPhaseFormat) + MODO (isMonarchDraw — Rei/Rainha é modo,
  // não formato). Eliminatória usa o núcleo único genTierBracket (linha única; tiers
  // Ouro/Prata da Fase N são extensão sobre o MESMO núcleo, em buildPhaseBrackets).
  function _shufflePool(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  // Ordena o pool da INSCRIÇÃO segundo os eixos de seeding (cabeças VIP, equilíbrio por
  // categoria). Após o seeding, a distribuição serpentina (grupos) ou a semente 1×N (elim)
  // ESPALHA os cabeças. Eixos vêm da cfg; os predicados (isVip/catOf) vêm do ctx.
  function _seedEnrollmentPool(pool, cfg, ctx) {
    var out = pool.slice();
    if (cfg && cfg.seedCategory && ctx && typeof ctx.catOf === 'function') {
      out = out.map(function (e, i) { return { e: e, i: i, c: String(ctx.catOf(e) || '~') }; })
        .sort(function (a, b) { return a.c < b.c ? -1 : a.c > b.c ? 1 : a.i - b.i; }).map(function (o) { return o.e; });
    }
    if (cfg && cfg.seedVip && ctx && typeof ctx.isVip === 'function') {
      var vip = [], rest = [];
      out.forEach(function (e) { (ctx.isVip(e) ? vip : rest).push(e); });
      out = vip.concat(rest);
    }
    return out;
  }

  // generatePhase — O GERADOR ÚNICO. Recebe um POOL de entrantes + cfg → estrutura
  // (flat tagueada). Em QUALQUER posição:
  //  • Fase 0  → cfg.source.type==='enrollment': aplica os EIXOS da inscrição
  //              (embaralhar, cabeças VIP/categoria) antes de gerar. teamSize/dupla e
  //              resolução pot-2 são tratados pelo chamador na montagem do pool/cfg.
  //  • Fase N  → pool já ranqueado pela transição: sem embaralhar (semente preservada).
  // Categorias: o chamador separa o pool por categoria e chama 1× por categoria (cada
  // chamada tagueia matches com cfg.category). Liga incremental devolve {incrementalLeague}.
  // Gera a chave de eliminação (1 linha) a partir de um pool já ordenado. Honra a
  // resolução de não-potência-de-2 da cfg (bye/playin → genTierBracket; dupla via flag).
  // ── DUPLA ELIMINATÓRIA: R1 do upper a partir de um pool semeado ──────────────
  // Fonte ÚNICA usada tanto pela Fase 0 (inscrição → _genElimFromPool) quanto pela
  // transição entre fases (buildPhaseBrackets → _duplaClassic). Antes eram 2 cópias
  // que só faziam pareamento cru (n → n/2 jogos, BYE se ímpar) e IGNORAVAM o
  // bracketResolution → fora de potência de 2 sobravam vagas mortas (p2=TBD que nunca
  // preenchia) em toda rodada de contagem ímpar. Agora, com resolução 'playin'
  // (repescagem): TODOS jogam uma rodada de repescagem (round 0, g=floor(n/2) jogos);
  // os vencedores + os MELHORES DERROTADOS (rankeados por _resolveRepFills quando a R1
  // fecha) completam a pow2 alvo (=pow2 acima dos vencedores) → chave-de-T que o
  // _buildDoubleElimBracket monta como Dupla Eliminatória limpa. Retorna sempre
  // { matches, needsDoubleElim:true }. Ver project_dupla_elim_repechage.
  function _duplaR1FromPool(pool, resolution, idPrefix) {
    pool = pool || [];
    var n = pool.length;
    var pow2 = n > 0 && (n & (n - 1)) === 0;
    if (resolution === 'playin' && n > 2 && !pow2) {
      // ── PLAY-IN CLÁSSICO (planilha do dono, project_bye_rep_auto_resolution) ──────────────
      // Reduz a chave SUPERIOR pra P_lo (maior pow2 ≤ n) via uma rodada preliminar (round 0)
      // entre os PIORES semeados. Os `direct` melhores sobem direto pra R1 sup; os vencedores
      // do play-in completam a R1 sup; os PERDEDORES do play-in caem na chave INFERIOR (2ª vida,
      // ninguém eliminado na 1ª — project_inclusion_philosophy_canon). A superior é pow2 LIMPA
      // (P_lo) → halving sem rodada ímpar → SEM repFill/ressurreição → SEM double-book. A inferior
      // usa BYE no ímpar (não repescagem — a repescagem recursiva foi substituída por esta
      // resolução automática). O upper R2+, a inferior e a grande final saem no
      // _buildRepechageDoubleElim, que lê o round 0 (play-in) + round 1 (R1 sup) daqui.
      var P_lo = 1; while (P_lo * 2 <= n) P_lo *= 2;        // maior pow2 ≤ n = tamanho da chave superior
      var reps = n - P_lo;                                   // jogos de play-in (round 0)
      var direct = 2 * P_lo - n;                             // sobem direto (seeds 0..direct-1); direct+2·reps = n
      // Play-in R0: `reps` jogos entre os 2·reps PIORES semeados (mirror interno do pool de baixo).
      var playin = [];
      for (var k = 0; k < reps; k++) {
        var pa = pool[direct + k], pb = pool[n - 1 - k];
        playin.push({
          id: idPrefix + '-pi' + k, round: 0, bracket: 'upper', isPlayIn: true,
          p1: pa.displayName, p2: pb.displayName, team1Obj: pa, team2Obj: pb,
          p1Seed: (direct + k), p2Seed: (n - 1 - k), winner: null, scoreP1: null, scoreP2: null
        });
      }
      // R1 sup (round 1): P_lo/2 jogos, semeadura espelho 1×P_lo (seed s × seed P_lo-1-s).
      var r1 = [];
      for (var j = 0; j < P_lo / 2; j++) r1.push({
        id: idPrefix + '-u' + j, round: 1, bracket: 'upper',
        p1: 'TBD', p2: 'TBD', team1Obj: null, team2Obj: null,
        p1Seed: j, p2Seed: (P_lo - 1 - j), winner: null, scoreP1: null, scoreP2: null
      });
      var _r1place = function (seed) { var jj = Math.min(seed, P_lo - 1 - seed); return { m: r1[jj], slot: (seed < P_lo / 2 ? 'p1' : 'p2') }; };
      // Times diretos (seeds 0..direct-1) postos já na R1 sup.
      for (var s = 0; s < direct; s++) {
        var pt = pool[s], loc = _r1place(s);
        loc.m[loc.slot] = pt.displayName; loc.m[loc.slot === 'p1' ? 'team1Obj' : 'team2Obj'] = pt;
      }
      // Vencedores do play-in preenchem os slots restantes (seeds direct..P_lo-1) via nextMatchId.
      playin.forEach(function (pg, kk) {
        var seed = direct + kk, loc = _r1place(seed);
        pg.nextMatchId = loc.m.id; pg.nextSlot = loc.slot;
      });
      return {
        matches: playin.concat(r1), needsRepechageDoubleElim: true,
        repMeta: { mode: 'playin', P_lo: P_lo, reps: reps, direct: direct, n: n, idPrefix: idPrefix }
      };
    }
    // BYE CANÔNICO fora de pow2 — MESMA lógica do single-elim (genTierBracket): completa até a
    // MENOR pow2 >= n com BYEs nos MELHORES semeados (espelho 1×N: p1=melhor, p2=pior; sobra vira
    // BYE nos topo). O BYE avança direto pra R2 sup. A ÚNICA diferença no dupla é o perdedor do
    // jogo REAL cair na chave inferior — feito pelo builder (mode:'bye'). bye é bye, indep. de formato.
    if (resolution === 'bye' && n > 2 && !pow2) {
      var BYE_L = 'BYE (Avança Direto)';
      var powB = 1; while (powB < n) powB *= 2;                 // menor pow2 >= n
      var r1B = [];
      for (var bi = 0; bi < powB / 2; bi++) {
        var ba = pool[bi] || null, bb = pool[powB - 1 - bi] || null; // espelho: BYEs caem nos melhores
        var isByeB = !ba || !bb;
        r1B.push({
          id: idPrefix + '-u' + bi, round: 1, bracket: 'upper',
          p1: ba ? ba.displayName : BYE_L, p2: bb ? bb.displayName : BYE_L,
          team1Obj: ba || null, team2Obj: bb || null,
          p1Seed: bi, p2Seed: (powB - 1 - bi),
          winner: isByeB ? ((ba || bb).displayName) : null, isBye: isByeB, scoreP1: null, scoreP2: null
        });
      }
      return { matches: r1B, needsRepechageDoubleElim: true, repMeta: { mode: 'bye', hi: powB, n: n, idPrefix: idPrefix } };
    }
    // Pareamento cru (default sem resolução explícita). DÍVIDA CONHECIDA: p/ dupla-elim FORA de
    // pow2 isto NÃO completa até a pow2 (14 → 7 jogos ímpares → vagas mortas). As resoluções
    // canônicas fora de pow2 são REPESCAGEM (playin) e BYE (acima). Ver feedback_resolution_one_logic.
    var dms = [];
    for (var i = 0; i < n; i += 2) {
      var a = pool[i], b = (i + 1 < n) ? pool[i + 1] : null;
      var bye = !b;
      dms.push({
        id: idPrefix + '-u' + (i / 2), round: 1, bracket: 'upper',
        p1: a.displayName, p2: bye ? 'BYE (Avança Direto)' : b.displayName,
        team1Obj: a, team2Obj: bye ? null : b,
        winner: bye ? a.displayName : null, isBye: bye, scoreP1: null, scoreP2: null
      });
    }
    return { matches: dms, needsDoubleElim: true };
  }

  // NAMESPACE DETERMINÍSTICO pros ids estruturais. `idPrefix` vem como
  // 'p0-<Date.now()>' (e '-c<i>' por categoria) — o timestamp destruiria a
  // propriedade que o motor novo compra: id derivável de (N, formato). Tira o
  // carimbo de tempo e mantém fase + categoria, que É o que precisa separar
  // (fase 0 e fase 1 têm, cada uma, o seu VC-R1-P1).
  function _nsDeterministico(idPrefix) {
    return String(idPrefix || 'p0').replace(/-\d{6,}/g, '') || 'p0';
  }

  // MOTOR DE CHAVES DETERMINÍSTICO (js/views/chaves.js + chaves-adapter.js).
  // A chave é função pura de (nº de participantes, formato) — cada N tem UM
  // desenho. Substitui genTierBracket/_duplaR1FromPool/_buildDoubleElimBracket
  // pra Eliminatória Simples e Dupla.
  //
  // QUEM MANDA NA RESOLUÇÃO DE POTÊNCIA DE 2 É A LÓGICA, NÃO O ORGANIZADOR
  // (regra do dono, 25/jul): aplica-se o que exige MENOS intervenção — o menor
  // entre vagas (B−N) e perdedores disponíveis (N−B/2); empate vai pra bye.
  // `cfg.bracketResolution` é IGNORADO de propósito. 'exclusion' e 'standby'
  // (que cortavam gente até a potência abaixo) deixam de existir: ninguém é
  // cortado, todos jogam.
  function _genElimFromChaves(pool, cfg, idPrefix, dupla, bracketKey) {
    var A = (typeof window !== 'undefined') && window._chavesAdapter;
    if (!A && typeof require === 'function') { try { A = require('./chaves-adapter.js'); } catch (e) {} }
    if (!A) throw new Error('phases-engine: chaves-adapter não carregado');
    // Linha/categoria com 0 ou 1 participante não tem chave: com 1, ele é campeão
    // direto (a convergência lê `soleWinner` pra mandá-lo à grande final). O motor
    // exige N>=2 — sem este guard, uma linha de 1 estourava.
    if (!pool || pool.length === 0) return { matches: [], finalMatchId: null, soleWinner: null };
    if (pool.length === 1) {
      var loneName = pool[0].displayName || pool[0].name || null;
      var loneUids = (typeof window !== 'undefined' && typeof window._participantUids === 'function')
        ? window._participantUids(pool[0]) : [];
      return { matches: [{ id: idPrefix + '-bye', round: 1, bracket: bracketKey || 'main',
        p1: loneName, p2: 'BYE (Avança Direto)', winner: loneName, isBye: true,
        team1Obj: pool[0], p1Uid: loneUids.length === 1 ? loneUids[0] : null,
        team1Uids: loneUids, winnerUid: loneUids.length === 1 ? loneUids[0] : null,
        winnerUids: loneUids }], finalMatchId: null, soleWinner: loneName };
    }
    // SEMEADURA: a chave emparelha posições adjacentes (é o que permite crescer sem
    // resortear). Quando o pool chega ORDENADO POR MÉRITO — classificados de uma fase
    // anterior, linha Ouro/Prata — a ordem significa alguma coisa e precisa virar
    // espelho 1×N, senão o 1º pega o 2º na estreia. Na Fase 0 o pool já vem
    // embaralhado por _shufflePool, e aí semear seria só embaralhar de novo.
    var _daInscricao = !!(cfg && cfg.source && cfg.source.type === 'enrollment');
    var built = A.build(pool.length, dupla ? 'dupla' : 'simples', {
      participantes: pool,
      prepareSurplusDecision: cfg && cfg._prepareSurplusDecision,
      phaseIndex: cfg && cfg._surplusPhaseIndex,
      category: cfg && cfg._surplusCategory,
      // Convergência e a exceção autorizada de oito atletas compartilham
      // o mesmo gate; cfg.thirdPlace:false antigo não desliga a disputa.
      tierThird: !(cfg && cfg._terceiroNestaChave === false) &&
        _thirdPlaceAllowed(cfg),
      /* ⛔⛔ A ESCOLHA DO ORGANIZADOR ENTRE OS TRÊS DESENHOS (bloco 7 da reforma) passa daqui para o
       * adapter e do adapter para o motor. Ausente = repescagem, que é o que todo torneio existente é.
       * ⚠️ A leitura é do DOCUMENTO, não da tela: a política é decidida antes do sorteio e congelada,
       * e quem desenha é o servidor pela mesma cópia. */
      politicaDaChave: (cfg && cfg.politicaDaChave) || (cfg && cfg.torneio && cfg.torneio.politicaDaChave) || null,
      grandFinal: !(cfg && cfg.grandFinalPolicy === 'separate'),
      grandFinalReset: cfg && Object.prototype.hasOwnProperty.call(cfg, 'grandFinalReset')
        ? cfg.grandFinalReset === true : undefined,
      ns: _nsDeterministico(idPrefix),
      bracketKey: bracketKey || null,
      semear: !_daInscricao,
      seedingMode: cfg && ['balanced', 'draw'].indexOf(cfg.bracketSeeding) >= 0 ? cfg.bracketSeeding : 'seed',
      rnd: cfg && cfg._det && cfg._det.rnd
    });
    markFinalSeries(built.matches, built.meta.finalId, Number(cfg && cfg.finalSeriesBestOf || 1));
    if (dupla && cfg && cfg.grandFinalPolicy === 'separate') {
      built.matches.filter(function (m) { return m.bracket === 'lower' && !m.nextMatchId; })
        .forEach(function (m) { markFinalSeries(built.matches, m.id, Number(cfg.finalSeriesBestOf || 1)); });
    }
    // chaves monta a chave INTEIRA (na dupla: superior + inferior + grande final),
    // então nada de needsDoubleElim — não há 2º construtor pra rodar depois.
    //
    // `finalMatchId` é CONTRATO com quem monta a convergência entre linhas: a final
    // de cada linha é ligada à grande final, e o vice ao 3º/4º do nível da
    // convergência. Sem devolver isto, `grandfinal-lines` estourava com
    // "Cannot read properties of undefined (reading 'nextSlot')".
    // `soleWinner` idem pro caso de linha com 1 participante só (campeão por W.O.).
    return {
      matches: built.matches,
      finalMatchId: built.meta.finalId || null,
      chavesMeta: built.meta
    };
  }

  function _genElimFromPool(pool, cfg, idPrefix) {
    /* ⛔ Aqui havia `var _third = cfg.thirdPlace !== false`, DECLARADA E NUNCA USADA — resto da flag
     * que morreu na 2.1.41. Apagada em 26/set/2026 com o resto: variável morta que lê campo morto é
     * o convite para alguém "religar" a opcionalidade achando que ela fazia algo. */
    _validatedPhaseCfg(cfg);
    var dupla = cfg.elimination.bracketType === 'double';
    if (pool.length === 1) {
      // 1 inscrito → campeão por BYE (preserva o legado da Fase 0).
      // v4.5.71: identidade por uid no slot real (p1 = campeão).
      var _byeUids = (typeof window._participantUids === 'function') ? window._participantUids(pool[0]) : [];
      return { matches: [{ id: idPrefix + '-bye', round: 1, bracket: 'main', p1: pool[0].displayName, p2: 'BYE (Avança Direto)', winner: pool[0].displayName, isBye: true, team1Obj: pool[0], p1Uid: (_byeUids.length === 1 ? _byeUids[0] : null), team1Uids: _byeUids, winnerUid: (_byeUids.length === 1 ? _byeUids[0] : null), winnerUids: _byeUids }] };
    }
    // MOTOR ÚNICO pras duas eliminatórias. A chave inteira sai de chave(N, formato):
    // simples = árvore + 3º/4º; dupla = superior + inferior + grande final (sem
    // segundo construtor). Ids ESTRUTURAIS (p0-VC-R1-P3), então recalcular é seguro
    // e a entrada tardia deixa de precisar de cirurgia.
    return _genElimFromChaves(pool, cfg, idPrefix, dupla);
  }

  function _genElimByLinesFromPool(pool, cfg, idPrefix) {
    var mapping = cfg && cfg.mapping;
    if (!Array.isArray(mapping) || mapping.length < 2 || cfg.elimination.bracketType !== 'single') {
      return _genElimFromPool(pool, cfg, idPrefix);
    }
    if (pool.length < mapping.length) {
      throw new Error('A quantidade de chaves paralelas excede a de participantes elegíveis.');
    }
    // Na inscrição ainda não existe ranking. O pool já foi sorteado e contém as
    // unidades competitivas prontas (atleta, dupla ou time). Distribuir os próprios
    // objetos preserva UIDs e duplas; passar por buildEntrantsByDest os formaria de novo.
    var byDest = {};
    mapping.forEach(function (m) { byDest[m.dest] = []; });
    pool.forEach(function (entry, i) { byDest[mapping[i % mapping.length].dest].push(entry); });
    var phaseCfg = Object.assign({}, cfg, { source: { type: 'enrollment', mapping: mapping }, _entrantsByDest: byDest });
    return buildPhaseBrackets([], phaseCfg, null, idPrefix, cfg._det);
  }

  function generatePhase(pool, cfg, ctx) {
    ctx = ctx || {};
    var complete = cfg && ((cfg.kind === 'classification' && cfg.classification && cfg.classification.structure != null) ||
      (cfg.kind === 'elimination' && cfg.elimination && cfg.elimination.bracketType != null));
    if (!complete && (!cfg || cfg.kind == null || cfg.kind === 'classification' || cfg.kind === 'elimination')) {
      var source = ctx.t || {};
      var phaseIndex = ctx.phaseIndex == null ? 0 : ctx.phaseIndex;
      if (!Array.isArray(source.phases) || !source.phases.length) {
        source = Object.assign({}, source, { phases: [cfg] });
        phaseIndex = 0;
      } else if (!Number.isInteger(ctx.phaseIndex) || ctx.phaseIndex < 0) {
        throw new Error('Índice obrigatório para sorteio de fase histórica.');
      }
      cfg = projectPhaseCfg(cfg, source, phaseIndex);
    } else cfg = projectPhaseCfg(cfg, null, 0);
    var idPrefix = ctx.idPrefix || 'gp';
    pool = (pool || []).slice();
    if (ctx.t && (ctx.phaseIndex == null || ctx.phaseIndex === 0) &&
        cfg && cfg.kind === 'classification' && cfg.classification?.partnerRotation === 'groups' &&
        typeof window._officialOpeningGroups === 'function') {
      var openingGroups = window._officialOpeningGroups(ctx.t);
      if (openingGroups && Object.keys(openingGroups).length) {
        cfg = Object.assign({}, cfg, {
          _officialOpeningGroups: openingGroups,
          _officialGroupNames: Object.fromEntries(Object.entries(openingGroups).map(function (entry) {
            var saved = ctx.t.officialGroupNamesByCategory?.[entry[0]];
            return [entry[0], entry[1].map(function (_, index) {
              return Array.isArray(saved) ? saved[index] : 'Grupo ' + (index + 1);
            })];
          }))
        });
      }
    }
    var enroll = !!(cfg && cfg.source && cfg.source.type === 'enrollment');
    if (enroll && !ctx.ordered && !cfg._officialOpeningGroups) {
      pool = _shufflePool(pool);
      pool = _seedEnrollmentPool(pool, cfg, ctx);
    }
    var fmt = classifyPhaseFormat(cfg);
    var monarch = isMonarchDraw(cfg);
    var built;
    // Rei/Rainha é MODO, não formato — TODO monarch roda no motor league INCREMENTAL
    // (t.rounds via _generateNextRound com ligaRoundFormat='rei_rainha'), inclusive as
    // cfgs legadas 'Rei/Rainha da Praia'/grupos_mata+rei_rainha. Multi-rodada → Rodada
    // Extra funciona em qualquer monarch. O gerador de RODADA ÚNICA (genMonarchFromPool
    // → t.matches) foi REMOVIDO (campanha project_kill_monarch_format_campaign).
    if (monarch || fmt === 'league') {
      // FASE 0 (inscrição): a 1ª rodada da Liga/Suíço é gerada pelo MESMO motor
      // incremental _generateNextRound, escrevendo o STORAGE NATIVO (t.rounds/t.standings).
      // Preserva categorias, equilíbrio, temporada e o autoDraw da Cloud Function (que
      // leem t.rounds). É o mesmo gerador da Fase N (lá via _phaseGenNextLeagueRound).
      if (enroll && ctx.t && typeof window !== 'undefined' && typeof window._generateNextRound === 'function') {
        var LT = ctx.t;
        if (monarch) LT.ligaRoundFormat = 'rei_rainha';
        LT.standings = pool.map(function (p) {
          var nm = p.displayName || p.name || '';
          var e = { name: nm, points: 0, wins: 0, losses: 0, pointsDiff: 0, played: 0 };
          var cs = (typeof window._getParticipantCategories === 'function') ? window._getParticipantCategories(p) : [];
          if (cs && cs.length) { e.category = cs[0]; e.categories = cs; }
          return e;
        });
        LT.rounds = []; LT.status = 'active';
        window._generateNextRound(LT);
        if (LT.superEight === true && LT.superEightDrawMode === 'single') {
          // Sorteio único materializa somente as rodadas configuradas. O resultado
          // não altera as parcerias; cada atleta joga uma vez em cada rodada.
          var plannedEightRounds = Math.max(1, Math.min(7, parseInt(LT.superEightRounds, 10) ||
            ((LT.phases || []).find(function (phase) { return phase && phase.superEight === true; }) || {}).superEightRounds || 7));
          for (var eightRound = 2; eightRound <= plannedEightRounds; eightRound++) {
            window._generateNextRound(LT);
          }
        }
        /* Contrato compartilhado com functions-autodraw/draw-core: a primeira
         * rodada devolve somente jogos reais; BYE/folga não contam nem no cliente
         * nem na resposta do sorteio do servidor. */
        var _roundMatches = LT.storageCanonico === true
          ? (LT.matches || []).filter(function (m) { return m && (m.phaseIndex || 0) === (LT.currentPhaseIndex || 0); })
          : ((LT.rounds[0] && LT.rounds[0].matches) || []);
        var _lrc = _roundMatches.filter(function (m) { return m && !m.isSitOut && !m.isBye; }).length;
        if (LT.superEight === true && LT.superEightDrawMode === 'single' && LT.storageCanonico !== true) {
          _lrc = LT.rounds.reduce(function (total, round) {
            return total + (round.matches || []).filter(function (m) { return m && !m.isSitOut && !m.isBye; }).length;
          }, 0);
        }
        return { kind: 'league', appliedToT: true, roundMatchCount: _lrc };
      }
      // Cadência = eixo da cfg (mesma lógica do buildPhaseLeagueStage, p/ identidade):
      // 'incremental' → rodada-a-rodada (o chamador gera a 1ª rodada via _generateNextRound).
      // Monarch é SEMPRE incremental (grupos de 4 rotativos rodada a rodada) — nunca o
      // round-robin estático de individuais.
      if (monarch || (cfg && cfg.ligaCadence === 'incremental')) { built = { matches: [], players: pool.map(function (p) { return p.displayName; }), pool: pool, incrementalLeague: true }; }
      else { built = genLeagueFromPool(pool, cfg, idPrefix); }
    } else if (fmt === 'groups') {
      // A fase de grupos também precisa respeitar categorias. Antes a separação
      // existia apenas nas eliminatórias: em uma competição por times isso juntava
      // Light/Power/Extreme no mesmo grupo e destruía a regra "uma dupla de cada
      // categoria representa o time". Cada categoria passa a ter sua própria
      // grade e cada jogo recebe o carimbo dela, como já ocorre na eliminatória.
      // [[regression_neon_groups_are_split_by_category]]
      var groupCats = (cfg && Array.isArray(cfg.categories) && cfg.categories.length > 1) ? cfg.categories : null;
      if (groupCats && ctx && typeof ctx.catOf === 'function') {
        var allGroupMatches = [], allGroups = [], groupWaitlist = [];
        groupCats.forEach(function (cat, ci) {
          var catPool = pool.filter(function (entry) { return String(ctx.catOf(entry) || '') === String(cat); });
          if (!catPool.length) return;
          // ⛔ Fem Light do Neon tem a mesma categoria para pontos, mas dois
          // estratos de jogo: duplas 1/2 de cada time na quinta e dupla 3 na
          // sexta. Particionar antes de criar grupos impede confronto cruzado.
          var allHaveDay = catPool.every(function (entry) { return !!entry.competitionPlayDay; });
          var playDays = allHaveDay ? Array.from(new Set(catPool.map(function (entry) { return String(entry.competitionPlayDay); }))).sort() : [];
          var strata = playDays.length > 1 ? playDays.map(function (day) {
            return { day:day, players:catPool.filter(function (entry) { return entry.competitionPlayDay === day; }) };
          }) : [{ day:playDays[0] || '', players:catPool }];
          strata.forEach(function (stratum, di) {
          var groupCfg = Object.assign({}, cfg);
          // A grade por times define quantos times cabem em cada grupo. Com oito
          // times e oito por grupo (Neon), portanto, há uma única rodada de grupos
          // por categoria — quatro rodadas, quatro jogos por time.
          var tc = cfg.teamCompetition;
          if (tc && tc.enabled && tc.schedule && tc.schedule.enabled) {
            groupCfg.gruposCount = Math.max(1, Math.ceil(stratum.players.length / Math.max(2, Number(tc.schedule.teamsPerGroup) || stratum.players.length)));
          }
          // A agenda pode variar por categoria; a identidade precisa chegar ao
          // gerador antes que ele selecione a grade parcial de confrontos.
          groupCfg.category = cat;
          var one = genGroupsFromPool(stratum.players, groupCfg, idPrefix + '-c' + ci + '-d' + di);
          (one.matches || []).forEach(function (match) { match.category = cat; if (stratum.day) match.requiredDay = stratum.day; });
          (one.groups || []).forEach(function (group) {
            group.category = cat;
            group.name = String(cat) + (stratum.day ? ' · ' + stratum.day : '') + ' · ' + String(group.name || 'Grupo');
            if (groupCfg.classification && (groupCfg.classification.rotationCategoryRules || groupCfg.classification.groupCategoryRules)) {
              (group.matches || []).forEach(function (match) { match.groupName = group.name; });
            }
          });
          allGroupMatches = allGroupMatches.concat(one.matches || []);
          allGroups = allGroups.concat(one.groups || []);
          groupWaitlist = groupWaitlist.concat(one.waitlist || []);
          });
        });
        built = { matches: allGroupMatches, groups: allGroups };
        if (groupWaitlist.length) built.waitlist = groupWaitlist;
      } else {
        var singleCfg = cfg.classification?.partnerRotation === 'groups' || cfg.teamCompetition?.schedule?.groupFormationByCategory
          ? Object.assign({}, cfg, { category:cfg.categories?.[0] || '' }) : cfg;
        built = genGroupsFromPool(pool, singleCfg, idPrefix);
        if (singleCfg !== cfg) built.groups.forEach(function (group) { group.category = singleCfg.category; });
      }
    } else {
      // Eliminatória: split por CATEGORIA só quando há 2+ categorias REAIS (cada uma =
      // chave independente). O split é um EIXO da fase (cfg.categories), não código de
      // posição. Cada chave tagueia seus matches com a categoria.
      // v4.4.101 (raiz, sem fallback): categoria ÚNICA (ex.: Casais "Misto Obrig.") = UMA
      // chave — split de 1 categoria é no-op e FRÁGIL: bastava catOf não bater o único
      // `cat` (categoria não gravada no participante naquele instante) pra sumir todo mundo
      // → 'no-entrants' → sorteio fantasma. Categoria única NÃO passa pelo split; a chave
      // sai do pool inteiro e os jogos são taggeados com ela. Split existe só p/ 2+.
      var cats = (cfg && Array.isArray(cfg.categories) && cfg.categories.length > 1) ? cfg.categories : null;
      if (cats && ctx && typeof ctx.catOf === 'function') {
        var allM = [], needsDE = false, repMetas = [];
        _splitCategoryItems(pool, cats, ctx.catOf).forEach(function (bucket) {
          var cat = bucket.category, ci = bucket.index;
          var b = _genElimByLinesFromPool(bucket.items,
            Object.assign({}, cfg, { _surplusCategory: cat }), idPrefix + '-c' + ci);
          _stampCategory(b, cat);
          allM = allM.concat(b.matches || []);
          if (b.needsDoubleElim) needsDE = true;
          // v4.1.x: PROPAGA a Dupla Eliminatória c/ repescagem (não-pow2). Antes o ramo de
          // categorias descartava needsRepechageDoubleElim+repMeta → o builder nunca rodava e
          // a chave saía incompleta (só a repescagem R1). Ver project_dupla_elim_repechage.
          if (b.needsRepechageDoubleElim && b.repMeta) { b.repMeta.category = cat; repMetas.push(b.repMeta); }
        });
        built = { matches: allM };
        if (needsDE) built.needsDoubleElim = true;
        if (repMetas.length) {
          built.needsRepechageDoubleElim = true;
          built.repMeta = repMetas[0];
          if (repMetas.length > 1) built.repMetaByCat = repMetas; // multi-categoria: builder por categoria
        }
      } else {
        // Sem split (0 ou 1 categoria): UMA chave do pool inteiro. Se há exatamente 1
        // categoria, tagueia os jogos com ela (o filtro por categoria em _computeStandings
        // exige a tag). Igual ao ramo do split: matches taggeados + repMeta.category setado
        // → _buildRepechageDoubleElim carimba os jogos que cria depois (upper R2+/lower/grand).
        built = _genElimByLinesFromPool(pool, Object.assign({}, cfg, {
          _surplusCategory: (cfg && Array.isArray(cfg.categories) && cfg.categories.length === 1)
            ? cfg.categories[0] : (cfg && cfg.category)
        }), idPrefix);
        var _loneCat = (cfg && Array.isArray(cfg.categories) && cfg.categories.length === 1) ? cfg.categories[0] : null;
        if (_loneCat != null) {
          (built.matches || []).forEach(function (m) { if (m.category == null) m.category = _loneCat; });
          if (built.repMeta && built.repMeta.category == null) built.repMeta.category = _loneCat;
        }
      }
    }
    if (cfg && cfg.category != null) (built.matches || []).forEach(function (m) { if (m.category == null) m.category = cfg.category; });
    return built;
  }

  // Uma config de fase é Liga / Pontos Corridos (round-robin, tabela única)?
  function _phaseIsLiga(cfg) {
    return !isMonarchDraw(cfg) && _readPhaseFormat(cfg) === 'league';
  }

  // ── selectQualifiers — a TRANSIÇÃO canônica (quem classifica + como entra) ───
  // Lê cfg.source e delega em buildEntrantsByDest. Única porta da transição —
  // o orquestrador e o pré-cheque usam isto em vez de montar mapping/flags à mão.
  function selectQualifiers(prevGroups, cfg, ctx) {
    ctx = ctx || {};
    if (cfg?.source?.qualificationCategoryRules) {
      var result={};
      cfg.source.qualificationCategoryRules.forEach(function (rule) {
        var groups=prevGroups.filter(group=>_groupCategory(group)===rule.category);
        var entries=selectQualifiers(groups,categoryQualification(cfg,rule.category),ctx);
        Object.keys(entries).forEach(dest=>{result[dest]=(result[dest] || []).concat(entries[dest]);});
      });
      return result;
    }
    var mapping = mappingDaTransicao(cfg);
    var fixedPairs = cfg ? (cfg.fixedPairs !== false) : true;
    var pairingStrategy = (cfg && cfg.pairingStrategy) || 'top';
    return buildEntrantsByDest(prevGroups, mapping, fixedPairs, ctx.computeStandings, pairingStrategy,
      optsDaTransicao(cfg, ctx));
  }

  // v3.1: LIGA / PONTOS CORRIDOS como fase posterior. Tabela ÚNICA (não grupos):
  // todos os classificados jogam todos (round-robin), repetido por `turnos`. Numa
  // fase posterior o avanço é MANUAL, então materializa TODOS os jogos de uma vez
  // (sem cadência de sorteio no tempo). Matches: { bracket:'league', round:turno }.
  function buildPhaseLeagueStage(prevGroups, phaseCfg, computeStandings, idPrefix, det) {
    det = det || {};
    idPrefix = idPrefix || 'phl';
    if (phaseCfg._categoryFormation) {
      var names=Array.from(new Set(prevGroups.map(_groupCategory)));
      var pool=names.flatMap(function (category) {
        var groups=prevGroups.filter(g=>_groupCategory(g)===category);
        return _poolFromPrev(groups,categoryQualification(phaseCfg,category),computeStandings).map(function (entry) {
          return Object.assign({},entry,{category:category,categories:category?[category]:[]});
        });
      });
      return genLeagueFromPool(pool,phaseCfg,idPrefix);
    }
    return genLeagueFromPool(_poolFromPrev(prevGroups, phaseCfg, computeStandings), phaseCfg, idPrefix);
  }

  // GERADOR pool-based de Pontos Corridos / Liga (round-robin estático OU pool p/
  // cadência incremental). Pool → estrutura. A Fase 0 rodada-a-rodada continua via
  // _generateNextRound (incremental); aqui é o caminho estático "todos contra todos".
  function genLeagueFromPool(pool, phaseCfg, idPrefix) {
    idPrefix = idPrefix || 'phl';
    pool = pool || [];
    var turnos = parseInt(phaseCfg && (phaseCfg.turnos || phaseCfg.ligaTurnos), 10) || 1;
    if (turnos < 1) turnos = 1;
    if (pool.length < 2) return { matches: [], players: pool.map(function (p) { return p.displayName; }) };

    // v3.1.13 (brick 4): Pontos Corridos RODADA A RODADA como fase posterior. NÃO
    // pré-gera o round-robin estático — devolve só o POOL de entrantes; o CLIENTE
    // gera a 1ª rodada (e as seguintes) via o motor incremental compartilhado
    // (_generateNextRoundForPlayers), estilo temporada. materializeNextPhase persiste
    // o pool em t.phaseLeagueState[idx]. (Cron/autoDraw = brick 4 etapa 4, deferido.)
    if (phaseCfg && phaseCfg.ligaCadence === 'incremental') {
      return { matches: [], players: pool.map(function (p) { return p.displayName; }), pool: pool, incrementalLeague: true };
    }

    var counter = 0;
    function mkId() { return idPrefix + '-' + (counter++); }
    var allMatches = [];
    for (var turn = 1; turn <= turnos; turn++) {
      for (var a = 0; a < pool.length; a++) {
        for (var b = a + 1; b < pool.length; b++) {
          var m = {
            id: mkId(), round: turn, bracket: 'league', groupIdx: 0, tierLabel: (phaseCfg && phaseCfg.name) || 'Liga',
            p1: pool[a].displayName, p2: pool[b].displayName, team1Obj: pool[a], team2Obj: pool[b],
            winner: null, scoreP1: null, scoreP2: null,
            label: (turnos > 1 ? ('Turno ' + turn + ' • ') : '') + pool[a].displayName + ' vs ' + pool[b].displayName
          };
          allMatches.push(m);
        }
      }
    }
    return { matches: allMatches, players: pool.map(function (p) { return p.displayName; }) };
  }

  // Classificação INDIVIDUAL de um grupo Rei/Rainha (vitórias desc, saldo desc) —
  // versão headless do _computeMonarchStandings p/ o feed-forward no motor (node).
  function _monarchStandings(matches, players) {
    var st = {};
    (players || []).forEach(function (n) { st[n] = { name: n, wins: 0, diff: 0 }; });
    (matches || []).forEach(function (m) {
      if (!m.winner || !m.team1 || !m.team2) return;
      var s1 = parseInt(m.scoreP1, 10) || 0, s2 = parseInt(m.scoreP2, 10) || 0;
      var t1win = (_winnerSide(m) === 1);
      m.team1.forEach(function (n) { if (st[n]) { st[n].diff += (s1 - s2); if (t1win) st[n].wins++; } });
      m.team2.forEach(function (n) { if (st[n]) { st[n].diff += (s2 - s1); if (!t1win) st[n].wins++; } });
    });
    return Object.keys(st).map(function (k) { return st[k]; })
      .sort(function (a, b) { return (b.wins - a.wins) || (b.diff - a.diff); });
  }

  // Standings por grupo a partir de matches p1/p2 (Fase de Grupos). Funciona
  // tanto pra individuais quanto pra DUPLAS (m.p1/m.p2 = "A / B") — o nome carrega
  // a dupla, e o keep implícito (buildEntrantsByDest) reforma o teamObj. Devolve
  // array JÁ ORDENADO.
  // v2.6.95 (Chunk 5): honra os tiebreakers configurados pelo organizador
  // (opts.tiebreakers) — mesmo conjunto de critérios e ordem default que o
  // _computeStandings de bracket-logic. confronto_direto usa o h2h DESTE grupo
  // (round-robin); buchholz/sonneborn são group-local; antiguidade/juventude via
  // opts.birthByName (injetado). 'sorteio' é estável no motor (determinismo de
  // teste — o sorteio real só decide na renderização do app, não na classificação).
  // Sem opts → ordem default GSM-aware (compatível com chamadas de 1 argumento).
  function _groupTeamStandings(group, opts) {
    opts = opts || {};
    if (!group) return [];
    if(opts.tournament?.participantSlotReplacements) {
      if(!window.ScoreplaceParticipantSlots) throw new Error('Recarregue o aplicativo para ler a pontuação das substituições.');
      group=window.ScoreplaceParticipantSlots.projectStandings(group,opts.tournament,group.category || group.categoryId);
    }
    function eligible(rows){return opts.tournament?.participantSlotReplacements
      ? window.ScoreplaceParticipantSlots.eligibleRows(rows,opts.tournament,group.category || group.categoryId) : rows;}
    var matches = (group.matches || []).slice();
    (group.rounds || []).forEach(function (r) { if (Array.isArray(r.matches)) matches = matches.concat(r.matches); });
    // O mesmo jogo pode estar no grupo e na rodada. Contá-lo duas vezes muda a
    // classificação usada no avanço, mesmo quando a tela mostra um único placar.
    var seenMatchIds = {};
    matches = matches.filter(function (m) {
      if (!m || m.id == null) return !!m;
      var key = String(m.id);
      if (seenMatchIds[key]) return false;
      seenMatchIds[key] = true;
      return true;
    });
    var participants = group.players || group.participants || [];
    var smap = {}, h2h = {}, usesSets = false;
    function ensure(nm) { if (nm && !smap[nm]) smap[nm] = { name: nm, uid: null, points: 0, wins: 0, losses: 0, draws: 0, pointsDiff: 0, played: 0, setsWon: 0, setsLost: 0, gamesWon: 0, gamesLost: 0, tiebreaksWon: 0, buchholz: 0, sonnebornBerger: 0 }; }
    // Mantém a identidade da dupla ao transformar players[] em standings. O
    // placar continua indexado pelo nome do time (formato dos matches), mas a
    // próxima fase recebe o objeto canônico com os dois UIDs.
    function preserveTeam(nm, entry) {
      if (!nm || !entry || typeof entry !== 'object' || !smap[nm] || !_isTeamEntry(entry)) return;
      var dst = smap[nm];
      if (Array.isArray(entry.participants) && entry.participants.length > 1) dst.participants = entry.participants.slice();
      for (var i = 1; i <= 4; i++) {
        var uidKey = 'p' + i + 'Uid', manualKey = 'p' + i + 'ManualId', nameKey = 'p' + i + 'Name', emailKey = 'p' + i + 'Email', photoKey = 'p' + i + 'Photo';
        if (entry[uidKey]) dst[uidKey] = entry[uidKey];
        if (entry[manualKey]) dst[manualKey] = entry[manualKey];
        if (entry[nameKey]) dst[nameKey] = entry[nameKey];
        if (entry[emailKey]) dst[emailKey] = entry[emailKey];
        if (entry[photoKey]) dst[photoKey] = entry[photoKey];
      }
      dst.fixedPair = true;
    }
    participants.forEach(function (p) {
      var nm = (typeof p === 'string') ? p : ((p && (p.displayName || p.name)) || '');
      ensure(nm);
      // ⚠️ A LINHA CARREGA O UID. Ordem do dono: "tudo por uid sempre, inclusive confronto
      // direto". A estrutura interna deste mapa continua chaveada por nome (é o formato que
      // os jogos de grupo usam em p1/p2), mas o DESEMPATE passa a casar por uid — que é o
      // que erra quando alguém se renomeia ou quando há dois homônimos no mesmo grupo.
      if (nm && smap[nm] && !smap[nm].uid && p && typeof p === 'object' && p.uid) smap[nm].uid = p.uid;
      preserveTeam(nm, p);
    });
    // uid também dos SLOTS dos jogos (grupo sem uid no elenco ainda tem no jogo)
    (function () {
      var slot = (typeof window !== 'undefined' && typeof window._slotUids === 'function') ? window._slotUids : function (m, side) {
        var arr = side === 'p1' ? m.team1Uids : m.team2Uids;
        if (Array.isArray(arr) && arr.length) return arr.filter(Boolean);
        var single = side === 'p1' ? m.p1Uid : m.p2Uid;
        if (single) return [single];
        var obj = side === 'p1' ? m.team1Obj : m.team2Obj;
        return obj ? [obj.p1Uid, obj.p2Uid, obj.p3Uid, obj.p4Uid].filter(Boolean) : [];
      };
      matches.forEach(function (m) {
        if (!m) return;
        [['p1', m.p1], ['p2', m.p2]].forEach(function (par) {
          var u = slot(m, par[0]) || [];
          if (u.length === 1 && par[1] && smap[par[1]] && !smap[par[1]].uid) smap[par[1]].uid = u[0];
          preserveTeam(par[1], par[0] === 'p1' ? m.team1Obj : m.team2Obj);
        });
      });
    })();
    matches.forEach(function (m) {
      if (!m || !m.winner || m.isBye || m.isSitOut) return;
      ensure(m.p1); ensure(m.p2);
      if (!smap[m.p1] || !smap[m.p2]) return;
      var s1 = parseInt(m.scoreP1) || 0, s2 = parseInt(m.scoreP2) || 0;
      smap[m.p1].played++; smap[m.p2].played++;
      smap[m.p1].pointsDiff += (s1 - s2); smap[m.p2].pointsDiff += (s2 - s1);
      if (m.draw || m.winner === 'draw') {
        smap[m.p1].draws++; smap[m.p1].points += 1; smap[m.p2].draws++; smap[m.p2].points += 1;
        h2h[m.p1 + '|||' + m.p2 + '|||d'] = (h2h[m.p1 + '|||' + m.p2 + '|||d'] || 0) + 1;
        h2h[m.p2 + '|||' + m.p1 + '|||d'] = (h2h[m.p2 + '|||' + m.p1 + '|||d'] || 0) + 1;
      } else {
        var loser = (_winnerSide(m) === 1) ? m.p2 : m.p1;
        if (smap[m.winner]) { smap[m.winner].wins++; smap[m.winner].points += 3; }
        if (smap[loser]) smap[loser].losses++;
        h2h[m.winner + '|||' + loser] = (h2h[m.winner + '|||' + loser] || 0) + 1;
      }
      if (Array.isArray(m.sets) && m.sets.length) {
        usesSets = true;
        var sw1 = 0, sw2 = 0, gw1 = 0, gw2 = 0, tb1 = 0, tb2 = 0;
        m.sets.forEach(function (st) {
          var g1 = parseInt(st.gamesP1) || 0, g2 = parseInt(st.gamesP2) || 0;
          gw1 += g1; gw2 += g2;
          if (g1 > g2) sw1++; else if (g2 > g1) sw2++;
          if (st.tiebreak) { var tp1 = parseInt(st.tiebreak.pointsP1) || 0, tp2 = parseInt(st.tiebreak.pointsP2) || 0; if (tp1 > tp2) tb1++; else if (tp2 > tp1) tb2++; }
        });
        // pontos de tie-break (leitor único — ver standings-core.tiebreakPointsOfMatch)
        var _tbpP = (typeof window._standingsTbPoints === 'function') ? window._standingsTbPoints(m) : { p1: 0, p2: 0 };
        smap[m.p1].setsWon += sw1; smap[m.p1].setsLost += sw2; smap[m.p1].gamesWon += gw1; smap[m.p1].gamesLost += gw2; smap[m.p1].tiebreaksWon += tb1;
        smap[m.p2].setsWon += sw2; smap[m.p2].setsLost += sw1; smap[m.p2].gamesWon += gw2; smap[m.p2].gamesLost += gw1; smap[m.p2].tiebreaksWon += tb2;
        smap[m.p1].tbPointsWon = (smap[m.p1].tbPointsWon || 0) + _tbpP.p1; smap[m.p1].tbPointsLost = (smap[m.p1].tbPointsLost || 0) + _tbpP.p2;
        smap[m.p2].tbPointsWon = (smap[m.p2].tbPointsWon || 0) + _tbpP.p2; smap[m.p2].tbPointsLost = (smap[m.p2].tbPointsLost || 0) + _tbpP.p1;
      }
    });
    var advanced = opts.advancedScoring;
    if (advanced && advanced.enabled) {
      var calculate = opts.calcAdvancedPoints ||
        ((typeof window !== 'undefined' && typeof window._calcAdvancedPoints === 'function') ? window._calcAdvancedPoints : null);
      if (!calculate) throw new Error('[classificação] cálculo de Pontuação Avançada indisponível');
      var scopedTournament = Object.assign({}, opts.tournament || {}, { advancedScoring: advanced });
      Object.keys(smap).forEach(function (nm) {
        var line = smap[nm];
        line.basicPoints = line.points;
        line.advancedPoints = calculate(scopedTournament, line.name, group.category || null, matches, line.uid).total;
        line.points = line.advancedPoints;
      });
    }
    // Buchholz (soma dos pontos dos adversários) + Sonneborn-Berger (ponderado por resultado), group-local.
    Object.keys(smap).forEach(function (nm) {
      var s = smap[nm];
      matches.forEach(function (m) {
        if (!m.winner || m.isBye || m.isSitOut) return;
        var opp = (m.p1 === nm) ? m.p2 : (m.p2 === nm ? m.p1 : null);
        if (!opp || !smap[opp]) return;
        s.buchholz += smap[opp].points;
        if (m.draw || m.winner === 'draw') s.sonnebornBerger += smap[opp].points * 0.5;
        else if (m.winner === nm) s.sonnebornBerger += smap[opp].points;
      });
    });
    // ── O DESEMPATE É O DO ORGANIZADOR, E CASA POR UID ──────────────────────────
    // Era um `switch` próprio aqui dentro, com o confronto direto chaveado por NOME
    // (`a.name+'|||'+b.name`) — o último lugar do app que ainda casava identidade assim.
    // Agora usa o MESMO comparador da tabela e da transição de fase (standings-core), com
    // o confronto direto montado a partir dos uids do slot. Ordem do dono: "tudo por uid
    // sempre, inclusive confronto direto".
    var _birth = opts.birthByName || {};
    var _cmpCfg = (typeof window !== 'undefined' && typeof window._standingsCompareConfig === 'function')
      ? window._standingsCompareConfig : null;
    if (!_cmpCfg && typeof require === 'function') {
      try { _cmpCfg = require('./standings-core.js').standingsCompareConfig; } catch (e) { _cmpCfg = null; }
    }
    var _buildH2H = (typeof window !== 'undefined' && typeof window._standingsBuildH2H === 'function')
      ? window._standingsBuildH2H : null;
    if (!_buildH2H && typeof require === 'function') {
      try { _buildH2H = require('./standings-core.js').buildH2H; } catch (e) { _buildH2H = null; }
    }
    var defaultTb = usesSets
      ? ['confronto_direto', 'saldo_sets', 'saldo_games', 'saldo_pontos_tiebreak', 'sets_vencidos', 'games_vencidos', 'tiebreaks_vencidos', 'vitorias', 'buchholz', 'sonneborn_berger', 'antiguidade', 'sorteio']
      : ['confronto_direto', 'saldo_pontos', 'vitorias', 'buchholz', 'sonneborn_berger', 'antiguidade', 'sorteio'];
    var tb = Array.isArray(opts.tiebreakers) ? opts.tiebreakers : defaultTb;
    // confronto direto POR UID (nome só pra quem não tem conta — é a identidade que ele tem)
    var _h2hUid = _buildH2H ? _buildH2H(matches, function (m, lado) {
      var slot = (typeof window !== 'undefined' && typeof window._slotUids === 'function') ? window._slotUids(m, lado) : [];
      if (slot && slot.length) return slot;
      var rot = (lado === 'p1') ? m.p1 : m.p2;
      return rot ? [rot] : [];
    }) : {};
    if (!_cmpCfg) {
      // Sem o comparador canônico não se inventa uma segunda regra (foi o defeito que este
      // trabalho matou): mantém a ordem de chegada e avisa.
      if (typeof console !== 'undefined' && console.warn) console.warn('[phases] _standingsCompareConfig ausente — grupo sem desempate aplicado');
      return eligible(Object.keys(smap).map(function (k) { return smap[k]; }));
    }
    var _ordemChave = null;
    var _buildOrd = (typeof window !== 'undefined' && typeof window._standingsOrdemChave === 'function')
      ? window._standingsOrdemChave : null;
    if (!_buildOrd && typeof require === 'function') {
      try { _buildOrd = require('./standings-core.js').buildOrdemChave; } catch (e) { _buildOrd = null; }
    }
    if (_buildOrd) {
      // `sorteio` = ORDEM DA CHAVE — quem aparece no jogo mais cedo conta como sorteado antes
      _ordemChave = _buildOrd(matches, function (m, lado) {
        var u = (typeof window !== 'undefined' && typeof window._slotUids === 'function') ? (window._slotUids(m, lado) || []) : [];
        if (u.length) return u;
        var rot = (lado === 'p1') ? m.p1 : m.p2;
        return rot ? [rot] : [];
      });
    }
    var _opts = { tiebreakers: tb, h2h: _h2hUid, birth: _birth, ordem: _ordemChave,
      primaryField: ['games_diff', 'wins', 'criteria'].indexOf(opts.rankingPrimary) >= 0 ? opts.rankingPrimary : 'points' };
    function cmp(a, b) { return _cmpCfg(a, b, _opts); }
    return eligible(Object.keys(smap).map(function (k) { return smap[k]; }).sort(cmp));
  }

  // ── Integração com o torneio ──────────────────────────────────────────────

  // Grupos da fase anterior: última rodada Rei/Rainha com monarchGroups; senão
  // t.groups (estilo Grupos+Elim).
  // Reconstrói grupos CRUS (name, players, matches) a partir de t.matches taggeado por
  // fase (m.phaseIndex) e por grupo (m.bracket 'group'/'monarch' + m.groupIdx). É a leitura
  // ÚNICA do storage canônico de grupos/monarca — usada pelo prevPhaseGroups (avanço/
  // standings) quando a fase 0 foi desenhada pelo motor (não há t.groups/t.rounds nativo).
  // Devolve os JOGOS crus (não standings prontas) porque phaseComplete checa decididos e o
  // cs (computeMonarch/groupTeamStandings) lê g.players + g.matches.
  function _groupsFromTaggedMatches(t, phaseIdx) {
    var pm = (t.matches || []).filter(function (m) {
      return m && (m.phaseIndex || 0) === phaseIdx && (m.bracket === 'group' || m.bracket === 'monarch' || m.isMonarch);
    });
    if (!pm.length) return [];
    var byG = {}, order = [];
    pm.forEach(function (m) {
      var groupIdx = (m.groupIdx != null) ? m.groupIdx : (m.monarchGroup != null ? m.monarchGroup : (m.group != null ? m.group : 0));
      var category = String(m.category || m.categoryName || '');
      var k = category + '\u0000' + groupIdx;
      if (!byG[k]) { byG[k] = { name: m.groupName || ('Grupo ' + String.fromCharCode(65 + (parseInt(groupIdx, 10) || 0))), groupIdx: parseInt(groupIdx, 10) || 0, category: category, players: [], _seen: {}, matches: [] }; order.push(k); }
      byG[k].matches.push(m);
      if (t.phases?.[phaseIdx]?.classification?.partnerRotation==='groups') {
        var group=byG[k];
        if (!group.playersSlotIds) {group.playersSlotIds=[];group.playersUids=[];}
        [1,2].forEach(function (side) {
          (m['team'+side] || []).forEach(function (name,i) {
            var uid=m['team'+side+'Uids']?.[i] || null, slotId=m['team'+side+'SlotIds']?.[i] || null;
            var ident=uid ? 'uid:'+uid : slotId || 'name:'+name;
            if (group._seen[ident]) return;
            group._seen[ident]=true;group.players.push(name);group.playersUids.push(uid);group.playersSlotIds.push(slotId);
          });
        });
        return;
      }
      var ps = (m.isMonarch || m.bracket === 'monarch') ? (m.team1 || []).concat(m.team2 || []) : [m.p1, m.p2];
      ps.forEach(function (n) { if (n && n !== 'BYE' && n !== 'TBD' && n !== 'BYE (Avança Direto)' && !byG[k]._seen[n]) { byG[k]._seen[n] = 1; byG[k].players.push(n); } });
    });
    return order.sort(function (a, b) { return byG[a].groupIdx - byG[b].groupIdx; }).map(function (k) {
      var g = byG[k]; delete g._seen; return g;
    });
  }

  // Classificatória LIGA/SUÍÇO na FASE 0: os jogos moram em t.rounds (storage nativo
  // via _generateNextRound), NÃO taggeados bracket:'league' (isso é só fase 1+). Vira
  // 1 grupo único com todos os jogadores + todos os jogos das rodadas — espelha o ramo
  // 'league' de bracketPhaseGroups pra que a próxima fase (eliminatória) puxe do top N
  // da classificação. Sem isso, prevPhaseGroups devolvia [] → phaseComplete=false (a
  // eliminatória nunca gerava) + total de jogos não somava a eliminatória (100% precoce).
  function _leagueGroupFromRounds(t) {
    if (!t || !Array.isArray(t.phases) || !t.phases[0]) return [];
    var cfg0 = _readPhaseCfg(t.phases[0], t, 0);
    if (!cfg0 || isMonarchDraw(cfg0) || _readPhaseFormat(cfg0) !== 'league') return [];
    var allM = [], players = [], seen = {};
    (t.rounds || []).forEach(function (r) {
      (r && r.matches || []).forEach(function (m) {
        if (!m || m.isSitOut) return;
        allM.push(m);
        [m.p1, m.p2].forEach(function (n) {
          if (n && n !== 'BYE' && n !== 'TBD' && !/^BYE/i.test(n) && !seen[n]) { seen[n] = 1; players.push(n); }
        });
      });
    });
    if (!allM.length) return [];
    return [{ name: cfg0.name || 'Classificatória', groupIdx: 0, players: players, matches: allM }];
  }

  function prevPhaseGroups(t) {
    var rounds = t.rounds || [];
    for (var i = rounds.length - 1; i >= 0; i--) {
      var r = rounds[i];
      if (r && Array.isArray(r.monarchGroups) && r.monarchGroups.length) return r.monarchGroups;
    }
    if (Array.isArray(t.groups) && t.groups.length) return t.groups;
    // Storage canônico: grupos/monarca da fase 0 moram em t.matches taggeado.
    var tagged = _groupsFromTaggedMatches(t, 0);
    if (tagged.length) return tagged;
    // Classificatória Liga/Suíço (fase 0) → 1 grupo único a partir de t.rounds.
    return _leagueGroupFromRounds(t);
  }

  // A mesma lista que alimenta a fase seguinte vira um retrato somente-leitura.
  // O cálculo ocorre uma vez, antes da materialização; a callback do avanço
  // devolve estas mesmas linhas, sem recalcular a ordem entre as duas operações.
  function capturePhaseGroupStandings(t, computeStandings, savedAt, sourceGroups, phaseIdx) {
    var groups = sourceGroups === undefined ? prevPhaseGroups(t) : sourceGroups;
    var capturedPhase = phaseIdx != null ? phaseIdx : (t.currentPhaseIndex || 0);
    var byName = Object.create(null);
    if (!groups.length) throw new Error('[classificação] nenhum grupo para consolidar');
    var fields = ['name', 'uid', 'manualParticipantId', 'p1Uid', 'p2Uid', 'p3Uid', 'p4Uid', 'points', 'basicPoints',
      'advancedPoints', 'wins', 'losses', 'draws', 'played', 'pointsDiff', 'setsWon',
      'setsLost', 'gamesWon', 'gamesLost', 'tiebreaksWon', 'tbPointsWon', 'tbPointsLost',
      'buchholz', 'sonnebornBerger'];
    function identity(row) {
      if (row && row.uid) return 'uid:' + String(row.uid);
      var ids = row && [row.p1Uid, row.p2Uid, row.p3Uid, row.p4Uid].filter(Boolean).map(String).sort();
      if (ids && ids.length) return 'team:' + ids.join('+');
      return row && row.name ? 'name:' + String(row.name) : '';
    }
    function publishedOrder(rows, frozen) {
      if (!Array.isArray(frozen) || !frozen.length) return rows;
      var byId = Object.create(null);
      rows.forEach(function (row) { byId[identity(row)] = row; });
      var ordered = frozen.map(function (item) {
        var ref = typeof item === 'string' ? { name: item } : item;
        var row = byId[identity(ref)] || rows.find(function (candidate) {
          return candidate.name && candidate.name === ref.name;
        });
        if (!row) throw new Error('[classificação] ordem publicada não corresponde ao grupo');
        delete byId[identity(row)];
        return row;
      });
      if (ordered.length !== rows.length || Object.keys(byId).length) {
        throw new Error('[classificação] ordem publicada incompleta');
      }
      return ordered;
    }
    var snapshot = {
      schema: 1,
      phaseIndex: capturedPhase,
      phaseName: (t.phases && t.phases[capturedPhase] && t.phases[capturedPhase].name) || '',
      savedAt: savedAt || '',
      groups: groups.map(function (group, index) {
        var name = String(group && group.name || ('Grupo ' + (index + 1)));
        if (byName[name]) throw new Error('[classificação] nomes de grupo repetidos');
        var calculated = computeStandings(group);
        if (!Array.isArray(calculated) || !calculated.length) {
          throw new Error('[classificação] grupo sem classificação para consolidar');
        }
        var seenIdentities = Object.create(null), seenNames = Object.create(null);
        calculated.forEach(function (row) {
          var key = identity(row);
          var displayName = String(row && row.name || '').trim().toLocaleLowerCase();
          if (!key || !displayName || seenIdentities[key] || seenNames[displayName]) {
            throw new Error('[classificação] identidade ausente ou repetida no grupo');
          }
          seenIdentities[key] = true;
          seenNames[displayName] = true;
        });
        var rows = publishedOrder(calculated, group.classifCongelada);
        byName[name] = rows;
        return {
          groupIdx: group.groupIdx != null ? group.groupIdx : index,
          groupName: name,
          phaseGroupRankingRows: rows.map(function (row, rank) {
            var saved = { rank: rank + 1 };
            fields.forEach(function (field) {
              if (row[field] !== undefined && row[field] !== null) saved[field] = row[field];
            });
            return saved;
          })
        };
      })
    };
    if (JSON.stringify(snapshot).length > 500000) throw new Error('[classificação] retrato excede o limite seguro');
    return { snapshot: snapshot, standingsForGroup: function (group) {
      var rows = byName[String(group && group.name || '')];
      if (!rows) throw new Error('[classificação] grupo não encontrado no retrato');
      return rows;
    } };
  }

  // ── ONDE ESTÃO OS JOGOS DESTA FASE — LEITOR ÚNICO ────────────────────────────
  // Ordem do dono (14/ago/2026): "tinha esse erro estrutural de achar que cada detalhe do
  // torneio (rei/rainha, pontos corridos, fase de grupos — todos os modos da classificatória)
  // rodavam em lugares diferentes… sem rodar coisas diferentes para o que deveria ser uma
  // coisa só: fase classificatória."
  //
  // O jogo de uma fase mora em UM de três storages, por razão histórica:
  //   1. `t.rounds[].monarchGroups[].matches` — o caminho do CONFRA (Rei/Rainha incremental);
  //   2. `t.phaseRounds[i].rounds[].matches`  — Liga incremental de uma fase 1+;
  //   3. `t.matches` taggeado por `phaseIndex` — chave/grupos gerados de uma vez.
  // Quem precisa responder "esta fase acabou?" tinha que conhecer os três — e a varredura
  // estava COPIADA em phaseComplete e pendingMatches, que o próprio comentário chamava de
  // espelhos. Espelho não é fonte única: diverge na primeira mudança. Este leitor é a
  // varredura, UMA vez; os dois passam a derivar dele.
  //
  // ⚠️ NÃO é redesenho: a ordem de leitura é exatamente a que a Confra já usa (grupos
  // primeiro, via prevPhaseGroups). O comportamento não muda — é o mesmo caminho, num lugar
  // só. Devolve [{ match, groupIdx?, groupName?, round?, bracket? }].
  function phaseGames(t, idx) {
    var out = [];
    if (!t) return out;
    var cur = (idx == null) ? (t.currentPhaseIndex || 0) : idx;
    if (cur === 0) {
      // No banco, o jogo Rei/Rainha mora em round.matches; o grupo guarda matchIds.
      // A Function consulta esta guarda antes de hidratar o torneio, portanto a
      // leitura precisa funcionar tanto com referências hidratadas quanto dobradas.
      function matchesDoGrupo(r, g) {
        var ms = (g.rounds && g.rounds[0]) ? g.rounds[0].matches : (g.matches || []);
        if (!Array.isArray(g.matchIds) || !g.matchIds.length) return ms || [];
        var byId = {};
        (r.matches || []).forEach(function (m) { if (m && m.id != null) byId[String(m.id)] = m; });
        (ms || []).forEach(function (m) { if (m && m.id != null && !byId[String(m.id)]) byId[String(m.id)] = m; });
        // ID sem jogo é uma pendência de integridade, nunca uma fase concluída.
        return g.matchIds.map(function (id) { return byId[String(id)] || { id: id }; });
      }
      var monarchRounds = [];
      (t.rounds || []).forEach(function (r, ri) {
        if (r && Array.isArray(r.monarchGroups) && r.monarchGroups.length) {
          monarchRounds.push({ round: r, index: ri });
        }
      });
      if (monarchRounds.length) {
        monarchRounds.forEach(function (slot) {
          var r = slot.round, ri = slot.index;
          r.monarchGroups.forEach(function (g, gi) {
            var ms = matchesDoGrupo(r, g);
            (ms || []).forEach(function (m) {
              if (m) out.push({ match: m, roundIdx: ri, round: r.round, groupIdx: gi,
                groupName: g.name || ('Grupo ' + (gi + 1)) });
            });
          });
        });
        return out;
      }
      prevPhaseGroups(t).forEach(function (g, gi) {
        var ms = (g.rounds && g.rounds[0]) ? g.rounds[0].matches : (g.matches || []);
        (ms || []).forEach(function (m) {
          if (m) out.push({ match: m, groupIdx: gi, groupName: g.name || ('Grupo ' + (gi + 1)) });
        });
      });
      return out;
    }
    var slot = t.phaseRounds && t.phaseRounds[cur];
    if (slot && Array.isArray(slot.rounds)) {
      slot.rounds.forEach(function (r) {
        ((r && r.matches) || []).forEach(function (m) { if (m) out.push({ match: m, round: r.round }); });
      });
      return out;
    }
    (t.matches || []).forEach(function (m) {
      if (m && (m.phaseIndex || 0) === cur) out.push({ match: m, bracket: m.bracket, round: m.round });
    });
    return out;
  }
  // Um jogo está resolvido? BYE e folga contam como resolvidos (não seguram a fase).
  // ⚠️ `isSitOut` só vale em fase de GRUPOS/rodadas — numa chave, folga não existe e o
  // comportamento antigo (que a golden trava) não a considerava. Mantido como estava.
  function _jogoResolvido(m, ehGrupo) {
    if (!m) return true;
    return !!(m.winner || (m.isBye && !m.sobraAguardaDecisao) || (ehGrupo && m.isSitOut));
  }

  // A fase ATUAL está completa? (libera o avanço)
  function phaseComplete(t) {
    // A mesma pergunta vale para o encerramento de uma classificatória que é a
    // única fase do torneio. "Há próxima fase?" é uma decisão separada.
    if (!t || !Array.isArray(t.phases) || !t.phases.length) return false;
    if (!isMultiPhase(t) && !(t.phases[0] && t.phases[0].kind)) return false;
    var cur = t.currentPhaseIndex || 0;
    var currentCfg = _readPhaseCfg(t.phases[cur], t, cur);
    if (!currentCfg) return false;
    if (cur === 0) {
      // Fase classificatória completa quando todos os jogos dos grupos estão
      // decididos. Cobre DOIS estilos:
      //  • Rei/Rainha: grupos vêm de t.rounds[].monarchGroups (exige nº de rodadas).
      //  • Grupos (Copa do Mundo): grupos vêm de t.groups (round-robin, sem rodadas).
      var groups = prevPhaseGroups(t);
      if (!groups.length) return false;
      // As travas de nº-de-rodadas abaixo contam RODADAS em t.rounds (storage nativo da
      // Liga/Suíço incremental). Quando a fase 0 é armazenada em MATCHES TAGGEADOS
      // (t.matches, com t.rounds vazio — ex.: Liga Rei/Rainha de rodada única / round-robin
      // sorteado de uma vez pela Confra), NÃO há t.rounds pra contar: pular as travas e ir
      // direto pra "todos os jogos decididos". Sem isto, needL=1 vs playedL=0 travava a fase
      // pra sempre (nunca avançava). Ver project_progress_end_multiphase / phaseComplete.
      var _roundsBased = Array.isArray(t.rounds) && t.rounds.length > 0;
      var isMonarch = _roundsBased && t.rounds.some(function (r) { return r && Array.isArray(r.monarchGroups) && r.monarchGroups.length; });
      if (_roundsBased && isMonarch) {
        // v4.x: nº de rodadas PLANEJADAS vem do agendamento (não do `rounds` cacheado) —
        // vale igual pra Rei/Rainha, sorteio simples ou duplas formadas.
        var need = (typeof window !== 'undefined' && typeof window._phasePlannedRounds === 'function') ? window._phasePlannedRounds(t, 0) : (parseInt((t.phases[0] || {}).rounds) || 1);
        var monRounds = t.rounds.filter(function (r) { return r && Array.isArray(r.monarchGroups) && r.monarchGroups.length; });
        if (monRounds.length < need) return false;
      }
      // Classificatória Liga/Suíço (fase 0): só COMPLETA quando TODAS as rodadas
      // configuradas foram geradas E decididas — senão a eliminatória geraria cedo,
      // no meio do Suíço (mesmo espírito do check monarca acima e da Liga incremental).
      if (_roundsBased && !isMonarch && _readPhaseFormat(currentCfg) === 'league') {
        var needL = (typeof window !== 'undefined' && typeof window._phasePlannedRounds === 'function') ? window._phasePlannedRounds(t, 0) : (parseInt(currentCfg.rounds) || parseInt(currentCfg.swissRounds) || 1);
        var playedL = t.rounds.filter(function (r) {
          // Só rodada com confronto real satisfaz a quantidade planejada: BYE/folga
          // explicam a estrutura, mas não são uma rodada jogada da classificatória.
          return r && Array.isArray(r.matches) && r.matches.some(function (m) { return m && !m.isSitOut && !m.isBye; });
        }).length;
        if (playedL < needL) return false;
      }
      // Varredura pelo LEITOR ÚNICO (phaseGames) — mesma leitura de pendingMatches.
      // ⚠️ A exigência "nenhum grupo VAZIO" é preservada contando os grupos que
      // contribuíram: achatar sem isso deixaria um grupo sem jogo passar despercebido
      // desde que os outros estivessem completos.
      var _u0 = phaseGames(t, 0);
      var _gruposComJogo = {};
      _u0.forEach(function (u) {
        if (u.groupIdx != null) _gruposComJogo[(u.roundIdx == null ? '0' : u.roundIdx) + ':' + u.groupIdx] = 1;
      });
      var _gruposEsperados = isMonarch
        ? t.rounds.reduce(function (n, r) { return n + ((r && r.monarchGroups) || []).length; }, 0)
        : groups.length;
      if (Object.keys(_gruposComJogo).length < _gruposEsperados) return false;
      return _u0.every(function (u) { return _jogoResolvido(u.match, true); });
    }
    // v3.1.16 (inc 8): fase atual = Liga incremental (Pontos Corridos rodada a rodada) →
    // jogos moram em t.phaseRounds[cur].rounds (não em t.matches). Completa quando TODAS
    // as rodadas configuradas da temporada foram geradas E todos os jogos decididos.
    var _liSlot = t.phaseRounds && t.phaseRounds[cur];
    if (_liSlot && Array.isArray(_liSlot.rounds)) {
      if (!_liSlot.rounds.length) return false;
      var _liNeed = parseInt((t.phases[cur] || {}).rounds, 10) || 0;
      if (_liNeed && _liSlot.rounds.length < _liNeed) return false; // temporada ainda em curso
      // idem: rodada sem jogo nenhum não conta como concluída
      var _uL = phaseGames(t, cur);
      var _rodadasComJogo = {};
      _uL.forEach(function (u) { if (u.round != null) _rodadasComJogo[u.round] = 1; });
      if (Object.keys(_rodadasComJogo).length < _liSlot.rounds.length) return false;
      return _uL.every(function (u) { return _jogoResolvido(u.match, true); });
    }
    // Fases de chave: todas as partidas da fase atual decididas (inclui grande final).
    // Aqui folga NÃO conta como resolvida (numa chave ela não existe) — o 2º argumento
    // false preserva exatamente o comportamento que a golden congela.
    if (t.phases[0].classification && t.phases[0].classification.rotationCategoryRules &&
        phaseGames(t, 0).some(function (entry) { return !_jogoResolvido(entry.match, true); })) return false;
    var _uK = phaseGames(t, cur);
    if (!_uK.length) return false;
    return _uK.every(function (u) { return _jogoResolvido(u.match, false); });
  }

  // Os JOGOS PENDENTES da fase atual (sem vencedor, não-BYE, não-folga). Usado pelo painel
  // de resolução de pendentes (organizador decide: W.O. / lançar / liberar com prazo) antes
  // de avançar de fase. Retorna [{ match, groupIdx?, groupName?, round?, bracket? }].
  // ⚠️ Já foi um ESPELHO de phaseComplete — as duas repetiam a varredura dos 3 storages, e o
  // comentário aqui dizia isso com todas as letras. Agora as duas leem por phaseGames.
  function pendingMatches(t) {
    if (!t || !Array.isArray(t.phases) || !t.phases.length) return [];
    if (!isMultiPhase(t) && !(t.phases[0] && t.phases[0].kind)) return [];
    var cur = t.currentPhaseIndex || 0;
    // Era uma CÓPIA da varredura de phaseComplete (o comentário acima já dizia "espelho").
    // Agora os dois leem do mesmo lugar: some a chance de um enxergar um storage que o
    // outro não enxerga — que é como um jogo pendente ficava invisível pro painel enquanto
    // segurava o avanço da fase.
    var emChave = !(cur === 0 || (t.phaseRounds && t.phaseRounds[cur] && Array.isArray(t.phaseRounds[cur].rounds)));
    return phaseGames(t, cur).filter(function (u) { return !_jogoResolvido(u.match, !emChave); });
  }

  // Prova estrita de irrelevância: só libera jogos pendentes ENTRE não classificados
  // quando nem todas as vitórias restantes (3 pontos cada) alcançam a última vaga.
  // Qualquer dúvida sobre formato, seeding ou identidade mantém o bloqueio.
  function _pendingQualificationFixed(t, mayChangeSeeding) {
    if (!t || !Array.isArray(t.phases)) return false;
    var cur = t.currentPhaseIndex || 0, phase = t.phases[cur], next = t.phases[cur + 1];
    if (!phase || !next || phase.kind !== 'classification' ||
        !phase.classification || phase.classification.structure !== 'groups' ||
        (Array.isArray(t.rounds) && t.rounds.length) ||
        (t.phaseRounds && t.phaseRounds[cur] && Array.isArray(t.phaseRounds[cur].rounds)) ||
        (t.teamCompetition && t.teamCompetition.enabled) ||
        (t.advancedScoring && t.advancedScoring.enabled) ||
        (effectiveAdvancedScoring(t, cur) && effectiveAdvancedScoring(t, cur).enabled) ||
        ['games_diff', 'criteria'].includes(t.rankingPrimary)) return false;
    var source = next.source || {}, mapping = source.mapping || [];
    if (source.type !== 'previous_phase' || source.scope === 'overall' ||
        source.flatOverall === true || source.rankingBasis === 'team' ||
        source.bestNextByGroup || source.lineAssignment ||
        mapping.length !== 1 || Number(mapping[0].rankFrom || 1) !== 1) return false;
    var cutoff = Number(mapping[0].rankTo);
    if (!Number.isInteger(cutoff) || cutoff < 1 || cutoff >= 999) return false;
    var groups = prevPhaseGroups(t), pending = pendingMatches(t);
    if (!pending.length || pending.length > 128 ||
        (!phase.groupFormation && groups.length !== Number(phase.gruposCount || t.gruposCount || 1)) ||
        pending.some(function (item) {
          var index = Number(item.groupIdx);
          return !Number.isInteger(index) || index < 0 || index >= groups.length ||
            !item.match || !item.match.id;
        })) return false;
    for (var gi = 0; gi < groups.length; gi++) {
      var groupPending = pending.filter(function (item) { return Number(item.groupIdx) === gi; });
      var group = groups[gi], matches = (group.matches || []).concat((group.rounds || []).reduce(function (all, round) {
        return all.concat((round && round.matches) || []);
      }, []));
      if (!matches.length) return false;
      if (!groupPending.length) continue;
      if (source.qualificationCategoryRules) {
        var local=categoryQualification(next,_groupCategory(group));
        if (!local.source.perGroupQuota) return false;
        cutoff=local.source.perGroupQuota;
      }
      var rows = _groupTeamStandings(group, { tournament:t, tiebreakers: t.tiebreakers, rankingPrimary: t.rankingPrimary });
      if (!Array.isArray(rows) || rows.length <= cutoff ||
          rows.slice(0, cutoff).some(function (row, index) {
            return !Number.isFinite(Number(row.points)) ||
              (!mayChangeSeeding && index > 0 &&
                Number(rows[index - 1].points) <= Number(row.points));
          })) return false;
      var safe = Object.create(null);
      var qualified = Object.create(null);
      rows.slice(0, cutoff).forEach(function (row) { if (row && row.name) qualified[String(row.name)] = true; });
      if (Object.keys(qualified).length !== cutoff) return false;
      rows.slice(cutoff).forEach(function (row) {
        if (row && row.name) safe[String(row.name)] = { points: Number(row.points), remaining: 0 };
      });
      if (Object.keys(safe).length !== rows.length - cutoff) return false;
      for (var pi = 0; pi < groupPending.length; pi++) {
        var match = groupPending[pi].match;
        if ((!safe[String(match.p1)] && !(mayChangeSeeding && qualified[String(match.p1)])) ||
            (!safe[String(match.p2)] && !(mayChangeSeeding && qualified[String(match.p2)])) ||
            String(match.p1) === String(match.p2)) return false;
        if (safe[String(match.p1)]) safe[String(match.p1)].remaining++;
        if (safe[String(match.p2)]) safe[String(match.p2)].remaining++;
      }
      var floor = Number(rows[cutoff - 1].points);
      if (Object.keys(safe).some(function (name) {
        var row = safe[name];
        return !Number.isFinite(row.points) || row.points + 3 * row.remaining >= floor;
      })) return false;
    }
    return true;
  }
  function pendingIrrelevantForAdvance(t) { return _pendingQualificationFixed(t, false); }
  function pendingSeedOnlyForAdvance(t) {
    return _pendingQualificationFixed(t, true) && !pendingIrrelevantForAdvance(t)
      ? pendingMatches(t).map(function (item) { return String(item.match.id); }) : [];
  }

  // ── Fase 1+ → próxima fase: derivar colocações de uma CHAVE já jogada ─────────
  // (v2.6.94, Motor Chunk 4 — encadeamento além de 0→1.)

  // Reconstrói teamObjs por displayName a partir das R1 (que carregam team1Obj/
  // team2Obj). Permite o keep de duplas seguir com uids/fotos pra próxima fase.
  function _nameToTeamMap(phaseMatches) {
    var map = {};
    phaseMatches.forEach(function (m) {
      if (m.team1Obj && m.team1Obj.displayName) map[m.team1Obj.displayName] = m.team1Obj;
      if (m.team2Obj && m.team2Obj.displayName) map[m.team2Obj.displayName] = m.team2Obj;
    });
    return map;
  }
  // Rodada de CHAVE (round<99) em que `name` perdeu — eliminado mais tarde = melhor.
  // Nunca perdeu (campeão do tier / ainda vivo) → sentinela alta (9999), pra ordenar
  // ANTES de quem perdeu. Ignora BYE.
  function _tierExitRound(name, tierMatches) {
    var maxLost = 0, lostSomewhere = false;
    tierMatches.forEach(function (m) {
      if (m.isBye || (m.round || 1) >= 99) return;
      if ((m.p1 === name || m.p2 === name) && m.winner && m.winner !== name) { maxLost = Math.max(maxLost, m.round || 1); lostSomewhere = true; }
    });
    return lostSomewhere ? maxLost : 9999;
  }
  // Nomes que jogaram numa lista de matches de chave (ignora BYE/TBD e convergência).
  function _tierTeamNames(tierMatches) {
    var seen = {}, out = [];
    tierMatches.forEach(function (m) {
      if ((m.round || 1) >= 99) return;
      [m.p1, m.p2].forEach(function (nm) { if (nm && nm !== 'BYE' && nm !== 'TBD' && !seen[nm]) { seen[nm] = 1; out.push(nm); } });
    });
    return out;
  }
  // Standings de uma fase de CHAVE já jogada → pseudo-grupos pra semear a próxima.
  //  • Com convergência (grande final): UM grupo "geral" na ordem do pódio
  //    (campeão, vice, 3º, 4º) + cauda por profundidade de eliminação nas linhas.
  //  • Sem convergência (linhas independentes): UM grupo por linha (tier), cada
  //    um ordenado por profundidade dentro da linha (campeão da linha primeiro).
  function bracketPhaseGroups(t, phaseIdx) {
    var pm = (t.matches || []).filter(function (m) { return (m.phaseIndex || 0) === phaseIdx; });
    // v3.1.16 (inc 8): se a fase anterior foi Liga incremental, seus jogos moram em
    // t.phaseRounds[idx].rounds (não em t.matches) — inclui-os pra derivar as standings.
    var _slot = t.phaseRounds && t.phaseRounds[phaseIdx];
    if (_slot && Array.isArray(_slot.rounds)) {
      _slot.rounds.forEach(function (r) { if (r && Array.isArray(r.matches)) pm = pm.concat(r.matches); });
    }
    if (!pm.length) return [];
    if (t.phases?.[phaseIdx]?.classification?.partnerRotation === 'groups') {
      return _groupsFromTaggedMatches(t, phaseIdx).map(function (group) {
        group.standings = standingsDaFaseAnterior(group, t, {tiebreakers:t.tiebreakers}, true, phaseIdx);
        return group;
      });
    }
    var nameTeam = _nameToTeamMap(pm);
    function entry(nm) { return nameTeam[nm] || { name: nm, displayName: nm }; }
    var gf = pm.filter(function (m) { return m.bracket === 'grandfinal'; })[0];
    var third = pm.filter(function (m) { return m.bracket === 'thirdplace'; })[0];
    var tierMatches = pm.filter(function (m) {
      return m.bracket === 'gold' || m.bracket === 'silver' || m.bracket === 'main' || /^line([3-9]|[1-9][0-9]+)$/.test(m.bracket || '');
    });

    // v3.1: fase anterior é FASE DE GRUPOS (round-robin) → standings por grupo
    // (cada grupo vira um "grupo" pra próxima fase puxar suas colocações, igual
    // à Fase 0 de grupos). Ordena por _groupTeamStandings (tiebreakers do torneio
    // são passados via cs no caller? não — aqui usa o default GSM-aware).
    // v3.1: fase anterior é REI/RAINHA → classificação INDIVIDUAL por grupo.
    var monarchMs = pm.filter(function (m) { return m.bracket === 'monarch'; });
    if (monarchMs.length) {
      var byM = {};
      monarchMs.forEach(function (m) {
        var k = (m.groupIdx != null) ? m.groupIdx : 0;
        if (!byM[k]) byM[k] = { name: m.groupName || ('Grupo ' + k), groupIdx: k, matches: [], names: {} };
        byM[k].matches.push(m);
        (m.team1 || []).concat(m.team2 || []).forEach(function (n) { byM[k].names[n] = (nameTeam[n] || { name: n, displayName: n }); });
      });
      return Object.keys(byM).sort(function (a, b) { return byM[a].groupIdx - byM[b].groupIdx; }).map(function (k) {
        var g = byM[k];
        var st = _monarchStandings(g.matches, Object.keys(g.names));
        return { name: g.name, groupIdx: g.groupIdx, matches: g.matches,
          standings: st.map(function (s) { return g.names[s.name] || { name: s.name, displayName: s.name }; }) };
      });
    }

    // v3.1: fase anterior é LIGA (tabela única) → 1 grupo com a classificação geral.
    var leagueMs = pm.filter(function (m) { return m.bracket === 'league'; });
    if (leagueMs.length) {
      var lname = window._openingPhaseDisplayName?.(t, phaseIdx, 'Fase ' + (phaseIdx + 1)) ||
        (t.phases[phaseIdx] && t.phases[phaseIdx].name) || ('Fase ' + (phaseIdx + 1));
      // Liga incremental em forma REI/RAINHA: pontuação é INDIVIDUAL (parceiro rotativo a
      // cada rodada), então a classificação ranqueia PESSOAS — nunca as duplas efêmeras de
      // cada rodada. Sem este ramo o feed-forward usava _groupTeamStandings e devolvia
      // duplas em número variável conforme o sorteio (bug de correção: avançava quem não
      // devia; e flaky no phase-brick4 — às vezes 8 duplas, às vezes 6/7). Corrigido na
      // Fase 2 de testes do roadmap 1.0 (jun/2026).
      if (leagueMs.some(function (m) { return m.isMonarch; })) {
        if (t.phases[phaseIdx+1]?.source?.qualificationCategoryRules || t.scheduleWindow?.interleavedPlan?.schema===2) {
          var pools=new Map();
          leagueMs.forEach(function (m) {
            var key=JSON.stringify([m.category || '',m.monarchGroup ?? m.groupIdx ?? 0]);
            if (!pools.has(key)) pools.set(key,{name:key,category:m.category || '',matches:[]});
            pools.get(key).matches.push(m);
          });
          return Array.from(pools.values()).map(function (group) {
            var roster=new Map();
            group.matches.forEach(m=>[1,2].forEach(side=>(m['team'+side] || []).forEach((name,i)=>{
              roster.set(name,m['team'+side+'Uids']?.[i] || '');
            })));
            group.players=Array.from(roster.keys());
            group.playersUids=Array.from(roster.values());
            group.standings=standingsDaFaseAnterior(group,t,{tiebreakers:t.tiebreakers},true,phaseIdx);
            return group;
          });
        }
        var lnamesI = {};
        leagueMs.forEach(function (m) {
          (m.team1 || []).concat(m.team2 || []).forEach(function (n) {
            lnamesI[n] = nameTeam[n] || { name: n, displayName: n };
          });
        });
        var lstI = _monarchStandings(leagueMs, Object.keys(lnamesI));
        return [{ name: lname, groupIdx: 0, matches: leagueMs,
          standings: lstI.map(function (s) { return lnamesI[s.name] || { name: s.name, displayName: s.name }; }) }];
      }
      var lobjs = {};
      leagueMs.forEach(function (m) {
        if (m.team1Obj && m.team1Obj.displayName) lobjs[m.team1Obj.displayName] = m.team1Obj;
        if (m.team2Obj && m.team2Obj.displayName) lobjs[m.team2Obj.displayName] = m.team2Obj;
      });
      var lst = standingsDaFaseAnterior({ matches: leagueMs, players: Object.keys(lobjs) }, t,
        { tiebreakers: t.tiebreakers, rankingPrimary: t.rankingPrimary }, false, phaseIdx);
      return [{ name: lname, groupIdx: 0, matches: leagueMs,
        standings: lst.map(function (s) { return lobjs[s.name] || { name: s.name, displayName: s.name }; }) }];
    }

    var groupMs = pm.filter(function (m) { return m.bracket === 'group'; });
    if (groupMs.length) {
      var byG = {};
      groupMs.forEach(function (m) {
        var k = (m.groupIdx != null) ? m.groupIdx : (m.groupName || 0);
        if (!byG[k]) byG[k] = { name: m.groupName || ('Grupo ' + k), groupIdx: (m.groupIdx != null ? m.groupIdx : 0), matches: [], objs: {} };
        byG[k].matches.push(m);
        if (m.team1Obj && m.team1Obj.displayName) byG[k].objs[m.team1Obj.displayName] = m.team1Obj;
        if (m.team2Obj && m.team2Obj.displayName) byG[k].objs[m.team2Obj.displayName] = m.team2Obj;
      });
      return Object.keys(byG).sort(function (a, b) { return byG[a].groupIdx - byG[b].groupIdx; }).map(function (k) {
        var g = byG[k];
        var st = standingsDaFaseAnterior({ matches: g.matches, players: Object.keys(g.objs) }, t,
          { tiebreakers: t.tiebreakers, rankingPrimary: t.rankingPrimary }, false, phaseIdx);
        var ordered = st.map(function (s) { return g.objs[s.name] || { name: s.name, displayName: s.name }; });
        return { name: g.name, groupIdx: g.groupIdx, matches: g.matches, standings: ordered, rankingRows: st };
      });
    }

    if (gf) {
      var order = [], used = {};
      function push(nm) { if (nm && nm !== 'BYE' && nm !== 'TBD' && !used[nm]) { used[nm] = 1; order.push(entry(nm)); } }
      if (gf.winner) { push(gf.winner); push((gf.p1 === gf.winner) ? gf.p2 : gf.p1); }
      if (third && third.winner) { push(third.winner); push((third.p1 === third.winner) ? third.p2 : third.p1); }
      var rest = _tierTeamNames(tierMatches).filter(function (nm) { return !used[nm]; });
      rest.sort(function (a, b) { return _tierExitRound(b, tierMatches) - _tierExitRound(a, tierMatches); });
      rest.forEach(push);
      var pname = window._openingPhaseDisplayName?.(t, phaseIdx, 'Fase ' + (phaseIdx + 1)) ||
        (t.phases[phaseIdx] && t.phases[phaseIdx].name) || ('Fase ' + (phaseIdx + 1));
      return [{ name: pname, standings: order }];
    }

    // Linhas independentes: um grupo por bracketKey, ordenado por exitRound desc.
    var byBracket = {};
    tierMatches.forEach(function (m) { (byBracket[m.bracket] = byBracket[m.bracket] || []).push(m); });
    return Object.keys(byBracket).map(function (bk, i) {
      var ms = byBracket[bk];
      var names = _tierTeamNames(ms);
      names.sort(function (a, b) { return _tierExitRound(b, ms) - _tierExitRound(a, ms); });
      // Nome do grupo = tierLabel do organizador; sem ele, "Chave N" posicional (nunca a
      // chave-key crua 'gold'/'main' — não é rótulo humano).
      return { name: (ms[0] && ms[0].tierLabel) || ('Chave ' + (i + 1)), standings: names.map(entry) };
    });
  }

  // Materializa a próxima fase: gera as chaves a partir das colocações da fase
  // anterior e anexa em t.matches (tagueadas com phaseIndex). PURA (sem DOM/AppStore).
  /* ⭐ 2.2 — DETERMINISMO POR ARGUMENTO (`det`).
   * O avanço passou a rodar numa Cloud Function, dentro de `db.runTransaction`, e o
   * Firestore RE-EXECUTA o callback quando aborta. Qualquer `Date.now()`/`Math.random()`
   * no caminho faria cada tentativa produzir IDS E ORDEM diferentes — a mesma operação
   * gravaria coisas distintas, e a idempotência por `operationId` deixaria de valer.
   * `det = { ts, rnd, agoraIso }` vem do carimbo da operação
   * (sha256(operationId|tournamentId|toPhaseIndex), em advance-core.js).
   * ⛔ TODO parâmetro é OPCIONAL: sem `det`, o comportamento é EXATAMENTE o de antes —
   * o cliente e os fluxos antigos não mudam. */
  function interleavedEliminationCategories(t) {
    return (t.combinedCategories || []).map(String).filter(function (category) {
      return !categoryEndsInRanking(t, category);
    });
  }

  function promoteInterleavedElimination(t, nextIdx, agoraIso, ready) {
    if (Number(t.currentPhaseIndex || 0) !== nextIdx - 1) return false;
    var categories = interleavedEliminationCategories(t);
    if (!categories.length || !categories.every(function (category) {
      return !!t.phaseCategoryMaterialized?.[category] && (!ready || ready(category));
    })) return false;
    t.currentPhaseIndex = nextIdx;
    t._phaseMaterialized = nextIdx;
    _carimbaInicioDaFase(t, nextIdx, agoraIso);
    return true;
  }

  function materializeNextPhase(t, computeStandings, idPrefix, det, opts) {
    det = det || {};
    opts = opts || {};
    if (!isMultiPhase(t)) return { ok: false, error: 'not-multiphase' };
    var cur = t.currentPhaseIndex || 0;
    var nextIdx = cur + 1;
    var interleavedCategory = t.scheduleWindow && t.scheduleWindow.interleavedPlan &&
      opts.category ? String(opts.category) : '';
    if (interleavedCategory && categoryEndsInRanking(t, interleavedCategory)) return { ok:false, error:'no-next-phase' };
    if (interleavedCategory && (cur !== 0 || nextIdx !== 1 ||
        (t.phaseCategoryMaterialized && t.phaseCategoryMaterialized[interleavedCategory]))) {
      return { ok:false, error:'already-materialized' };
    }
    if (nextIdx >= t.phases.length) return { ok: false, error: 'no-next-phase' };
    if (!interleavedCategory && (t._phaseMaterialized || 0) >= nextIdx) return { ok: false, error: 'already-materialized' };
    var cfg, prevCfg;
    try {
      cfg = projectPhaseCfg(t.phases[nextIdx], t, nextIdx);
      prevCfg = projectPhaseCfg(t.phases[cur], t, cur);
      if (opts.tieOrder) cfg = Object.assign({}, cfg, { _tieOrder: opts.tieOrder });
    } catch (e) {
      return { ok: false, error: 'invalid-phase-config' };
    }
    // Origem das colocações: Fase 0 = grupos (Rei/Rainha ou round-robin); Fase 1+ =
    // resultado da CHAVE anterior (Chunk 4 — encadeamento além de 0→1). No 2º caso
    // as standings já vêm ranqueadas, então cs é identidade.
    var groups, cs;
    if (cur === 0) { groups = prevPhaseGroups(t); cs = computeStandings; }
    else {
      groups = opts.usarClassificacaoCongelada ? opts.sourceGroups : bracketPhaseGroups(t, cur);
      cs = opts.usarClassificacaoCongelada ? opts.standingsForGroup : function (g) { return g.standings || []; };
    }
    if (cur === 0 && t.phases[0].classification && t.phases[0].classification.rotationCategoryRules)
      groups = groups.filter(function (g) { return !categoryEndsInRanking(t, _groupCategory(g)); });
    if (interleavedCategory) groups = groups.filter(function (g) { return _groupCategory(g) === interleavedCategory; });
    if (!groups.length) return { ok: false, error: 'no-groups' };
    // v3.1.15: roteamento por FORMATO (classifyPhaseFormat → league/groups/elim). O
    // modo de sorteio (Rei/Rainha) e a cadência (rodada a rodada / todos contra todos)
    // são EIXOS ORTOGONAIS dentro do formato Pontos Corridos — NÃO um 4º formato.
    // Rei/Rainha (MODO) é SEMPRE incremental: pool → t.phaseRounds[idx], rodadas
    // geradas por _phaseGenNextLeagueRound (que honra cfg.reiRainha →
    // ligaRoundFormat='rei_rainha'). fixedPairs=false: parceiro ROTATIVO = pool de
    // PESSOAS. O gerador de RODADA ÚNICA (buildPhaseMonarchStage → genMonarchFromPool)
    // foi REMOVIDO (campanha project_kill_monarch_format_campaign).
    var _id = idPrefix || ('ph' + nextIdx);
    var _fmt = classifyPhaseFormat(cfg);
    var _mon = isMonarchDraw(cfg);
    // ⭐ AQUI é a camada que conhece a fase ANTERIOR de verdade: `t.phases[cur]`, com o
    // `reiRainha`/`drawMode` e o `rounds` que o compilador gravou. Vai numa CÓPIA do cfg —
    // a configuração guardada do torneio não é tocada.
    var _prevRRUnica = ehReiRainhaRodadaUnica(prevCfg);
    var built;
    if (_mon || _fmt === 'league') {
      var _cfgL = _mon ? Object.assign({}, cfg, { fixedPairs: false, ligaCadence: 'incremental' }) : cfg;
      if (_mon && (cfg.source?.qualificationCategoryRules || t.phases[nextIdx+1]?.source?.qualificationCategoryRules ||
          t.scheduleWindow?.interleavedPlan?.schema===2)) _cfgL=Object.assign({},_cfgL,{_categoryFormation:true});
      built = buildPhaseLeagueStage(groups, _cfgL, cs, _id, det);    // incremental devolve só o pool
    } else if (_fmt === 'groups') {
      built = buildPhaseGroupStage(groups, cfg, cs, _id, det);
    } else {
      built = buildCategorizedPhaseBrackets(t, groups, Object.assign({}, cfg, {
        /* ⛔⛔ A POLÍTICA DA CHAVE DA FASE POSTERIOR, com reserva no DOCUMENTO DO TORNEIO. O compilador
         * grava a política em cada fase eliminatória, mas torneio compilado ANTES desta leva tem a
         * fase sem o campo — e aí a fase posterior desenharia repescagem enquanto a fase 0 desenhava
         * o que o organizador escolheu. Trocar de desenho no meio do torneio é o pior resultado
         * possível, pior que não ter a funcionalidade.
         * ⚠️ A cópia é de propósito: a configuração guardada do torneio não é tocada. */
        politicaDaChave: (cfg && cfg.politicaDaChave) || t.politicaDaChave || null,
        _surplusPhaseIndex: nextIdx,
        _prepareSurplusDecision: (typeof window !== 'undefined' && window._SP_SERVIDOR === true) ? function (request) {
          var policy = (typeof window !== 'undefined') && window._bracketPolicy;
          if (!policy || typeof policy.prepareTournamentSurplusDecision !== 'function') {
            throw new Error('contrato de decisão da sobra indisponível');
          }
          return policy.prepareTournamentSurplusDecision(t, request.scope, request.eligible);
        } : null,
        _prevRRRodadaUnica: _prevRRUnica,
        _promotionTiebreakers: t.tiebreakers,
        _promotionRankingPrimary: t.rankingPrimary,
        _promotionBirthByName: (typeof window !== 'undefined' && typeof window._tbBirthByName === 'function') ? window._tbBirthByName(t) : {},
        /* o embaralhador determinístico desce até `buildEntrantsByDest` por aqui */
        _det: det
      }), cs, _id, det);
    }
    // v3.1.16 (inc 8 — unificação de storage): Liga rodada a rodada de fase posterior
    // adota o MESMO modelo da Fase 0 — as rodadas moram num array `rounds` real (mesma
    // forma de t.rounds), namespaced por fase em t.phaseRounds[idx]. Não mergeia matches
    // em t.matches nem reconstrói rodadas a partir de m.round. A sub-state carrega o pool
    // (slim: displayName + uid) + opponentHistory/sitOutHistory (acumulam por rodada) +
    // lastAutoDrawAt (dedup do auto-draw, por fase). O cliente (advanceMultiPhase →
    // _phaseGenNextLeagueRound) gera a 1ª rodada logo após, escrevendo em slot.rounds.
    if (built.error) return { ok: false, error: built.error };
    if (interleavedCategory) {
      if (!Array.isArray(built.matches) || !built.matches.length ||
          built.matches.some(function (m) { return m.category !== interleavedCategory; })) {
        return { ok:false, error:'category-bracket-invalid' };
      }
      built.matches.forEach(function (m) {
        m.phaseIndex = nextIdx;
        _carimbaUidsNoSlot(m);
      });
      var existing = new Map((t.matches || []).filter(Boolean).map(function (m) { return [String(m.id), m]; }));
      var additions = [];
      built.matches.forEach(function (m) {
        var prior = existing.get(String(m.id));
        if (!prior) { additions.push(m); return; }
        if (prior.category !== m.category || prior.p1 !== m.p1 || prior.p2 !== m.p2) {
          throw new Error('Confronto oficial já publicado divergiu: ' + String(m.id));
        }
      });
      t.matches = (t.matches || []).concat(additions);
      t.phaseCategoryMaterialized = t.phaseCategoryMaterialized || {};
      t.phaseCategoryMaterialized[interleavedCategory] = { at:det.agoraIso || new Date().toISOString(),
        count:built.matches.filter(function (m) { return !m.isBye; }).length };
      promoteInterleavedElimination(t, nextIdx, det.agoraIso);
      return { ok:true, matches:built.matches, built:built, phaseIndex:nextIdx,
        category:interleavedCategory };
    }
    return storePhase(t, nextIdx, built, det);
  }

  /* ══ O AVANÇO DE FASE É A DATA DE INÍCIO DA FASE SEGUINTE ═══════════════════════════
   * Ordem do dono (02/set/2026): _"quando avancei de fase em 02/09 é a data inicial da
   * fase 2. data final lancada faz tempo"_.
   *
   * ⛔ ESSE CARIMBO NÃO EXISTIA. `advanceMultiPhase` só gravava `classifCongeladaAt` nos
   * grupos da fase que FECHOU — nada dizia quando a fase seguinte COMEÇOU. Sem ele, o
   * painel da fase caía no `|| t.startDate/t.endDate`, e esses são da fase INICIAL
   * (js/store.js:14236-14238) — foi assim que a Fase 2 anunciou 02/08 → 19/08, a janela
   * da Fase 1.
   *
   * ⭐ MORA NA PORTA ÚNICA (`storePhase`), que é por onde TODA fase é armazenada — Fase 0
   * pelo sorteio e Fase N pela materialização, nos dois ramos (Liga incremental e comum).
   * Carimbar nos dois chamadores seria a segunda fonte que este projeto já pagou caro.
   *
   * ⛔ NUNCA REESCREVE um carimbo que já existe: re-materializar a fase (repescagem,
   * correção, re-sorteio) não pode mover a data de início do que já começou.
   * ⛔ E não toca em `t.phases`: aquilo é a CONFIG que o organizador edita no formulário —
   * um carimbo de execução lá dentro seria apagado numa reedição. Mapa de topo, por índice.
   * ⚠️ Não altera regra de avanço, seed, pareamento, promoção nem classificação: é UMA
   * linha de registro, depois de a fase já estar decidida e armazenada. */
  /* ⚠️ `agoraIso` é OPCIONAL: sem ele o carimbo é `new Date()`, como sempre foi (o cliente
   * e os fluxos antigos não mudam). Com ele, o instante é o da OPERAÇÃO — calculado uma
   * vez fora da transação, para o retry do Firestore não gerar um carimbo por tentativa. */
  function _carimbaInicioDaFase(t, idx, agoraIso) {
    try {
      if (!t || idx == null) return;
      t.phaseStartedAt = t.phaseStartedAt || {};
      var k = String(idx);
      if (!t.phaseStartedAt[k]) t.phaseStartedAt[k] = agoraIso || new Date().toISOString();
    } catch (e) { /* o carimbo nunca derruba um avanço de fase */ }
  }

  // STORAGE ÚNICO de uma fase (qualquer índice, inclusive 0): grava o resultado do
  // gerador (built) em t na shape taggeada (matches com phaseIndex) OU em
  // t.phaseRounds[idx] (Liga incremental). É o MESMO armazenamento pra Fase 0
  // (generateDrawFunction) e Fase N (materializeNextPhase) — "tudo é fase N".
  function storePhase(t, idx, built, det) {
    det = det || {};
    if (built.incrementalLeague) {
      var _slim = (built.pool || []).map(function (e) {
        var nm = e.displayName || e.name;
        var o = { displayName: nm, name: nm };
        if (e.category) {o.category=e.category; o.categories=[e.category];}
        var u = e.p1Uid || e.uid; if (u) o.uid = u;
        return o;
      });
      t.phaseRounds = t.phaseRounds || {};
      t.phaseRounds[idx] = { rounds: [], opponentHistory: {}, sitOutHistory: {}, pool: _slim };
      t.currentPhaseIndex = idx;
      // `currentPhaseIndex` é a única posição de fase canônica. `currentStage`
      // existia antes do modelo de fases e chegou a receber valores artificiais
      // como "phase1"; isso criava duas fontes de verdade e persistia um estado
      // que nenhum leitor canônico deve precisar interpretar. Ao materializar
      // uma fase pelo motor atual, removemos também qualquer marcador legado.
      t.currentStage = null;
      t._phaseMaterialized = idx;
      _carimbaInicioDaFase(t, idx, det.agoraIso);   // o avanço É o início desta fase
      return { ok: true, matches: [], built: built, incrementalLeague: true, phaseIndex: idx };
    }
    if (!built.matches.length && !built.converge) return { ok: false, error: 'no-entrants' };
    built.matches.forEach(function (m) {
      m.phaseIndex = idx; if (m.category === undefined) m.category = null;
      _carimbaUidsNoSlot(m);
    });
    t.matches = (t.matches || []).concat(built.matches);
    // v2.7.25: resolução 'standby' → os cortados vão pra lista de espera (reusa a
    // infra existente: aparecem no painel de Lista de Espera + servem pra W.O.).
    if (built.waitlist && built.waitlist.length) {
      // ⚠️ ENTRA A ENTRADA, NUNCA O NOME (v2.0.36). Empurrar o NOME de quem já está no
      // elenco DUPLICA a pessoa na contagem de inscritos: a entrada do elenco tem uid e o
      // save STRIPA o nome dela ([[project_uid_identity_canon_locked]]), então
      // `_countCompetitors` chaveia o elenco por `id:uid` e a string da fila por `n:nome` —
      // duas chaves, duas pessoas. Foi assim que o sandbox pulou de ~142 pra 156 inscritos
      // na fase eliminatória: +1 por cada nome empurrado pra fila.
      // `_waitlistPushBack` é a porta canônica — preserva o uid e deduplica POR UID.
      built.waitlist.forEach(function (tm) {
        // PORTA ÚNICA: `_waitlistPushBack` (waitlist-core.js, carregado ANTES deste arquivo
        // no site e no vendor do autoDraw). ⛔ Sem fallback próprio de dedup aqui: uma segunda
        // regra de "é a mesma pessoa?" é como se volta a casar gente por NOME.
        // [[feedback_uid_controls_everything_name_only_ficticio]] · [[feedback_reuse_what_already_works]]
        if (tm && typeof window._waitlistPushBack === 'function') window._waitlistPushBack(t, tm);
      });
    }
    t.currentPhaseIndex = idx;
    // Ver comentário no ramo incremental acima: a fase atual é definida
    // exclusivamente por `currentPhaseIndex`.
    t.currentStage = null;
    t._phaseMaterialized = idx;
    _carimbaInicioDaFase(t, idx, det.agoraIso);   // o avanço É o início desta fase
    return { ok: true, matches: built.matches, built: built };
  }

  function _phaseTiePanel(tId, out, context) {
    var old = document.getElementById('phase-tie-panel'); if (old) old.remove();
    var tie = out.tie || {}, decision = out.decision || null;
    var tieTournament = window._findTournamentById && window._findTournamentById(tId);
    var refereeDraw = tieTournament && tieTournament.fmt2 && tieTournament.fmt2.tieResolution === 'referee_draw';
    var safe = window._safeHtml || function (value) { return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;'); };
    var overlay = document.createElement('div');
    overlay.id = 'phase-tie-panel';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.88);display:flex;align-items:center;justify-content:center;padding:16px;';
    var names = (tie.players || []).map(function (p) { return safe(p.name); }).join(', ');
    var groupName = String(decision && decision.groupName || tie.groupName || '').trim();
    var groupMatch = groupName.match(/(?:^|\s|·)(Grupo\s+[^·]+)$/i);
    var tieLabel = 'Simples desempate' + (groupName ? ' · ' + (groupMatch ? groupMatch[1].trim() : groupName) : '');
    var finalTitle = !!(context && context.finish);
    var body = '<p style="font-size:.88rem;line-height:1.5;">Os critérios de desempate terminaram empatados em ' +
      (decision && decision.cutRank ? '<b>' + safe(decision.cutRank) + 'º lugar</b>, na posição que define ' : 'na posição que define ') +
      (finalTitle ? 'o título' : 'quem avança') + ': <b>' + names + '</b>.</p>';
    if (out.reason === 'tie-choice-required') {
      if (refereeDraw) {
        var chosenKey = String(context && context.firstDrawKey || '');
        var secondKey = String(context && context.secondDrawKey || '');
        var qualifierSlots = Number(decision && decision.qualifierSlots || 1);
        var qualified = decision && Array.isArray(decision.qualifiedPlayers) ? decision.qualifiedPlayers : [];
        var selectedPlayer = (tie.players || []).find(function (player) { return String(player.key) === chosenKey; });
        var secondPlayer = (tie.players || []).find(function (player) { return String(player.key) === secondKey && secondKey !== chosenKey; });
        body = '<div style="display:flex;flex-direction:column;gap:10px;">' +
          qualified.map(function (player, index) { return '<strong style="color:var(--success,#22c55e);">' +
            safe(player.name) + ' avança em ' + (index + 1) + 'º lugar</strong>'; }).join('') +
          '<b>Empate em ' + safe(String(decision && decision.cutRank || tie.cutRank || '?')) + 'º lugar</b>';
        if (selectedPlayer && (qualifierSlots === 1 || secondPlayer)) {
          var qualifiedSummary = qualified.map(function (player, index) {
            return safe(player.name) + ' avança em ' + (index + 1) + 'º';
          }).join(', ');
          var selectedSummary = safe(selectedPlayer.name) + ' avança em ' +
            safe(String(decision && decision.cutRank || tie.cutRank || 1)) + 'º lugar';
          if (secondPlayer) selectedSummary += ' e ' + safe(secondPlayer.name) + ' avança em ' +
            safe(String(Number(decision && decision.cutRank || tie.cutRank || 1) + 1)) + 'º lugar';
          body += '<p style="margin:0;line-height:1.5;">' +
            (qualified.length === 1 && Number(decision && decision.cutRank) === 2
              ? safe(qualified[0].name) + ' avança em 1º e ' + safe(selectedPlayer.name) + ' avança junto com ele. Confirma?'
              : (qualifiedSummary ? qualifiedSummary + ' e ' : '') + selectedSummary + '. Confirma?') +
            '</p><div style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<button type="button" id="phase-tie-choice-confirm" class="btn btn-primary">Confirmar</button>' +
            '<button type="button" id="phase-tie-choice-cancel" class="btn btn-secondary">Cancelar</button></div>';
        } else {
          if (selectedPlayer) body += '<strong style="color:var(--success,#22c55e);">' +
            safe(selectedPlayer.name) + ' passa em 1º lugar</strong>';
          body += '<b>' + (qualifierSlots > 1
            ? selectedPlayer ? 'Quem passa em 2º lugar?' : 'Quem passa em 1º lugar?'
            : 'Quem avança?') + '</b><div style="display:flex;flex-direction:column;gap:8px;">' +
            (tie.players || []).filter(function (player) { return String(player.key) !== chosenKey; }).map(function (player) {
              return '<button type="button" class="btn btn-primary" data-referee-choice="' + safe(player.key) + '">' +
                safe(player.name) + (qualifierSlots > 1 ? ' passa em ' + (selectedPlayer ? '2º' : '1º') : ' avança') + '</button>';
            }).join('') + '</div>';
          if (selectedPlayer) body += '<button type="button" id="phase-tie-choice-cancel" class="btn btn-secondary">Recomeçar escolha</button>';
        }
        body += '</div>';
      } else body += '<p style="font-size:.82rem;line-height:1.5;">O regulamento prevê ' +
        (tie.players && tie.players.length === 3 ? 'duas simples, com uma terceira se a segunda vaga ainda depender de confronto' :
         tie.players && tie.players.length === 2 ? 'uma partida extra de simples' : 'a ordem do sorteio original') +
        '. Se faltar tempo, a organização pode dispensar os jogos e aplicar a ordem do sorteio original, sem sortear novamente.' +
        (tie.firstExtraGameNumber ? ' Se jogados, os números começam em <b>' + safe(tie.firstExtraGameNumber) + '</b>.' : '') + '</p>' +
        '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:16px;">' +
        ((tie.players || []).length <= 3 ? '<button type="button" id="phase-tie-play" class="btn btn-primary">🎾 Jogar desempate</button>' : '') +
        '<button type="button" id="phase-tie-draw" class="btn btn-secondary">Usar ordem do sorteio original</button></div>';
    } else if (decision) {
      var liveTournament = window._findTournamentById && window._findTournamentById(tId);
      var courtNames = liveTournament && Array.isArray(liveTournament.courtNames) ? liveTournament.courtNames.map(String) : [];
      if (!courtNames.length && liveTournament) for (var ci = 1; ci <= Number(liveTournament.courtCount || 0); ci++) courtNames.push('Quadra ' + ci);
      body += '<p style="font-size:.82rem;">' + safe(tieLabel) +
        (decision.pointsToWin ? ' · tie-break até ' + decision.pointsToWin + ' pontos' +
          (decision.pointMargin === 2 ? ', com dois pontos de vantagem' : ', vence quem chegar primeiro') +
          '. Registre o placar, por exemplo <b>' + decision.pointsToWin + '-3</b>.' :
          ' · ' + decision.setsToWin + ' set(s) para vencer cada partida. Registre os placares por set, por exemplo <b>6-4, 3-6, 6-2</b>.') +
        ' Revise todos os resultados antes de confirmar ' +
        (finalTitle ? 'o encerramento.' : context && context.existing ? 'o desempate.' : 'o avanço.') + '</p>';
      (decision.matches || []).forEach(function (match, index) {
        var courtOptions = '<option value="">Escolha a quadra</option>' + courtNames.map(function (name) {
          return '<option value="' + safe(name) + '"' + (name === match.court ? ' selected' : '') + '>' + safe(name) + '</option>';
        }).join('');
        var scoreText = (match.sets || []).map(function (set) { return set.p1 + '-' + set.p2; }).join(', ');
        body += '<div style="padding:10px;margin:8px 0;border:1px solid rgba(255,255,255,.2);border-radius:9px;">' +
          '<b>' + safe(tieLabel) + ' · Jogo ' + safe(match.displayGameNumber || 'extra') + ' · ' + safe(match.p1.name) + ' × ' + safe(match.p2.name) + '</b>' +
          (match.winnerKey ? ' · resultado registrado' : '') +
          (!match.winnerKey && courtNames.length ? '<div style="display:flex;gap:8px;margin-top:8px;"><select class="form-control" aria-label="Quadra do jogo extra" data-tie-court="' + index + '">' + courtOptions +
            '</select><button type="button" class="btn btn-secondary" data-tie-call="' + index + '"' + (!match.court ? ' disabled' : '') + '>' +
            (match.courtCalledAt ? 'Chamado' : 'Chamar') + '</button></div>' : '') +
          '<div style="display:flex;gap:8px;margin-top:8px;"><input class="form-control" id="phase-tie-score-' + index +
          '" aria-label="Placar por set" value="' + safe(scoreText) + '" placeholder="' +
          (decision.pointsToWin || 6) + '-3' + (decision.setsToWin > 1 ? ', 6-3' : '') +
          '" style="min-width:0;flex:1;"><button type="button" class="btn btn-primary" data-tie-match="' + index + '">' +
          (match.winnerKey ? 'Corrigir placar' : 'Salvar placar') + '</button></div></div>';
      });
      if (out.reason === 'tie-match-review') body += '<button type="button" id="phase-tie-confirm" class="btn btn-primary" style="margin-top:12px;">' +
        (finalTitle ? 'Confirmar resultados e encerrar' : context && context.existing ? 'Confirmar desempate' : 'Confirmar resultados') + '</button>';
    }
    overlay.innerHTML = '<div role="dialog" aria-modal="true" aria-label="Desempate antes de concluir a fase" style="background:var(--bg-card,#1e293b);color:var(--text-main,#fff);width:min(560px,100%);max-height:90%;overflow:auto;border-radius:16px;padding:22px;border:1px solid rgba(255,255,255,.2);">' +
      '<h3 style="margin:0 0 10px;">' + (finalTitle ? 'Desempate pelo título' : 'Desempate antes da próxima fase') + '</h3>' + body +
      '<button type="button" id="phase-tie-close" class="btn btn-secondary" style="margin-top:16px;">Fechar por enquanto</button></div>';
    document.body.appendChild(overlay);
    overlay.querySelector('#phase-tie-close').onclick = function () { overlay.remove(); };
    var play = overlay.querySelector('#phase-tie-play');
    if (play) play.onclick = function () { _phaseTieRequest(tId, context, { type: 'play', decisionId: tie.decisionId }); };
    Array.prototype.forEach.call(overlay.querySelectorAll('[data-referee-choice]'), function (button) {
      button.onclick = function () {
        var selected = String(button.getAttribute('data-referee-choice') || '');
        context = Object.assign({}, context || {}, context && context.firstDrawKey && Number(decision && decision.qualifierSlots) > 1
          ? { secondDrawKey:selected } : { firstDrawKey:selected, secondDrawKey:'' });
        _phaseTiePanel(tId, out, context);
      };
    });
    var cancelChoice = overlay.querySelector('#phase-tie-choice-cancel');
    if (cancelChoice) cancelChoice.onclick = function () {
      context = Object.assign({}, context || {}, { firstDrawKey:'', secondDrawKey:'' });
      _phaseTiePanel(tId, out, context);
    };
    var confirmChoice = overlay.querySelector('#phase-tie-choice-confirm');
    if (confirmChoice) confirmChoice.onclick = function () {
      var chosenKey = String(context && context.firstDrawKey || '');
      var secondKey = String(context && context.secondDrawKey || '');
      var qualifierSlots = Number(decision && decision.qualifierSlots || 1);
      if (!chosenKey || (qualifierSlots > 1 && (!secondKey || secondKey === chosenKey)) || confirmChoice.disabled) return;
      if (typeof window._spinButton === 'function') window._spinButton(confirmChoice, 'Confirmando…');
      Promise.resolve(_phaseTieRequest(tId, context, { type:'choice', decisionId:tie.decisionId,
        chosenKeys:qualifierSlots > 1 ? [chosenKey, secondKey] : [chosenKey] }))
        .finally(function () {
          if (typeof window._spinButtonDone === 'function') window._spinButtonDone(confirmChoice);
        });
    };
    var draw = overlay.querySelector('#phase-tie-draw');
    if (draw) draw.onclick = function () {
      if (!refereeDraw) return _phaseTieRequest(tId, context, { type: 'draw', decisionId: tie.decisionId });
      if (window._showToast) window._showToast('Escolha quem avança e confirme a decisão.', 'warning');
    };
    var confirm = overlay.querySelector('#phase-tie-confirm');
    if (confirm) confirm.onclick = function () { _phaseTieRequest(tId, context, { type: 'confirm', decisionId: tie.decisionId }); };
    Array.prototype.forEach.call(overlay.querySelectorAll('[data-tie-court]'), function (select) {
      select.onchange = function () { var index = Number(select.getAttribute('data-tie-court'));
        _phaseTieRequest(tId, context, { type: 'court', decisionId: tie.decisionId,
          matchId: decision.matches[index].id, court: select.value }); };
    });
    Array.prototype.forEach.call(overlay.querySelectorAll('[data-tie-call]'), function (button) {
      button.onclick = function () { var index = Number(button.getAttribute('data-tie-call'));
        _phaseTieRequest(tId, context, { type: 'call', decisionId: tie.decisionId,
          matchId: decision.matches[index].id }); };
    });
    Array.prototype.forEach.call(overlay.querySelectorAll('[data-tie-match]'), function (button) {
      button.onclick = function () {
        var index = Number(button.getAttribute('data-tie-match'));
        var input = overlay.querySelector('#phase-tie-score-' + index);
        var pieces = String(input && input.value || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        var sets = pieces.map(function (part) { var m = /^(\d{1,2})\s*[-:]\s*(\d{1,2})$/.exec(part); return m ? { p1: Number(m[1]), p2: Number(m[2]) } : null; });
        if (!sets.length || sets.some(function (s) { return !s; })) {
          if (window.showNotification) window.showNotification('Placar inválido', 'Use 6-4, 3-6, 6-2, por exemplo.', 'error');
          return;
        }
        _phaseTieRequest(tId, context, { type: 'score', decisionId: tie.decisionId,
          matchId: decision.matches[index].id, sets: sets });
      };
    });
  }
  if (typeof window !== 'undefined') window._phaseTiePanelForFinish = function (tId, out) {
    _phaseTiePanel(tId, out, { finish: true });
  };
  if (typeof window !== 'undefined') window._phaseTiePanelForExisting = function (tId, decisionId, firstDrawKey) {
    var t = window._findTournamentById && window._findTournamentById(tId);
    var phaseIndex = Number(t && t.currentPhaseIndex || 0);
    var decision = t && t.phaseTieDecisions && t.phaseTieDecisions[String(phaseIndex)] &&
      t.phaseTieDecisions[String(phaseIndex)][String(decisionId)];
    if (!decision || !['pending', 'review'].includes(decision.status)) return;
    var players = decision.players || [];
    var awaitingDraw = decision.tieMode === 'referee_draw' && decision.reason === 'awaiting-referee-draw';
    _phaseTiePanel(tId, { reason: awaitingDraw ? 'tie-choice-required' : decision.status === 'review' ? 'tie-match-review' : 'tie-match-pending',
      tie: { decisionId: String(decisionId), players: players, cutRank:decision.cutRank,
        qualifierSlots:decision.qualifierSlots }, decision: decision },
    { existing: true, phaseChoices: [], firstDrawKey:String(firstDrawKey || '') });
  };

  // A faixa operacional usa o mesmo recibo do painel, sem reabrir uma janela
  // após cada ponto. O servidor é a única fonte de placar, quadra e relógio.
  if (typeof window !== 'undefined') window._phaseTieCardAction = function (tId, decisionId, matchId, action) {
    var tournament = window._findTournamentById && window._findTournamentById(String(tId));
    var decision = tournament && tournament.phaseTieDecisions &&
      tournament.phaseTieDecisions[String(tournament.currentPhaseIndex || 0)] &&
      tournament.phaseTieDecisions[String(tournament.currentPhaseIndex || 0)][String(decisionId)];
    if (!decision || !decision.matches ||
        (action.type !== 'confirm' && !decision.matches.some(function (m) { return String(m.id) === String(matchId); })))
      return Promise.reject(new Error('Jogo de desempate desatualizado. Atualize a página.'));
    var payload = Object.assign({ decisionId:String(decisionId), matchId:String(matchId) }, action);
    if (payload.type === 'point' && !payload.pointId && window.crypto && window.crypto.randomUUID)
      payload.pointId = window.crypto.randomUUID();
    if (payload.type === 'clock' && !payload.clockActionId && window.crypto && window.crypto.randomUUID)
      payload.clockActionId = window.crypto.randomUUID();
    var lastPhase = !Array.isArray(tournament.phases) ||
      Number(tournament.currentPhaseIndex || 0) >= tournament.phases.length - 1;
    // O encerramento usa a callable histórica sem recibo de operação; cada
    // mutação repetível aqui é deduplicada no próprio jogo (ponto, relógio,
    // chamada e placar) para que retry não altere o resultado ou o tempo.
    var request = lastPhase && typeof window._finishTournamentCF === 'function'
      ? window._finishTournamentCF(String(tId), payload)
      : window._callCF('advanceTournamentPhase', { tournamentId:String(tId), tieAction:payload,
          operationId:window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : undefined },
        'Entre na sua conta para operar o desempate.').then(function (response) { return response && response.data || {}; });
    return Promise.resolve(request).then(function (out) {
      if (out.tournament && typeof window._applyCFTournament === 'function')
        window._applyCFTournament(String(tId), out.tournament);
      if (!out.ok && !['tie-match-pending', 'tie-match-review'].includes(out.reason))
        throw new Error(out.reason || 'Desempate não atualizado.');
      if (out.reason === 'tie-updated' || out.phaseIndex != null) {
        if (typeof window._rerenderBracket === 'function') window._rerenderBracket(String(tId));
      }
      return out;
    });
  };

  function _phaseTieRequest(tId, context, tieAction) {
    if (tieAction && tieAction.type === 'choice') {
      context = context || {};
      if (!context.operationId && window.crypto && typeof window.crypto.randomUUID === 'function')
        context.operationId = window.crypto.randomUUID();
      tieAction.operationId = context.operationId;
    }
    if (context && context.finish) {
      return window._finishTournamentCF(tId, tieAction, context && context.operationId).then(function (out) {
        if (out.reason === 'tie-choice-required' || out.reason === 'tie-match-pending' || out.reason === 'tie-match-review') {
          _phaseTiePanel(tId, out, context);
          return;
        }
        if (!out.ok) throw new Error(out.reason || 'finish-failed');
        var panel = document.getElementById('phase-tie-panel'); if (panel) panel.remove();
        var container = document.getElementById('view-container');
        if (container && typeof window.renderTournaments === 'function') window.renderTournaments(container, tId);
        if (window.showNotification) window.showNotification(out.reason === 'tie-updated' ? 'Desempate confirmado' : 'Torneio encerrado',
          out.reason === 'tie-updated' ? 'A escolha foi registrada. Outras decisões de classificação continuam pendentes.' :
            'Título definido pelo desempate confirmado.', 'success');
      }).catch(function (error) {
        if (window.showNotification) window.showNotification('Desempate não aplicado', String(error.message || error), 'error');
      });
    }
    var decision = (window._phaseAdvanceDecisions || {})[String(tId)];
    var data = { tournamentId: String(tId), phaseChoices: context.phaseChoices,
      operationId: context.operationId || (decision && decision.operationId) };
    if (decision) data.phaseDecision = {from:decision.from,to:decision.to,option:decision.option};
    if (context.acceptedPendingMatchIds) data.acceptedPendingMatchIds = context.acceptedPendingMatchIds;
    if (tieAction) data.tieAction = tieAction;
    return window._callCF('advanceTournamentPhase', data, 'Entre na sua conta para avançar a fase.').then(function (response) {
      var out = (response && response.data) || {};
      if (out.replayed && out.requiresRefresh && !out.tournament &&
          window.FirestoreDB && typeof window.FirestoreDB.loadTournamentById === 'function') {
        return window.FirestoreDB.loadTournamentById(String(tId)).then(function (fresh) {
          if (!fresh) throw new Error('A escolha foi salva, mas não consegui reler a classificação. Atualize o torneio.');
          out.tournament = fresh;
          return { response:response, out:out };
        });
      }
      if (out.replayed && out.requiresRefresh && !out.tournament)
        throw new Error('A escolha foi salva, mas não consegui reler a classificação. Atualize o torneio.');
      return { response:response, out:out };
    }).then(function (loaded) {
      var response = loaded.response, out = loaded.out;
      if (decision && out.ok && Number(out.phaseIndex) === decision.to &&
          (window._phaseAdvanceDecisions || {})[String(tId)] === decision)
        delete window._phaseAdvanceDecisions[String(tId)];
      if (out.tournament && typeof window._applyCFTournament === 'function') window._applyCFTournament(String(tId), out.tournament);
      if (out.reason === 'seed-choice-required' || out.reason === 'seed-choice-stale') {
        var currentSeedTournament = window._findTournamentById && window._findTournamentById(tId);
        var currentSeedIds = currentSeedTournament && pendingSeedOnlyForAdvance(currentSeedTournament);
        if (currentSeedIds && currentSeedIds.length) _seedPendingPanel(tId, currentSeedTournament, currentSeedIds);
        else if (window.showNotification) window.showNotification('Classificação mudou',
          'Atualize o torneio e revise os jogos pendentes antes de avançar.', 'warning');
        return;
      }
      if (out.reason === 'tie-choice-required' || out.reason === 'tie-match-pending' || out.reason === 'tie-match-review') {
        _phaseTiePanel(tId, out, context);
        return;
      }
      if (!out.ok) throw new Error(out.reason || 'advance-failed');
      if (out.reason === 'tie-updated' || (out.replayed && out.requiresRefresh && tieAction && tieAction.type === 'choice')) {
        var updatedPanel = document.getElementById('phase-tie-panel'); if (updatedPanel) updatedPanel.remove();
        if (window._rerenderBracket) window._rerenderBracket(tId);
        if (window.showNotification) window.showNotification('Desempate confirmado',
          'O resultado ficou registrado. A próxima fase poderá avançar quando os demais jogos terminarem.', 'success');
        return;
      }
      if (!out.tournament || typeof window._applyCFTournament !== 'function') throw new Error('phase-snapshot-missing');
      var panel = document.getElementById('phase-tie-panel'); if (panel) panel.remove();
      if (window._rerenderBracket) window._rerenderBracket(tId);
      var current = window._findTournamentById && window._findTournamentById(tId);
      var phase = current && current.phases && current.phases[out.phaseIndex];
      if (window.showNotification) window.showNotification('Avançou para ' + (window._openingPhaseDisplayName?.(current, Number(out.phaseIndex), 'Fase ' + (Number(out.phaseIndex) + 1)) || (phase && phase.name) || ('Fase ' + (Number(out.phaseIndex) + 1))),
        out.seedChoiceAccepted ? 'Ordem atual congelada pela organização; ' + out.ignoredPendingCount + ' jogo(s) ficaram pendentes.' :
        out.ignoredPendingCount ? 'Fase confirmada; ' + out.ignoredPendingCount + ' jogo(s) sem impacto na classificação ficaram pendentes.' :
          'Fase confirmada pelo servidor.', 'success');
    }).catch(function (error) {
      if (window._warn) window._warn('[advancePhase] CF falhou', error);
      if (window.showNotification) window.showNotification('Não foi possível avançar', String(error.message || error), 'error');
    });
  }

  function _seedPendingPanel(tId, t, ids) {
    if (!ids || !ids.length) return;
    var old = document.getElementById('phase-seed-pending-panel'); if (old) old.remove();
    var safe = window._safeHtml || function (value) { return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;'); };
    var byId = {};
    pendingMatches(t).forEach(function (item) { if (item.match && item.match.id) byId[String(item.match.id)] = item.match; });
    var overlay = document.createElement('div');
    overlay.id = 'phase-seed-pending-panel';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.88);display:flex;align-items:center;justify-content:center;padding:16px;';
    overlay.innerHTML = '<div role="dialog" aria-modal="true" aria-label="Jogos pendentes e classificação" style="background:var(--bg-card,#1e293b);color:var(--text-main,#fff);width:min(560px,100%);max-height:90%;overflow:auto;border-radius:16px;padding:22px;border:1px solid rgba(255,255,255,.2);">' +
      '<h3 style="margin:0 0 10px;">Jogos que podem alterar a ordem</h3>' +
      '<p style="font-size:.84rem;line-height:1.5;">As vagas já estão definidas, mas os jogos abaixo podem alterar a ordem dos classificados. Você pode lançar esses placares primeiro ou marcar cada jogo que ficará pendente. Ao avançar, a ordem atual será congelada para formar a próxima fase.</p>' +
      ids.map(function (id, index) {
        var match = byId[String(id)] || {};
        return '<label style="display:flex;gap:9px;align-items:flex-start;margin:9px 0;padding:9px;border:1px solid rgba(255,255,255,.2);border-radius:8px;">' +
          '<input type="checkbox" data-seed-pending="' + index + '" style="margin-top:3px;">' +
          '<span>Deixar pendente: <b>' + safe(match.p1 || 'Participante 1') + ' × ' +
          safe(match.p2 || 'Participante 2') + '</b></span></label>';
      }).join('') +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px;">' +
      '<button type="button" id="phase-seed-pending-confirm" class="btn btn-primary">Avançar com a ordem atual</button>' +
      '<button type="button" id="phase-seed-pending-close" class="btn btn-secondary">Voltar aos jogos</button></div></div>';
    document.body.appendChild(overlay);
    overlay.querySelector('#phase-seed-pending-close').onclick = function () { overlay.remove(); };
    overlay.querySelector('#phase-seed-pending-confirm').onclick = function () {
      var checked = overlay.querySelectorAll('[data-seed-pending]:checked');
      if (checked.length !== ids.length) {
        if (window.showNotification) window.showNotification('Jogos ainda pendentes',
          'Marque cada jogo que ficará pendente ou volte e registre os demais placares.', 'warning');
        return;
      }
      overlay.remove();
      advanceMultiPhase(tId, ids.slice());
    };
  }

  // Wrapper de UI: avança a fase do torneio tId (organizador).
  function advanceMultiPhase(tId, acceptedPendingMatchIds) {
    var contingency = window.ScoreplaceContingencyUI;
    if (contingency?.localActive(String(tId))) {
      return contingency.advance(String(tId));
    }
    var AppStore = window.AppStore;
    var t = AppStore && AppStore.tournaments ? AppStore.tournaments.find(function (x) { return String(x.id) === String(tId); }) : null;
    if (!t) return;
    var seedOnlyIds = !phaseComplete(t) && !pendingIrrelevantForAdvance(t)
      ? pendingSeedOnlyForAdvance(t) : [];
    if (seedOnlyIds.length && (!Array.isArray(acceptedPendingMatchIds) ||
        acceptedPendingMatchIds.slice().sort().join('|') !== seedOnlyIds.slice().sort().join('|'))) {
      _seedPendingPanel(tId, t, seedOnlyIds);
      return;
    }
    if (!phaseComplete(t) && !pendingIrrelevantForAdvance(t) && !seedOnlyIds.length) {
      if (window.showAlertDialog) window.showAlertDialog('Fase incompleta', 'Conclua todos os jogos da fase atual antes de avançar.', null, { type: 'warning' });
      return;
    }
    // v4.4.109 (staging): INATIVOS — participantes que desativaram o toggle (ligaActive=false)
    // não jogaram a classificatória, então não têm colocação e somem da transição. ANTES de
    // montar as linhas da próxima fase, perguntar ao organizador: incluir / lista de espera /
    // excluir. Uma vez por transição (keyed por nextIdx via t._inactiveResolvedPhase).
    var _niIdx = (t.currentPhaseIndex || 0) + 1;
    if (t._inactiveResolvedPhase !== _niIdx && typeof window._phasePendingInactives === 'function') {
      var _inatvList = window._phasePendingInactives(t);
      /* ⭐ SÓ W.O., SEM INATIVO COMUM, TAMBÉM ABRE O PAINEL. Ordem do dono (01/set/2026):
       * _"se houver somente W.O., sem inativo comum, o fluxo ainda deve mostrar a informação
       * antes de seguir: não pode ser silencioso"_. Antes o gate só olhava a lista de
       * inativos — num torneio em que ninguém se desativou mas 12 levaram W.O., o
       * organizador avançava sem nunca ver que 12 pessoas ficariam de fora do sorteio.
       * ⛔ Isto NÃO dá escolha sobre o W.O.: o painel os mostra como INFORMAÇÃO e a decisão
       * (incluir/excluir) continua alcançando só quem se desativou. Ver _phaseWoDeactivated. */
      var _woList = (typeof window._phaseWoDeactivated === 'function') ? window._phaseWoDeactivated(t) : [];
      if ((_inatvList.length || _woList.length) && typeof window._showInactivePhasePanel === 'function') {
        window._showInactivePhasePanel(tId, _inatvList);
        return;
      }
    }
    // Escolhe a função de standings conforme a forma dos grupos da fase anterior:
    //  • Rei/Rainha (monarchGroups) → standings INDIVIDUAL (_computeMonarchStandings).
    //  • Fase de Grupos (t.groups, individuais OU duplas) → _groupTeamStandings
    //    (lê m.p1/m.p2; pro caso de duplas o nome "A / B" segue junto via keep).
    // Rei/Rainha como fase ANTERIOR: detecta tanto a forma de fase posterior
    // (t.rounds[].monarchGroups) QUANTO a Fase 0 standalone (grupos em t.groups com jogos
    // isMonarch). Sem o 2º ramo, o monarch da Fase 0 caía em _groupTeamStandings (lê os
    // jogos rotativos como TIMES → classificava DUPLAS → elim virava de duplas; mas
    // Rei/Rainha coroa UM campeão = classificação e elim INDIVIDUAIS).
    var _isMonarchPrev = (t.rounds || []).some(function (r) { return r && Array.isArray(r.monarchGroups) && r.monarchGroups.length; });
    if (!_isMonarchPrev) {
      var _curIdxM = t.currentPhaseIndex || 0;
      var _prevGM = (_curIdxM === 0) ? prevPhaseGroups(t) : bracketPhaseGroups(t, _curIdxM);
      _isMonarchPrev = (_prevGM || []).some(function (g) {
        var ms = (g.matches || []).concat((g.rounds || []).reduce(function (a, r) { return a.concat(r.matches || []); }, []));
        return ms.some(function (m) { return m && m.isMonarch; });
      });
    }
    // v2.6.95 (Chunk 5): passa os tiebreakers configurados + datas de nascimento
    // (antiguidade/juventude) pro _groupTeamStandings, pra classificação na transição
    // respeitar a ordem que o organizador definiu.
    var _tbOpts = { tiebreakers: t.tiebreakers, rankingPrimary: t.rankingPrimary, birthByName: (typeof window._tbBirthByName === 'function') ? window._tbBirthByName(t) : {} };
    var cs = function (g) { return standingsDaFaseAnterior(g, t, _tbOpts, _isMonarchPrev); };
    // ⛔ SEM PAINEL DE AJUSTE DE CHAVEAMENTO — mas COM o de PROMOVER LINHA (v1.5.25).
    //
    // Aqui havia UM gate que disparava DOIS painéis quando alguma linha da próxima fase
    // não fechava em potência de 2. Só o segundo saiu:
    //
    //  • REMOVIDO — "Ajuste de Chaveamento" (Play-in / Aplicar BYE / Lista de Espera).
    //    Existia enquanto a chave era INFLADA até a potência de 2: sobravam vagas e alguém
    //    tinha de dizer como preenchê-las. Com a ÁRVORE MÍNIMA + a normalização da R2 não
    //    há vaga a preencher, e `_genElimFromChaves` **já ignora `cfg.bracketResolution`
    //    de propósito** — o organizador escolhia e a escolha não mudava a chave.
    //
    //  • MANTIDO — PROMOVER LINHA. Não é resolução de potência de 2: é PARIDADE. Sobe a
    //    melhor equipe da linha de baixo para a de cima (cima +1, baixo −1) para que
    //    nenhuma linha fique com número ÍMPAR de equipes, isto é, com uma equipe sem
    //    adversário. É decisão de MÉRITO e continua sendo do organizador.
    //
    // O gate agora pergunta o que o painel realmente resolve: `_phasePromoteHelps` — que
    // já é sobre ímpares (uma promoção zera TODOS os ímpares das linhas). Antes ele vinha
    // atrás de um teste de pow2, que era a pergunta errada. Uma vez decidido
    // (`_promoteAsked`), a fase avança direto. Ver [[project_promote_line_before_pow2]].
    var _cur = t.currentPhaseIndex || 0;
    if (!Array.isArray(t.phases) || _cur + 1 >= t.phases.length) return;
    var _nextCfg, _currentCfg;
    try {
      _currentCfg = projectPhaseCfg(t.phases[_cur], t, _cur);
      _nextCfg = projectPhaseCfg(t.phases[_cur + 1], t, _cur + 1);
    } catch (phaseError) {
      if (window.showNotification) window.showNotification('Não foi possível avançar',
        'Configuração de fase inválida. Nenhuma nova chave foi criada.', 'error');
      return;
    }
    // Fase de Grupos / Rei-Rainha / Liga não têm chave → paridade de linha não se aplica.
    if (!_phaseIsGroups(_nextCfg) && !_phaseIsMonarch(_nextCfg) && !_phaseIsLiga(_nextCfg)) {
      var _curG = (_cur === 0) ? prevPhaseGroups(t) : bracketPhaseGroups(t, _cur);
      var _mp = mappingDaTransicao(_nextCfg);
      var _byDest = selectQualifiers(_curG, _nextCfg, { computeStandings: (_cur === 0 ? cs : function (g) { return g.standings || []; }),
        prevRRRodadaUnica: ehReiRainhaRodadaUnica(_currentCfg), tiebreakers: t.tiebreakers,
        birthByName: (typeof window._tbBirthByName === 'function') ? window._tbBirthByName(t) : {} });
      var _lines = _mp.map(function (m) { return { label: (m.label || '').trim() || m.dest, dest: m.dest, size: (_byDest[m.dest] || []).length }; }).filter(function (l) { return l.size > 0; });
      if (_lines.length >= 2 && !_nextCfg._promoteAsked && typeof window._showPhasePromotePanel === 'function' &&
          typeof window._phasePromoteHelps === 'function' && window._phasePromoteHelps(_lines)) {
        // via _setPhaseResInfo — o contexto precisa sobreviver ao snapshot do Firestore
        // (que substitui o objeto do torneio). Ver _reattachPhaseResInfo.
        window._setPhaseResInfo(t, { lines: _lines, nextIdx: (t.currentPhaseIndex || 0) + 1, nextName: _nextCfg.name || ('Fase ' + ((t.currentPhaseIndex || 0) + 2)) });
        window._showPhasePromotePanel(tId);
        return;
      }
    }

    // Primeiro a decisão de promoção de linhas; só depois a posição da sobra
    // pode ser materializada pelo servidor. Não criar chave otimista diferente
    // no navegador: apenas o recibo canônico altera a tela.
    if (_nextCfg && (((_nextCfg.politicaDaChave || t.politicaDaChave) === 'sobra_unica') ||
        _nextCfg.bracketSeeding === 'draw' || ['draw_among', 'seed'].indexOf(_nextCfg.pairingStrategy) >= 0 ||
        (t.fmt2 && (t.fmt2.tieResolution || t.fmt2.rotationCategoryRules)) || pendingIrrelevantForAdvance(t) || seedOnlyIds.length)) {
      if (typeof window._callCF !== 'function') {
        if (window.showNotification) window.showNotification('Não foi possível avançar',
          'Conexão com o servidor indisponível. Nenhuma nova chave foi criada nesta tela.', 'error');
        return;
      }
      var _choices = (t.phases || []).map(function (phase) {
        return { bracketResolution: phase && phase.bracketResolution,
          classificationRounds: phase && phase.rounds };
      });
      var _drawOperationId = null;
      if (_nextCfg.bracketSeeding === 'draw' || ['draw_among', 'seed'].indexOf(_nextCfg.pairingStrategy) >= 0) {
        var _crypto = window.crypto;
        if (_crypto && typeof _crypto.randomUUID === 'function') _drawOperationId = _crypto.randomUUID();
        else if (_crypto && typeof _crypto.getRandomValues === 'function') {
          var _uuidBytes = new Uint8Array(16);
          _crypto.getRandomValues(_uuidBytes);
          _uuidBytes[6] = (_uuidBytes[6] & 15) | 64;
          _uuidBytes[8] = (_uuidBytes[8] & 63) | 128;
          var _hex = Array.prototype.map.call(_uuidBytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
          _drawOperationId = _hex.slice(0, 8) + '-' + _hex.slice(8, 12) + '-' + _hex.slice(12, 16) + '-' +
            _hex.slice(16, 20) + '-' + _hex.slice(20);
        }
        if (!_drawOperationId) {
          if (window.showNotification) window.showNotification('Não foi possível avançar',
            'Este dispositivo não conseguiu criar a semente do sorteio. Atualize o aplicativo.', 'error');
          return;
        }
      }
      _phaseTieRequest(tId, { phaseChoices: _choices, operationId: _drawOperationId,
        acceptedPendingMatchIds: seedOnlyIds.length ? acceptedPendingMatchIds : null }, null);
      return;
    }

    // ⛔ CONGELA A CLASSIFICAÇÃO DO GRUPO NO AVANÇO — ela vira FATO PUBLICADO.
    //
    // Ordem do dono (22/ago/2026): _"essas duplas que já foram publicadas na classificação
    // não podem mudar. as pessoas já sabem suas duplas. mesmo que seja porque agora o
    // sistema é melhor. azar. essas duplas que já jogaram ficam como estão."_
    //
    // O RISCO, medido no sandbox do Confra: a chave GRAVA as duplas nos jogos (`p1`/`p2`),
    // então ela é imutável — mas a classificação do grupo NÃO era gravada em lugar nenhum
    // (o grupo só tinha matchIds/rosterAt/players/name/playersUids) e era RECALCULADA a
    // cada render. Bastava a régua de desempate melhorar — e ela melhorou hoje, na 2.0.18 —
    // pra a tela reordenar e passar a discordar da dupla que a pessoa já tinha visto e da
    // que está na chave.
    //
    // Aqui o retrato é gravado UMA vez, com a ordem que de fato formou as duplas. É a mesma
    // regra do placar: o que já foi jogado e publicado não se reescreve.
    // [[project_criterios_desempate_canone]] · [[project_wo_substituicao]]
    try {
      var _gsCong = (t.rounds || []).reduce(function (a, r) {
        return a.concat((r && Array.isArray(r.monarchGroups)) ? r.monarchGroups : []);
      }, []);
      _gsCong.forEach(function (g) {
        if (!g || Array.isArray(g.classifCongelada)) return;   // idempotente: nunca regrava
        var _ms = (g.matches || []).concat((g.rounds || []).reduce(function (a, r) { return a.concat((r && r.matches) || []); }, []));
        var _st = cs({ players: g.players || [], playersUids: g.playersUids || [], matches: _ms, standings: g.standings, category: g.category, name: g.name }) || [];
        if (!_st.length) return;
        // nome E uid: o nome envelhece (a pessoa se renomeia), o uid é a identidade.
        g.classifCongelada = _st.map(function (x) { return { name: (x && x.name) || '', uid: (x && x.uid) || null }; });
        /* ⚠️ AQUI NÃO EXISTE `det` — este congelamento é do `advanceMultiPhase` do CLIENTE,
         * que não recebe carimbo de operação. Escrever `det.agoraIso` aqui seria
         * ReferenceError em produção e o `node --check` NÃO pega (é erro de execução, não
         * de sintaxe) — a armadilha de sempre. O congelamento determinístico é o da CF,
         * que roda com o instante da operação. */
        g.classifCongeladaAt = new Date().toISOString();
      });
    } catch (e) { /* congelar nunca pode impedir o avanço */ }

    var res = materializeNextPhase(t, cs, 'ph-' + tId + '-' + ((t.currentPhaseIndex || 0) + 1));
    if (!res.ok) {
      if (window.showAlertDialog) window.showAlertDialog('Não foi possível avançar', 'Motivo: ' + res.error, null, { type: 'warning' });
      return;
    }
    // v4.1.29: fase = Dupla Eliminatória clássica → monta upper R2+/lower/grande final a
    // partir da R1 do upper que a materialização criou (phase-aware, tagueando phaseIndex).
    if (res.built && res.built.needsDoubleElim && typeof window._buildDoubleElimBracket === 'function') {
      var _deCategories = (res.built.categoryBuilds || []).filter(function (part) {
        return part.built && part.built.needsDoubleElim;
      });
      if (t.combinedCategories && t.combinedCategories.length > 1) _deCategories.forEach(function (part) {
        window._buildDoubleElimBracket(t, { phaseIndex: t.currentPhaseIndex, category: part.category });
      });
      else window._buildDoubleElimBracket(t, { phaseIndex: t.currentPhaseIndex });
    }
    if (res.built && res.built.needsRepechageDoubleElim && typeof window._buildRepechageDoubleElim === 'function') {
      var _rm = (res.built.repMetaByCat && res.built.repMetaByCat.length) ? res.built.repMetaByCat : [res.built.repMeta];
      _rm.forEach(function (mm) { window._buildRepechageDoubleElim(t, mm, { phaseIndex: t.currentPhaseIndex }); });
    }
    // v3.1.13 (brick 4): Liga rodada a rodada — a fase entra sem partidas; gera a 1ª
    // rodada agora via o motor incremental (cliente). As seguintes saem da cadência
    // "encerrar rodada" (_phaseCloseLeagueRound).
    if (res.incrementalLeague && typeof window._phaseGenNextLeagueRound === 'function') {
      window._phaseGenNextLeagueRound(t, res.phaseIndex);
    }
    // BLINDAGEM (Fase B): persiste o AVANÇO DE FASE atomicamente — re-materializa a
    // próxima fase sobre o estado FRESCO (idempotente via _phaseMaterialized). Substitui
    // o syncImmediate do doc inteiro, que a corrida (echo de result-save) podia clobbar.
    // O `t` local já foi materializado acima (UI otimista). project_concurrency_safe_saves.
    if (typeof window._callCF !== 'function') { if (window.showNotification) window.showNotification('Não foi possível avançar','Atualize o aplicativo e tente novamente.','error'); return; }
    // O contrato de fase usa `rounds`. `classificationRounds` é apenas o nome
    // explícito da escolha que atravessa a fronteira cliente → CF; não grave
    // novamente `swissRounds` em torneios novos.
    var phaseChoices = (t.phases || []).map(function (phase) {
      return {
        bracketResolution: phase && phase.bracketResolution,
        classificationRounds: phase && phase.rounds
      };
    });
    var decision = (window._phaseAdvanceDecisions || {})[String(tId)];
    var advanceData = {tournamentId:String(tId), phaseChoices:phaseChoices};
    if (decision) {
      advanceData.phaseDecision = {from:decision.from,to:decision.to,option:decision.option};
      advanceData.operationId = decision.operationId;
    }
    window._callCF('advanceTournamentPhase',advanceData,'Entre na sua conta para avançar a fase.').then(function(res) {
      var out=(res&&res.data)||{};
      if (!out.ok) throw new Error(out.reason||'advance-failed');
      if (decision && (window._phaseAdvanceDecisions || {})[String(tId)] === decision)
        delete window._phaseAdvanceDecisions[String(tId)];
      if (out.tournament && window._applyCFTournament) window._applyCFTournament(String(tId), out.tournament);
      if (window._rerenderBracket) window._rerenderBracket(tId);
      var advanced=(t.phases[out.phaseIndex] || {}).name || ('Fase ' + (Number(out.phaseIndex) + 1));
      if (window.showNotification) window.showNotification('Avançou para ' + advanced, 'Chaves geradas a partir das colocações da fase anterior.', 'success');
    }).catch(function(e) {
      if (window._warn) window._warn('[advancePhase] CF falhou',e);
      if (window.showNotification) window.showNotification('Não foi possível avançar','Tente novamente.','error');
    });
  }

  // (resolveRepechage REMOVIDO — unificado em resolveRepFills. O playin single-elim e o
  //  dupla-elim agora usam O MESMO mecanismo de vaga: repFill. feedback_resolution_one_logic.)

  // ── resolveRepFills — RESOLVEDOR ÚNICO da REPESCAGEM (single-elim E dupla-elim) ─
  // Cada vaga de repescagem é um descritor em m.repFill: { slot:'p1'|'p2',
  // srcBracket, srcRound, rank } = "o k-ésimo melhor DERROTADO das partidas de
  // (srcBracket, srcRound)". Quando TODAS as partidas-fonte têm vencedor, rankeia os
  // derrotados (saldo desc, pontos desc, semente asc) e preenche a vaga. Idempotente
  // (some o descritor ao preencher). Chamado pelo _advanceWinner a cada jogo fechado,
  // então cascateia (a repescagem de uma rodada inferior só resolve quando ela fecha).
  // Ver _buildRepechageDoubleElim / project_dupla_elim_repechage.
  function resolveRepFills(t) {
    if (!t) return false;
    var all = (typeof window !== 'undefined' && window._collectAllMatches) ? window._collectAllMatches(t)
      : (typeof _collectAllMatches === 'function' ? _collectAllMatches(t) : []);
    // Re-rankeia ANTES de escolher — melhor derrotado → vaga com menos jogos (regra do dono). Idempotente.
    // Corrige inclusive torneios JÁ sorteados com os ranks invertidos (sem precisar re-sortear).
    _rankRepFillsByAdvancement(all);
    var changed = false;
    // AWAITS-LATE-PARTNER → BYE no fim da rodada (v1.4.41): "dupla vs a definir" de um tardio SOZINHO
    // (criado por _growAdefinir quando não há bye). Quando os jogos REAIS da mesma chave+rodada
    // fecham e ninguém preencheu o "a definir", o tardio avança de bye — a chave não trava.
    // v1.5.3 (regra 2 do dono): o BYE é o ÚLTIMO recurso. Se o jogo carrega uma vaga de
    // REPESCAGEM (repFill) pra esse slot, ela tem prioridade — o tardio joga o MELHOR DERROTADO
    // da rodada, não avança de graça. O BYE só volta a valer se a vaga não tiver derrotado
    // elegível (tratado no laço de repFill abaixo, que então converte pra BYE).
    (function () {
      var _emp = function (v) { return !v || v === 'TBD' || v === 'BYE (Avança Direto)' || /a definir/i.test(String(v)); };
      // v1.5.3 — HEAL: `awaitsLatePartner` PENDURADO num jogo já completo (os dois lados reais). Docs
      // antigos ficaram assim porque quem preenchia o slot não limpava a flag. Enquanto ela existe o
      // jogo não conta como FONTE de repescado (filtro abaixo) → a rodada parecia fechada sem ele e
      // a vaga do tardio resolvia ANTES da hora. Medido no doc real tour_1781996342871.
      all.forEach(function (g) {
        if (g && g.awaitsLatePartner && !_emp(g.p1) && !_emp(g.p2)) delete g.awaitsLatePartner;
      });
      all.forEach(function (g) {
        if (!g || !g.awaitsLatePartner || g.winner) return;
        var realSlot = !_emp(g.p1) ? 'p1' : (!_emp(g.p2) ? 'p2' : null);
        var byeSlot = realSlot === 'p1' ? 'p2' : 'p1';
        if (!realSlot || !_emp(g[byeSlot])) return;
        if (Array.isArray(g.repFill) && g.repFill.some(function (rf) { return rf && rf.slot === byeSlot; })) return;
        // v1.5.3: a vaga está PROMETIDA a alguém (fio explícito de vencedor/perdedor)? então não é
        // BYE — espera o time chegar. Se o dono do fio fechar de BYE (sem perdedor), o passe de
        // liberação mais abaixo transforma a vaga em BYE.
        if (all.some(function (x) {
          return x && x !== g && ((x.loserMatchId === g.id && x.loserSlot === byeSlot) || (x.nextMatchId === g.id && x.nextSlot === byeSlot));
        })) return;
        var br = g.bracket, rd = (typeof g.round === 'number') ? g.round : 1;
        var reais = all.filter(function (m) { return m && m.bracket === br && ((typeof m.round === 'number') ? m.round : 1) === rd && !m.isExtra && !m.isPhaseRepGame && !_emp(m.p1) && !_emp(m.p2); });
        // FONTES deste jogo (quem manda time pra ele). Enquanto uma estiver pendente, espera.
        var _fontes = all.filter(function (x) { return x && x !== g && (x.loserMatchId === g.id || x.nextMatchId === g.id); });
        if (_fontes.some(function (f) { return !f.winner; })) return;
        // v1.5.3: sem irmão REAL na rodada (caso do jogo de POUSO da 1ª inferior, que nasce só com
        // fios) o fecho é dado pelas FONTES — todas decididas ⇒ ninguém mais vem. Sem irmão real E
        // sem fonte, não há como saber: espera.
        if (!reais.length) { if (!_fontes.length) return; }
        else if (!reais.every(function (m) { return !!m.winner; })) return;   // rodada ainda aberta
        g[byeSlot] = 'BYE (Avança Direto)'; g.isBye = true; g.winner = g[realSlot]; delete g.awaitsLatePartner;
        if (g.nextMatchId && g.nextSlot) {
          var _nx = all.filter(function (x) { return x && x.id === g.nextMatchId; })[0];
          if (_nx) {
            var _o = (realSlot === 'p1') ? g.team1Obj : g.team2Obj, _u = ((realSlot === 'p1') ? g.team1Uids : g.team2Uids) || [];
            _nx[g.nextSlot] = g[realSlot];
            if (g.nextSlot === 'p1') { _nx.team1Obj = _o; _nx.team1Uids = _u.slice(); _nx.p1Uid = (_u.length === 1 ? _u[0] : null); }
            else { _nx.team2Obj = _o; _nx.team2Uids = _u.slice(); _nx.p2Uid = (_u.length === 1 ? _u[0] : null); }
          }
        }
        changed = true;
      });
    })();
    all.forEach(function (m) {
      if (!m || !Array.isArray(m.repFill) || !m.repFill.length) return;
      var keep = [];
      m.repFill.forEach(function (slot) {
        var src = all.filter(function (x) {
          return x && x.bracket === slot.srcBracket && x.round === slot.srcRound &&
            (slot.cat == null || x.category === slot.cat) &&
            !x.isPhaseRepGame &&  // o jogo da ÍMPAR não é fonte de repescado (seu perdedor cai via loserMatchId)
            !x.awaitsLatePartner &&  // v1.5.3: idem pro jogo "tardio × a definir" (ele É a vaga de repescagem)
            x.p1 && x.p1 !== 'TBD' && x.p2 && x.p2 !== 'TBD';
        });
        if (!src.length || src.some(function (x) { return !x.winner; })) { keep.push(slot); return; }
        var losers = src.map(function (x, xi) {
          var s1 = parseFloat(x.scoreP1) || 0, s2 = parseFloat(x.scoreP2) || 0;
          var lp1 = (_winnerSide(x) !== 1);
          return {
            name: lp1 ? x.p1 : x.p2, obj: lp1 ? x.team1Obj : x.team2Obj,
            saldo: lp1 ? (s1 - s2) : (s2 - s1), score: lp1 ? s1 : s2,
            ord: xi, seed: (lp1 ? x.p1Seed : x.p2Seed)
          };
        }).filter(function (l) { return l.name && l.name !== 'BYE (Avança Direto)' && l.name !== 'TBD'; }); // BYE nunca é repescável
        // v1.5.3: NUNCA repescar 2× a mesma pessoa/dupla. Duas vagas abertas em MOMENTOS diferentes
        // (ex.: 2 duplas tardias chegando em passadas separadas com a rodada já fechada) recebem
        // rank 0 cada uma — sem este filtro as duas puxavam o MESMO melhor derrotado (double-book:
        // vivo em 2 jogos). Mesma regra do `_promKeys` do _syncLowerBracket.
        // Ver project_dupla_elim_repechage / project_late_dupla_fills_awaiting_slot.
        var _jaRep = {};
        all.forEach(function (x) {
          if (!x) return;
          ['p1', 'p2'].forEach(function (s) { if (x[s + 'FromRepechage'] && x[s]) _jaRep[String(x[s])] = 1; });
        });
        losers = losers.filter(function (l) { return !_jaRep[String(l.name)]; });
        // v1.5.3: quem SOBE da superior tem de sair da inferior (vacância, mais abaixo) — e isso só
        // é possível se ele estiver num jogo inferior PENDENTE. Se o jogo dele lá já tem vencedor
        // (jogou, ou avançou de bye), puxá-lo o deixaria vivo nos DOIS lugares (double-book) ou
        // apagaria um jogo disputado. Cânone do dono: "repescado só é puxado de jogo PENDENTE;
        // promover é ganho, TIRAR DE JOGAR é proibido". Medido em tests/sync-lower-bracket (N pow2
        // + 2 tardios). Sem candidato elegível a vaga cai no BYE (bloco acima).
        if (slot.tagRep && slot.srcBracket === 'upper') {
          var _lowFechado = {};
          all.forEach(function (x) {
            if (!x || x.bracket !== 'lower' || !x.winner) return;
            ['p1', 'p2'].forEach(function (s) { if (x[s]) _lowFechado[String(x[s])] = 1; });
          });
          losers = losers.filter(function (l) { return !_lowFechado[String(l.name)]; });
        }
        losers.forEach(function (l) { if (l.seed == null) l.seed = 9999; });
        // v1.3.167 (dono): empate total (saldo E pontos) desempata pela ORDEM DO JOGO na rodada —
        // o que a tela mostra ("Mari está no jogo 1, Luiza no jogo 2 ⇒ Mari na frente"). O seed
        // interno é invisível e no pareamento 1×N contradiz a leitura natural (o jogo 1 junta o
        // 1º sorteado com o ÚLTIMO). Critério auditável > critério interno. Seed fica de último
        // recurso teórico.
        // v1.5.36: CRITÉRIO DO ORGANIZADOR MANDA em toda vaga de repescagem (regra do dono:
        // "o ranking dos derrotados considerando os critérios de desempate"). O comparador
        // saldo→pontos→ordem vira fallback/desempate — mantém o comportamento onde os
        // critérios não distinguem e a ordem auditável dos jogos como último recurso.
        var _posCrit = null;
        if (typeof window._rankLosersByCriteria === 'function') {
          try {
            var _nomesOrd = losers.slice().sort(function (a, b) { return a.ord - b.ord; }).map(function (l) { return String(l.name); });
            var _rkd = window._rankLosersByCriteria(t, _nomesOrd);
            _posCrit = {}; _rkd.forEach(function (n, i) { _posCrit[String(n)] = i; });
          } catch (e) { _posCrit = null; }
        }
        losers.sort(function (a, b) {
          if (_posCrit) {
            var pa = (_posCrit[String(a.name)] != null) ? _posCrit[String(a.name)] : 9e9;
            var pb = (_posCrit[String(b.name)] != null) ? _posCrit[String(b.name)] : 9e9;
            if (pa !== pb) return pa - pb;
          }
          return (b.saldo - a.saldo) || (b.score - a.score) || (a.ord - b.ord) || (a.seed - b.seed);
        });
        var pick = losers[slot.rank];
        if (pick && pick.name) {
          m[slot.slot] = pick.name;
          if (pick.obj) { if (slot.slot === 'p1') m.team1Obj = pick.obj; else m.team2Obj = pick.obj; }
          // TAG REP só nas vagas que REPESCAM de verdade (derrotado promovido pra chave onde
          // não cairia normalmente: chave superior no dupla / chave única no single-elim).
          // Derrotado que cai na chave INFERIOR é fluxo normal da dupla eliminatória → SEM tag.
          // Regra do dono. slot.tagRep marca as vagas que sobem.
          if (slot.tagRep) { if (slot.slot === 'p1') m.p1FromRepechage = true; else m.p2FromRepechage = true; }
          // VACÂNCIA (repescagem da SUPERIOR): quando um perdedor da chave superior SOBE de volta
          // pra superior (rep no ímpar), ele NÃO cai na inferior. O drop já pôs o nome dele num slot
          // inferior — libera esse slot pra não ficar vivo nos dois lugares (double-book). O jogo
          // inferior resolve com o que sobrar (BYE). Guardado a srcBracket==='upper' → NÃO toca os
          // fluxos atuais (que só repescam da inferior). Regra do dono: "sobe e deixa o slot vazio".
          if (slot.tagRep && slot.srcBracket === 'upper') {
            // Acha o repescado ONDE ELE ESTIVER na inferior (não só no slot do drop original — ele
            // pode já ter avançado uma rodada antes da repescagem disparar) e libera essa vaga. O
            // jogo inferior resolve com quem sobrar (BYE). Sem isso = vivo nos dois = double-book.
            all.forEach(function (_lm) {
              if (!_lm || _lm.winner || _lm.bracket !== 'lower') return;
              if (_lm.p1 === pick.name && _lm.p2 !== pick.name) { _lm.p1 = 'BYE (Avança Direto)'; _lm.team1Obj = null; }
              else if (_lm.p2 === pick.name && _lm.p1 !== pick.name) { _lm.p2 = 'BYE (Avança Direto)'; _lm.team2Obj = null; }
            });
          }
          changed = true;
        } else if (m.awaitsLatePartner && !m.winner) {
          // v1.5.3: fontes TODAS decididas e nenhum derrotado elegível pra este rank (ex.: a rodada
          // só teve byes, ou os melhores derrotados já foram repescados por outras vagas). O jogo do
          // tardio NÃO pode ficar pendurado: cai no BYE (último recurso) e o laço final abaixo
          // avança o lado real. Descarta o descritor pra não reabrir a vaga em passadas futuras.
          var _slotVazio = (slot.slot === 'p1') ? m.p1 : m.p2;
          if (!_slotVazio || _slotVazio === 'TBD' || /a definir/i.test(String(_slotVazio))) {
            m[slot.slot] = 'BYE (Avança Direto)';
            if (slot.slot === 'p1') { m.team1Obj = null; m.team1Uids = []; m.p1Uid = null; }
            else { m.team2Obj = null; m.team2Uids = []; m.p2Uid = null; }
            delete m.awaitsLatePartner;   // libera o laço de BYE abaixo (ele pula awaitsLatePartner)
            changed = true;
          }
        } else keep.push(slot);
      });
      m.repFill = keep;
    });
    // BYE pendente resolvido no fim (ex.: vaga liberada pela vacância da repescagem-superior, onde
    // o repescado subiu e deixou o slot inferior vazio). Jogo com um lado real + outro BYE e sem
    // winner → avança o real e propaga pro nextMatchId. Loop até estabilizar (um bye pode preencher
    // o slot seguinte, que vira outro bye). Idempotente; não toca awaitsLatePartner (já resolvido acima).
    var _byeChg = true, _bg = 0;
    while (_byeChg && _bg++ < 100) {
      _byeChg = false;
      // v1.5.3: jogo que fechou de BYE NÃO TEM PERDEDOR — libera a vaga que ele prometeu na chave
      // inferior (loserMatchId/loserSlot), senão o jogo de pouso fica esperando um perdedor que
      // nunca vem e a chave inferior TRAVA (medido em tests/sync-lower-bracket e -pow2-grow: playout
      // sem campeão). O lado real do jogo de pouso avança pelo laço abaixo.
      all.forEach(function (m) {
        if (!m || !m.isBye || !m.winner || !m.loserMatchId || !m.loserSlot) return;
        var _lt = all.filter(function (x) { return x && x.id === m.loserMatchId; })[0];
        if (!_lt || _lt.winner) return;
        var _lv = _lt[m.loserSlot];
        if (_lv && _lv !== 'TBD' && !/a definir/i.test(String(_lv))) return;   // já preenchido
        _lt[m.loserSlot] = 'BYE (Avança Direto)';
        if (m.loserSlot === 'p1') { _lt.team1Obj = null; _lt.team1Uids = []; _lt.p1Uid = null; }
        else { _lt.team2Obj = null; _lt.team2Uids = []; _lt.p2Uid = null; }
        delete _lt.awaitsLatePartner;
        _byeChg = true; changed = true;
      });
      all.forEach(function (m) {
        if (!m || m.winner || m.awaitsLatePartner || m.sobraAguardaDecisao) return;
        var b1 = (m.p1 === 'BYE (Avança Direto)'), b2 = (m.p2 === 'BYE (Avança Direto)');
        if (b1 === b2) return;
        var rs = b1 ? 'p2' : 'p1', rv = m[rs];
        if (!rv || rv === 'TBD' || rv === 'BYE (Avança Direto)') return;
        m.winner = rv; m.isBye = true;
        if (m.nextMatchId) {
          var _nx3 = all.filter(function (x) { return x && x.id === m.nextMatchId; })[0];
          // v1.5.3: sem `nextSlot` explícito, usa a convenção do _advanceWinner — 1ª vaga TBD livre.
          // A chave INFERIOR do _buildDoubleElimBracket é fiada assim (nextSlot undefined); sem este
          // fallback o BYE da VACÂNCIA da repescagem definia vencedor e NÃO o propagava → slot morto.
          var _sl3 = m.nextSlot;
          if (_nx3 && !_sl3) {
            ['p1', 'p2'].forEach(function (s) {
              if (_sl3 || !(!_nx3[s] || _nx3[s] === 'TBD')) return;
              var _fed3 = all.some(function (x) { return x && x !== m && ((x.nextMatchId === _nx3.id && x.nextSlot === s) || (x.loserMatchId === _nx3.id && x.loserSlot === s)); });
              if (!_fed3) _sl3 = s;
            });
          }
          if (_nx3 && _sl3) {
            _nx3[_sl3] = rv;
            var _o3 = (rs === 'p1') ? m.team1Obj : m.team2Obj;
            var _u3 = ((rs === 'p1') ? m.team1Uids : m.team2Uids) || [];
            if (_sl3 === 'p1') { _nx3.team1Obj = _o3; _nx3.team1Uids = _u3.slice(); _nx3.p1Uid = (_u3.length === 1 ? _u3[0] : null); }
            else { _nx3.team2Obj = _o3; _nx3.team2Uids = _u3.slice(); _nx3.p2Uid = (_u3.length === 1 ? _u3[0] : null); }
          }
        }
        _byeChg = true; changed = true;
      });
    }
    return changed;
  }

  var api = {
    combinedPairMetrics: _metricasDaDupla,
    isMultiPhase: isMultiPhase,
    mkTeam: mkTeam,
    buildEntrantsByDest: buildEntrantsByDest,
    standingsDaFaseAnterior: standingsDaFaseAnterior,   // a porta REAL do avanço (o teste exercita ELA)
    genTierBracket: genTierBracket,
    roundRobinSchedule: roundRobinSchedule,
    buildPhaseBrackets: buildPhaseBrackets,
    prepareOfficialGroupBracket: prepareOfficialGroupBracket,
    officialBracketForCategory: officialBracketForCategory,
    resolveOfficialGroupSlot: resolveOfficialGroupSlot,
    categoryEndsInRanking: categoryEndsInRanking,
    promoteInterleavedElimination: promoteInterleavedElimination,
    rotationRankingPools: rotationRankingPools,
    buildCategorizedPhaseBrackets: buildCategorizedPhaseBrackets,
    buildPhaseGroupStage: buildPhaseGroupStage,
    buildPhaseLeagueStage: buildPhaseLeagueStage,
    generatePhase: generatePhase,
    storePhase: storePhase,
    genGroupsFromPool: genGroupsFromPool,
    genLeagueFromPool: genLeagueFromPool,
    poolFromPrev: _poolFromPrev,
    classifyPhaseFormat: classifyPhaseFormat,
    projectPhaseCfg: projectPhaseCfg,
    isMonarchDraw: isMonarchDraw,
    selectQualifiers: selectQualifiers,
    phaseIsGroups: _phaseIsGroups,
    phaseIsMonarch: _phaseIsMonarch,
    ehReiRainhaRodadaUnica: ehReiRainhaRodadaUnica,   // a condição do legado, lida da CONFIG
    usaRankingGeral: usaRankingGeral,   // "quem classifica": geral × por grupo — regra ÚNICA (a tela lê ESTA)
    optsDaTransicao: optsDaTransicao,   // os opts das DUAS portas da transição, num lugar só
    mappingDaTransicao: mappingDaTransicao,   // e o mapping delas (mesmo default nas duas)
    phaseIsLiga: _phaseIsLiga,
    linkTierToFinal: linkTierToFinal,
    prevPhaseGroups: prevPhaseGroups,
    capturePhaseGroupStandings: capturePhaseGroupStandings,
    bracketPhaseGroups: bracketPhaseGroups,
    phaseComplete: phaseComplete,
    pendingMatches: pendingMatches,
    pendingIrrelevantForAdvance: pendingIrrelevantForAdvance,
    pendingSeedOnlyForAdvance: pendingSeedOnlyForAdvance,
    phaseGames: phaseGames,        // leitor único de "onde estão os jogos desta fase"
    globalStandings: _globalStandings,   // ordem que decide quem sobe de fase
    materializeNextPhase: materializeNextPhase,
    groupTeamStandings: _groupTeamStandings,
    effectiveAdvancedScoring: effectiveAdvancedScoring,
    resolveRepFills: resolveRepFills
  };

  // Exposição: browser (window) + node (module.exports) para teste headless.
  if (typeof window !== 'undefined') {
    window._phasesEngine = api;
    window._isMultiPhase = isMultiPhase;
    window._phasesPhaseComplete = phaseComplete;
    window._advanceMultiPhase = advanceMultiPhase;
    window._resolveRepFills = resolveRepFills;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
