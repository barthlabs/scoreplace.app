// ─────────────────────────────────────────────────────────────────────────────
// format2.js — CONFIGURADOR ÚNICO de formato (reescrita v4.4.x)
//
// Substitui o "motor de empilhamento de N fases" por UM modelo configurável:
// round-robin com slider "nº de grupos" (1 = Pontos Corridos, classif. GERAL;
// N = Fase de Grupos, classif. POR GRUPO) + eliminatória opcional.
//
// DUAS camadas:
//  1) CONFIG (schema + gating)  — window.FORMAT2.normalize/defaultConfig/summary
//  2) COMPILADOR                — window.FORMAT2.compileToPhases(cfg) → {topLevel, phases}
//     Emite os MESMOS campos que o motor de sorteio atual já consome (top-level t.*
//     que dirigem o stage-0 via _buildPhase0Cfg + phases[] espelho/transição). NÃO
//     reimplementa sorteio: reusa buildPhaseGroupStage/buildPhaseLeagueStage/
//     genTierBracket/_computeStandings/sit-out/clusters/GSM/W.O. (tudo testado).
//
// CONTRATO-CHAVE (verificado no motor):
//  • Dupla FIXA  → Fase de Grupos (formatCode 'grupos_mata'), gruposCount=nº grupos
//    (inclusive 1). Liga PROÍBE duplas formadas.
//  • A Fase de Grupos continua sendo a classificatória das DUPLAS: todos se enfrentam
//    e as categorias só definem quais duplas se encontram. Um grupo configurável não
//    pode adulterar este motor tratando um time com várias duplas como se fosse uma dupla; a tabela
//    agregada dos times é uma camada acima dos jogos por categoria.
//  • Rei/Rainha  → Liga 'rei_rainha' (grupos de 4 rotativos, individual).
//  • Sorteio/rodada → Liga 'standard' clusterizado (parceiro+adversário/rodada, individual).
//  • Singles: 'todos' → Fase de Grupos; 'fixo N rodadas' → Liga standard.
//  • Elim: origem 'formar' (indivíduos → duplas: performance/equilíbrio/sorteio) via
//    fixedPairs:true+pairingStrategy; 'já formadas' → carrega (fixedPairs:false).
//
// Isolado — não fiado no fluxo ainda.
// ─────────────────────────────────────────────────────────────────────────────
(function () {
  'use strict';

  function allowsSingles(sport) {
    var R = window.SPORT_RULES || {};
    var r = R[sport];
    return sport === 'Beach Tennis' || !!(r && r.teamSize === 1);
  }
  function teamSizeFor(disputa) { return disputa === 'dupla' ? 2 : 1; }

  // Agenda de uma fase classificatória de grupos. A unidade aqui é sempre a que
  // entra em quadra (individual ou dupla), nunca o "time" de uma classificação
  // agregada. Isto separa duas decisões que o código antigo misturava: times
  // representados podem somar resultados, mas não são pré-requisito para um grupo
  // grande jogar uma quantidade menor de confrontos.
  //
  // Ausência = todos-contra-todos, que é o comportamento histórico. Só uma escolha
  // explícita grava `classificationSchedule`, portanto reler torneios existentes não
  // encurta a agenda por acidente.
  function normalizeClassificationSchedule(value) {
    if (!value || typeof value !== 'object') return null;
    var games = parseInt(value.gamesPerUnit, 10);
    if (!(games >= 1)) return null;
    var schedule = { gamesPerUnit: games, mode: value.mode === 'structured' ? 'structured' : 'free' };
    if (typeof value.allowRepeat === 'boolean') schedule.allowRepeat = value.allowRepeat;
    return schedule;
  }

  // Prévia da agenda técnica; não altera confrontos nem resultados. Espelha os
  // limites de grupos e a paridade usados por genGroupsFromPool.
  function assessGroupSchedule(units, requestedGroups, schedule, equalOnly, returnLeg) {
    units = Math.max(0, Math.floor(Number(units) || 0));
    var requested = Math.max(1, Math.floor(Number(requestedGroups) || 1));
    var groups = Math.min(requested, Math.max(1, Math.floor(units / 2)));
    var placed = equalOnly && units ? Math.floor(units / groups) * groups : units;
    var base = Math.floor(placed / groups), remainder = placed % groups;
    var wanted = schedule && Math.floor(Number(schedule.gamesPerUnit));
    var total = 0, min = Infinity, max = 0, unequal = 0, limited = 0;
    for (var i = 0; i < groups; i++) {
      var size = base + (i < remainder ? 1 : 0);
      var per = wanted >= 1 ? (schedule.allowRepeat === true && size > 1 ? wanted : Math.min(wanted, Math.max(0, size - 1))) : Math.max(0, size - 1);
      var matches = Math.floor(size * per / 2);
      // Um grupo ímpar com grau ímpar exige uma folga: um integrante joga menos.
      var lower = per - (size * per % 2);
      total += matches;
      if (size > 0) { min = Math.min(min, lower); max = Math.max(max, per); }
      if (size * per % 2) unequal++;
      if (wanted >= 1 && wanted > size - 1 && schedule.allowRepeat !== true) limited++;
    }
    var legs = returnLeg && requested === 1 ? 2 : 1;
    return { known: units > 0, units: units, placed: placed, waitlist: units - placed,
      groups: groups, base: base, remainder: remainder, matches: total * legs,
      minGames: min === Infinity ? 0 : min * legs, maxGames: max * legs,
      unequalGroups: unequal, limitedGroups: limited };
  }

  // Recebe somente a configuração já normalizada. A grade técnica de times
  // pode materializar mais grupos que o slider geral, mas nunca autoriza uma
  // volta que a própria classificatória não comporta.
  function resolveGroupFormation(formation, units, legacyGroups) {
    units = units == null || units === '' ? null : (Number.isFinite(Number(units)) ? Math.max(0, Math.floor(Number(units))) : null);
    if (!formation || (formation.mode !== 'count' && formation.mode !== 'size')) {
      return { declared: false, groups: Math.max(1, parseInt(legacyGroups, 10) || 1), sizes: null };
    }
    var value = Math.floor(Number(formation.value));
    if (!Number.isSafeInteger(value) || value < (formation.mode === 'count' ? 1 : 2) || value > 128) return { declared: true, groups: null, sizes: null, invalid: true };
    if (units == null) return { declared: true, mode: formation.mode, value: value,
      groups: formation.mode === 'count' ? value : null, sizes: null };
    if (units === 0) return { declared: true, mode: formation.mode, value: value,
      groups: formation.mode === 'count' ? value : null, sizes: null };
    if (units < 2) return { declared: true, mode: formation.mode, value: value, groups: 0, sizes: [], invalid: true };
    var count = formation.mode === 'count' ? value : Math.ceil(units / value);
    if (count > units || count < 1) return { declared: true, mode: formation.mode, value: value, groups: count, sizes: [], invalid: true };
    var base = Math.floor(units / count), remainder = units % count;
    var sizes = Array.from({ length: count }, function (_, index) { return base + (index < remainder ? 1 : 0); });
    if (sizes.some(function (size) { return size < 2; })) return { declared: true, mode: formation.mode, value: value, groups: count, sizes: sizes, invalid: true };
    return { declared: true, mode: formation.mode, value: value, groups: count, sizes: sizes };
  }

  function resolveTurnos(cfg, units) {
    var formation = resolveGroupFormation(cfg.groupFormation, units, cfg.grupos);
    var groups = formation.groups == null ? null : formation.groups;
    if (groups == null && !formation.declared) groups = Math.max(1, parseInt(cfg.grupos, 10) || 1);
    var tc = cfg.teamCompetition;
    var schedule = tc && tc.schedule;
    if (!cfg.groupFormation && !cfg.classificationSchedule && tc && tc.enabled && schedule && schedule.enabled && tc.teamCount >= 2) {
      var map = schedule.pairsPerTeamByCategory;
      var values = map && typeof map === 'object' ? Object.keys(map).map(function (key) {
        return Math.max(1, parseInt(map[key], 10) || 1);
      }) : [];
      var maxPairs = values.length ? Math.max.apply(Math, values) : 1;
      groups = Math.max(1, Math.ceil((tc.teamCount * maxPairs) / schedule.teamsPerGroup));
    }
    var turnos = groups === 1 && cfg.rodadas && cfg.rodadas.turnos === 'ida_volta' ? 'ida_volta' : 'ida';
    return { groups: groups, sizes: formation.sizes, declared: formation.declared, invalid: formation.invalid === true,
      mode: formation.mode, value: formation.value, turnos: turnos, ligaTurnos: turnos === 'ida_volta' ? 2 : 1 };
  }

  // Super 8 de duplas é a leitura de uma configuração completa, não um formato
  // oculto: oito duplas FIXAS por grupo, turno único e todos contra todos.
  // A checagem dos confrontos reais continua pertencendo ao gerador de grupos.
  function superEightVariant(cfg, units) {
    if (!cfg || cfg.classifAtiva === false || cfg.disputa !== 'dupla') return null;
    if (cfg.parceria === 'super_eight') return Number(units) === 8 ? 'individual' : null;
    var turns = resolveTurnos(cfg);
    if (cfg.parceria !== 'fixa' || !cfg.rodadas || cfg.rodadas.modo !== 'todos' ||
        turns.turnos !== 'ida' || cfg.classificationSchedule ||
        cfg.teamCompetition && cfg.teamCompetition.enabled) return null;
    return Number(units) === turns.groups * 8 ? 'pairs' : null;
  }

  // Política pública de uma chave eliminatória. `playin` foi um nome interno
  // usado pelo primeiro motor para a rodada preliminar; nunca foi um quarto
  // desenho disponível ao organizador. Ao reler um documento que o tenha
  // gravado por versões antigas, traduzimos para `repescagem` antes de o
  // documento passar por qualquer compilador ou projetor de fases.
  //
  // Retornar `null` (em vez de assumir repescagem) é proposital: ausência no
  // legado continua ausência no armazenamento. O normalizador do formulário
  // materializa o default apenas quando o organizador salva uma configuração.
  function canonicalEliminationPolicy(value) {
    if (value === 'playin') return 'repescagem';
    return ['repescagem', 'bye', 'sobra_unica'].indexOf(value) >= 0 ? value : null;
  }

  // ── PROJEÇÃO DE LEGADO ─────────────────────────────────────────────────────
  // Antes do configurador único, a fase era identificada por strings (`format`,
  // `formatCode`) espalhadas pelo documento. Elas continuam sendo uma fonte de
  // leitura para documentos históricos, mas não podem manter dois modelos de
  // domínio vivos. Esta função acrescenta o contrato atual sem recompilar a
  // competição: não cria jogos, não reordena rodadas, não toca grupos nem
  // placares e tampouco fabrica um `fmt2` que o organizador nunca configurou.
  //
  // É propositalmente idempotente para poder rodar em toda fronteira de escrita
  // segura. Um torneio antigo passa a carregar `kind` + o detalhe de domínio
  // como se tivesse nascido hoje, preservando todo o estado materializado.
  function legacyPhaseKind(phase, tournament) {
    var explicit = phase && phase.kind;
    if (explicit === 'classification' || explicit === 'elimination') return explicit;
    // A transição suíça antiga mantinha o rótulo original no topo e guardava
    // as rodadas classificatórias em `swissRoundsData`. Depois de materializar
    // a chave, `currentStage='elimination'` é o único fato que diz qual fase
    // está ativa. Sem esta precedência, a projeção relia a eliminatória como
    // outra classificatória apenas porque o texto ainda dizia "Suíço".
    if (tournament && tournament.currentStage === 'elimination' &&
        Array.isArray(tournament.swissRoundsData) && tournament.swissRoundsData.length) {
      return 'elimination';
    }
    // O suíço antigo usava `currentStage`/`classifyFormat` para dizer qual
    // trecho do torneio estava ativo, mesmo quando o `format` de topo ainda
    // dizia "Eliminatórias Simples". Durante a classificatória esse marcador
    // vence o rótulo histórico: a fase presente é classificatória, e a chave
    // posterior é projetada separadamente em `projectLegacyPhases`.
    var swissActive = tournament &&
      (tournament.classifyFormat === 'swiss' || tournament.currentStage === 'swiss');
    if (swissActive) return 'classification';
    var code = String((phase && phase.formatCode) || (tournament && tournament.formatCode) || '').toLowerCase();
    var label = String((phase && phase.format) || (tournament && tournament.format) || '').toLowerCase();
    var monarch = !!(phase && phase.reiRainha) ||
      String((phase && phase.drawMode) || '').toLowerCase() === 'rei_rainha' ||
      /rei\s*\/?\s*rainha|monarch/.test(label);
    if (code === 'elim_simples' || code === 'elim_dupla') return 'elimination';
    if (monarch) return 'classification';
    if (code === 'grupos_mata' || code === 'classification_groups' || /grupo/.test(label)) return 'classification';
    if (code === 'liga' || code === 'classification_rounds' || /\bliga\b|pontos corridos|ranking|su[ií]ç?o|swiss/.test(label)) return 'classification';
    return 'elimination';
  }

  function legacyClassificationStructure(phase, tournament) {
    var current = phase && phase.classification && phase.classification.structure;
    if (current === 'groups' || current === 'round_robin') return current;
    var code = String((phase && phase.formatCode) || (tournament && tournament.formatCode) || '').toLowerCase();
    var label = String((phase && phase.format) || (tournament && tournament.format) || '').toLowerCase();
    return (code === 'grupos_mata' || code === 'classification_groups' || /grupo/.test(label)) ? 'groups' : 'round_robin';
  }

  // `formatCode` existia antes de `kind` e ainda é lido pelo adaptador de execução
  // do torneio. Dentro de `phases[]`, porém, ele não pode reintroduzir uma terceira
  // espécie de fase chamada "Liga". Toda classificatória nova (e toda projeção de
  // legado) recebe um identificador descritivo da estrutura; a política de pares
  // continua em `classification.pairing`.
  function canonicalPhaseFormatCode(kind, phase) {
    if (kind === 'classification') {
      return phase && phase.classification && phase.classification.structure === 'groups'
        ? 'classification_groups'
        : 'classification_rounds';
    }
    return phase && phase.elimination && phase.elimination.bracketType === 'double'
      ? 'elim_dupla'
      : 'elim_simples';
  }

  function legacyClassificationPairing(phase, tournament) {
    var current = phase && phase.classification && phase.classification.pairing;
    // Alguns documentos da transição já têm `pairing`, mas ainda no dialeto
    // antigo (`'swiss'`) ou com só metade do contrato. Não podemos deixá-los
    // depender para sempre de quem ainda sabe ler "swiss": a projeção precisa
    // materializar a mesma política que um torneio novo grava. A referência é
    // preservada quando já está completa para a projeção permanecer idempotente.
    var canonicalizeRoundPairing = function (value) {
      var isLegacySwiss = value === 'swiss';
      var isRanking = value && typeof value === 'object' && value.strategy === 'ranking_clusters';
      var isFixedFreeDraw = value && typeof value === 'object' &&
        value.strategy === 'free_draw' && value.entryMode === 'fixed';
      if (!isLegacySwiss && !isRanking && !isFixedFreeDraw) return null;

      var normalized = Object.assign({}, (value && typeof value === 'object') ? value : {});
      normalized.strategy = isFixedFreeDraw ? 'free_draw' : 'ranking_clusters';
      // Uma política já canônica conserva se a inscrição era de duplas fixas
      // ou individual com parceiros rotativos. Forçar `fixed` aqui fazia uma
      // Liga histórica mudar de `rotate` na segunda leitura do projetor: além
      // de quebrar idempotência, a alteração mudava o sorteio seguinte sem
      // qualquer ação da organização. Só o dialeto incompleto e o antigo
      // `free_draw` fixo recebem a escolha segura de entradas fixas.
      normalized.entryMode = isFixedFreeDraw ? 'fixed' :
        (isRanking && (value.entryMode === 'fixed' || value.entryMode === 'rotate') ? value.entryMode : 'fixed');
      if (normalized.rematchPolicy !== 'exhaust_cluster_before_repeat') {
        normalized.rematchPolicy = 'exhaust_cluster_before_repeat';
      }
      var same = value && typeof value === 'object' &&
        value.strategy === normalized.strategy &&
        value.entryMode === normalized.entryMode &&
        value.rematchPolicy === normalized.rematchPolicy;
      return same ? value : normalized;
    };
    var normalizedCurrent = canonicalizeRoundPairing(current);
    if (normalizedCurrent) return normalizedCurrent;
    var code = String((phase && phase.formatCode) || (tournament && tournament.formatCode) || '').toLowerCase();
    var label = String((phase && phase.format) || (tournament && tournament.format) || '').toLowerCase();
    var isMonarch = !!(phase && phase.reiRainha) ||
      String((phase && phase.drawMode) || '').toLowerCase() === 'rei_rainha' ||
      /rei\s*\/?\s*rainha|monarch/.test(label);
    if (isMonarch) return { strategy: 'monarch_groups', entryMode: 'rotate' };
    // `classifyFormat` e `currentStage` foram marcadores transitórios do
    // construtor suíço. A projeção os absorve no único lugar de domínio que
    // importa: a própria fase classificatória.
    var isSwiss = /su[ií]ç?o|swiss/.test(label) ||
      (code === 'liga' && tournament && (tournament.classifyFormat === 'swiss' || tournament.currentStage === 'swiss'));
    if (isSwiss) return {
      strategy: 'ranking_clusters',
      entryMode: 'fixed',
      rematchPolicy: 'exhaust_cluster_before_repeat'
    };
    /* Uma classificatória antiga por rodadas podia trazer apenas `format:'Liga'`.
     * Deixá-la sem pairing faz cada motor inventar um comportamento: alguns a
     * tratam como liga rotativa, outros nem reconhecem a rodada classificatória.
     * O modelo atual não tem um "modo suíço" separado: a tradução equivalente é
     * a política normal de clusters dinâmicos, com repetição progressivamente
     * evitada. Times já inscritos como dupla continuam fixos; inscrições
     * individuais preservam a rotação de parceiros da Liga histórica. */
    var isRoundClassification = phase && phase.classification &&
      phase.classification.structure === 'round_robin';
    if (isRoundClassification || code === 'liga' || /\bliga\b|pontos corridos|ranking/.test(label)) {
      var fixedEntries = !!((phase && phase.fixedPairs) ||
        (tournament && (tournament.enrollmentMode === 'teams' || tournament.enrollment === 'teams')));
      return {
        strategy: 'ranking_clusters',
        entryMode: fixedEntries ? 'fixed' : 'rotate',
        rematchPolicy: 'exhaust_cluster_before_repeat'
      };
    }
    return null;
  }

  // `legacyClassificationPairing` projeta um objeto novo a cada leitura. A
  // comparação precisa ser semântica: comparar referências faria uma fase já
  // canônica parecer pendente para sempre, disparando regravações inúteis.
  function samePairing(left, right) {
    if (!left || !right) return left === right;
    return left.strategy === right.strategy &&
      left.entryMode === right.entryMode &&
      left.rematchPolicy === right.rematchPolicy;
  }

  function legacyBracketType(phase, tournament) {
    var current = phase && phase.elimination && phase.elimination.bracketType;
    if (current === 'single' || current === 'double') return current;
    var code = String((phase && phase.formatCode) || (tournament && tournament.formatCode) || '').toLowerCase();
    var label = String((phase && phase.format) || (tournament && tournament.format) || '').toLowerCase();
    return (code === 'elim_dupla' || /dupla eliminat/.test(label)) ? 'double' : 'single';
  }

  // Estado terminal medido em produção: a eliminatória estava prevista no
  // rótulo, mas nunca foi materializada. A configuração canônica mantém a
  // única fase de grupos sem inventar uma segunda fase ou perder os 4 cortes.
  function completedMixedGroupOnly(t) {
    var p = t && Array.isArray(t.phases) && t.phases.length === 1 ? t.phases[0] : null;
    return !!(t && t.status === 'finished' && t.sport === 'Futevôlei' &&
      t.teamSize === 2 && t.enrollmentMode === 'misto' &&
      t.format === 'Fase de Grupos + Eliminatórias' &&
      t.gruposCount === 2 && t.gruposClassified === 4 &&
      t.drawMode === 'sorteio' && t.manualPairing === 'open' &&
      t.politicaDaChave == null &&
      t.mixedPairingSeparated === false &&
      Array.isArray(t.matches) && t.matches.length === 0 &&
      p && p.kind === 'classification' && p.formatCode === 'classification_groups' &&
      p.format === 'Fase de Grupos + Eliminatórias' && p.fixedPairs === true &&
      p.gruposCount === 2 && p.gruposClassified === 4 && p.drawMode === 'sorteio' &&
      p.classification && p.classification.structure === 'groups');
  }

  function projectLegacyPhases(tournament) {
    tournament = tournament || {};
    var stored = Array.isArray(tournament.phases) ? tournament.phases : [];
    // Alguns documentos antigos eram uma única fase somente nos campos do torneio.
    // Projetamos uma fase mínima, usando unicamente fatos já gravados no documento.
    var source = stored.length ? stored : [{
      name: tournament.phaseName || tournament.format || 'Eliminatória',
      format: tournament.format,
      formatCode: tournament.formatCode,
      drawMode: tournament.drawMode,
      reiRainha: tournament.reiRainha,
      // `swissRounds` era o único lugar onde alguns documentos antigos
      // guardavam o número de rodadas. Projetá-lo para a fase não altera a
      // competição materializada; apenas impede que a edição canônica abra
      // como se a classificatória tivesse uma rodada arbitrária.
      rounds: tournament.swissRounds,
      gruposCount: tournament.gruposCount,
      gruposClassified: tournament.gruposClassified
    }];
    var changed = !stored.length;
    // O construtor anterior apagava `rounds` ao abrir a chave e preservava a
    // classificatória em `swissRoundsData`. Esse é um torneio de duas fases já
    // em andamento, não uma eliminatória isolada com um rótulo antigo.
    var swissHistoricalElimination = tournament.currentStage === 'elimination' &&
      Array.isArray(tournament.swissRoundsData) && tournament.swissRoundsData.length > 0;
    var phases = source.map(function (raw) {
      var phase = Object.assign({}, raw || {});
      var kind = legacyPhaseKind(phase, tournament);
      if (phase.kind !== kind) { phase.kind = kind; changed = true; }
      if (kind === 'classification') {
        var structure = legacyClassificationStructure(phase, tournament);
        if (!phase.classification || phase.classification.structure !== structure) {
          phase.classification = Object.assign({}, phase.classification || {}, { structure: structure });
          changed = true;
        }
        var pairing = legacyClassificationPairing(phase, tournament);
        if (pairing && !samePairing(phase.classification.pairing, pairing)) {
          phase.classification = Object.assign({}, phase.classification, { pairing: pairing });
          changed = true;
        }
      } else {
        var bracketType = legacyBracketType(phase, tournament);
        if (!phase.elimination || phase.elimination.bracketType !== bracketType) {
          phase.elimination = Object.assign({}, phase.elimination || {}, { bracketType: bracketType });
          changed = true;
        }
        // `playin` era o dialeto técnico de uma repescagem. Só o traduzimos
        // quando aparece explicitamente na fase ou no topo legado; campo
        // ausente não ganha um default silencioso durante uma migração.
        var rawPolicy = phase.politicaDaChave;
        if (rawPolicy == null && tournament.politicaDaChave === 'playin') rawPolicy = 'playin';
        var policy = canonicalEliminationPolicy(rawPolicy);
        if (policy && phase.politicaDaChave !== policy) {
          phase.politicaDaChave = policy;
          changed = true;
        }
      }
      // Uma vez conhecido o domínio, a fase não volta a carregar `liga` ou
      // `grupos_mata` como se fossem tipos concorrentes. Os adaptadores legados
      // são aplicados somente ao executar a fase, nunca persistidos como modelo.
      var canonicalCode = canonicalPhaseFormatCode(kind, phase);
      if (phase.formatCode !== canonicalCode) {
        phase.formatCode = canonicalCode;
        changed = true;
      }
      return phase;
    });
    // O construtor suíço antigo registrava o corte em campos transitórios do
    // torneio (`p2Resolution` + `p2TargetCount`) e só criava a chave depois da
    // última rodada. No contrato atual, isso já são DUAS fases desde a leitura:
    // classificatória seguida de eliminatória. Projetar a segunda fase não
    // materializa jogo, não altera a rodada corrente e não muda placar; apenas
    // impede que um leitor canônico encerre o torneio na classificatória.
    var swissTarget = parseInt(tournament.p2TargetCount, 10);
    var swissIsActive = tournament.classifyFormat === 'swiss' || tournament.currentStage === 'swiss';
    var hasElimination = phases.some(function (phase) { return phase && phase.kind === 'elimination'; });
    if (swissHistoricalElimination && !phases.some(function (phase) { return phase && phase.kind === 'classification'; })) {
      phases.unshift({
        name: 'Classificatória', kind: 'classification', format: 'Classificatória por rodadas', formatCode: 'classification_rounds',
        rounds: parseInt(tournament.swissRounds, 10) || tournament.swissRoundsData.length,
        classification: {
          structure: 'round_robin',
          pairing: { strategy: 'ranking_clusters', entryMode: 'fixed', rematchPolicy: 'exhaust_cluster_before_repeat' }
        },
        fixedPairs: Number(tournament.teamSize) > 1
      });
      changed = true;
    }
    if (swissIsActive && tournament.p2Resolution === 'swiss' && swissTarget >= 2 && !hasElimination) {
      var legacyPolicy = canonicalEliminationPolicy(tournament.politicaDaChave) || 'repescagem';
      phases.push({
        name: 'Eliminatória', kind: 'elimination', format: 'Eliminatórias Simples', formatCode: 'elim_simples',
        elimination: { bracketType: 'single' },
        source: {
          type: 'previous_phase', fromPhaseOffset: 1, scope: 'overall',
          rankingBasis: Number(tournament.teamSize) > 1 ? 'team' : 'individual',
          mapping: [{ dest: 'main', rankFrom: 1, rankTo: swissTarget, label: '' }]
        },
        fixedPairs: Number(tournament.teamSize) > 1,
        pairingStrategy: 'seed', bracketSeeding: 'seed', politicaDaChave: legacyPolicy,
        grandFinal: true, thirdPlace: true, lateEnrollment: 'closed', drawManual: false
      });
      changed = true;
    }
    // A projeção só altera a posição atual quando o documento antigo declara
    // inequivocamente que a classificatória acabou e a chave já foi aberta.
    // `currentPhaseIndex` é estado derivado do contrato de fases, não jogo,
    // rodada, agenda, placar ou inscrição.
    var currentPhaseIndex;
    if (swissHistoricalElimination) {
      currentPhaseIndex = phases.findIndex(function (phase) { return phase && phase.kind === 'elimination'; });
      if (currentPhaseIndex < 0) currentPhaseIndex = 0;
      if (Number(tournament.currentPhaseIndex) !== currentPhaseIndex) changed = true;
    }
    return { phases: phases, changed: changed, created: !stored.length, currentPhaseIndex: currentPhaseIndex };
  }

  function defaultConfig(sport) {
    var rules = (window.SPORT_RULES || {})[sport];
    var dispDefault = rules && rules.teamSize === 1 ? 'individual' : 'dupla';
    return normalize({
      disputa: dispDefault,
      grupos: 1,
      parceria: 'sorteio_rodada', // Sorteio + "por rodada" ON por padrão (dono)
      formacaoDupla: 'sorteio',
      manualPairingOpen: false,   // duplas "já formadas": os PARTICIPANTES podem formar duplas?
                                  // false (padrão) = só o organizador forma. → t.manualPairing.
      manualPairingPolicy: 'organizer_only',
      rodadas: { modo: 'fixo', turnos: 'ida', n: 5, drawFirstDate: '', drawFirstTime: '19:00', drawIntervalDays: 7, drawManual: false, allowSelfDeactivation: true, _intervalAuto: true },
      // Pareamento de classificatórias por rodadas. O tamanho é só a faixa de
      // ranking; seus integrantes são recalculados após cada rodada pelos pontos.
      classificationPairing: { strategy: 'ranking_clusters', clusterSize: 8, rematchPolicy: 'exhaust_cluster_before_repeat' },
      rankingRemainderPolicy: 'lottery_average', // Rei/Rainha: ativos sem quarteto folgam por sorteio
      rankingSitOutScoring: { mode: 'average' }, // escolha do organizador; média dinâmica sugerida
      classifAtiva: true,        // false = SEM classificatória → eliminação direta do enrollment
      classificados: 2,          // X que classificam (por grupo OU total, conforme classifScope)
      classifScope: 'per_group', // 'per_group' (melhores de cada grupo) | 'overall' (tabela geral)
      tieResolution: 'draw_order', // após critérios: ordem do sorteio original; ou simples/triangular prevista na regra
      tieSinglesPoints: 5,
      tieSinglesMargin: 1,
      eliminatoria: {
        ativa: true,          // ativo por padrão (dono)
        nome: '',             // nome livre da fase; vazio mantém "Eliminatória"
        dupla: false,         // v4.4.58: false = eliminatória simples; true = Dupla Eliminatória (repescagem)
        linhas: 1,
        nomes: [''],
        lineAssignment: 'strategy', // alternativa: faixas explícitas de classificação
        lineRankRanges: [],
        bestNextByGroup: { count: 0, metric: 'points_per_game', destIndex: 0 },
        origem: 'ja_formadas',
        formacao: 'performance', // Como parear classificados ou formar as novas duplas.
        semeadura: 'performance', // Como distribuir confrontos na chave simples, independentemente da formação.
        qualifyAll: false,       // false = os X melhores (slider); true = TODOS avançam
        terceiro: true,
        grandFinal: true,        // v4.4.73: grande final unindo as linhas. Só editável na SIMPLES
        finalSeriesBestOf: 1,   // número de partidas na final; sets seguem em scoring
                                 // com 2/4 linhas (desativar = linhas independentes). Dupla = sempre.
        lateEnrollment: 'inherit', // inscrições durante a ELIMINATÓRIA: inherit (segue a fase inicial) | closed | standby | expand
        // Novos confrontos só existem com inscrições abertas; 'inherit' segue a fase inicial.
        newMatchups: 'inherit',
        // FORMATO DA PARTIDA (GSM) PRÓPRIO da eliminatória — v1.9.111. null = joga com o MESMO
        // formato da classificatória (t.scoring, o bloco "🎾 Formato da Partida" do form, que
        // pertence à fase INICIAL). Objeto = a eliminatória tem o SEU formato e é ele que vale
        // nos jogos dela (compila pra phases[elim].scoring, lido por window._effectiveScoring).
        // Caso do dono: Rei/Rainha 1 set na classificatória, duplas fixas melhor-de-3 na elim.
        scoring: null,
        // TÉRMINO da fase eliminatória (v1.6.80). O box "📅 Datas da fase" do form é da fase
        // INICIAL (grava t.startDate/t.endDate) — quando há classificatória, a eliminatória é
        // 2ª fase e NÃO tinha janela nenhuma, então o fim do TORNEIO era o fim da classificatória.
        // Compila pra phases[última].endDate/endTime, o schema que _tournamentDateRange e
        // _tournamentScheduledWindow já leem. Vazio = sem término próprio (herda o do torneio).
        endDate: '', endTime: '',
        // Ajuste fino das divisões da eliminatória. Vazio = dias iguais.
        roundBounds: [],
        // Prazos por rodada só aparecem por decisão do organizador. Eventos concentrados
        // não devem ganhar uma régua de prazos intermediários por padrão.
        roundBoundsEditorEnabled: false
      }
    }, sport);
  }

  // Reconstrói a configuração editável a partir do contrato de fases. É uma
  // ponte de ENTRADA: documentos sem `fmt2` não voltam ao formulário com o
  // default do aplicativo, nem ressuscitam o antigo "modo suíço". A saída do
  // próximo salvar continua sendo `fmt2` + `phases` canônicos.
  function configFromTournament(tournament, sport, options) {
    tournament = tournament || {};
    var projected = projectLegacyPhases(tournament).phases || [];
    var first = projected[0] || {};
    var elimination = projected.filter(function (phase) { return phase && phase.kind === 'elimination'; })[0] || null;
    var cfg = defaultConfig(sport || tournament.sport);
    if (first.classification && first.classification.groupCategoryRules) cfg.groupCategoryRules = first.classification.groupCategoryRules;
    if (tournament.fmt2 && tournament.fmt2.groupFormation && typeof tournament.fmt2.groupFormation === 'object') {
      cfg.groupFormation = JSON.parse(JSON.stringify(tournament.fmt2.groupFormation));
    }
    if (tournament.fmt2 && Array.isArray(tournament.fmt2.titleRankingAwards)) {
      cfg.titleRankingAwards = JSON.parse(JSON.stringify(tournament.fmt2.titleRankingAwards));
    }
    if (tournament.fmt2 && Array.isArray(tournament.fmt2.finalPairIndividualAwards)) {
      cfg.finalPairIndividualAwards = JSON.parse(JSON.stringify(tournament.fmt2.finalPairIndividualAwards));
    }
    if (tournament.fmt2 && tournament.fmt2.eliminatoria &&
        typeof tournament.fmt2.eliminatoria.nome === 'string') {
      cfg.eliminatoria.nome = tournament.fmt2.eliminatoria.nome.trim().slice(0, 40);
    }
    // Um torneio anterior a esta regra conserva a lista de espera original.
    // Só um torneio criado com a política explícita usa folga sorteada.
    cfg.rankingRemainderPolicy = tournament.rankingRemainderPolicy === 'lottery_average' ||
      (tournament.fmt2 && tournament.fmt2.rankingRemainderPolicy === 'lottery_average')
      ? 'lottery_average' : 'waitlist_legacy';
    var markedTeamIntent = tournament.fmt2 && tournament.fmt2.teamCompetition &&
      tournament.fmt2.teamCompetition.enabled === true &&
      tournament.fmt2.teamCompetition.rankingDecisionVersion === 1
      ? tournament.fmt2.teamCompetition : null;
    var savedTeamCompetition = markedTeamIntent || (window.ScoreplaceTeamCompetition && window.ScoreplaceTeamCompetition.configurationForTournament
      ? window.ScoreplaceTeamCompetition.configurationForTournament(tournament)
      : (tournament.teamCompetition || (first && first.teamCompetition) ||
        (tournament.fmt2 && tournament.fmt2.teamCompetition)));
    if (!savedTeamCompetition || savedTeamCompetition.enabled !== true) savedTeamCompetition = tournament.teamCompetition || (first && first.teamCompetition) || (tournament.fmt2 && tournament.fmt2.teamCompetition);
    if (savedTeamCompetition && typeof savedTeamCompetition === 'object') {
      cfg.teamCompetition = JSON.parse(JSON.stringify(savedTeamCompetition));
    }

    var historicalSingles = (tournament.teamSize === 1 || tournament.teamSize === '1') &&
      ((options && options.historicalSinglesOverride === true) ||
        (tournament.fmt2 && tournament.fmt2.historicalSinglesOverride === true));
    cfg.disputa = (tournament.teamSize === 1 || tournament.teamSize === '1') ? 'individual' : 'dupla';
    cfg.manualPairingPolicy = ['organizer_only', 'athletes_only', 'open'].indexOf(tournament.manualPairing) >= 0
      ? tournament.manualPairing : 'organizer_only';
    cfg.formacaoDupla = tournament.enrollmentMode === 'teams' || tournament.enrollmentMode === 'time' ? 'manual' : 'sorteio';
    if (historicalSingles) cfg.historicalSinglesOverride = true;
    var historicalMixed = completedMixedGroupOnly(tournament) &&
      ((options && options.completedMixedGroupOnly === true) ||
        (tournament.fmt2 && tournament.fmt2.completedMixedGroupOnly === true));
    if (historicalMixed) cfg.completedMixedGroupOnly = true;
    if (first.kind === 'elimination') {
      cfg.classifAtiva = false;
      cfg.eliminatoria.ativa = true;
      cfg.eliminatoria.dupla = !!(first.elimination && first.elimination.bracketType === 'double');
      cfg.eliminatoria.politicaDaChave = first.politicaDaChave || cfg.eliminatoria.politicaDaChave;
      return normalize(cfg, sport || tournament.sport,category=>window.ScoreplaceGroupAlternation?.population(tournament,category));
    }

    cfg.classifAtiva = true;
    var classif = first.classification || {};
    cfg.grupos = classif.structure === 'groups'
      ? Math.max(2, parseInt(first.gruposCount || tournament.gruposCount, 10) || 2)
      : 1;
    var pairing = classif.pairing || {};
    if (first.superEight === true || tournament.superEight === true) cfg.parceria = 'super_eight';
    if (first.partnerRotation === 'unique_8' || tournament.partnerRotation === 'unique_8') {
      cfg.parceria = 'rotation_groups_8';
      if (typeof first.classification?.rotationAllowRepeatPartners === 'boolean') cfg.rotationAllowRepeatPartners = first.classification.rotationAllowRepeatPartners;
      cfg.rodadas.n = parseInt(first.rotationRounds || tournament.rotationRounds || 5, 10) || 5;
    }
    if (classif.partnerRotation === 'groups') {
      cfg.parceria = 'rotation_groups';
      cfg.rotationCategoryRules = classif.rotationCategoryRules;
    } else if (cfg.parceria === 'super_eight') cfg.superEightDrawMode = first.superEightDrawMode || tournament.superEightDrawMode || 'rounds';
    else if (pairing.strategy === 'monarch_groups') cfg.parceria = 'rei_rainha';
    else if (cfg.disputa === 'dupla') cfg.parceria = pairing.entryMode === 'fixed' ? 'fixa' : 'sorteio_rodada';
    if (isGroupRotation(cfg.parceria) && classif.rotationTable != null) cfg.rotationTable = classif.rotationTable;
    if (cfg.grupos === 1 && classif.structure !== 'groups') {
      var rounds = parseInt(first.rounds || tournament.swissRounds, 10);
      if (rounds > 0) { cfg.rodadas.modo = 'fixo'; cfg.rodadas.n = rounds; }
    }
    if (pairing.clusterSize) cfg.classificationPairing.clusterSize = pairing.clusterSize;
    if (pairing.strategy === 'free_draw') cfg.classificationPairing.strategy = 'free_draw';

    // A antiga transição suíça carregava o corte no topo; ela representa uma
    // eliminatória posterior e deve sobreviver à primeira edição canônica.
    var inferredTarget = parseInt(tournament.p2TargetCount, 10);
    var hasInferredElimination = tournament.p2Resolution === 'swiss' && inferredTarget > 1;
    cfg.eliminatoria.ativa = !!elimination || hasInferredElimination;
    if (elimination) {
      cfg.eliminatoria.dupla = !!(elimination.elimination && elimination.elimination.bracketType === 'double');
      cfg.eliminatoria.politicaDaChave = elimination.politicaDaChave || cfg.eliminatoria.politicaDaChave;
      var mapping = elimination.source && elimination.source.mapping;
      if (Array.isArray(mapping) && mapping[0] && parseInt(mapping[0].rankTo, 10) > 0) inferredTarget = parseInt(mapping[0].rankTo, 10);
    }
    if (inferredTarget > 0) cfg.classificados = inferredTarget;
    if (historicalMixed) cfg.classificados = 4;
    // A fase can carry the effective team controls even when the historical
    // fmt2 snapshot is absent or stale. The editor must show the saved motor
    // configuration, never the default for a new tournament.
    return normalize(cfg, sport || tournament.sport,category=>window.ScoreplaceGroupAlternation?.population(tournament,category));
  }

  // ── FORMATO DA PARTIDA (GSM) DE UMA FASE ─────────────────────────────────────
  // null = a fase HERDA o formato do torneio (t.scoring). Objeto = formato PRÓPRIO.
  // ⚠️ `type` é obrigatório e não-vazio: é ele que window._effectiveScoring usa pra decidir
  // que a fase tem formato próprio (`if (ph.scoring && ph.scoring.type)`). Um objeto sem
  // type seria silenciosamente ignorado — por isso normalizamos pra 'sets' e nunca deixamos
  // passar meio-objeto vindo de config antiga/template.
  function normScoring(s) {
    if (!s || typeof s !== 'object') return null;
    var type = String(s.type || 'sets');
    if (type === 'simple') return { type: 'simple' };
    if (type !== 'sets' && type !== 'gsm') type = 'sets';
    var g = parseInt(s.gamesPerSet, 10); if (!(g >= 1)) g = 6;
    var sw = parseInt(s.setsToWin, 10); if (!(sw >= 1 && sw <= 3)) sw = 1;
    var tbP = parseInt(s.tiebreakPoints, 10); if (!(tbP >= 1)) tbP = 7;
    var tbM = parseInt(s.tiebreakMargin, 10); if (!(tbM >= 1)) tbM = 2;
    var stbP = parseInt(s.superTiebreakPoints, 10); if (!(stbP >= 1)) stbP = 10;
    var fsg = parseInt(s.fixedSetGames, 10); if (!(fsg >= 1)) fsg = g;
    var out = {
      type: type, setsToWin: sw, gamesPerSet: g,
      tiebreakEnabled: s.tiebreakEnabled !== false,
      tiebreakPoints: tbP, tiebreakMargin: tbM,
      twoPointAdvantage: s.setTwoPointAdvantage != null ? s.setTwoPointAdvantage === true : (s.twoPointAdvantage != null ? s.twoPointAdvantage === true : tbM >= 2),
      setTwoPointAdvantage: s.setTwoPointAdvantage != null ? s.setTwoPointAdvantage === true : (s.twoPointAdvantage != null ? s.twoPointAdvantage === true : tbM >= 2),
      tiebreakTwoPointAdvantage: s.tiebreakTwoPointAdvantage != null ? s.tiebreakTwoPointAdvantage === true : (s.twoPointAdvantage != null ? s.twoPointAdvantage === true : tbM >= 2),
      superTiebreak: s.superTiebreak === true, superTiebreakPoints: stbP,
      countingType: (s.countingType === 'numeric') ? 'numeric' : 'tennis',
      advantageRule: s.advantageRule === true,
      fixedSet: s.fixedSet === true, fixedSetGames: fsg,
      ...(s.customRulesVersion === 1 ? { customRulesVersion: 1 } : {})
    };
    if (s.tiebreakAt) out.tiebreakAt = String(s.tiebreakAt);
    // ⭐ 2.0.2: `tieRule` ('extend' = prorrogar · 'tiebreak') TEM que atravessar a normalização.
    // O `out` é uma lista FECHADA de campos — campo novo que não entre aqui é SILENCIOSAMENTE
    // DESCARTADO na compilação das fases, e a fase acabaria jogando com a regra do torneio em
    // vez da sua. Mesmo motivo pelo qual `tiebreakAt` já estava na linha de cima.
    if (s.tieRule === 'extend' || s.tieRule === 'tiebreak' || s.tieRule === 'decider') out.tieRule = s.tieRule;
    return out;
  }

  function normalize(cfg, sport, populationFor) {
    cfg = cfg || {};
    var out = JSON.parse(JSON.stringify(cfg));
    if (Array.isArray(out.titleRankingAwards)) {
      out.titleRankingAwards = out.titleRankingAwards.slice(0, 2).map(function (award, index) {
        return { rank: index + 1, titleName: String(award && award.titleName || '').trim().slice(0, 60) };
      });
      if (!out.titleRankingAwards.length) delete out.titleRankingAwards;
    }
    if (Array.isArray(out.finalPairIndividualAwards)) {
      out.finalPairIndividualAwards = out.finalPairIndividualAwards.slice(0, 32).map(function (rule) {
        return { category: String(rule && rule.category || '').trim(),
          source: 'previous_classification',
          firstTitle: String(rule && rule.firstTitle || '').trim().slice(0, 60),
          secondTitle: String(rule && rule.secondTitle || '').trim().slice(0, 60) };
      });
    }

    if (out.disputa !== 'individual' && out.disputa !== 'dupla') out.disputa = 'dupla';
    if (out.disputa === 'individual' && sport && !allowsSingles(sport) &&
        out.historicalSinglesOverride !== true) out.disputa = 'dupla';
    var isDupla = out.disputa === 'dupla';

    out.grupos = Math.max(1, parseInt(out.grupos, 10) || 1);
    if (out.groupFormation != null) {
      var gf = out.groupFormation;
      if (!gf || typeof gf !== 'object' || Array.isArray(gf) ||
          (gf.mode !== 'count' && gf.mode !== 'size') || !Number.isSafeInteger(Number(gf.value)) || Number(gf.value) < (gf.mode === 'count' ? 1 : 2) || Number(gf.value) > 128) {
        delete out.groupFormation;
      } else {
        out.groupFormation = { mode: gf.mode, value: Number(gf.value) };
        var gfResolved = resolveGroupFormation(out.groupFormation, null, out.grupos);
        if (gfResolved.groups != null) out.grupos = gfResolved.groups;
      }
    }
    var umGrupo = out.grupos === 1;
    // Times representados: a dupla continua na categoria e o time soma
    // seus resultados. Normalizar aqui garante que web e CF leiam o MESMO toggle de
    // confronto interno e a mesma escala, sem ativar nada em torneios existentes.
    var _tcCore = (typeof window !== 'undefined') && window.ScoreplaceTeamCompetition;
    out.teamCompetition = (_tcCore && typeof _tcCore.normalize === 'function')
      ? _tcCore.normalize(out.teamCompetition) : null;
    // O carregamento normal traz o domínio antes deste arquivo. Ainda assim, o
    // normalizador é usado por harnesses e ferramentas isoladas: sem o domínio, a
    // opção fica explicitamente desligada em vez de acessar uma configuração nula.
    if (!out.teamCompetition) out.teamCompetition = { enabled: false, teamCount: 0, teamNames: [], formation: 'draw', internalMatches: 'avoid', ranking: 'points', aggregation: 'overall', schedule: { enabled: false, teamsPerGroup: 2, gamesPerPair: 1, gamesPerTeam: 1, pairsPerTeamByCategory: {}, gamesPerPairByCategory: {}, mode: 'structured' }, scoring: { win: 3, draw: 1, loss: 0 } };

    // O campo novo é explícito. `teamCompetition.schedule` continua sendo lido
    // exclusivamente pelo adaptador de compatibilidade do motor: promovê-lo aqui
    // mudaria o número de grupos de documentos já configurados. A migração segura
    // precisa preservar primeiro a grade existente e só então oferecer conversão
    // auditável pelo organizador.
    out.classificationSchedule = normalizeClassificationSchedule(out.classificationSchedule);
    if (!out.classificationSchedule && cfg.classificationSchedule !== null) delete out.classificationSchedule;

    // Uma classificatória com várias rodadas não é um formato "Suíço" separado.
    // É pareamento por ranking dentro da própria fase. A política de repetição é
    // deliberadamente fechada: antes de repetir, esgota adversários inéditos do
    // cluster atual; se for inevitável, o motor escolhe o confronto menos repetido.
    var pairing = (out.classificationPairing && typeof out.classificationPairing === 'object') ? out.classificationPairing : {};
    var pairingClusterSize = parseInt(pairing.clusterSize, 10);
    out.classificationPairing = {
      strategy: pairing.strategy === 'free_draw' ? 'free_draw' : 'ranking_clusters',
      clusterSize: Math.max(2, Math.min(64, pairingClusterSize >= 2 ? pairingClusterSize : 8)),
      rematchPolicy: 'exhaust_cluster_before_repeat'
    };
    out.rankingRemainderPolicy = out.rankingRemainderPolicy === 'lottery_average'
      ? 'lottery_average' : 'waitlist_legacy';
    var sitOutScoring = out.rankingSitOutScoring;
    if (!sitOutScoring || typeof sitOutScoring !== 'object' || Array.isArray(sitOutScoring)) sitOutScoring = {};
    var sitOutMode = sitOutScoring.mode;
    if (sitOutMode !== 'zero' && sitOutMode !== 'fixed') sitOutMode = 'average';
    out.rankingSitOutScoring = { mode: sitOutMode };
    if (sitOutMode === 'fixed') {
      var fixedSitOutPoints = Number(sitOutScoring.points);
      out.rankingSitOutScoring.points = Number.isSafeInteger(fixedSitOutPoints) && fixedSitOutPoints >= 0
        ? fixedSitOutPoints : 0;
    }

    if (!isDupla) {
      out.parceria = null;
    } else {
      if (['fixa', 'rei_rainha', 'sorteio_rodada', 'super_eight', 'rotation_groups_8', 'rotation_groups'].indexOf(out.parceria) === -1) out.parceria = 'fixa';
      // Rei/Rainha (grupos de 4 rotativos) só faz sentido com 1 grupo. 2+ grupos ⇒ dupla fixa
      // (montadas ou sorteadas). Pedido do dono: "rei/rainha só aparece se for 1 grupo".
      if (!umGrupo && out.parceria !== 'fixa' && !isGroupRotation(out.parceria)) out.parceria = 'fixa';
    }
    if (out.groupCategoryRules && !Array.isArray(out.groupCategoryRules)) delete out.groupCategoryRules;
    if (out.groupCategoryRules && out.groupCategoryRules.length && (out.classifAtiva === false ||
        out.teamCompetition.enabled || (isDupla && !['fixa', 'rotation_groups_8'].includes(out.parceria)))) {
      out.groupCategoryRules = [];
    }
    if (!isGroupRotation(out.parceria) || out.teamCompetition.enabled || out.classifAtiva === false || !Array.isArray(out.rotationCategoryRules) || !out.rotationCategoryRules.length)
      if (cfg.rotationCategoryRules === null) out.rotationCategoryRules = null; else delete out.rotationCategoryRules;
    if (out.formacaoDupla !== 'manual' && out.formacaoDupla !== 'sorteio') out.formacaoDupla = 'sorteio';
    out.manualPairingOpen = !!out.manualPairingOpen;
    if (['organizer_only', 'athletes_only', 'open'].indexOf(out.manualPairingPolicy) < 0) {
      out.manualPairingPolicy = out.manualPairingOpen ? 'open' : 'organizer_only';
    }
    out.manualPairingOpen = out.manualPairingPolicy !== 'organizer_only';

    // Pontuação individual quando singles OU parceria rotativa.
    out._scoreBy = (!isDupla || out.parceria === 'rei_rainha' || out.parceria === 'sorteio_rodada' || out.parceria === 'super_eight' || isGroupRotation(out.parceria))
      ? 'individual' : 'dupla';
    if (out.tieResolution !== 'referee_draw' &&
        ((out._scoreBy !== 'individual' && !(out.eliminatoria && out.eliminatoria.openReiRainha)) ||
        (out.classifAtiva !== false && out.teamCompetition && out.teamCompetition.enabled))) {
      out.tieResolution = 'draw_order';
    }

    // Rodadas. Rotativo (RR/sorteio_rodada) = por-rodada (Liga limitada, sem turnos).
    // Dupla fixa = round-robin ('todos'). Singles = 'todos' (round-robin) ou 'fixo' (Liga limitada).
    // IDA-E-VOLTA só em TABELA ÚNICA (grupos=1), todos-contra-todos (dupla fixa ou singles).
    out.rodadas = out.rodadas || {};
    var rotativo = isDupla && (out.parceria === 'rei_rainha' || out.parceria === 'sorteio_rodada' || out.parceria === 'super_eight');
    if (rotativo) {
      out.rodadas.modo = 'fixo'; out.rodadas.turnos = 'ida'; // rotativo = por-rodada
    } else {
      // dupla fixa OU singles: round-robin ('todos') OU nº de rodadas ('fixo').
      if (out.rodadas.modo !== 'todos' && out.rodadas.modo !== 'fixo') out.rodadas.modo = 'todos';
      // "Nº de rodadas" (fixo, com agendamento) só faz sentido em PONTOS CORRIDOS (1 grupo).
      // Em fase de grupos (2+), sempre round-robin dentro do grupo.
      if (!umGrupo || (out.groupCategoryRules && out.groupCategoryRules.length)) out.rodadas.modo = 'todos';
      // ida-e-volta vale em qualquer round-robin (o motor dobra o RR — grupos ou tabela única).
      out.rodadas.turnos = (out.rodadas.modo === 'todos' && out.rodadas.turnos === 'ida_volta') ? 'ida_volta' : 'ida';
    }
    out.rodadas.n = Math.max(1, parseInt(out.rodadas.n, 10) || 1);
    // Super 8 descreve o elenco e a rotação de parceiros; a organização escolhe
    // quantas rodadas cada atleta joga (1–7). Sete continua sendo o padrão.
    if (out.parceria === 'super_eight') out.rodadas.n = Math.max(1, Math.min(7, out.rodadas.n));
    if (out.parceria === 'rotation_groups_8' && out.rotationTable !== 'fixed_eight_ah')
      out.rodadas.n = Math.max(1, Math.min(out.rotationAllowRepeatPartners === true ? 128 : 7, out.rodadas.n));
    // Agendamento dos sorteios (só relevante no modo "nº de rodadas").
    out.rodadas.drawFirstDate = out.rodadas.drawFirstDate || '';
    out.rodadas.drawFirstTime = out.rodadas.drawFirstTime || '19:00';
    var _di = parseInt(out.rodadas.drawIntervalDays, 10);
    out.rodadas.drawIntervalDays = (_di >= 1) ? _di : null; // vazio = sem repetição (NÃO força 7)
    out.rodadas.drawManual = !!out.rodadas.drawManual;
    // v1.4.12/15: autodesativação dos inscritos. RODADA ÚNICA vem desligada por DEFAULT
    // (não há próximo sorteio pra ficar de fora) — mas é DEFAULT, não cadeado: escolha
    // explícita do organizador (true/false) sempre vence. Só decide quando ninguém decidiu.
    if (out.rodadas.allowSelfDeactivation == null) out.rodadas.allowSelfDeactivation = (out.rodadas.n !== 1);
    else out.rodadas.allowSelfDeactivation = (out.rodadas.allowSelfDeactivation !== false);
    if (out.parceria === 'super_eight' || isGroupRotation(out.parceria)) out.rodadas.allowSelfDeactivation = false;
    out.superEightDrawMode = out.superEightDrawMode === 'single' ? 'single' : 'rounds';
    out.rodadas._intervalAuto = (out.rodadas._intervalAuto !== false); // sugere intervalo até o user editar

    out.classificados = Math.max(1, parseInt(out.classificados, 10) || 2);
      out.tieResolution = ['singles_then_draw', 'singles_draw_two', 'referee_draw'].includes(out.tieResolution) ? out.tieResolution : 'draw_order';
    out.tieSinglesPoints = Math.max(1, Math.min(99, parseInt(out.tieSinglesPoints, 10) || 5));
    out.tieSinglesMargin = Number(out.tieSinglesMargin) === 2 ? 2 : 1;
    // Escopo da classificação: por grupo × geral. Com 1 grupo é sempre geral (não há grupos).
    if (out.classifScope !== 'overall' && out.classifScope !== 'per_group') out.classifScope = 'per_group';
    if (umGrupo && !isGroupRotation(out.parceria) && !(out.groupCategoryRules && out.groupCategoryRules.length)) out.classifScope = 'overall';

    var e = out.eliminatoria || {};
    e.ativa = !!e.ativa; // v4.4.32: pode desligar SEMPRE (grupos ou pontos corridos); default = defaultConfig
    if (out.parceria === 'super_eight') e.ativa = false;
    // Dupla eliminatória clássica usa uma chave. Na simples o organizador define
    // quantas linhas independentes ou convergentes terá o torneio.
    e.dupla = e.dupla === true;
    if (e.dupla) e.linhas = 1;
    e.linhas = Math.max(1, Math.min(32, parseInt(e.linhas, 10) || 1));
    // O encontro entre vencedores das chaves é decisão do organizador também
    // na dupla eliminatória. Sem ele, cada chave declara seu próprio vencedor.
    e.grandFinal = (e.grandFinal !== false);
    e.grandFinalReset = e.grandFinalReset === true;
    var seriesCount = Number(e.finalSeriesBestOf);
    e.finalSeriesBestOf = Number.isInteger(seriesCount) && seriesCount >= 1 && seriesCount <= 99 && seriesCount % 2 === 1
      ? seriesCount : 1;
    if (e.finalSeriesBestOf > 1) e.grandFinalReset = false;
    /* ⛔⛔⛔ COMO O RESTO É RESOLVIDO — a escolha do organizador entre os três desenhos.
     *
     * O problema que ela resolve: a chave só desce limpa quando o número de equipes da rodada é
     * potência de 2. Quando não é, sobra resto — e há três maneiras de tratá-lo:
     *   · `repescagem`  todas jogam a estreia e perdedoras VOLTAM até completar a potência de 2;
     *   · `bye`         parte do campo ESPERA a estreia, e o campo já entra na potência de 2;
     *   · `sobra_unica` ninguém volta e ninguém espera a estreia: cada rodada ímpar tem UMA sobra.
     * Os detalhes e as fórmulas estão em `chaves.js`.
     *
     * ⛔ VALOR FECHADO e default = `repescagem`, que é o que todo torneio existente já é. Valor torto
     * cai no default em vez de inventar desenho: configuração de torneio antigo não pode virar chave
     * diferente por causa de um campo que ninguém escreveu.
     * ⛔ E NA DUPLA ELIMINATÓRIA NÃO SE APLICA: ali a "repescagem" é o próprio formato — todo mundo
     * precisa perder duas vezes —, não é tratamento de resto. Forçar o default evita a tela oferecer
     * uma escolha que não muda nada. */
    if (!canonicalEliminationPolicy(e.politicaDaChave)) e.politicaDaChave = 'repescagem';
    else e.politicaDaChave = canonicalEliminationPolicy(e.politicaDaChave);
    if (e.dupla) e.politicaDaChave = 'repescagem';
    if (!Array.isArray(e.nomes)) e.nomes = [];
    while (e.nomes.length < e.linhas) e.nomes.push('');
    e.nomes = e.nomes.slice(0, e.linhas);
    e.lineAssignment = e.lineAssignment === 'rank_ranges' ? 'rank_ranges' : 'strategy';
    if (e.dupla || e.linhas < 2) e.lineAssignment = 'strategy';
    e.lineRankRanges = Array.isArray(e.lineRankRanges) ? e.lineRankRanges.slice(0, e.linhas).map(function (r) {
      var from = Math.max(1, parseInt(r && r.from, 10) || 1);
      var to = Math.max(from, parseInt(r && r.to, 10) || from);
      return { from: from, to: to };
    }) : [];
    var bestNext = e.bestNextByGroup && typeof e.bestNextByGroup === 'object' ? e.bestNextByGroup : {};
    e.bestNextByGroup = {
      count: Math.max(0, Math.min(out.grupos, parseInt(bestNext.count, 10) || 0)),
      metric: ['points_per_game', 'win_rate', 'total_points'].indexOf(bestNext.metric) >= 0 ? bestNext.metric : 'points_per_game',
      destIndex: Math.max(0, Math.min(e.linhas - 1, parseInt(bestNext.destIndex, 10) || 0))
    };
    if (out.grupos < 2 || out.classifScope !== 'per_group' ||
        e.qualifyAll || e.lineAssignment === 'rank_ranges' || e.openReiRainha) e.bestNextByGroup.count = 0;
    // v4.4.40: origem é DETERMINADA pela classificatória (não é escolha livre): pontuação
    // individual (rei/rainha, sorteio-a-cada-rodada) → FORMAR as duplas dos indivíduos;
    // dupla fixa → duplas carregam (já formadas).
    e.origem = (out._scoreBy === 'individual' && isDupla) ? 'formar' : 'ja_formadas';
    if (['performance', 'equilibrio', 'sorteio'].indexOf(e.formacao) === -1) e.formacao = 'performance';
    // Configurações anteriores não tinham esta decisão: preservar exatamente a
    // semeadura que o compilador derivava de formacao antes da separação.
    if (e.semeadura !== 'performance' && e.semeadura !== 'equilibrio' && e.semeadura !== 'sorteio' && e.semeadura !== 'grupos') {
      e.semeadura = e.formacao === 'equilibrio' ? 'equilibrio' : 'performance';
    }
    // 'sorteio' só faz sentido FORMANDO duplas (senão não há o que sortear — os confrontos
    // seguem a classificação). Fora disso cai em 'performance' (beneficia os melhores).
    if (e.formacao === 'sorteio' && !(isDupla && e.origem === 'formar')) e.formacao = 'performance';
    // v4.5.51: ABERTURA POR REI/RAINHA (nova alternativa da eliminatória). ON = a eliminatória
    // começa por UMA rodada Rei/Rainha (grupos de 4 sorteados) e as duplas se formam DENTRO de
    // cada grupo — a estratégia (performance 1º+2º/3º+4º · equilíbrio 1º+4º/2º+3º) dirige o
    // pareamento intra-grupo. Só faz sentido em DUPLAS. Corte por grupo de 4: 4 (todos → 2 duplas)
    // ou 2 (só os 2 melhores → 1 dupla). Só faz sentido em DUPLAS.
    // ⚠️ A EXCLUSÃO MÚTUA COM A CLASSIFICATÓRIA CAIU (1.8.56). A v4.5.51 tinha travado isto em
    // `out.classifAtiva === false` e deixado escrito "com classificatória é fase empilhada
    // (3 fases), próximo passo" — o passo nunca veio, e o dono cobrou pelo nome: "pode fazer
    // uma classificatoria de varias rodadas e depois definir que os x classificados para as
    // eliminatorias vao fazer uma rodada inicial nas eliminatorias que definira as duplas que
    // seguem na disputa — normalmente uma rodada rei rainha sorteados grupos com cabecas de
    // chaves que foram definidos na fase classificatoria anterior". Agora vale nos dois casos
    // e a compilação é a MESMA (_parReiRainhaMaisElim); o que muda é só DE ONDE vem o pool.
    e.openReiRainha = (e.openReiRainha === true) && isDupla;
    if (e.openingGroupSource !== 'formed' && e.openingGroupSource !== 'draw') delete e.openingGroupSource;
    if (e.openReiRainha && e.openingGroupSource === 'formed') {
      e.openingMatchOrderMode = e.openingMatchOrderMode === 'free' ? 'free' : 'structured';
      if (e.openingMatchOrder == null) e.openingMatchOrder = [0,1,2];
    }
    e.reiRainhaCut = (parseInt(e.reiRainhaCut, 10) === 2) ? 2 : 4;
    // Com uma única dupla classificada por quarteto, ela é sempre 1º + 2º.
    // Equilíbrio (1º + 4º) só existe quando ambos os pares avançam.
    var openingCuts=e.formationQualificationCategoryRules;
    if (e.openReiRainha && (openingCuts?.length
      ? openingCuts.every(r=>Number(r.perGroup)===2) : e.reiRainhaCut===2)) e.formacao='performance';
    e.qualifyAll = !!e.qualifyAll;
    // 'inherit' (default) = a elim segue a inscrição da fase inicial; só coage o que for inválido.
    if (['inherit', 'closed', 'standby', 'expand'].indexOf(e.lateEnrollment) === -1) e.lateEnrollment = 'inherit';
    // Novos confrontos só existem quando a inscrição desta fase está aberta.
    // Config antiga sem o campo herda o significado antigo ('expand' = ON).
    if (e.newMatchups !== true && e.newMatchups !== false) {
      e.newMatchups = (['closed', 'standby', 'expand'].indexOf(e.lateEnrollment) >= 0)
        ? (e.lateEnrollment === 'expand') : 'inherit';
    }
    if (e.lateEnrollment === 'closed') e.newMatchups = false;
    // A intenção nova é exclusiva dos grupos de oito. Falsos legados continuam
    // sem efeito nos demais formatos, inclusive thirdPlace:false em fases antigas.
    var eightPolicy = window.ScoreplaceGroupAlternation;
    var optionalThird = eightPolicy && eightPolicy.eightConfig(out,populationFor);
    if (!optionalThird) delete e.thirdPlaceEnabled;
    e.terceiro = !(optionalThird && e.thirdPlaceEnabled === false);
    // v4.4.33: fase classificatória on/off. Ao menos UMA fase ativa: sem classificatória ⇒
    // eliminatória obrigatória (eliminação direta do enrollment).
    out.classifAtiva = out.classifAtiva !== false;
    if (!out.classifAtiva) e.ativa = true;
    // Competição por times só agrega RESULTADOS de duplas FIXAS na classificatória.
    // Rei/Rainha e parceiro por rodada não preservam a dupla; eliminatória direta não
    // tem a classificatória onde a tabela de times existe. Desligar nesses casos evita
    // uma configuração visualmente possível, mas sem unidade estável para representar o time.
    if (!isDupla || out.parceria !== 'fixa') out.teamCompetition.enabled = false;
    var normalizedGroups = resolveTurnos(out).groups;
    if (out.classifAtiva && normalizedGroups != null && normalizedGroups > 1) out.rodadas.turnos = 'ida';
    // v1.6.80: término PRÓPRIO da eliminatória — só faz sentido quando ela é 2ª fase. Na
    // eliminação DIRETA ela É a fase inicial e já usa as datas do form (t.startDate/t.endDate),
    // então aqui fica vazio pra não haver duas fontes pro mesmo fim. Só aceita 'AAAA-MM-DD';
    // hora sem data não vale nada.
    // FORMATO DA PARTIDA PRÓPRIO da elim: só faz sentido quando ela é fase POSTERIOR.
    // Na eliminação DIRETA a eliminatória É a fase inicial e joga com o formato do TORNEIO
    // (o bloco "🎾 Formato da Partida" do form, que a UI reloca pra dentro dela) — um formato
    // só, sem duas fontes pro mesmo jogo.
    e.scoring = normScoring(e.scoring);
    e.nome = typeof e.nome === 'string' ? e.nome.trim().slice(0, 40) : '';
    e.endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(e.endDate || '')) ? String(e.endDate) : '';
    e.endTime = (e.endDate && /^\d{2}:\d{2}$/.test(String(e.endTime || ''))) ? String(e.endTime) : '';
    e.roundBounds = Array.isArray(e.roundBounds) ? e.roundBounds.slice() : [];
    // Compat: configuração antiga que já gravou prazos continua mostrando o editor; nova
    // configuração nasce opt-in. [[regression_round_deadlines_are_opt_in]]
    e.roundBoundsEditorEnabled = (typeof e.roundBoundsEditorEnabled === 'boolean')
      ? e.roundBoundsEditorEnabled : e.roundBounds.length > 0;
    out.eliminatoria = e;
    if (!out.classifAtiva || !Array.isArray(out.rotationCategoryRules) ||
        !out.rotationCategoryRules.some(function (rule) { return rule && rule.destination === 'ranking'; })) {
      delete out.titleRankingAwards;
    }

    return out;
  }

  function summary(cfg) {
    var parts = [];
    parts.push(cfg.disputa === 'individual' ? 'Individual' : 'Duplas');
    if (cfg.classifAtiva === false) {
      var opening=cfg.eliminatoria?.openReiRainha;
      parts.push(opening ? 'Abertura em grupos + eliminatória' : 'Eliminação direta');
      if (opening) {
        var rules=cfg.eliminatoria.formationCategoryRules;
        parts.push(rules?.length ? rules.map(function(rule){
          return (rule.category ? rule.category+' · ' : '')+
            (rule.groupFormation.mode==='size' ? rule.groupFormation.value+' pessoas por grupo' : rule.groupFormation.value+' grupos')+
            ' · '+rule.rounds+' jogos por pessoa';
        }).join(' / ') : 'Rei/Rainha · 4 pessoas por grupo · 3 jogos por pessoa');
        var cuts=cfg.eliminatoria.formationQualificationCategoryRules;
        parts.push(cuts?.length ? cuts.map(r=>(r.category?r.category+' · ':'')+r.perGroup+' classificados por grupo').join(' / ')
          : cfg.eliminatoria.reiRainhaCut+' classificados por grupo');
      } else if (cfg.disputa === 'dupla') parts.push(cfg.formacaoDupla === 'manual' ? 'duplas já formadas' : 'duplas sorteadas');
      parts.push('elim ' + cfg.eliminatoria.linhas + (cfg.eliminatoria.linhas > 1 ? ' linhas' : ' linha'));
      return parts.join(' · ');
    }
    var resolved = resolveTurnos(cfg);
    var groupLabel = resolved.groups == null
      ? ('Grupos de ' + resolved.value + ' · definidos pelos inscritos')
      : (resolved.groups === 1 ? 'Pontos Corridos' : (resolved.groups + ' grupos'));
    if (cfg.groupCategoryRules && cfg.groupCategoryRules.length) {
      groupLabel = cfg.groupCategoryRules.map(function (rule) {
        var formation = rule.groupFormation;
        return rule.category + ' · ' + formation.value + (formation.mode === 'count' ? ' grupo(s)' :
          cfg.disputa === 'dupla' && cfg.parceria === 'fixa' ? ' duplas por grupo' : ' atletas por grupo') +
          (rule.gamesPerUnit ? ' · ' + rule.gamesPerUnit + ' jogos por unidade' : '');
      }).join(' / ');
    }
    parts.push(groupLabel);
    if (cfg.disputa === 'dupla') {
      if (cfg.rotationTable === 'fixed_eight_ah') parts.push('Tabela fixa A–H');
      if (cfg.parceria === 'super_eight') parts.push('Super 8 individual · todas as parcerias');
      else if (cfg.rotationCategoryRules) {
        parts.push((cfg.parceria === 'rotation_groups' ? 'Rodízio · ' : 'Rodízio A–H · ') + cfg.rotationCategoryRules.map(function (rule) {
          return rule.category + ' (' + rule.rounds + ' partidas por atleta, ' +
            (rule.destination === 'ranking' ? 'ranking individual' : 'eliminatória') + ')';
        }).join(' · '));
      } else if (cfg.parceria === 'rotation_groups_8') parts.push('Rodízio A–H · ' + cfg.rodadas.n + ' partidas por atleta · ' + (cfg.rotationAllowRepeatPartners ? 'parceiros podem repetir' : 'parceiros sem repetição'));
      else if (cfg.parceria === 'rei_rainha') parts.push('Rei/Rainha');
      else if (cfg.parceria === 'sorteio_rodada') parts.push('sorteio/rodada');
      else parts.push(cfg.formacaoDupla === 'manual' ? 'duplas montadas' : 'duplas sorteadas');
    }
    if (resolved.groups === 1 && !isGroupRotation(cfg.parceria) && !(cfg.groupCategoryRules && cfg.groupCategoryRules.length)) {
      parts.push(cfg.rodadas.modo === 'fixo' ? (cfg.rodadas.n + ' rodadas') : ('todos ' + (resolved.turnos === 'ida_volta' ? 'ida/volta' : 'ida')));
    }
    if (cfg.eliminatoria.ativa) {
      var cuts=cfg.eliminatoria.formationQualificationCategoryRules?.length ? cfg.eliminatoria.formationQualificationCategoryRules : cfg.qualificationCategoryRules;
      var detail=cuts?.length ? cuts.map(r=>(r.category ? r.category+' · ' : '')+r.perGroup+' por grupo').join(', ') : 'top '+cfg.classificados;
      parts.push('elim '+cfg.eliminatoria.linhas+(cfg.eliminatoria.linhas>1?' linhas':' linha')+' · '+detail);
    }
    return parts.join(' · ');
  }

  // Distribui `topN` vagas em `nLines` linhas (bandas contíguas, resto na frente) —
  // produz o mapping que o motor (buildEntrantsByDest) consome por rankFrom/rankTo.
  function _buildMapping(dests, names, topN, nLines) {
    var per = Math.floor(topN / nLines), rem = topN % nLines, rank = 1, mapping = [];
    for (var i = 0; i < nLines; i++) {
      var count = Math.max(1, per + (i < rem ? 1 : 0));
      mapping.push({ dest: dests[i], rankFrom: rank, rankTo: rank + count - 1, label: (names[i] || '') });
      rank += count;
    }
    return mapping;
  }
  function _configuredMapping(e, dests, fallback) {
    if (e.lineAssignment !== 'rank_ranges') return fallback;
    return dests.map(function (dest, i) {
      var r = (e.lineRankRanges || [])[i] || {};
      return { dest: dest, rankFrom: Math.max(1, parseInt(r.from, 10) || 1),
        rankTo: Math.max(1, parseInt(r.to, 10) || 1), label: (e.nomes && e.nomes[i]) || '' };
    });
  }
  function _lineDests(count) {
    if (count === 1) return ['main'];
    var dests = ['upper', 'lower'];
    for (var i = 3; i <= count; i++) dests.push('line' + i);
    return dests;
  }

  // Base comum de campos por-fase (datas/W.O./resultado) — o motor tolera defaults.
  function _phaseBase(resultEntry) {
    return {
      woScope: 'individual', rankingType: 'individual',
      resultEntry: resultEntry || ['organizer'],
      advancedScoring: null, scoring: null, lateEnrollment: 'closed',
      drawFirstDate: '', drawFirstTime: '19:00', drawIntervalDays: null, drawManual: true
    };
  }

  // Inscrição tardia da ELIMINATÓRIA (project_late_enrollment_per_phase + incidente 18/jul):
  // por padrão HERDA a política da fase inicial (opts.lateEnrollment = painel do form). Só
  // um valor EXPLÍCITO no painel da elim (closed/standby/expand) sobrepõe — "cada fase
  // gerencia a sua" continua, mas o default deixa de FECHAR a inscrição por surpresa.
  // ⚠️ Era uma closure recriada dentro de compileToPhases; subiu pro módulo porque a
  // montagem do par Rei/Rainha + Eliminatória também precisa dela — e duas cópias da mesma
  // regra de herança divergiriam na primeira mudança.
  function _elimLE(cfgLE, opts) {
    return (cfgLE && cfgLE !== 'inherit') ? cfgLE : ((opts && opts.lateEnrollment) || 'closed');
  }
  // Com inscrições fechadas não há novos confrontos. Quando abertas, a escolha
  // explícita manda; 'inherit' segue a decisão da fase inicial.
  function _elimNM(cfgNM, opts, effectiveLateEnrollment) {
    if (effectiveLateEnrollment === 'closed') return false;
    if (cfgNM === true || cfgNM === false) return cfgNM;
    if (opts && (opts.newMatchups === true || opts.newMatchups === false)) return opts.newMatchups;
    return (((opts && opts.lateEnrollment) || 'closed') === 'expand');
  }

  // ── ABRIR A ELIMINATÓRIA COM UMA RODADA REI/RAINHA ────────────────────────────
  // FONTE ÚNICA das duas fases desse arranjo: a rodada de FORMAÇÃO (grupos de 4 que decidem
  // as duplas) e a ELIMINATÓRIA que lê o resultado dela.
  //
  // POR QUE UMA FUNÇÃO, e não dois blocos: o mesmo arranjo serve DOIS lugares do modelo —
  //   • eliminação direta que abre com Rei/Rainha  → o pool vem da INSCRIÇÃO;
  //   • classificatória de N rodadas → rodada inicial na eliminatória → o pool vem dos
  //     CLASSIFICADOS da fase anterior (as cabeças de chave saem dali).
  // Muda só a `source` da fase de formação. Enquanto isto era código duplicado, o segundo
  // caso simplesmente não existia (o normalize apagava o toggle) — que é a duplicidade que
  // o dono apontou: "esse toggle da fase eliminatoria veio depois e deve ser assim".
  //
  // `sourceRR` = de onde saem as pessoas da rodada de formação.
  function _parReiRainhaMaisElim(cfg, re, sourceRR, opts) {
    var e0 = cfg.eliminatoria;
    var cutRR = e0.reiRainhaCut;               // 2 (top-2 → 1 dupla) | 4 (todos → 2 duplas)
    var daInscricao = !(sourceRR && sourceRR.type === 'previous_phase');
    var pRR = Object.assign(_phaseBase(re), {
      kind: 'classification', classification: { structure: 'round_robin' }, name: 'Rei/Rainha', formatCode: 'classification_rounds',
      drawMode: 'rei_rainha', reiRainha: true, rounds: 1, groupsBy: 'sorteio',
      source: sourceRR,
      fixedPairs: false, gruposCount: 1, gruposClassified: cutRR,
      // Vindo da fase anterior o pool chega ORDENADO POR MÉRITO, e é isso que faz as cabeças
      // de chave espalharem em vez de caírem no mesmo grupo. Da inscrição não há mérito
      // nenhum a preservar, então segue o pareamento neutro de sempre.
      pairingStrategy: daInscricao ? 'top' : 'seed',
      grandFinal: true, lateEnrollment: 'closed', drawManual: false
    });
    var dRR = _lineDests(e0.linhas);
    // per_group: cada linha puxa até `cutRR` de CADA grupo de 4 (rankTo = corte).
    var mapRRDefault = dRR.map(function (dst, di) {
      return { dest: dst, rankFrom: 1, rankTo: cutRR, label: (e0.nomes && e0.nomes[di]) || '' };
    });
    var mapRR = _configuredMapping(e0, dRR, mapRRDefault);
    var pairRR = ({ performance: 'top', equilibrio: 'balanced', sorteio: 'draw_among' }[e0.formacao] || 'top');
    var seedRR = ({ performance: 'seed', equilibrio: 'balanced', sorteio: 'draw' }[e0.semeadura] || 'seed');
    var elimDuplaRR = !!e0.dupla;
    var pElimRR = Object.assign(_phaseBase(re), {
      kind: 'elimination', elimination: { bracketType: elimDuplaRR ? 'double' : 'single' }, name: e0.nome || 'Eliminatória',
      formatCode: elimDuplaRR ? 'elim_dupla' : 'elim_simples',
      format: elimDuplaRR ? 'Dupla Eliminatória' : 'Eliminatórias Simples',
      reiRainha: false, drawMode: 'sorteio', rounds: 1,
      politicaDaChave: e0.politicaDaChave || 'repescagem',
      gruposCount: 1, gruposClassified: cutRR,
      source: {
        type: 'previous_phase', fromPhaseOffset: 1,
        byGroupRank: true, scope: 'per_group',
        qualifyMode: 'per_group', qualifyQuantity: 'top', qualifyTopN: cutRR, mapping: mapRR,
        lineAssignment: e0.lineAssignment
      },
      fixedPairs: true, pairingStrategy: pairRR, bracketSeeding: seedRR,
      mapping: mapRR, grandFinal: elimDuplaRR ? e0.grandFinal !== false : (e0.linhas > 1 && e0.grandFinal !== false),
      grandFinalPolicy: elimDuplaRR ? (e0.grandFinal !== false ? 'play' : 'separate') : null,
      grandFinalReset: e0.grandFinalReset === true,
      finalSeriesBestOf: e0.finalSeriesBestOf,
      thirdPlace: e0.terceiro, lateEnrollment: _elimLE(e0.lateEnrollment, opts),
      newMatchups: _elimNM(e0.newMatchups, opts, _elimLE(e0.lateEnrollment, opts)), drawManual: false,
      // Formato da partida PRÓPRIO da eliminatória (null = herda t.scoring). A rodada de
      // FORMAÇÃO (pRR, acima) fica com null de propósito: ela é uma rodada Rei/Rainha, irmã
      // da classificatória — quem muda de formato é a disputa eliminatória em si.
      scoring: e0.scoring || null,
      endDate: e0.endDate || '', endTime: e0.endTime || '',
      roundBounds: Array.isArray(e0.roundBounds) ? e0.roundBounds.slice() : []
    });
    return [pRR, pElimRR];
  }

  function _applyOpeningGroupRules(phase, rules, fromClassification) {
    if (!Array.isArray(rules) || !rules.length) return phase;
    return Object.assign(phase, {
      name:fromClassification ? 'Formação dos classificados' : 'Classificatória Rei/Rainha',
      classification:{structure:'groups',partnerRotation:'groups',rotationCategoryRules:rules},
      formatCode:'classification_groups',drawMode:'sorteio',reiRainha:false,fixedPairs:false
    });
  }

  // A prévia e o sorteio recebem a mesma população de unidades de jogo da categoria.
  function isGroupRotation(partnership) {
    return partnership === 'rotation_groups' || partnership === 'rotation_groups_8';
  }
  function groupPlanForCategory(config, category, units, equalOnly) {
    var structure = config.classification || config;
    if (config.parceria === 'rotation_groups' || structure.partnerRotation === 'groups') {
      var rotationRule = (structure.rotationCategoryRules || []).find(function (r) { return r.category === (category || ''); });
      var formation = rotationRule && rotationRule.groupFormation;
      var layout = resolveGroupFormation(formation, units, 1);
      var assessment = assessGroupSchedule(units, layout.groups, null, false, false);
      var error = !rotationRule ? 'A categoria precisa de uma regra de rodízio.'
        : !window.ScoreplaceSuperEight ? 'Aguardando as regras de rodízio.'
        : window.ScoreplaceSuperEight.formationError(rotationRule, units);
      return { formation:formation, assessment:assessment, schedule:null, sizes:layout.sizes,
        matches:error || !units ? 0 : units * rotationRule.rounds / 4, error:error };
    }
    var rules = structure.groupCategoryRules || [];
    var rule = rules.find(function (entry) { return entry.category === category; });
    var formation = rule ? rule.groupFormation : config.groupFormation;
    var rotation = config.parceria === 'rotation_groups_8' || structure.partnerRotation === 'unique_8';
    var baseSchedule = structure.schedule || config.classificationSchedule || null;
    var schedule = rule && rule.gamesPerUnit != null
      ? Object.assign({}, baseSchedule, { gamesPerUnit:rule.gamesPerUnit, mode:baseSchedule && baseSchedule.mode || 'free' }) : baseSchedule;
    if (rule && schedule && typeof rule.allowRepeat === 'boolean') schedule = Object.assign({}, schedule, {allowRepeat:rule.allowRepeat});
    var groups = resolveGroupFormation(formation, units, rotation ? Math.max(1, Math.ceil(units / 8)) : config.gruposCount || config.grupos);
    var assessment = assessGroupSchedule(units, groups.groups, schedule, equalOnly, false);
    var error = '';
    if (units === 1 || groups.invalid) error = 'A formação escolhida deixaria um grupo com menos de duas unidades.';
    else if (units && rotation && (units % 8 || groups.groups !== units / 8)) error = 'O rodízio A–H exige grupos completos com exatamente oito atletas.';
    else if (units && !rotation && schedule && (rule || typeof schedule.allowRepeat === 'boolean') && (assessment.unequalGroups || assessment.limitedGroups))
      error = 'O número de jogos por unidade é incompatível com o tamanho de pelo menos um grupo.';
    var rotationRule = rotation && rotationRuleForCategory(structure, category);
    var matches = rotation ? assessment.groups * 2 * (rotationRule ? rotationRule.rounds : structure.rotationRounds || (config.rodadas && config.rodadas.n) || 5) : assessment.matches;
    return { formation:formation, schedule:schedule, assessment:assessment, matches:matches, error:error };
  }

  // Ausência de regra específica conserva integralmente o formato global.
  function rotationRuleForCategory(config, category, defaultDestination) {
    var rules = config && config.rotationCategoryRules;
    if (!Array.isArray(rules)) return null;
    var exact = rules.find(function (rule) { return rule.category === category; });
    return exact || { category:category, rounds:config.rotationRounds || (config.rodadas && config.rodadas.n) || 5,
      destination:defaultDestination || (config.eliminatoria && !config.eliminatoria.ativa ? 'ranking' : 'elimination') };
  }

  function rotationTableError(cfg) {
    if (!cfg || cfg.rotationTable == null) return '';
    if (cfg.rotationTable !== 'fixed_eight_ah') return 'Tabela de rodízio desconhecida.';
    if (cfg.classifAtiva !== true || !isGroupRotation(cfg.parceria) || cfg.rotationAllowRepeatPartners === true)
      return 'A tabela fixa A–H exige classificatória com rodízio de oito sem repetição de parceiros.';
    var rules = Array.isArray(cfg.rotationCategoryRules) ? cfg.rotationCategoryRules : [];
    if (cfg.parceria === 'rotation_groups' && !rules.length)
      return 'A tabela fixa A–H exige regras de rodízio por categoria.';
    var rounds = rules.length ? rules.map(function (rule) { return rule.rounds; }) : [cfg.rodadas && cfg.rodadas.n];
    if (rounds.some(function (count) { return ![5, 7].includes(Number(count)); }))
      return 'A tabela fixa A–H admite cinco ou sete rodadas por categoria.';
    if (rules.some(function (rule) { return rule.allowRepeatPartners === true; }))
      return 'A tabela fixa A–H não admite repetição de parceiros.';
    var formations = [cfg.groupFormation].concat(rules.map(function (rule) { return rule.groupFormation; }),
      (Array.isArray(cfg.groupCategoryRules) ? cfg.groupCategoryRules : []).map(function (rule) { return rule.groupFormation; }));
    if (formations.some(function (formation) { return formation && formation.mode === 'size' && Number(formation.value) !== 8; }))
      return 'A tabela fixa A–H exige grupos de oito atletas.';
    return '';
  }

  // COMPILADOR: config → { topLevel: {t.* p/ stage-0}, phases: [p0 (+p1 elim)] }.
  // A cota pertence à classificatória de origem. A próxima fase consome o corte
  // a partir de cada grupo da categoria, inclusive quando ela é outra classificatória.
  function compileToPhases(cfg, opts) {
    var tableError=rotationTableError(cfg);
    if(tableError) throw new Error(tableError);
    var crossError=groupCrossError(cfg);
    if(crossError) throw new Error(crossError);
    var result = compileBasePhases(cfg, opts);
    var cuts = [cfg && cfg.qualificationCategoryRules, cfg && cfg.eliminatoria && cfg.eliminatoria.formationQualificationCategoryRules];
    result.phases.forEach(function (phase, index) {
      if (phase.kind === 'elimination' && window.ScoreplaceGroupAlternation &&
          window.ScoreplaceGroupAlternation.eightConfig(result.cfg,opts && opts.population)) {
        phase.thirdPlacePolicy = 'optional_super8';
        phase.thirdPlace = result.cfg.eliminatoria.thirdPlaceEnabled !== false;
      }
      var rules = result.cfg.classifAtiva === false ? (index === 1 ? cuts[1] : null) : cuts[index - 1];
      if (phase.source && phase.source.type === 'previous_phase' && Array.isArray(rules) && rules.length) {
        phase.source = Object.assign({}, phase.source, {qualificationCategoryRules:rules, scope:'per_group',
          byGroupRank:true, flatOverall:false, qualifyMode:'per_group', qualifyQuantity:'top'});
        delete phase.officialGroupBracketOrder;
      }
    });
    // Na abertura Rei/Rainha com quartetos já formados, os dois primeiros de
    // cada grupo viram uma única dupla. A chave pode existir antes dos placares:
    // a posição pertence ao grupo e seus integrantes serão resolvidos depois.
    var opening = result.cfg.eliminatoria || {};
    var phase = result.phases[1];
    var categories = Array.isArray(opts && opts.categories) ? opts.categories.map(String) : [];
    var groupOrder = opening.officialGroupBracketGroupOrder;
    if (groupOrder != null) {
      var orderIssue = officialGroupOrderError(groupOrder, categories, opts && opts.officialGroupCounts);
      if (orderIssue) throw new Error(orderIssue);
    }
    var matchOrderIssue = openingMatchOrderError(opening.openingMatchOrder);
    if (matchOrderIssue) throw new Error(matchOrderIssue);
    var rules = opening.formationQualificationCategoryRules;
    var mixedCuts = Array.isArray(rules) && rules.some(rule=>Number(rule.perGroup)===2) &&
      rules.some(rule=>Number(rule.perGroup)===4);
    var eligible = result.cfg.classifAtiva === false && opening.openReiRainha === true &&
      opening.openingGroupSource === 'formed' && phase && phase.kind === 'elimination' &&
      phase.elimination && phase.elimination.bracketType === 'single' &&
      phase.fixedPairs === true && phase.pairingStrategy === 'top' &&
      !result.cfg.teamCompetition?.enabled && !result.cfg.teamCompetition?.schedule?.enabled &&
      categories.length > 0 && Array.isArray(rules) && rules.length === categories.length &&
      categories.every(function (category) {
        var rule = rules.find(function (row) { return row.category === category; });
        var quota = Number(rule && rule.perGroup);
        if (quota !== 2 && !(mixedCuts && quota === 4)) return false;
        var local = qualificationForCategory(phase, category);
        var mapping = local && local.source && local.source.mapping || [];
        return local.source.scope === 'per_group' && mapping.length === 1 &&
          mapping[0].dest === 'main' && Number(mapping[0].rankFrom) === 1 &&
          Number(mapping[0].rankTo) === quota;
      });
    if (mixedCuts && eligible && (new Set(categories).size !== categories.length ||
        new Set(rules.map(rule=>rule.category)).size !== categories.length))
      throw new Error('Confira um corte por grupo para cada categoria.');
    if (eligible) {
      if (mixedCuts && groupOrder && rules.some(rule=>Number(rule.perGroup)===4 &&
          Object.hasOwn(groupOrder,rule.category)))
        throw new Error('Cruzamentos incompatíveis: retire a ordem oficial da categoria com quatro classificados por grupo.');
      phase.officialGroupBracketOrder = categories.slice();
      if (groupOrder != null) phase.officialGroupBracketGroupOrder = JSON.parse(JSON.stringify(groupOrder));
    } else if (phase) {
      delete phase.officialGroupBracketGroupOrder;
    }
    if(result.cfg.eliminatoria.semeadura==='grupos') result.phases[result.phases.length-1].groupCrossSeeding=true;
    return result;
  }
  function officialGroupOrderError(map, categories, counts) {
    if (map == null) return '';
    if (!map || typeof map !== 'object' || Array.isArray(map)) return 'Cruzamentos inválidos: escolha uma ordem por categoria.';
    var keys = Object.keys(map);
    if (keys.some(function (category) { return !Array.isArray(categories) || categories.indexOf(category) < 0; }))
      return 'Cruzamentos inválidos: há uma categoria que não pertence ao torneio.';
    for (var i = 0; i < keys.length; i++) {
      var category = keys[i], order = map[category], actual = counts && counts[category];
      if (!Array.isArray(order) || order.length < 2 ||
          new Set(order).size !== order.length ||
          order.some(function (n) { return !Number.isInteger(n) || n < 1 || n > order.length; }) ||
          (actual != null && Number(actual) !== order.length))
        return 'Cruzamentos incompatíveis com os grupos oficiais de ' + category + '. Revise a ordem na tela Cruzamentos.';
    }
    return '';
  }
  function openingMatchOrderError(order) {
    if (order == null) return '';
    return Array.isArray(order) && order.length === 3 && new Set(order).size === 3 &&
      order.every(function (n) { return Number.isInteger(n) && n >= 0 && n <= 2; })
      ? '' : 'Ordem dos três jogos Rei/Rainha inválida.';
  }
  function groupCrossError(cfg) {
    if(cfg?.eliminatoria?.semeadura!=='grupos') return '';
    var e=cfg.eliminatoria;
    var directOpening=cfg.classifAtiva===false && e.openReiRainha===true && cfg.disputa==='dupla';
    if(directOpening) {
      var directCuts=e.formationQualificationCategoryRules;
      var onlyTopPair=directCuts?.length
        ? directCuts.every(r=>Number(r.perGroup)===2) : Number(e.reiRainhaCut)===2;
      if(e.ativa===false || e.dupla || Number(e.linhas || 1)!==1 || e.qualifyAll ||
         (!onlyTopPair && e.formacao!=='performance') || e.bestNextByGroup?.count || e.lineAssignment==='rank_ranges')
        return 'Cruzar grupos na abertura Rei/Rainha exige uma chave simples e duplas por colocação.';
      if((directCuts?.length ? directCuts.map(r=>r.perGroup) : [e.reiRainhaCut]).some(n=>![2,4].includes(Number(n))))
        return 'Na abertura Rei/Rainha, classifique duas ou quatro pessoas por grupo.';
      return '';
    }
    if(cfg.classifAtiva===false || cfg.disputa!=='dupla' || !['rotation_groups','rotation_groups_8'].includes(cfg.parceria) ||
       cfg.classifScope!=='per_group' || e.ativa===false || e.dupla || Number(e.linhas || 1)!==1 || e.openReiRainha ||
       e.qualifyAll || e.formacao!=='performance' || e.bestNextByGroup?.count || e.lineAssignment==='rank_ranges')
      return 'Cruzar grupos exige classificatória em grupos com rodízio, avanço por grupo, duplas por colocação e uma chave de eliminação simples.';
    var quotas=cfg.qualificationCategoryRules;
    if((quotas?.length ? quotas.map(r=>r.perGroup) : [cfg.classificados]).some(n=>!Number.isInteger(n) || n<2 || n%2))
      return 'Para cruzar grupos, classifique um número par de pessoas de cada grupo, sem deixar parceiro em outro grupo.';
    return '';
  }
  function qualificationForCategory(phase, category) {
    var source = phase && phase.source;
    var rule = source && source.qualificationCategoryRules && source.qualificationCategoryRules.find(function (r) { return r.category === (category || ''); });
    if (!rule) return phase;
    var previous = source.mapping && source.mapping.length ? source.mapping : [{dest:'main'}];
    var mapping = _buildMapping(previous.map(function (m) {return m.dest;}), previous.map(function (m) {return m.label;}), rule.perGroup, previous.length);
    var resolved = Object.assign({},source,{qualifyTopN:rule.perGroup,mapping:mapping,byGroupRank:true,scope:'per_group',
      flatOverall:false,qualifyQuantity:'top',qualifyMode:'per_group',perGroupQuota:rule.perGroup});
    delete resolved.qualificationCategoryRules;
    return Object.assign({},phase,{source:resolved,mapping:mapping,gruposClassified:rule.perGroup});
  }
  function qualificationError(cfg, categories, population, sport) {
    var crossError=groupCrossError(cfg);if(crossError) return crossError;
    var lists=[cfg.qualificationCategoryRules,cfg.eliminatoria?.formationQualificationCategoryRules];
    if (!lists.some(list=>list!=null)) return '';
    var names=categories && categories.length ? categories : [''];
    var phases=compileToPhases(cfg,{sport:sport,categories:names.filter(Boolean)}).phases;
    var primaryEligible=names.filter(cat=>!cfg.rotationCategoryRules?.some(r=>r.category===cat && r.destination==='ranking'));
    var counts=new Map(names.map(cat=>[cat,Number(population?.(cat)) || 0]));
    for (var index=0;index<2;index++) {
      var rules=lists[index],sourceIndex=cfg.classifAtiva===false ? (index===1 ? 0 : -1) : index;
      var phase=phases[sourceIndex],next=phases[sourceIndex+1];
      var eligible=index===1 ? names : primaryEligible;
      if (sourceIndex<0) {
        if (Array.isArray(rules) && rules.length) return 'A fase classificatória anterior está desligada.';
        continue;
      }
      if (rules!=null && (!Array.isArray(rules) || rules.length && (!next || phase?.kind!=='classification' ||
          rules.length!==eligible.length || new Set(rules.map(r=>r?.category)).size!==rules.length)))
        return 'Confira as categorias que avançam desta classificatória.';
      if (!phase || !next) continue;
      for (var cat of eligible) {
        var rule=rules?.find(r=>r?.category===cat);
        if (rules?.length && (!rule || Object.keys(rule).some(k=>!['category','perGroup'].includes(k)) ||
            !Number.isInteger(rule.perGroup) || rule.perGroup<1 || rule.perGroup>128))
          return 'Informe de 1 a 128 classificados por grupo para cada categoria que avança.';
        var local=qualificationForCategory(next,cat),mapping=local.source?.mapping || [];
        if (rule && (rule.perGroup<mapping.length || next.source?.bestNextByGroup?.count ||
            next.source?.lineAssignment==='rank_ranges' && JSON.stringify(mapping)!==JSON.stringify(next.source.mapping)))
          return 'A quantidade de classificados precisa respeitar as faixas de colocação e as vagas extras configuradas.';
        var people=counts.get(cat);
        if (!people) continue;
        var groupedFixed=phase.fixedPairs && !phase.reiRainha && cfg.disputa==='dupla';
        var units=groupedFixed ? people/2 : people;
        var groups=phase.reiRainha ? Math.ceil(units/4) : groupPlanForCategory(phase,cat,units,false).assessment.groups;
        var smallest=Math.floor(units/groups);
        var depth=Number(local.source?.qualifyTopN || local.gruposClassified) || smallest;
        if (rule && rule.perGroup>smallest) return (cat ? cat+' · ' : '')+'O menor grupo tem '+smallest+' unidades classificáveis.';
        var count=local.source?.qualifyQuantity==='all' ? units :
          local.source?.scope==='per_group' ? groups*Math.min(smallest,depth) : Math.min(units,depth);
        if (rule && !groupedFixed && next.fixedPairs && count%2) return 'A quantidade de classificados deixa uma pessoa sem parceiro.';
        counts.set(cat,groupedFixed ? count*2 : count);
      }
    }
    return '';
  }
  function compileBasePhases(cfg, opts) {
    opts = opts || {};
    cfg = normalize(cfg, opts.sport,opts.population);
    var isDupla = cfg.disputa === 'dupla';
    var teamSize = teamSizeFor(cfg.disputa);
    var rotationCategories = Array.isArray(opts.categories) ? opts.categories : [];
    if (cfg.parceria === 'rotation_groups' && !rotationCategories.length) rotationCategories = [''];
    var hasElimination = cfg.eliminatoria.ativa && !(cfg.rotationCategoryRules && rotationCategories.length &&
      rotationCategories.every(function (category) {
        var rule = rotationRuleForCategory(cfg, category);
        return rule && rule.destination === 'ranking';
      }));
    var scoreInd = cfg._scoreBy === 'individual';
    var re = opts.resultEntry || ['organizer'];
    var top = {}, p0;
    /* ⛔⛔ A POLÍTICA DA CHAVE VAI PARA O TOPO DO TORNEIO, e não só para as fases.
     * Quem sorteia a FASE 0 é `_buildPhase0Cfg`, e ele lê `t.politicaDaChave` — do documento, não das
     * fases. Deixar a escolha só dentro de `phases[]` faria o sorteio inicial continuar em repescagem
     * com `bye` escolhido: o defeito mais caro desta leva, e o último que eu enxerguei.
     * ⚠️ Sai da configuração da eliminatória já normalizada, que é onde o campo é validado. */
    top.politicaDaChave = (cfg && cfg.eliminatoria && cfg.eliminatoria.politicaDaChave) || 'repescagem';

    // v4.4.33: SEM fase classificatória → ELIMINAÇÃO DIRETA. Todos os inscritos entram no
    // bracket por sorteio; duplas já formadas (enrollment=teams) ou sorteadas (individual).
    if (!cfg.classifAtiva) {
      // Decisões da fase desligada permanecem no fmt2. Na eliminação direta,
      // formato e datas vêm da fase inicial; não usar escolhas da fase posterior.
      var e0 = Object.assign({}, cfg.eliminatoria, {
        scoring: null, endDate: '', endTime: '', roundBounds: [],
        lineAssignment: 'strategy', bestNextByGroup: { count: 0 }
      });

      // v4.5.51: ELIMINATÓRIA QUE ABRE COM REI/RAINHA (eliminação direta). p0 = 1 rodada
      // Rei/Rainha (grupos de 4 sorteados do enrollment) → p1 = eliminatória que lê POR GRUPO
      // (scope 'per_group'), corta os X melhores de cada grupo de 4 (rankTo=reiRainhaCut) e forma
      // as duplas pela estratégia (performance 1º+2º/3º+4º · equilíbrio 1º+4º/2º+3º · sorteio).
      // Mesmo motor da classificatória Rei/Rainha → elim, só que POR GRUPO (não flatOverall) e 1 rodada.
      if (isDupla && e0.openReiRainha) {
        var cutRR = e0.reiRainhaCut;             // 2 (top-2 → 1 dupla) | 4 (todos → 2 duplas)
        top.format = 'Liga'; top.drawMode = 'rei_rainha'; top.teamSize = teamSize;
        top.enrollmentMode = 'individual';
        top.ligaRoundFormat = 'rei_rainha'; top.ligaDrawMode = 'standard';
        top.gruposCount = 1; top.gruposClassified = cutRR; top.drawManual = false;
        // A rodada de formação vem da INSCRIÇÃO (é a 1ª fase do torneio).
        var parDireto = _parReiRainhaMaisElim(cfg, re, { type: 'enrollment' }, opts);
        if (e0.formationCategoryRules?.length) {
          _applyOpeningGroupRules(parDireto[0], e0.formationCategoryRules, false);
          top.format='Fase de Grupos + Eliminatórias'; top.drawMode='sorteio'; top.partnerRotation='groups';
          delete top.ligaRoundFormat;
        }
        if (opts.lateEnrollment) parDireto[0].lateEnrollment = opts.lateEnrollment; // fase inicial = painel
        if (opts.newMatchups === true || opts.newMatchups === false) parDireto[0].newMatchups = opts.lateEnrollment === 'closed' ? false : opts.newMatchups;
        return { topLevel: top, phases: parDireto, cfg: cfg };
      }

      var formadas0 = isDupla && cfg.formacaoDupla === 'manual';
      var elimDupla0 = !!e0.dupla; // v4.4.58: Dupla Eliminatória (repescagem)
      top.format = elimDupla0 ? 'Dupla Eliminatória' : 'Eliminatórias Simples';
      top.drawMode = 'sorteio';
      top.teamSize = teamSize;
      top.enrollmentMode = formadas0 ? 'teams' : 'individual';
      // Duplas já formadas: se o org habilitou, os PARTICIPANTES podem formar suas duplas
      // (arrastar/soltar); senão só o organizador. Sorteadas → irrelevante (organizer_only).
      top.manualPairing = formadas0 ? cfg.manualPairingPolicy : 'organizer_only';
      var d0 = _lineDests(e0.linhas);
      p0 = Object.assign(_phaseBase(re), {
        kind: 'elimination', elimination: { bracketType: elimDupla0 ? 'double' : 'single' }, name: e0.nome || 'Eliminatória',
        formatCode: elimDupla0 ? 'elim_dupla' : 'elim_simples',
        format: elimDupla0 ? 'Dupla Eliminatória' : 'Eliminatórias Simples',
        reiRainha: false, drawMode: 'sorteio', rounds: 1,
        /* ⛔ A política da chave acompanha TODA fase eliminatória que nasce daqui — as duas, e é por
         * isso que esta linha aparece duas vezes: a eliminatória de fase única e a que vem depois da
         * classificatória são materializadas em pontos diferentes. Deixar uma sem a política faria o
         * torneio de duas fases trocar de desenho no meio. */
        /* ⚠️ Sai de `e0`, que é a configuração DA ELIMINATÓRIA já normalizada — não do `cfg` do
         * topo, onde o campo não existe. Ler do lugar errado devolveria `null` sempre, e a escolha
         * do organizador nunca chegaria ao sorteio: o motor saberia desenhar e a produção continuaria
         * em repescagem, que é exatamente o defeito que esta leva veio fechar. */
        politicaDaChave: (e0 && e0.politicaDaChave) || 'repescagem',
        source: { type: 'enrollment' },
        fixedPairs: isDupla, pairingStrategy: 'top', // eliminação direta: inscritos sorteados (sem ranking → semeadura neutra)
        mapping: _buildMapping(d0, e0.nomes, Math.max(e0.linhas, 2) * 8, e0.linhas),
        grandFinal: elimDupla0 ? e0.grandFinal !== false : (e0.linhas > 1 && e0.grandFinal !== false),
        grandFinalPolicy: elimDupla0 ? (e0.grandFinal !== false ? 'play' : 'separate') : null,
        grandFinalReset: e0.grandFinalReset === true, thirdPlace: e0.terceiro, drawManual: false,
        finalSeriesBestOf: e0.finalSeriesBestOf
      });
      if (opts.lateEnrollment) p0.lateEnrollment = opts.lateEnrollment; // eliminação direta: fase inicial = painel
      if (opts.newMatchups === true || opts.newMatchups === false) p0.newMatchups = opts.lateEnrollment === 'closed' ? false : opts.newMatchups;
      return { topLevel: top, phases: [p0], cfg: cfg };
    }

    // Classificatória = Liga (rotativo/nº-de-rodadas) OU Fase de Grupos (todos-contra-todos).
    // "Nº de rodadas" (modo 'fixo') = Liga rodada-a-rodada com agendamento — vale p/ singles E
    // dupla fixa (pontos corridos com nº determinado de rodadas). Todos-contra-todos = grupos.
    var useLiga = isDupla
      ? (cfg.parceria === 'rei_rainha' || cfg.parceria === 'sorteio_rodada' || cfg.parceria === 'super_eight' || !isGroupRotation(cfg.parceria) && cfg.rodadas.modo === 'fixo')
      : (cfg.rodadas.modo === 'fixo');

    if (useLiga) {
      var isSuperEight = isDupla && cfg.parceria === 'super_eight';
      var isRR = isDupla && (cfg.parceria === 'rei_rainha' || isSuperEight);
      // dupla FIXA com nº de rodadas → Liga com pares travados (não rotativo).
      var ligaFixedPairs = isDupla && cfg.parceria === 'fixa';
      var _roundPairing = isRR
        ? { strategy: 'monarch_groups', entryMode: 'rotate' }
        : Object.assign({}, cfg.classificationPairing, { entryMode: ligaFixedPairs ? 'fixed' : 'rotate' });
      top.format = 'Liga';
      top.drawMode = isRR ? 'rei_rainha' : 'sorteio';
      top.teamSize = teamSize;
      top.enrollmentMode = ligaFixedPairs && cfg.formacaoDupla === 'manual' ? 'teams' : 'individual';
      top.manualPairing = ligaFixedPairs && cfg.formacaoDupla === 'manual' ? cfg.manualPairingPolicy : 'organizer_only';
      top.ligaRoundFormat = isRR ? 'rei_rainha' : 'standard';
      if (isSuperEight) {
        top.superEight = true; top.superEightDrawMode = cfg.superEightDrawMode;
        top.superEightRounds = cfg.rodadas.n;
      }
      top.rankingSitOutScoring = cfg.rankingSitOutScoring;
      if (isRR) top.rankingRemainderPolicy = cfg.rankingRemainderPolicy;
      top.ligaDrawMode = 'standard';           // rodada-a-rodada (não RR pré-gerado)
      top.gruposCount = 1;
      top.gruposClassified = cfg.classificados;
      if (!isRR && !ligaFixedPairs) {
        top.equilibrado = _roundPairing.strategy === 'ranking_clusters';
        top.clusterSize = _roundPairing.clusterSize;
        top.balanceBy = 'individual';
      }
      // Agendamento dos sorteios. Manual é o modo EFETIVO quando o org marcou manual OU
      // quando não dá pra automatizar (sem data do 1º sorteio). Auto só quando há data.
      var _schedManual = !!cfg.rodadas.drawManual || !cfg.rodadas.drawFirstDate;
      top.drawManual = _schedManual;
      if (!_schedManual) {
        top.drawFirstDate = cfg.rodadas.drawFirstDate;
        top.drawFirstTime = cfg.rodadas.drawFirstTime || '19:00';
        top.drawIntervalDays = isSuperEight && cfg.superEightDrawMode === 'single' ? null :
          ((cfg.rodadas.drawIntervalDays >= 1) ? cfg.rodadas.drawIntervalDays : null);
      }
      p0 = Object.assign(_phaseBase(re), {
        kind: 'classification', classification: { structure: 'round_robin', pairing: _roundPairing }, name: isSuperEight ? 'Super 8 individual' : isRR ? 'Rei/Rainha' : 'Pontos Corridos',
        formatCode: 'classification_rounds',
        drawMode: top.drawMode, reiRainha: isRR, superEight: isSuperEight,
        superEightDrawMode: isSuperEight ? cfg.superEightDrawMode : null,
        superEightRounds: isSuperEight ? cfg.rodadas.n : null,
        rankingRemainderPolicy: isRR ? cfg.rankingRemainderPolicy : null,
        rankingSitOutScoring: cfg.rankingSitOutScoring,
        rounds: cfg.rodadas.n, groupsBy: 'sorteio',
        source: { type: 'enrollment' },
        fixedPairs: ligaFixedPairs, gruposCount: 1, gruposClassified: cfg.classificados,
        pairingStrategy: 'top', grandFinal: true, lateEnrollment: 'expand',
        drawManual: _schedManual,
        drawFirstDate: _schedManual ? '' : cfg.rodadas.drawFirstDate,
        drawFirstTime: _schedManual ? '' : (cfg.rodadas.drawFirstTime || '19:00'),
        drawIntervalDays: _schedManual || isSuperEight && cfg.superEightDrawMode === 'single' ? null :
          ((cfg.rodadas.drawIntervalDays >= 1) ? cfg.rodadas.drawIntervalDays : null)
      });
    } else {
      // Compatibilidade: documentos que nasceram com a agenda parcial dentro de
      // competição por times mantêm seu tamanho de grupo calculado como antes. Em
      // qualquer configuração nova, `grupos` é a fonte de verdade da fase — a agenda
      // parcial apenas limita jogos por unidade, não cria outro formato de torneio.
      // Há uma grade técnica por CATEGORIA. Com duas duplas Light por time,
      // por exemplo, cada grupo recebe 2× mais unidades sem inventar times.
      var _turns = resolveTurnos(cfg, opts.units);
      var _teamGroupCount = _turns.groups == null ? Math.max(1, parseInt(cfg.grupos, 10) || 1) : _turns.groups;
      top.format = 'Fase de Grupos';
      top.drawMode = 'sorteio';
      top.teamSize = teamSize;
      top.enrollmentMode = isDupla && cfg.formacaoDupla === 'manual' ? 'teams' : 'individual';
      top.manualPairing = top.enrollmentMode === 'teams' ? cfg.manualPairingPolicy : 'organizer_only';
      top.gruposCount = _teamGroupCount;
      if (cfg.groupFormation) top.groupFormation = cfg.groupFormation;
      top.gruposClassified = cfg.classificados;
      if (isGroupRotation(cfg.parceria)) {
        top.partnerRotation = cfg.parceria === 'rotation_groups' ? 'groups' : 'unique_8';
        top.rotationRounds = cfg.rodadas.n;
      }
      if (cfg.teamCompetition && cfg.teamCompetition.enabled) top.teamCompetition = cfg.teamCompetition;
      // ida-e-volta só vale em tabela única (grupos=1) todos-contra-todos.
      var idaVolta = _turns.turnos === 'ida_volta';
      top.turnos = _turns.turnos;   // _buildPhase0Cfg propaga p/ genGroupsFromPool
      if (idaVolta) top.ligaTurnos = 2;
      var _classification = { structure: 'groups' };
      if (isGroupRotation(cfg.parceria)) {
        _classification.partnerRotation = top.partnerRotation;
        if (cfg.rotationTable != null) _classification.rotationTable = cfg.rotationTable;
        if (typeof cfg.rotationAllowRepeatPartners === 'boolean') _classification.rotationAllowRepeatPartners = cfg.rotationAllowRepeatPartners;
        _classification.rotationRounds = cfg.rodadas.n;
        if (cfg.rotationCategoryRules) _classification.rotationCategoryRules = cfg.rotationCategoryRules;
      }
      if (cfg.groupCategoryRules && cfg.groupCategoryRules.length) _classification.groupCategoryRules = cfg.groupCategoryRules;
      if (cfg.classificationSchedule) _classification.schedule = cfg.classificationSchedule;
      p0 = Object.assign(_phaseBase(re), {
        kind: 'classification', classification: _classification, name: isGroupRotation(cfg.parceria) ? 'Fase de Grupos' : (_teamGroupCount === 1 ? 'Pontos Corridos' : 'Fase de Grupos'),
        formatCode: 'classification_groups',
        drawMode: 'sorteio', reiRainha: false,
        gruposCount: _teamGroupCount, gruposClassified: cfg.classificados,
        groupsBy: 'sorteio', rounds: 1,
        // O motor de grupos materializa a volta com o mando invertido. Este campo
        // continua na fase porque é a configuração, não uma particularidade do rótulo.
        turnos: _turns.turnos,
        _doubleRR: _turns.turnos === 'ida_volta',
        source: { type: 'enrollment' },
        fixedPairs: isDupla && !isGroupRotation(cfg.parceria), // rodízio pontua atletas individualmente
        teamCompetition: (cfg.teamCompetition && cfg.teamCompetition.enabled) ? cfg.teamCompetition : null,
        pairingStrategy: 'top', grandFinal: true
      });
      if (cfg.groupFormation) p0.groupFormation = cfg.groupFormation;
      if (cfg.completedMixedGroupOnly === true) {
        // Nenhuma eliminatória foi materializada. Não introduzir no espelho
        // uma política de chave que o sorteio histórico nunca recebeu.
        delete top.politicaDaChave;
        top.format = 'Fase de Grupos + Eliminatórias';
        top.enrollmentMode = 'misto';
        top.gruposCount = 2;
        top.gruposClassified = 4;
        top.manualPairing = 'open';
        top.mixedPairingSeparated = false;
        p0.format = 'Fase de Grupos + Eliminatórias';
        p0.gruposCount = 2;
        p0.gruposClassified = 4;
      }
    }

    var phases = [p0];

    // ── A ELIMINATÓRIA ABRE COM UMA RODADA DE FORMAÇÃO (Rei/Rainha) ────────────────
    // Regra do dono: "pode fazer uma classificatória de várias rodadas e depois definir que
    // os x classificados para as eliminatórias vão fazer uma rodada inicial nas eliminatórias
    // que definirá as duplas que seguem na disputa — normalmente uma rodada rei rainha
    // sorteados grupos com cabeças de chaves que foram definidos na fase classificatória
    // anterior." São TRÊS fases: classificatória → formação → eliminatória.
    // É o MESMO arranjo da eliminação direta que abre com Rei/Rainha (_parReiRainhaMaisElim);
    // muda só de onde vem o pool — aqui, os classificados da fase anterior, ORDENADOS POR
    // MÉRITO (é isso que dá as cabeças de chave).
    if (hasElimination && cfg.eliminatoria.openReiRainha && isDupla) {
      var eRR = cfg.eliminatoria;
      var perGroupRR = (isGroupRotation(cfg.parceria) || cfg.grupos > 1 || cfg.groupCategoryRules?.length > 0) && cfg.classifScope === 'per_group';
      var destsRR = _lineDests(eRR.linhas);
      var mapClassif = !!eRR.qualifyAll
        ? destsRR.map(function (dst, di) { return { dest: dst, rankFrom: 1, rankTo: 999, label: (eRR.nomes && eRR.nomes[di]) || '' }; })
        : _buildMapping(destsRR, eRR.nomes, cfg.classificados, eRR.linhas);
      var parEmpilhado = _parReiRainhaMaisElim(cfg, re, {
        // quem entra na rodada de formação = os classificados da fase anterior
        type: 'previous_phase', fromPhaseOffset: 1,
        byGroupRank: perGroupRR, scope: perGroupRR ? 'per_group' : 'overall',
        qualifyMode: !!eRR.qualifyAll ? 'all' : (perGroupRR ? 'per_group' : 'overall'),
        qualifyQuantity: !!eRR.qualifyAll ? 'all' : 'top',
        qualifyTopN: cfg.classificados, mapping: mapClassif,
        // Rei/Rainha em escopo geral = ranking plano (mesma razão do ramo comum abaixo)
        flatOverall: (cfg.parceria === 'rei_rainha' && !perGroupRR)
      }, opts);
      _applyOpeningGroupRules(parEmpilhado[0], eRR.formationCategoryRules, true);
      phases.push(parEmpilhado[0]);   // formação
      phases.push(parEmpilhado[1]);   // eliminatória (lê a formação, fromPhaseOffset 1)
      if (opts.lateEnrollment) phases[0].lateEnrollment = opts.lateEnrollment;
      if (opts.newMatchups === true || opts.newMatchups === false) phases[0].newMatchups = opts.lateEnrollment === 'closed' ? false : opts.newMatchups;
      return { topLevel: top, phases: phases, cfg: cfg };
    }

    if (hasElimination) {
      var e = cfg.eliminatoria;
      // Escopo vem do TOGGLE (classifScope), não do nº de grupos: com 2+ grupos o org escolhe
      // por-grupo (melhores de cada) OU geral (tabela única). 1 grupo é sempre geral.
      //
      // ⭐ EXCEÇÃO REI/RAINHA DE RODADA ÚNICA — os grupos DE VERDADE são os do R/R.
      // `cfg.grupos` é o slider da Fase de Grupos e NÃO fala do Rei/Rainha: ele monta
      // grupos de 4 sozinho (a Confra tem `grupos:1` e 34 grupos na quadra). Como o
      // normalize ainda força `classifScope='overall'` quando `grupos===1`, a condição
      // acima dava SEMPRE falso no R/R — e a colocação dentro do grupo, que é a única
      // que existe ali, nunca era usada. Efeito medido na Confra: o motor pareava o
      // ranking GERAL plano (1º+2º do torneio) em vez de 1º+2º DE CADA GRUPO.
      //
      // Com UMA rodada o grupo é ESTÁVEL: a pessoa jogou os 3 jogos dela naquele grupo,
      // então "1º a 4º do grupo" é um fato, e Ouro = 1º+2º / Prata = 3º+4º sai direto dos
      // seletores que o organizador vê (Todos avançam + estratégia Performance + 2 linhas).
      // Com VÁRIAS rodadas os grupos rotacionam a cada sorteio e a colocação "dentro do
      // grupo" não significa nada — aí continua valendo o ranking geral plano.
      // [[project_formato_da_partida_por_fase]] · [[feedback_behavior_is_pure_function_of_config]]
      var _rrRodadaUnica = (cfg.parceria === 'rei_rainha') && (((cfg.rodadas || {}).n || 1) === 1);
      var perGroup = _rrRodadaUnica || ((isGroupRotation(cfg.parceria) || cfg.grupos > 1 || cfg.groupCategoryRules?.length > 0) && cfg.classifScope === 'per_group');
      var nLines = e.linhas;
      var dests = _lineDests(nLines);
      var topN = cfg.classificados;            // quantos classificam = valor do SLIDER
      var qAll0 = !!e.qualifyAll;              // "Todos" = atalho do slider no máximo
      // v4.4.x: quantos avançam vem do SLIDER (classificados). "Todos" (qualifyAll) NÃO é limitado
      // pelo número do slider — é o MÁXIMO (todos) → mapping com rankTo:999 (profundidade = todos
      // no motor, buildEntrantsByDest). Sem "Todos" → faixas do slider via _buildMapping.
      var defaultMapping = qAll0
        ? dests.map(function (dst, di) { return { dest: dst, rankFrom: 1, rankTo: 999, label: (e.nomes && e.nomes[di]) || '' }; })
        : _buildMapping(dests, e.nomes, topN, nLines);
      var mapping = _configuredMapping(e, dests, defaultMapping);
      // Origem: "formar" (indivíduos → duplas) só quando pontuação individual.
      var forma = (e.origem === 'formar' && scoreInd && isDupla);
      var elimFixedPairs = !!forma;            // forma duplas dos indivíduos
      // v4.4.38: a estratégia (performance/equilíbrio/sorteio) vale SEMPRE que há duplas —
      // formar (individuais) OU parear a chave (duplas fixas). Antes só valia ao formar.
      var elimPairing = (isDupla)
        ? ({ performance: 'top', equilibrio: 'balanced', sorteio: 'draw_among' }[e.formacao] || 'top')
        : 'top';
      var elimSeeding = ({ performance: 'seed', equilibrio: 'balanced', sorteio: 'draw' }[e.semeadura] || 'seed');
      var qAll = !!e.qualifyAll;
      var elimDupla = !!e.dupla; // v4.4.58: Dupla Eliminatória (repescagem)
      var p1 = Object.assign(_phaseBase(re), {
        kind: 'elimination', elimination: { bracketType: elimDupla ? 'double' : 'single' }, name: e.nome || 'Eliminatória',
        formatCode: elimDupla ? 'elim_dupla' : 'elim_simples',
        format: elimDupla ? 'Dupla Eliminatória' : 'Eliminatórias Simples',
        reiRainha: false, drawMode: 'sorteio', rounds: 1,
        /* ⛔ A política da chave acompanha TODA fase eliminatória que nasce daqui — as duas, e é por
         * isso que esta linha aparece duas vezes: a eliminatória de fase única e a que vem depois da
         * classificatória são materializadas em pontos diferentes. Deixar uma sem a política faria o
         * torneio de duas fases trocar de desenho no meio. */
        politicaDaChave: (e && e.politicaDaChave) || 'repescagem',   /* ver a nota da fase única */
        gruposCount: cfg.grupos, gruposClassified: cfg.classificados,
        source: {
          type: 'previous_phase', fromPhaseOffset: 1,
          byGroupRank: perGroup, scope: perGroup ? 'per_group' : 'overall',
          qualifyMode: qAll ? 'all' : (perGroup ? 'per_group' : 'overall'),
          qualifyQuantity: qAll ? 'all' : 'top', qualifyTopN: topN, mapping: mapping,
          lineAssignment: e.lineAssignment,
          bestNextByGroup: e.bestNextByGroup.count > 0 ? {
            count: e.bestNextByGroup.count, metric: e.bestNextByGroup.metric,
            dest: dests[e.bestNextByGroup.destIndex]
          } : null,
          // v4.4.x: Rei/Rainha em escopo GERAL → grupos rotativos de 4 = ranking geral é lista
          // plana → motor usa pool global (respeita o slider), sem degenerar pra por-grupo.
          flatOverall: (cfg.parceria === 'rei_rainha' && !perGroup)
        },
        fixedPairs: elimFixedPairs, pairingStrategy: elimPairing, bracketSeeding: elimSeeding,
        mapping: mapping, grandFinal: elimDupla ? e.grandFinal !== false : (nLines > 1 && e.grandFinal !== false),
        grandFinalPolicy: elimDupla ? (e.grandFinal !== false ? 'play' : 'separate') : null,
        grandFinalReset: e.grandFinalReset === true, thirdPlace: e.terceiro,
        finalSeriesBestOf: e.finalSeriesBestOf,
        lateEnrollment: _elimLE(e.lateEnrollment, opts), // inscrições durante a elim: herda a fase inicial por padrão
        newMatchups: _elimNM(e.newMatchups, opts, _elimLE(e.lateEnrollment, opts)),
        scoring: e.scoring || null,                      // formato da partida DESTA fase (null = herda t.scoring)
        drawManual: false,
        endDate: e.endDate || '', endTime: e.endTime || '',
        roundBounds: Array.isArray(e.roundBounds) ? e.roundBounds.slice() : []
      });
      // Quando cada grupo classifica exatamente um lado para uma chave própria,
      // os rótulos dos grupos e a ordem persistida deles definem a chave oficial.
      // Isso permite materializar a geometria antes de existir vencedor. Para
      // cortes maiores, a semeadura continua seguindo a configuração normal da fase.
      var officialCategories = Array.isArray(opts.categories) ? opts.categories.map(String) : [];
      var singlePerGroup = perGroup && mapping.length === 1 &&
        Number(mapping[0].rankFrom || 1) === 1 && Number(mapping[0].rankTo) === 1;
      if (singlePerGroup && officialCategories.length) {
        p1.officialGroupBracketOrder = officialCategories.slice();
      }
      phases.push(p1);
    }

    // A fase INICIAL (classificatória, onde há inscrição) honra o painel "Inscrições durante a
    // fase" (t.lateEnrollment). A eliminatória (fase 2) tem o SEU próprio valor
    // (cfg.eliminatoria.lateEnrollment), já compilado acima → cada fase gerencia a sua.
    if (opts.lateEnrollment) phases[0].lateEnrollment = opts.lateEnrollment;
    if (opts.newMatchups === true || opts.newMatchups === false) phases[0].newMatchups = opts.lateEnrollment === 'closed' ? false : opts.newMatchups;
    return { topLevel: top, phases: phases, cfg: cfg };
  }

  // Prévia conservadora de conversão, sem escrita. Só considera uma intenção
  // representável quando o compilador atual reproduz os campos estruturais
  // declarados; jogos e placares jamais participam desta saída.
  function translateLegacyTournament(tournament) {
    var t = tournament && typeof tournament === 'object' ? tournament : {};
    function blocked(reason) { return { ok: false, fmt2: null, derived: null, reason: reason }; }
    var sport = t.sport;
    if (typeof sport !== 'string' || !sport.trim()) return blocked('missing-sport');
    var rawSize = t.teamSize;
    if (rawSize !== 1 && rawSize !== 2 && rawSize !== '1' && rawSize !== '2') return blocked('invalid-teamSize');
    var teamSize = rawSize === 1 || rawSize === '1' ? 1 : 2;
    // Estas recusas precisam anteceder configFromTournament: normalize corrige
    // silenciosamente individual→dupla em esportes cujo preset exige dupla.
    var historicalSingles = teamSize === 1 && !allowsSingles(sport);
    var rule = (window.SPORT_RULES || {})[sport];
    if (teamSize === 2 && rule && rule.teamSize === 1) return blocked('doubles-not-supported-for-sport');
    var historicalMixed = completedMixedGroupOnly(t);
    if (t.enrollmentMode === 'misto' && !historicalMixed) return blocked('mixed-enrollment-not-representable');

    var required = ['format', 'teamSize', 'enrollmentMode', 'phases'];
    for (var i = 0; i < required.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(t, required[i]) || t[required[i]] == null) {
        return blocked('unverified-' + required[i]);
      }
    }
    if (!Array.isArray(t.phases) || !t.phases.length) return blocked('unverified-phases');

    try {
    var cfg = configFromTournament(t, sport, {
      historicalSinglesOverride: historicalSingles,
      completedMixedGroupOnly: historicalMixed
    });
    var derived = compileToPhases(cfg, {
      categories: t.combinedCategories || [],
      population: category=>window.ScoreplaceGroupAlternation?.population(t,category),
      sport: sport,
      resultEntry: t.resultEntry,
      lateEnrollment: t.lateEnrollment,
      newMatchups: t.newMatchups
    });
    function declared(object, key) {
      return !!object && Object.prototype.hasOwnProperty.call(object, key) && object[key] != null;
    }
    var hasCount = declared(t, 'gruposCount');
    var hasClassified = declared(t, 'gruposClassified');
    if (hasCount !== hasClassified) return blocked('unverified-gruposClassified');
    var compiledHasGroups = declared(derived.topLevel, 'gruposCount') ||
      declared(derived.topLevel, 'gruposClassified') ||
      declared(derived.phases[0], 'gruposCount') || declared(derived.phases[0], 'gruposClassified');
    var directElimination = t.format === 'Eliminatórias Simples' && t.phases.length === 1 &&
      t.phases[0] && t.phases[0].kind === 'elimination' && derived.phases.length === 1;
    var directSingleElim = !hasCount && !hasClassified && (teamSize === 2 || historicalSingles) &&
      directElimination && !compiledHasGroups;
    if (!hasCount) {
      if (!directElimination || compiledHasGroups) return blocked('unverified-gruposClassified');
    }
    if (directSingleElim) {
      function allowed(object, key, expected) {
        return !declared(object, key) || object[key] === expected;
      }
      if (!allowed(t, 'gruposCount', null) || !allowed(t, 'gruposClassified', null) ||
          !allowed(t, 'drawMode', 'sorteio') || !allowed(t, 'politicaDaChave', 'repescagem')) {
        return blocked('mismatch-top.directElimination');
      }
      var legacyPhase = t.phases[0];
      if (!allowed(legacyPhase, 'gruposCount', 4) || !allowed(legacyPhase, 'gruposClassified', 2) ||
          !allowed(legacyPhase, 'drawMode', 'sorteio') ||
          !allowed(legacyPhase, 'politicaDaChave', 'repescagem')) {
        return blocked('mismatch-phases.0.directElimination');
      }
      if (derived.topLevel.drawMode !== 'sorteio' || derived.phases[0].drawMode !== 'sorteio' ||
          derived.topLevel.politicaDaChave !== 'repescagem' ||
          derived.phases[0].politicaDaChave !== 'repescagem') {
        return blocked('mismatch-compiled.directElimination');
      }
    }
    var topFields = ['format', 'teamSize', 'drawMode', 'enrollmentMode', 'gruposClassified', 'gruposCount', 'teamCompetition'];
    if (historicalMixed) topFields.push('manualPairing', 'mixedPairingSeparated');
    var phaseFields = ['kind', 'formatCode', 'format', 'teamSize', 'drawMode', 'gruposClassified', 'gruposCount',
      'fixedPairs', 'classification', 'elimination', 'source', 'teamCompetition'];
    function same(left, right) {
      if (left === right) return true;
      if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
      if (Array.isArray(left) !== Array.isArray(right)) return false;
      var leftKeys = Object.keys(left).sort();
      var rightKeys = Object.keys(right).sort();
      if (leftKeys.length !== rightKeys.length) return false;
      for (var j = 0; j < leftKeys.length; j++) {
        if (leftKeys[j] !== rightKeys[j] || !same(left[leftKeys[j]], right[rightKeys[j]])) return false;
      }
      return true;
    }
    function compareFields(source, compiled, fields, prefix) {
      for (var j = 0; j < fields.length; j++) {
        var key = fields[j];
        if (directSingleElim && (key === 'gruposCount' || key === 'gruposClassified' || key === 'drawMode')) {
          var effective = key === 'gruposCount' ? 4 : key === 'gruposClassified' ? 2 : 'sorteio';
          var left = source[key] == null ? effective : source[key];
          var right = compiled[key] == null ? effective : compiled[key];
          if (!same(left, right)) return prefix + key;
          continue;
        }
        if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
        var actual = key === 'teamSize' && (source[key] === '1' || source[key] === '2')
          ? Number(source[key]) : source[key];
        if (!same(actual, compiled[key])) return prefix + key;
      }
      return null;
    }
    var mismatch = compareFields(t, derived.topLevel, topFields, 'top.');
    if (mismatch) return blocked('mismatch-' + mismatch);
    if (t.phases.length !== derived.phases.length) return blocked('mismatch-phases.length');
    for (var p = 0; p < t.phases.length; p++) {
      if (!t.phases[p] || typeof t.phases[p] !== 'object') return blocked('invalid-phase-' + p);
      mismatch = compareFields(t.phases[p], derived.phases[p], phaseFields, 'phases.' + p + '.');
      if (mismatch) return blocked('mismatch-' + mismatch);
    }
    return { ok: true, fmt2: derived.cfg, derived: { topLevel: derived.topLevel, phases: derived.phases }, reason: null };
    } catch (error) {
      return blocked('compile-error');
    }
  }

  window.FORMAT2 = {
    allowsSingles: allowsSingles,
    teamSizeFor: teamSizeFor,
    defaultConfig: defaultConfig,
    configFromTournament: configFromTournament,
    normalize: normalize,
    summary: summary,
    projectLegacyPhases: projectLegacyPhases,
    compileToPhases: compileToPhases,
    officialGroupOrderError:officialGroupOrderError,
    openingMatchOrderError:openingMatchOrderError,
    qualificationForCategory:qualificationForCategory,
    qualificationError:qualificationError,
    groupCrossError:groupCrossError,
    translateLegacyTournament: translateLegacyTournament,
    assessGroupSchedule: assessGroupSchedule,
    resolveTurnos: resolveTurnos,
    resolveGroupFormation: resolveGroupFormation,
    isGroupRotation:isGroupRotation,
    rotationRuleForCategory: rotationRuleForCategory,
    rotationTableError: rotationTableError,
    groupPlanForCategory: groupPlanForCategory,
    superEightVariant: superEightVariant
  };
})();
