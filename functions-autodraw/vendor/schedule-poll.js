/* tabela de cor ausente (teste headless) => devolve a cor crua, como antes da 2.0.94 */
if (typeof window !== 'undefined' && !window._spCor) window._spCor = function (c) { return c; };
// O mesmo botão é renderizado na chave e no dashboard, ativo ou aguardando rival.
// labelHtml vem somente de rótulos constantes/fragmentos já escapados; não passar dados do torneio.
window._spMatchActionButtonHtml = function (kind, labelHtml, onclick, opts) {
  opts = opts || {};
  var disabled = !!opts.disabled;
  var cls = 'btn btn-micro btn-shine' + (disabled ? '' : ' hover-lift') +
    ' sp-match-action sp-match-action--' + kind + (opts.extraClass ? ' ' + opts.extraClass : '');
  var type = (kind === 'group' || disabled) ? ' type="button"' : '';
  var action = disabled
    ? ' disabled title="' + opts.title + '" aria-label="' + opts.ariaLabel + '"'
    : ' onclick="' + onclick + '"';
  var style = opts.style ? ' style="' + opts.style + '"' : '';
  return '<button' + type + ' class="' + cls + '"' + action + style + '>' +
    (opts.iconHtml || '') + labelHtml + '</button>';
};
// schedule-poll.js — "Propor datas" (agendamento POR JOGO) — Frente F (v3.1.46)
// ⚠️ O botão se chamava "Combinar jogos" até a 2.0.75; o dono renomeou pra "Propor
// datas" porque o que ele faz é PROPOR data/hora — e porque agora há três origens pra
// uma data (estimativa do sistema, organizador, consenso), não só o "combinar" entre
// jogadores. Nomes internos (_sch*, m.schedule) ficaram como estão de propósito.
//
// Deixa os JOGADORES de cada confronto da RODADA ATUAL combinarem quando jogar,
// dentro da janela da rodada, e ao haver consenso AGENDAR o jogo (grava data/hora
// no próprio match). Usado em torneios sem data/hora fixa por jogo (ex.: Confra
// fase 1 = 1 rodada Liga até o próximo sorteio; fase 2 = eliminatória multi-dia).
//
// ── DECISÕES DO DONO (que moldam o design) ───────────────────────────────────
//  1. ESCOPO = POR JOGO: cada confronto; os 2 jogadores (4 nas duplas) combinam.
//  2. Janela em fase de ELIMINAÇÃO = endDate da fase/torneio, dividida pelo nº de
//     rodadas restantes; em LIGA = próximo sorteio devido (_nextOwedDrawMs).
//  3. CONSENSO + OK FINAL: cada jogador marca disponibilidade; ao convergir, cada
//     um dá um OK final na opção escolhida; quando TODOS confirmam a MESMA opção →
//     agenda (m.scheduledAt), aparece chip no card e a UI de combinar colapsa.
//
// ── MODELO DE DADOS (no MATCH, sem container em opinionPolls) ─────────────────
//  m.schedule = {
//    enabledAt,                          // ISO, set no 1º write (auditoria)
//    options: [
//      { id, kind:'date',   dateISO:'2026-07-02', time:'17:00', byUid },
//      { id, kind:'weekly', weekdays:[2,4], time:'17:00', byUid }  // 0=Dom..6=Sáb
//    ],
//    votes:    { [uid]: { [optId]: 1 | -1 } },           // posso (1) / não posso (-1)
//    dayVotes: { [uid]: { [optId]: { [wd]: 1 | -1 } } }, // voto POR DIA (opções weekly)
//    scheduledOptId, scheduledWd
//  }
//  Consenso: opção 'date' com TODOS = 1 agenda; opção 'weekly' agenda no 1º dia em
//  que TODOS votaram 1 (ocorrência mais próxima). Legado avail/confirms migra p/ votes.
//  m.scheduledAt = ISO   // espelho TOP-LEVEL — dirige o chip + estado colapsado
//  m.scheduledBy = uid
//
// Rules: matches/rounds/groups/rodadas já estão na allowlist isParticipantBracketDiff
// → SEM mudança de firestore.rules. Mesmo padrão save→confirma-ou-reverte de _opVote.
//
// Módulo NOVO (window._sch*), espelha o ESTILO de opinion-poll.js sem tocá-lo.
(function () {
  'use strict';
  var WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  var DAY = 86400000;
  var _schEdit = null; // { matchId, optId } — opção em edição inline

  function _esc(s) { return (window._safeHtml ? window._safeHtml(s) : String(s == null ? '' : s)); }
  function _attr(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }
  function _cu() { return window.AppStore && window.AppStore.currentUser; }
  function _rand() { return Math.floor(Math.random() * 1e6); }
  function _findT(tId) {
    if (typeof window._findTournamentById === 'function') return window._findTournamentById(tId);
    return window.AppStore && (window.AppStore.tournaments || []).find(function (x) { return String(x.id) === String(tId); });
  }
  // Promise do save — NUNCA engolir rejeição (classe do bug Confra).
  /* ⛔ QUEM GRAVA JOGO É O SERVIDOR. Até a 2.2.0 isto era `saveTournament(t)` — `.set(merge)`
   * no DOCUMENTO. Num torneio DIVIDIDO os jogos moram na subcoleção, onde o cliente não
   * escreve: a tela dizia "proposto", o card brilhava, e NADA persistia (medido no Confra em
   * 03/set/2026: 9 jogos com schedule, todos de agosto, zero depois da divisão). Mesma família
   * do buraco do link do grupo, mesma cura: a porta `setMatchSchedule`, idempotente por
   * operationId, que sabe onde cada jogo mora e espelha o grupo do Rei/Rainha.
   * [[project_dividir_exige_todo_escritor_ciente]] */
  var _SCH_OP_PREFIX = 'sch-op:';
  var _schOpMem = {};
  function _schUuidV4() {
    try {
      var c = window.crypto;
      if (c && typeof c.randomUUID === 'function') return c.randomUUID();
      if (c && typeof c.getRandomValues === 'function') {
        var b = new Uint8Array(16); c.getRandomValues(b);
        b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
        var h = []; for (var i = 0; i < 16; i++) h.push((b[i] + 0x100).toString(16).slice(1));
        return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' + h.slice(8, 10).join('') + '-' + h.slice(10, 16).join('');
      }
    } catch (e) {}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (ch) {
      var r = (Math.random() * 16) | 0; return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  }
  function _schOpKey(tId, ids) { return _SCH_OP_PREFIX + String(tId) + ':' + ids.join(','); }
  // o MESMO id enquanto a operação não confirmar: o retry sem sinal não grava duas vezes
  function _schOpIdPara(k) {
    try { var ss = window.sessionStorage; if (ss) { var v = ss.getItem(k); if (v) return v; var novo = _schUuidV4(); ss.setItem(k, novo); return novo; } } catch (e) {}
    if (!_schOpMem[k]) _schOpMem[k] = _schUuidV4();
    return _schOpMem[k];
  }
  function _schOpQueimar(k) { try { if (window.sessionStorage) window.sessionStorage.removeItem(k); } catch (e) {} delete _schOpMem[k]; }
  /* Persiste UM ou VÁRIOS jogos pela porta. O que vai é o ESTADO do jogo em memória
   * (schedule/scheduledAt/By/Kind); o servidor valida quem pode e onde grava. */
  function _persistJogos(t, jogos, espelharGrupo) {
    var DB = window.FirestoreDB;
    if (!DB || typeof DB._callFn !== 'function') return Promise.reject(new Error('FirestoreDB indisponível'));
    var lista = (jogos || []).filter(Boolean);
    if (!lista.length) return Promise.resolve({ ok: true, jogos: [] });
    var ids = lista.map(function (m) { return String(m.id); });
    var k = _schOpKey(t.id, ids);
    var payload = {
      tournamentId: String(t.id), sandbox: t.isSandbox === true,
      operationId: _schOpIdPara(k), espelharGrupo: !!espelharGrupo,
      jogos: lista.map(function (m) {
        return { matchId: String(m.id), schedule: m.schedule ? JSON.parse(JSON.stringify(m.schedule)) : null,
          scheduledAt: m.scheduledAt || null, scheduledBy: m.scheduledBy || null, scheduledKind: m.scheduledKind || null };
      })
    };
    try {
      return Promise.resolve(DB._callFn('setMatchSchedule', payload)).then(function (r) { _schOpQueimar(k); return r || {}; });
    } catch (e) { return Promise.reject(e); }
  }
  /* ⛔ O `|| isCreator(t)` SAIU (24/set/2026) e não fechou porta para ninguém — medido:
   * `isOrganizer` já devolve true para o criador por uid e para o dono do sandbox, e
   * `isCreator` é uid puro (dono do sandbox ou `creatorUid === uid`). Não existe caso em
   * que um diga sim e o outro não; o que existia eram DUAS respostas para a mesma
   * pergunta, que é como elas divergem depois. */
  function _isOrg(t) { return window._souOrganizador(t); }

  // ─── datas / formatação (BRT + fuso do torneio) ─────────────────────────────
  function _brtYmd(ms) {
    try { return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); }
    catch (e) { return new Date(ms).toISOString().slice(0, 10); }
  }

  // A agenda não pode escolher o dia a partir do relógio do aparelho. A mesma regra
  // do formulário de torneio resolve primeiro o local do evento; sem local, usa o
  // perfil de quem está agendando (organizador ou jogador). Não há fallback de UTC.
  function _schFuso(t) {
    var perfil = _cu() || {};
    try {
      if (window._venueGeo && typeof window._venueGeo.resolverFuso === 'function') {
        var r = window._venueGeo.resolverFuso(t || {}, perfil);
        if (r && r.tz) return r.tz;
      }
    } catch (e) {}
    // Perfis antigos podem não ter cidade/fuso. O calendário histórico do app usa
    // São Paulo; preservamos esse último recurso explícito, nunca o fuso do aparelho.
    return 'America/Sao_Paulo';
  }
  function _schYmdNoFuso(ms, t) {
    try { return new Date(ms).toLocaleDateString('en-CA', { timeZone: _schFuso(t) }); }
    catch (e) { return _brtYmd(ms); }
  }
  function _schHmNoFuso(ms, t) {
    try { return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: _schFuso(t) }); }
    catch (e) { return _brtHm(ms); }
  }
  // Converte parede local (YYYY-MM-DD HH:mm no fuso do torneio) em instante UTC.
  // Date.parse sem offset usaria o fuso do aparelho, que é precisamente o que não
  // pode decidir o horário de um torneio remoto.
  function _schMsNoFuso(ymd, hm, t) {
    if (window.ScoreplaceMatchDay && typeof window.ScoreplaceMatchDay.dayTimeMs === 'function') {
      return window.ScoreplaceMatchDay.dayTimeMs(ymd, hm, _schFuso(t));
    }
    var a = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    var b = String(hm || '').match(/^(\d{2}):(\d{2})$/);
    if (!a || !b) return NaN;
    var nominal = Date.UTC(+a[1], +a[2] - 1, +a[3], +b[1], +b[2]);
    try {
      var fmt = new Intl.DateTimeFormat('en-CA', { timeZone: _schFuso(t), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      var ps = fmt.formatToParts(new Date(nominal)), d = {};
      ps.forEach(function (x) { if (x.type !== 'literal') d[x.type] = x.value; });
      var noFusoComoUtc = Date.UTC(+d.year, +d.month - 1, +d.day, +d.hour, +d.minute);
      return nominal - (noFusoComoUtc - nominal);
    } catch (e) { return _ms(ymd, hm); }
  }
  function _fmtDateTime(iso) {
    try {
      var d = new Date(iso); if (isNaN(d.getTime())) return String(iso || '');
      var dd = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
      var hh = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
      return dd + ' às ' + hh;
    } catch (e) { return String(iso || ''); }
  }
  function _optLabel(o) {
    if (!o) return '';
    if (o.kind === 'date' && o.dateISO) {
      var p = String(o.dateISO).split('-');
      var dm = (p.length === 3) ? (p[2] + '/' + p[1]) : o.dateISO;
      return dm + (o.time ? ' às ' + o.time : '');
    }
    var days = (o.weekdays || []).slice().sort(function (a, b) { return a - b; }).map(function (w) { return WD[w] || '?'; }).join('+');
    return days + (o.time ? ' ' + o.time : '');
  }

  // ─── janela da rodada atual ───────────────────────────────────────────────────
  // Liga: até o próximo sorteio devido. Elim/Grupos/Monarch: divide [agora→endDate]
  // pelo nº de rodadas restantes.
  window._schWindow = function (t) {
    var now = Date.now();
    var endMs = null;
    try {
      // Janela é comportamento da FASE atual, não do rótulo histórico do torneio.
      // Em classificatória usa o próximo sorteio; em eliminatória usa a janela da fase.
      var isLiga = t && (typeof window._faseCorrenteEhLiga === 'function'
        ? window._faseCorrenteEhLiga(t)
        : (t.format === 'Liga' || t.format === 'Ranking'));
      if (isLiga && typeof window._nextOwedDrawMs === 'function') {
        endMs = window._nextOwedDrawMs(t, now);
      }
      if (endMs == null) {
        // endDate da fase atual (multi-fase) ou do torneio
        var cur = (t && t.currentPhaseIndex) || 0;
        var pcfg = (t && Array.isArray(t.phases) && t.phases[cur]) || {};
        var endStr = pcfg.endDate || (t && t.endDate) || '';
        var endTime = pcfg.endTime || (t && t.endTime) || '23:59';
        var phaseEndMs = null;
        if (endStr) {
          var s = String(endStr); if (s.indexOf('T') !== -1) s = s.split('T')[0];
          var pe = new Date(s + 'T' + endTime + ':00-03:00').getTime();
          if (!isNaN(pe)) phaseEndMs = pe;
        }
        if (phaseEndMs != null && phaseEndMs > now) {
          // divide pelos rounds restantes (cross-formato via o adapter canônico)
          var remaining = 1;
          try {
            var ur = (typeof window._getUnifiedRounds === 'function') ? window._getUnifiedRounds(t) : { columns: [] };
            var cols = (ur && ur.columns) || [];
            var done = cols.filter(function (c) { return c && c.status === 'done'; }).length;
            remaining = Math.max(1, cols.length - done);
          } catch (e2) { remaining = 1; }
          var band = (phaseEndMs - now) / remaining;
          endMs = Math.min(phaseEndMs, now + band);
        } else if (phaseEndMs != null) {
          endMs = phaseEndMs; // já passou — deixa o usuário ver, mas no passado
        }
      }
    } catch (e) { endMs = null; }
    if (endMs == null || isNaN(endMs)) endMs = now + 14 * DAY; // fallback 14 dias
    var startMs = now;
    if (t && t.lastAutoDrawAt) { var la = new Date(t.lastAutoDrawAt).getTime(); if (!isNaN(la) && la < now) startMs = la; }
    return { startMs: startMs, endMs: Math.max(endMs, now + 60000) };
  };

  // ─── rodada atual (cross-formato) ──────────────────────────────────────────────
  function _filterPlayable(matches) {
    return (matches || []).filter(function (m) {
      if (!m) return false;
      if (m.isBye || m.isSitOut) return false;
      var a = m.p1, b = m.p2;
      if (a === 'BYE' || b === 'BYE' || a === 'TBD' || b === 'TBD') return false;
      if (!a || !b) return false;
      return true;
    });
  }
  window._schCurrentRoundMatches = function (t) {
    var empty = { round: null, matches: [], col: null };
    if (!t) return empty;
    var ur = (typeof window._getUnifiedRounds === 'function') ? window._getUnifiedRounds(t) : null;
    var cols = (ur && ur.columns) || [];
    if (!cols.length) return empty;
    var col = null;
    for (var i = cols.length - 1; i >= 0; i--) { if (cols[i] && cols[i].status !== 'done') { col = cols[i]; break; } }
    if (!col) col = cols[cols.length - 1];
    return { round: col.round, matches: _filterPlayable(col.matches), col: col };
  };

  // ⭐ 2.1.98 — O QUE LIBERA OS BOTÕES DO CARD É A DUPLA DEFINIDA, NÃO A RODADA.
  // Ordem do dono (02/set/2026): _"os botões têm que aparecer no jogo (todos os botões)
  // assim que tem as duplas definidas. assim a r3 pode começar em alguns jogos mesmo
  // antes de terminar a r2 — se não dependerem de repescagem"_.
  //
  // ⛔ O QUE ISTO SUBSTITUI, E POR QUE: o gate era `_schIsCurrentRoundMatch`, que perguntava
  // "este jogo está na coluna da rodada atual?". Medido no navegador, em PRODUÇÃO, na Confra
  // (02/set/2026): `_schCurrentRoundMatches` devolvia a coluna da FASE 1 (`status: done`,
  // 105 jogos) porque `_getUnifiedRounds` não monta coluna nenhuma para a chave
  // gold/silver/bronze da Fase 2. Consequência medida: 0 dos 99 jogos da Fase 2 passavam no
  // gate, e NENHUM participante via "📅 Propor datas" nem "💬 Criar grupo dos jogos". O
  // organizador via, porque furava o gate por `_isOrg` — foi por isso que só o participante
  // reclamou. Pela regra nova, os mesmos 99 jogos dão 35 liberados: exatamente a R1, que é
  // o que se está jogando.
  //
  // Este predicado estrito continua necessário para CONFIRMAR consenso: todos os votos
  // de uma dupla só não podem marcar a data enquanto o adversário ainda é TBD.
  // Preparar a partida (propor datas/criar grupo) usa _schPodePrepararJogo abaixo.
  //
  // Não usar este gate estrito para renderizar os chips: ambos compartilham
  // _schPodePrepararJogo, fonte única, sem cópia em wa-group.js.
  function _schJogoLiberado(t, m) {
    if (!m) return false;
    if (m.isBye || m.isSitOut) return false;
    var a = m.p1, b = m.p2;
    return !!(a && b && a !== 'TBD' && b !== 'TBD' && a !== 'BYE' && b !== 'BYE');
  }
  window._schJogoLiberado = _schJogoLiberado;

  // A organização pode preparar data e grupo até com ambos os lados pendentes
  // (final/3º lugar). Jogadores só podem fazê-lo após entrar no confronto.
  // Consenso e placar continuam exigindo os dois lados definidos.
  function _schPodePrepararJogo(t, m) {
    if (!m || m.isBye || m.isSitOut || m.winner || m.wo || m.completedAt || m.resultAt ||
        (m.pendingResult && m.pendingResult.proposedAt)) return false;
    if (typeof window._schPartidaImovel === 'function' && window._schPartidaImovel(m)) return false;
    // BYE pode chegar como rótulo do slot mesmo sem isBye no registro legado.
    if (m.p1 === 'BYE' || m.p2 === 'BYE') return false;
    function conhecido(v) { return !!(v && v !== 'TBD' && v !== 'BYE'); }
    return conhecido(m.p1) || conhecido(m.p2) || _schEhAdmin(t, _cu());
  }
  window._schPodePrepararJogo = _schPodePrepararJogo;
  function _schKnownSides(m) {
    function side(key) {
      var label = String(m && m[key] || '').trim();
      if (!label || label === 'TBD' || label === 'BYE') return '';
      var ids = typeof window._slotUids === 'function' ? window._slotUids(m, key).filter(Boolean).map(String).sort() : [];
      return ids.length ? 'uid:' + ids.join('|') : 'label:' + label;
    }
    return { p1: side('p1'), p2: side('p2') };
  }
  function _schKnownSidesValid(stamp, m) {
    if (!stamp) return true; // legado sem carimbo continua legível
    var now = _schKnownSides(m);
    function valid(saved, current, side) {
      // Se o helper de UIDs não carregou, um rótulo não prova que a dupla
      // mudou. Preservar os votos locais e deixar o servidor validar o UID.
      if (typeof window._slotUids !== 'function' && saved &&
          saved.indexOf('uid:') === 0 && current.indexOf('label:') === 0) return true;
      // O mesmo guest ganhou UID sem sair da vaga: conserva a conversa e votos
      // quando o nome do MESMO slot continua igual. Outro nome invalida.
      if (saved && saved.indexOf('label:') === 0 && current.indexOf('uid:') === 0 &&
          saved.slice(6).trim().toLocaleLowerCase('pt-BR') ===
            String(m && m[side] || '').trim().toLocaleLowerCase('pt-BR')) return true;
      return !saved || saved === current;
    }
    return valid(stamp.p1, now.p1, 'p1') && valid(stamp.p2, now.p2, 'p2');
  }
  window._schKnownSidesValid = _schKnownSidesValid;

  // ─── uids dos jogadores do match (singles + duplas + monarch) ──────────────────
  // IDENTIDADE = uid DO SLOT, nunca o nome. Isto já foi "procurar em t.participants
  // quem se chama assim" e era um BUG SILENCIOSO E TOTAL: o save do torneio passa
  // por `identity-core._stripUidEntryNames`, que REMOVE o nome de toda entrada cujo
  // uid resolve — então em torneio real NENHUM nome resolve e a função devolvia []
  // pra todo jogo. Medido no Confra (03/ago/2026): 111 entradas, 111 com uid, ZERO
  // com nome → 81 jogos com uids=[] . Consequências que isso causou de verdade:
  //   · _schGroupMatches viu os 27 grupos com a MESMA chave (vazia) e tratou os 81
  //     jogos como irmãos → o link do grupo de WhatsApp da Raquel foi espelhado no
  //     torneio inteiro (a Catia clicava em "Abrir grupo" e caía no grupo dela);
  //   · _schTrySchedule exige uids.length >= 2 → o consenso da enquete NUNCA fechava;
  //   · _notifyOthers/_schNotifyScheduled não avisavam ninguém.
  // O dado certo sempre esteve gravado: team1Uids/team2Uids (81 de 81 no Confra).
  // Ver [[project_uid_identity_canon_locked]] e [[project_match_slot_uid_identity]].
  function _schMatchUids(t, m) {
    if (!t || !m) return [];
    var out = {};
    var slot = (typeof window._slotUids === 'function') ? window._slotUids : null;
    if (slot) {
      slot(m, 'p1').forEach(function (u) { if (u) out[u] = 1; });
      slot(m, 'p2').forEach(function (u) { if (u) out[u] = 1; });
    }
    if (Object.keys(out).length) return Object.keys(out);
    // Fallback por NOME — só pra doc legado que ainda guarda nome na entrada (o
    // strip é do save; docs anteriores a ele existem). Jogador fictício não tem uid
    // e continua fora, que é o certo: quem não tem conta não é notificado nem vira
    // chave de grupo.
    var parts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
    var allUids = (typeof window._participantUids === 'function') ? window._participantUids : function (p) { return p && p.uid ? [p.uid] : []; };
    function addByName(nm) {
      if (!nm || nm === 'TBD' || nm === 'BYE') return;
      var pp = parts.find(function (p) { return typeof p === 'object' && (p.displayName || p.name || '') === nm; });
      if (pp) allUids(pp).forEach(function (u) { if (u) out[u] = 1; });
    }
    if (m.isMonarch) {
      (Array.isArray(m.team1) ? m.team1 : []).forEach(addByName);
      (Array.isArray(m.team2) ? m.team2 : []).forEach(addByName);
    } else { addByName(m.p1); addByName(m.p2); }
    return Object.keys(out);
  }
  function _schUserIsPlayer(t, m, user) {
    if (!user) return false;
    if (typeof window._userTeamInMatch === 'function' && window._userTeamInMatch(t, m, user) > 0) return true;
    return !!(user.uid && _schMatchUids(t, m).indexOf(user.uid) !== -1);
  }
  // Exposto pro wa-group.js — ver nota em _schJogoLiberado.
  window._schMatchUids = _schMatchUids;
  window._schUserIsPlayer = _schUserIsPlayer;

  // Unidade de descanso da agenda. Em torneio por equipes, p1/p2 são as
  // duplas que representam os times; em torneios comuns, os uids de cada lado
  // são a identidade mais estável. O fallback por rótulo mantém a regra também
  // nos rascunhos e dados legados, que ainda não têm uid.
  function _schMatchRestUnits(m) {
    if (!m) return [];
    var slot = (typeof window._slotUids === 'function') ? window._slotUids : null;
    function sideKey(side, fallback) {
      var ids = slot ? slot(m, side).filter(Boolean).slice().sort() : [];
      if (ids.length) return 'uids:' + ids.join('|');
      var label = String(fallback || '').trim();
      return label && label !== 'TBD' && label !== 'BYE' ? 'side:' + label : '';
    }
    var left = sideKey('p1', m.p1 || (m.team1Obj && (m.team1Obj.displayName || m.team1Obj.name)));
    var right = sideKey('p2', m.p2 || (m.team2Obj && (m.team2Obj.displayName || m.team2Obj.name)));
    return [left, right].filter(Boolean);
  }

  // ─── PORTA ÚNICA: quem pode MEXER na agenda de um jogo (2.1.7) ────────────────
  // Ordem do dono (25/ago/2026): _"o botão de propor agenda deve aparecer em cada grupo
  // para os membros do grupo apenas e para os organizadores (o botão de todos os grupos)…
  // a ideia é o organizador poder colocar a data pelos participantes"_.
  //
  // ⚠️ ESTA FUNÇÃO EXISTE PORQUE A REGRA JÁ TINHA SIDO REIMPLEMENTADA — e as duas
  // cópias divergiram em silêncio. O comentário logo acima de _schJogoLiberado
  // manda o contrário: _"o gate de quem vê os dois TEM que ser o mesmo — fonte única
  // aqui, nunca reimplementado lá"_. Mesmo assim, quando o dono pediu o chip do
  // WhatsApp pro organizador (2.0.57/2.0.60), a exceção nasceu SÓ do lado do
  // wa-group.js (`_podeGerirJogo` + o furo do gate de rodada), e o irmão "Propor
  // datas" ficou com o gate de jogador intacto. Resultado medido no Confra: dos 35
  // grupos, o dono joga em 1 — e esse 1 já estava todo decidido. Ou seja, NÃO EXISTIA
  // grupo nenhum onde o botão aparecesse pra ele. Agora os dois entram por aqui.
  //
  // ⛔ CO-ORGANIZADOR TEM O MESMO PODER DO ORGANIZADOR — por isso `_isUserOrgOrCoHost`
  // (creatorUid OU coHosts ativo, só por uid), nunca uma comparação com `creatorUid`.
  // Ver [[project_cohost_same_power_as_organizer]].
  function _schEhAdmin(t, user) {
    return !!(user && user.uid && typeof window._isUserOrgOrCoHost === 'function' &&
              window._isUserOrgOrCoHost(t, user));
  }
  // Quem pode PROPOR/DEFINIR a data: quem joga o confronto, ou quem organiza o torneio.
  function _schPodeGerirJogo(t, m, user) {
    if (!user || !user.uid) return false;
    return !!(_schUserIsPlayer(t, m, user) || _schEhAdmin(t, user));
  }
  window._schEhAdmin = _schEhAdmin;
  window._schPodeGerirJogo = _schPodeGerirJogo;

  // ─── A ORDEM DOS GRUPOS NA TELA: quem joga primeiro, aparece primeiro (2.1.8) ──
  // Ordem do dono (27/ago/2026): _"os grupos devem ser mostrados em ordem cronológica
  // mostrando primeiro os proximos eventos (jogos) e depois os já realizados em ordem
  // alfabetica dos grupos e depois os sem data/hora definida tambem em ordem alfabetica"_.
  //
  // Três baldes, nesta ordem:
  //   0 · TEM data e ainda tem jogo pendente → cronológico (o mais cedo primeiro)
  //   1 · REALIZADO (todos os jogos decididos) → alfabético
  //   2 · sem data e não realizado            → alfabético
  //
  // ⚠️ "Realizado" é JOGO DECIDIDO, não hora que passou — decisão do dono, e ela tem
  // consequência prática: um grupo marcado pras 14h que às 15h ninguém jogou continua no
  // balde 0, e a ordem cronológica o joga pro TOPO. É onde o organizador precisa vê-lo.
  // Pelo outro critério (hora passou = realizado) o grupo atrasado afundaria no meio dos
  // concluídos — exatamente o que ele não pode deixar de ver.
  //
  // ⚠️ O horário ≈ESTIMADO conta como data (decisão do dono). É a data que a pessoa vê na
  // tela; ordenar por outra coisa mostraria uma grade que não bate com o que está escrito.
  // Efeito: em torneio de até 3 dias, onde `_schAplicarGrade` carimba todo jogo, o balde 2
  // nasce vazio e a tela inteira fica cronológica.
  //
  // ⛔ O "SEU GRUPO" CONTINUA NO TOPO, fora destes baldes (v0.16.88, pedido do dono, e
  // reconfirmado agora). Por isso a ordem entra como CRITÉRIO SECUNDÁRIO nos 3 call sites
  // — nunca substituindo o `me` que já estava lá.
  function _schGrupoMatches(g) {
    if (!g) return [];
    if (Array.isArray(g.matches) && g.matches.length) return g.matches;
    var out = [];
    (Array.isArray(g.rounds) ? g.rounds : []).forEach(function (r) {
      if (r && Array.isArray(r.matches)) r.matches.forEach(function (m) { out.push(m); });
    });
    return out;
  }
  // Chave de ordenação de UM grupo: { balde, ms, nome }.
  function _schGrupoAgenda(g) {
    var jogaveis = _schGrupoMatches(g).filter(function (m) { return m && !m.isBye && !m.isSitOut; });
    var nome = String((g && g.name) || '');
    if (!jogaveis.length) return { balde: 2, ms: Infinity, nome: nome };
    var realizado = jogaveis.every(function (m) { return !!m.winner; });
    var quando = Infinity;
    jogaveis.forEach(function (m) {
      if (!m.scheduledAt) return;
      var ms = new Date(m.scheduledAt).getTime();
      if (!isNaN(ms) && ms < quando) quando = ms;   // o grupo vale pelo seu jogo MAIS CEDO
    });
    if (realizado) return { balde: 1, ms: quando, nome: nome };
    return { balde: (quando === Infinity) ? 2 : 0, ms: quando, nome: nome };
  }
  // "Grupo 2" antes de "Grupo 10" — alfabético ingênuo poria o 10 primeiro.
  function _cmpNome(a, b) {
    try { return String(a).localeCompare(String(b), 'pt-BR', { numeric: true, sensitivity: 'base' }); }
    catch (e) { return String(a) < String(b) ? -1 : (String(a) > String(b) ? 1 : 0); }
  }

  /* ── A ORDEM DO SORTEIO É O CICLO DO NOME, NÃO O ALFABETO (2.1.31) ─────────────
   * Correção do dono, em duas etapas. Primeiro: _"a ordem alfabética que está aparecendo
   * os jogos concluídos não deveria ser isso... a ordem certa seria a2 depois do z, então
   * não é alfabética, é ordem do sorteio/formação dos grupos"_. Depois, vendo o
   * resultado: _"B, C, A2 seria a ordem correta"_.
   *
   * ⭐ É essa segunda frase que fecha a regra, e ela NÃO é o índice do array: se fosse,
   * num sorteio entregue como A, B, Z, A2, C a resposta seria B, A2, C. Ele disse
   * B, C, A2 — ou seja, o que manda é o CICLO do nome.
   *
   * O sorteio batiza os grupos A, B, C… Z e, quando acabam as letras, recomeça em
   * A2, B2… Então o nome carrega DUAS informações: a letra e a volta. A ordem de
   * formação é (volta, letra) — toda a 1ª volta antes de qualquer grupo da 2ª.
   * ⛔ O alfabético lê "A2" como vizinho de "A" e enfia a 2ª volta no meio da 1ª.
   *
   * ⚠️ Nome que não segue o padrão (numérico, "Grupo 10", rótulo livre) NÃO é forçado
   * aqui: cai no `_cmpNome`, que já resolve numérico direito. Inventar ordem pra nome
   * que não tem a forma seria pior que o alfabético — seria arbitrário. */
  function _voltaDoGrupo(nome) {
    // pega o ÚLTIMO token do nome ("Grupo A2" → "A2"; "A2" → "A2")
    var tok = String(nome == null ? '' : nome).trim().split(/\s+/).pop() || '';
    var m = /^([A-Za-z]+)(\d*)$/.exec(tok);
    if (!m) return null;                                  // não tem a forma: quem decide é _cmpNome
    return { letra: m[1].toUpperCase(), volta: m[2] ? parseInt(m[2], 10) : 1 };
  }
  function _cmpFormacao(a, b) {
    var x = _voltaDoGrupo(a), y = _voltaDoGrupo(b);
    if (!x || !y) return _cmpNome(a, b);
    if (x.volta !== y.volta) return x.volta - y.volta;    // toda a 1ª volta antes da 2ª
    return x.letra < y.letra ? -1 : (x.letra > y.letra ? 1 : 0);
  }
  // Ordena QUALQUER lista de grupos (ou de wrappers em volta deles). Decorate-sort: a
  // chave sai UMA vez por grupo, não a cada comparação — com 35 grupos são 35 leituras
  // em vez de ~360, e o dono está com prioridade em desempenho.
  //   opts.grupo(item) → o grupo dentro do item (default: o próprio item)
  //   opts.meu(grupo)  → true pro grupo de quem está olhando (vai pro topo)
  //   opts.organizador → true pra quem ORGANIZA: outra ordem inteira (ver abaixo)
  /* ── DUAS ORDENS, PORQUE SÃO DUAS PERGUNTAS DIFERENTES (2.1.31) ─────────────────
   * Ordem do dono (28/ago/2026): _"a ordem dos jogos no detalhe do torneio para os
   * participantes deve aparecer como está e para os organizadores deveria aparecer
   * primeiro os pendentes na ordem do sorteio/formação dos grupos e depois os
   * realizados"_.
   *
   * QUEM JOGA pergunta "quando é o meu jogo?" → agenda: o seu grupo, depois o que tem
   * data pela ordem do relógio, depois o resto. É a ordem de hoje e ela FICA.
   * QUEM ORGANIZA pergunta "o que falta fechar?" → os PENDENTES primeiro, e na ordem em
   * que os grupos foram formados — porque é assim que ele percorre a quadra.
   *
   * ⛔ E A ORDEM DO SORTEIO NÃO É ALFABÉTICA. Correção do próprio dono: _"a ordem certa
   * seria a2 depois do z, então não é alfabética, é ordem do sorteio/formação dos
   * grupos"_. Os nomes ciclam A…Z e recomeçam em A2…, então `_cmpNome` põe A2 logo
   * depois de A1 — no meio da lista, longe de onde o grupo realmente nasceu. A ordem de
   * formação é o ÍNDICE DE CHEGADA (`i`), que é como o array vem do sorteio.
   * ⚠️ Por isso `i` é o desempate do organizador e NÃO `_cmpNome`: nome é rótulo, não
   * ordem. [[project_classificacao_nao_balanca_entrada_canonica]] é a mesma lição.
   *
   * ⛔ E o "meu grupo primeiro" NÃO vale pro organizador: ele contradiria o pedido —
   * um grupo REALIZADO dele subiria acima dos pendentes, que é justo o que ele quer ver
   * primeiro. Quem organiza está olhando o torneio, não o próprio jogo. */
  window._schOrdenarGrupos = function (arr, opts) {
    if (!Array.isArray(arr)) return [];
    opts = opts || {};
    var pegaG = opts.grupo || function (x) { return x; };
    var ehMeu = opts.meu || function () { return false; };
    var org = !!opts.organizador;
    return arr.map(function (item, i) {
      var g = pegaG(item);
      var k = _schGrupoAgenda(g);
      return { item: item, i: i, me: ehMeu(g) ? 0 : 1, balde: k.balde, ms: k.ms, nome: k.nome };
    }).sort(function (x, y) {
      if (org) {
        // balde 1 = REALIZADO. Pendente é tudo o mais (com data ou sem).
        var fx = x.balde === 1 ? 1 : 0, fy = y.balde === 1 ? 1 : 0;
        if (fx !== fy) return fx - fy;                    // pendentes primeiro
        // e na ordem do SORTEIO: A…Z, depois A2…Z2, e assim segue (ordem do dono).
        var cf = _cmpFormacao(x.nome, y.nome);
        return cf || (x.i - y.i);                         // estável: empate mantém a ordem
      }
      if (x.me !== y.me) return x.me - y.me;             // ⛔ o SEU grupo primeiro, sempre
      if (x.balde !== y.balde) return x.balde - y.balde;
      if (x.balde === 0 && x.ms !== y.ms) return x.ms - y.ms;  // cronológico só no balde 0
      var c = _cmpNome(x.nome, y.nome);
      return c || (x.i - y.i);                            // estável: empate mantém a ordem
    }).map(function (o) { return o.item; });
  };
  window._schGrupoAgenda = _schGrupoAgenda;

  function _schFindMatch(t, matchId) {
    var all = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : (Array.isArray(t.matches) ? t.matches : []);
    return (all || []).find(function (m) { return m && String(m.id) === String(matchId); }) || null;
  }
  window._schFindMatch = _schFindMatch;
  function _ensureSchedule(m) {
    // A proposta segue quando um slot TBD é preenchido; uma dupla já conhecida
    // TROCADA não herda votos/data do confronto anterior. O próximo save cria
    // a enquete nova no mesmo jogo canônico, com carimbo atualizado no servidor.
    if (m.schedule && !_schKnownSidesValid(m.schedule.knownSides, m)) {
      m.schedule = null; delete m.scheduledAt; delete m.scheduledBy; delete m.scheduledKind;
    }
    if (!m.schedule || typeof m.schedule !== 'object') m.schedule = { options: [], votes: {}, dayVotes: {} };
    var s = m.schedule;
    var currentSides = _schKnownSides(m);
    // Nunca degradar um carimbo por UID para rótulo porque o helper não estava
    // disponível neste render. Na gravação, a Function reconcilia o snapshot fresco.
    s.knownSides = {
      p1: (typeof window._slotUids !== 'function' && s.knownSides && String(s.knownSides.p1 || '').indexOf('uid:') === 0 && currentSides.p1.indexOf('label:') === 0) ? s.knownSides.p1 : currentSides.p1,
      p2: (typeof window._slotUids !== 'function' && s.knownSides && String(s.knownSides.p2 || '').indexOf('uid:') === 0 && currentSides.p2.indexOf('label:') === 0) ? s.knownSides.p2 : currentSides.p2
    };
    if (!Array.isArray(s.options)) s.options = [];
    // A Function legada serializa weekdays como texto. O painel e o consenso
    // comparam dias numéricos; normalize antes de usar propostas persistidas.
    s.options.forEach(function(o) { if (o && o.kind === 'weekly' && Array.isArray(o.weekdays)) o.weekdays = o.weekdays.map(Number).filter(function(w) { return Number.isInteger(w) && w >= 0 && w <= 6; }); });
    if (!s.votes || typeof s.votes !== 'object') s.votes = {};
    if (!s.dayVotes || typeof s.dayVotes !== 'object') s.dayVotes = {};
    // migração legado: avail (posso) → votes ; confirms vira voto posso na opção
    if (s.avail && typeof s.avail === 'object') {
      Object.keys(s.avail).forEach(function (u) { (s.avail[u] || []).forEach(function (oid) { (s.votes[u] = s.votes[u] || {})[oid] = 1; }); });
      delete s.avail;
    }
    if (s.confirms && typeof s.confirms === 'object') {
      Object.keys(s.confirms).forEach(function (u) { var oid = s.confirms[u]; if (oid) (s.votes[u] = s.votes[u] || {})[oid] = 1; });
      delete s.confirms;
    }
    if (!s.enabledAt) s.enabledAt = new Date().toISOString();
    return s;
  }

  // Resolve a opção escolhida → ISO concreto pra m.scheduledAt.
  function _schResolveISO(opt, t) {
    if (!opt) return '';
    if (opt.kind === 'date' && opt.dateISO) {
      var d = new Date(opt.dateISO + 'T' + (opt.time || '12:00') + ':00-03:00');
      return isNaN(d.getTime()) ? '' : d.toISOString();
    }
    // weekly → próxima ocorrência do menor weekday dentro da janela (descritor
    // recorrente fica na option só pra exibição).
    var win = window._schWindow(t);
    var wds = (opt.weekdays || []).slice().sort(function (a, b) { return a - b; });
    if (!wds.length) return '';
    var tp = String(opt.time || '12:00').split(':');
    var hh = ('0' + (parseInt(tp[0], 10) || 0)).slice(-2), mm = ('0' + (parseInt(tp[1], 10) || 0)).slice(-2);
    for (var i = 0; i < 28; i++) {
      var ms = win.startMs + i * DAY;
      var ymd = _brtYmd(ms);
      var wd = new Date(ymd + 'T12:00:00-03:00').getDay(); // weekday em BRT
      if (wds.indexOf(wd) !== -1) {
        var d2 = new Date(ymd + 'T' + hh + ':' + mm + ':00-03:00');
        if (!isNaN(d2.getTime()) && d2.getTime() >= win.startMs) return d2.toISOString();
      }
    }
    return '';
  }

  // Resolve a próxima ocorrência de um weekday específico (BRT) dentro da janela.
  function _schResolveDayISO(time, wd, t) {
    var win = window._schWindow(t);
    var tp = String(time || '12:00').split(':');
    var hh = ('0' + (parseInt(tp[0], 10) || 0)).slice(-2), mm = ('0' + (parseInt(tp[1], 10) || 0)).slice(-2);
    for (var i = 0; i < 28; i++) {
      var ymd = _brtYmd(win.startMs + i * DAY);
      var d = new Date(ymd + 'T12:00:00-03:00').getDay();
      if (d === wd) {
        var d2 = new Date(ymd + 'T' + hh + ':' + mm + ':00-03:00');
        if (!isNaN(d2.getTime()) && d2.getTime() >= win.startMs) return d2.toISOString();
      }
    }
    return '';
  }

  // Consenso: TODOS os uids votaram "posso" (1) na MESMA opção (ou no MESMO dia, p/
  // weekly) → agenda na ocorrência mais próxima. Roda DENTRO do voto, ANTES do save
  // → escrita atômica. Retorna true se fechou agora.
  function _schTrySchedule(t, m) {
    // Proposta pode nascer antes do rival; consenso NÃO. Em dupla, os dois UIDs
    // do lado conhecido já somam 2 e antes fechavam falsamente a votação.
    if (!_schJogoLiberado(t, m)) return false;
    var uids = _schMatchUids(t, m);
    if (uids.length < 2) return false;
    var s = m.schedule || {}; var votes = s.votes || {}, dayVotes = s.dayVotes || {};
    var opts = s.options || [];
    for (var k = 0; k < opts.length; k++) {
      var o = opts[k];
      if (o.kind === 'date') {
        if (uids.every(function (u) { return (votes[u] || {})[o.id] === 1; })) {
          var iso = _schResolveISO(o, t);
          if (iso) { s.scheduledOptId = o.id; s.scheduledWd = null; m.scheduledAt = iso; m.scheduledBy = (_cu() || {}).uid || ''; m.scheduledKind = 'consensus'; _schMirrorToGroup(t, m); return true; }
        }
      } else {
        var wds = (o.weekdays || []).slice().sort(function (a, b) { return a - b; });
        var best = null, bestWd = null;
        wds.forEach(function (wd) {
          if (!uids.every(function (u) { return (((dayVotes[u] || {})[o.id]) || {})[wd] === 1; })) return;
          var di = _schResolveDayISO(o.time, wd, t);
          if (di && (!best || di < best)) { best = di; bestWd = wd; }
        });
        if (best) { s.scheduledOptId = o.id; s.scheduledWd = bestWd; m.scheduledAt = best; m.scheduledBy = (_cu() || {}).uid || ''; m.scheduledKind = 'consensus'; _schMirrorToGroup(t, m); return true; }
      }
    }
    return false;
  }
  // Rei/Rainha: ao combinar (ou desfazer) o m0, espelha o scheduledAt nos outros
  // jogos do grupo — os 3 jogos acontecem na mesma data. No-op fora de modo grupo.
  function _schMirrorToGroup(t, m0) {
    if (!_schGroupMode || String(m0.id) !== _schGroupMode) return;
    _schGroupMatches(t, m0).forEach(function (sm) {
      if (sm && sm !== m0) { sm.scheduledAt = m0.scheduledAt; sm.scheduledBy = m0.scheduledBy; sm.scheduledKind = m0.scheduledKind; }
    });
  }

  // ─── notificações (level fundamental) ──────────────────────────────────────────
  function _schKickoffData(t, m) {
    return {
      type: 'schedule', tournamentId: String(t.id), tournamentName: t.name || '', matchId: m.id,
      title: '📅 Combine seu jogo',
      message: 'Combine com o adversário quando jogar "' + (m.p1 || '') + ' vs ' + (m.p2 || '') + '" em "' + (t.name || '') + '".',
      level: 'fundamental', timestamp: Date.now()
    };
  }
  function _schScheduledData(t, m) {
    return {
      type: 'schedule', tournamentId: String(t.id), tournamentName: t.name || '', matchId: m.id,
      title: '📅 Jogo combinado',
      message: 'Seu jogo "' + (m.p1 || '') + ' vs ' + (m.p2 || '') + '" foi combinado para ' + _fmtDateTime(m.scheduledAt) + '.',
      level: 'fundamental', timestamp: Date.now()
    };
  }
  function _schNotifyScheduled(t, m) {
    if (t && (t.isSandbox === true || t.notificationsMuted === true)) return;
    if (typeof window._sendUserNotification !== 'function') return;
    var data = _schScheduledData(t, m);
    var uids = _schMatchUids(t, m);
    uids.forEach(function (u) { window._sendUserNotification(u, data); });
    if (t.creatorUid && uids.indexOf(t.creatorUid) === -1) window._sendUserNotification(t.creatorUid, data);
  }

  // ─── overlay (helpers) ─────────────────────────────────────────────────────────
  function _overlay(id, innerHtml) {
    var ex = document.getElementById(id); if (ex) ex.remove();
    var o = document.createElement('div');
    o.id = id;
    o.style.cssText = 'position:fixed;inset:0;z-index:100040;background:rgba(0,0,0,0.78);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:1rem;';
    o.innerHTML = '<div style="background:var(--bg-card,#0f172a);width:96%;max-width:460px;max-height:90%;overflow:auto;border-radius:16px;border:1px solid rgba(16,185,129,0.3);box-shadow:0 20px 60px rgba(0,0,0,0.6);">' + innerHtml + '</div>';
    o.addEventListener('click', function (e) { if (e.target === o) o.remove(); });
    document.body.appendChild(o);
    return o;
  }
  function _close(id) { var o = document.getElementById(id); if (o) o.remove(); }
  window._schCloseOverlay = function () { _close('sch-overlay'); _close('sch-org-overlay'); };

  // ═══ GRADE ESTIMADA — o sistema calcula a data/hora dos jogos (2.0.75) ════════
  // Pedido do dono (25/ago/2026): _"em torneios de 1/3 dias as datas horas sao
  // calculadas e sugeridas pelo sistema como estimadas"_ — e, na decisão dele, ela
  // GRAVA (m.scheduledAt) já no sorteio. Gravar é o que faz a data aparecer em TODO
  // lugar que já mostra data, inclusive nas "📣 Novidades no seu torneio" da
  // dashboard, sem inventar caminho de render nenhum.
  //
  // O que separa uma data ESTIMADA de uma COMBINADA é `m.scheduledKind`:
  //     'estimate'  → conta do sistema        (rótulo "estimada", âmbar)
  //     'organizer' → o organizador apontou   (verde — manda em tudo)
  //     'consensus' → os jogadores fecharam   (verde — como sempre foi)
  // ⛔ INVARIANTE: só 'estimate' pode ser sobrescrita por um novo cálculo. Data que
  // gente combinou NUNCA é pisada pelo sistema. É essa linha que deixa o recálculo
  // ser seguro de rodar quantas vezes for.
  //
  // POR QUE SÓ ATÉ 3 DIAS: num torneio de fim de semana a grade é do organizador —
  // todo mundo está no local e joga quando chamam. Acima disso (Confra, ligas de
  // meses) quem decide são os jogadores, e é pra isso que a enquete existe; carimbar
  // uma data de sistema ali seria afirmar horário que ninguém marcou.
  var _MIN = 60000;

  // 'YYYY-MM-DD' ou 'YYYY-MM-DDTHH:MM' — o form grava as duas formas (create-tournament
  // monta `startDateStr + 'T' + startTimeStr` só quando há hora).
  function _dtParts(s, hmPadrao) {
    var str = String(s || ''), ymd = str.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
    var hm = (str.charAt(10) === 'T' && /^\d{2}:\d{2}/.test(str.slice(11, 16))) ? str.slice(11, 16) : hmPadrao;
    return { ymd: ymd, hm: hm };
  }
  // Offset BRT na mão, igual ao resto do módulo (_optIso, _schWindow): o app inteiro
  // ancora horário em America/Sao_Paulo, e o Brasil não tem horário de verão desde 2019.
  // Contrato interno da janela e da grade: recebe horário de parede BRT e
  // devolve milissegundos. `_schJanelaTorneio` e `_schGradeEstimada` usam esta
  // mesma função; não substituir por `Date.parse` sem preservar o fuso.
  function _ms(ymd, hm) { return new Date(ymd + 'T' + hm + ':00-03:00').getTime(); }
  function _addDias(ymd, n) {
    var d = new Date(ymd + 'T12:00:00-03:00');
    d.setUTCDate(d.getUTCDate() + n);
    return _brtYmd(d.getTime());
  }

  // Os DIAS do torneio, com a janela de cada um. `scheduleWindow` é uma
  // decisão declarativa do organizador: não existe mais o atalho histórico de
  // supor 22:00 nos dias intermediários. Cada data tem início e fim próprios.
  window._schJanelaTorneio = function (t) {
    t = t || {};
    var ini = _dtParts(t.startDate, '09:00');
    if (!ini) return null;
    var fim = _dtParts(t.endDate, '22:00');
    if (!fim || fim.ymd < ini.ymd) fim = { ymd: ini.ymd, hm: (t.endDate ? '22:00' : '22:00') };
    var configurados = t && t.scheduleWindow && Array.isArray(t.scheduleWindow.days) ? t.scheduleWindow.days : [];
    var porDia = {};
    configurados.forEach(function (item) {
      var day = String(item && item.day || '').slice(0, 10), start = String(item && item.startTime || ''), end = String(item && item.endTime || '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && /^\d{2}:\d{2}$/.test(start) && /^\d{2}:\d{2}$/.test(end)) porDia[day] = {
        start:start, end:end,
        categoryFlow:item && item.categoryFlow === 'rounds' ? 'rounds' : 'categories'
      };
    });
    // Quando o organizador configurou janelas diárias, esta é a lista canônica
    // de dias da competição. Não complete lacunas com dias de calendário: fazer
    // isso criou uma aba de sábado para um evento configurado só para quinta e
    // sexta. A duração declarada é um LIMITE; falta de capacidade é diagnóstico,
    // nunca autorização para inventar um terceiro dia.
    var dias = [], ymd = ini.ymd, guarda = 0, invalida = false;
    var diasConfigurados = Object.keys(porDia).sort();
    if (diasConfigurados.length) {
      diasConfigurados.forEach(function (day) {
        var janelaConfigurada = porDia[day], iniConfigurada = _ms(day, janelaConfigurada.start), fimConfigurada = _ms(day, janelaConfigurada.end);
        if (fimConfigurada <= iniConfigurada) invalida = true;
        dias.push({ ymd:day, iniMs:iniConfigurada, fimMs:fimConfigurada, startTime:janelaConfigurada.start, endTime:janelaConfigurada.end, categoryFlow:janelaConfigurada.categoryFlow });
      });
      return { dias: dias, iniHm: ini.hm, fimHm:fim.hm, invalida:invalida };
    }
    while (guarda++ < 8) {
      var ehUltimo = (ymd === fim.ymd);
      var legado = { start:ini.hm, end:(ehUltimo ? fim.hm : '22:00'), categoryFlow:'categories' }, janela = porDia[ymd] || legado;
      var iniMs = _ms(ymd, janela.start), fimMs = _ms(ymd, janela.end);
      // Janela vazia não vira silenciosamente 12 horas: é uma configuração
      // inválida que impede aplicar a agenda e pede correção ao organizador.
      if (fimMs <= iniMs) invalida = true;
      dias.push({ ymd: ymd, iniMs: iniMs, fimMs: fimMs, startTime:janela.start, endTime:janela.end, categoryFlow:janela.categoryFlow });
      if (ehUltimo) break;
      ymd = _addDias(ymd, 1);
    }
    return { dias: dias, iniHm: ini.hm, fimHm:fim.hm, invalida:invalida };
  };

  // A programação de categorias é declarativa: a organização pode colocar uma
  // categoria em mais de um dia. Nesse caso o planejador preserva a sequência
  // das rodadas, começando no primeiro cartão/dia e terminando no último.
  function _schCategoriaDoJogo(m) {
    return String((m && (m.category || (m.team1Obj && m.team1Obj.category) || (m.team2Obj && m.team2Obj.category))) || '').trim();
  }

  // Agenda intercalada: os blocos são configuração do torneio, não uma regra por ID.
  // Também reserva números dos jogos eliminatórios ainda não materializados.
  function _schGradeIntercalada(t, jan, all, quadras) {
    var plan = t.scheduleWindow && t.scheduleWindow.interleavedPlan;
    if (!plan) return null;
    var invalid = function (reason) { return { interleaved:true, atomica:true, cabe:false, slots:[], reason:reason }; };
    if (plan.schema===2) {
      var model=window.ScoreplacePhaseGridPlan, slots=[], occupied=new Map(), people=new Map(), pairsByDay=new Map();
      var jobs=model.technicalPositions(t,all,window), lookup=new Map(jobs.map(job=>[model.positionKey(job),job]));
      var tiles=model.expand(plan,t), numbered=model.numbered(tiles,plan), byId=new Map((all || []).map(m=>[String(m.id),m]));
      var gridError=model.validate(tiles,plan,t.scheduleWindow.days);
      if(gridError) return invalid(gridError);
      var extraMs=0;
      for (var tile of tiles) {
        var key=model.positionKey(tile), job=lookup.get(key);
        if (!job) continue; // reserva de uma fase ou rodada ainda não materializada
        if (job.games!==tile.games) return invalid('a quantidade de jogos da reserva mudou');
        lookup.delete(key);
        var day=jan.dias.find(d=>d.ymd===tile.day);
        var courtName=String(t.courtNames?.[tile.court-1] || 'Quadra '+tile.court);
        var starts=model.gameStarts(tile,t);
        for(var i=0;i<job.matchIds.length;i++) {
          var id=job.matchIds[i],m=byId.get(id),ms=_ms(tile.day,'00:00')+starts[i]*_MIN;
          var end=i+1<starts.length?_ms(tile.day,'00:00')+starts[i+1]*_MIN:_ms(tile.day,tile.startTime)+tile.duration*_MIN;
          if(end<=ms || !Number.isFinite(ms) || (!plan.allowOverflow && (!day || ms<day.iniMs || end>day.fimMs || m.requiredDay && m.requiredDay!==tile.day))) return invalid('horário fora da janela');
          var referenceEnd=day?.fimMs || jan.dias.at(-1).fimMs;
          extraMs=Math.max(extraMs,end-referenceEnd);
          if(m.requiredDay) {
            for(var side of [m.team1Obj,m.team2Obj]) {
              if(!side?.fixedPairId) continue;
              var pairKey=JSON.stringify([tile.day,side.fixedPairId]);
              pairsByDay.set(pairKey,(pairsByDay.get(pairKey)||0)+1);
            }
          }
          var conflict=(map,k)=>{
            var times=map.get(k) || [];
            if(times.some(r=>ms<r.end && end>r.ms)) return true;
            times.push({ms:ms,end:end});map.set(k,times);return false;
          };
          if(conflict(occupied,courtName) || _schMatchUids(t,m).some(uid=>conflict(people,uid))) return invalid('atleta ou quadra em horários simultâneos');
          slots.push({matchId:id,ms:ms,iso:new Date(ms).toISOString(),dia:jan.dias.indexOf(day),court:courtName,
            durationMs:end-ms,scheduledGameNumber:numbered[tile.id]+i,groupAssignment:tile.assignment});
        }
      }
      if (lookup.size) {
        // Uma chave oficial corrigida após a publicação da grade pode conter
        // partidas adicionais já chamadas em quadra. Elas têm horário e número
        // próprios e são imóveis; exigir uma reserva antiga para elas bloqueava
        // o lançamento de placar de qualquer OUTRA categoria. A projeção não
        // reprograma esses jogos. Partidas novas sem chamada continuam exigindo
        // reserva, para não ocultar um buraco real da agenda.
        var uncovered = Array.from(lookup.values()).filter(function (job) {
          return !job.matchIds.every(function (id) {
            var match = byId.get(id);
            return match && job.phaseIndex > 0 &&
              t.phaseCategoryMaterialized && t.phaseCategoryMaterialized[job.category] &&
              !!match.courtCalledAt && !!match.scheduledAt &&
              Number.isSafeInteger(Number(match.scheduledGameNumber || match._gameNum));
          });
        });
        if (uncovered.length) return invalid('a grade não cobre todas as partidas oficiais');
      }
      var teamSchedule=t.teamCompetition?.schedule || t.phases?.[0]?.teamCompetition?.schedule;
      var cadence=!!pairsByDay.size && Array.from(pairsByDay.values()).every(n=>n===Number(teamSchedule?.gamesPerTeam));
      var capacity=plan.schedulePolicyVersion===1 && model.assessCapacity(tiles,plan,t.scheduleWindow.days,t);
      var categoryExtra=capacity && capacity.deficits.reduce((maximum,row)=>Math.max(maximum,row.minutes*60000),0) || 0;
      return {interleaved:true,atomica:true,complete:true,
        allowOverflow:plan.allowOverflow===true && plan.schedulePolicyVersion!==1,
        cabe:extraMs===0 && (!capacity || capacity.feasible),extraMs:Math.max(extraMs,categoryExtra),
        capacity:capacity || null,cadenceValid:cadence,slots:slots};
    }
    if (plan.schema !== 1 || jan.dias.length < 1 || !Array.isArray(plan.blocks) || !plan.blocks.length ||
        (plan.day && !jan.dias.some(function (d) { return String(plan.day) === d.ymd; })) ||
        Number(plan.courts) !== quadras) return invalid('configuração da grade');
    var real = [], seen = {};
    (all || []).forEach(function (m) {
      if (!m || m.id == null || m.isSitOut || (window._isByeMatch ? window._isByeMatch(m) : m.isBye)) return;
      var id = String(m.id);
      if (seen[id] && seen[id] !== m) return;
      if (!seen[id]) { seen[id] = m; real.push(m); }
    });
    var groups = {}, elimination = {};
    real.forEach(function (m) {
      var category = _schCategoriaDoJogo(m);
      if (Number(m.phaseIndex || 0) === 0 && m.isMonarch) {
        var key = _schGroupKey(m);
        if (!groups[category]) groups[category] = {};
        if (!groups[category][key]) groups[category][key] = [];
        groups[category][key].push(m);
      } else if (Number(m.phaseIndex || 0) === 1) {
        var er = category + '|' + String(m.round);
        if (!elimination[er]) elimination[er] = [];
        elimination[er].push(m);
      }
    });
    var groupLists = {};
    Object.keys(groups).forEach(function (category) {
      groupLists[category] = Object.keys(groups[category]).sort(function (a, b) {
        var ai = Number(_schGroupIdx(groups[category][a][0]));
        var bi = Number(_schGroupIdx(groups[category][b][0]));
        return ai - bi || a.localeCompare(b);
      }).map(function (key) { return groups[category][key]; });
    });
    var blocks = plan.blocks.map(function (block, index) {
      var day = jan.dias.find(function (d) { return d.ymd === String(block.day || plan.day); });
      return { block:block, day:day, index:index, at:day ? _ms(day.ymd, block.startTime) : NaN };
    }).sort(function (a, b) { return a.at - b.at || a.index - b.index; });
    var expectedElimination = {}, eliminationCursor = {};
    blocks.forEach(function (item) {
      var b = item.block;
      if (b && b.kind === 'elimination' && Array.isArray(b.courts)) {
        var key = b.category + '|' + String(b.round);
        expectedElimination[key] = (expectedElimination[key] || 0) + b.courts.length;
      }
    });
    var slots = [], number = 0, occupied = {}, athleteIntervals = {}, covered = {};
    function reserve(m, court, ms, duration, day) {
      var end = ms + duration * _MIN;
      if (!day || ms < day.iniMs || end > day.fimMs) return false;
      var intervals = occupied[court] || (occupied[court] = []);
      if (intervals.some(function (item) { return ms < item.end && end > item.start; })) return false;
      intervals.push({ start:ms, end:end });
      if (m) {
        var uids = _schMatchUids(t, m);
        for (var ui = 0; ui < uids.length; ui++) {
          var played = athleteIntervals[uids[ui]] || (athleteIntervals[uids[ui]] = []);
          if (played.some(function (item) { return ms < item.end && end > item.start; })) return false;
          played.push({ start:ms, end:end });
        }
        covered[String(m.id)] = true;
        slots.push({ matchId:String(m.id), ms:ms, iso:new Date(ms).toISOString(), dia:jan.dias.indexOf(day),
          court:court, durationMs:duration * _MIN, scheduledGameNumber:number });
      }
      return true;
    }
    for (var bi = 0; bi < blocks.length; bi++) {
      var item = blocks[bi], b = item.block, at = item.at, day = item.day;
      if (!day || !b || !Array.isArray(b.courts) || !b.courts.length || !b.category ||
          (b.kind !== 'groups' && b.kind !== 'elimination')) return invalid('bloco inválido');
      var names = Array.isArray(t.courtNames) ? t.courtNames : [];
      var courtNames = b.courts.map(function (c) { return String(names[Number(c) - 1] || ('Quadra ' + Number(c))); });
      if (new Set(courtNames).size !== courtNames.length || b.courts.some(function (c) {
        return !Number.isInteger(Number(c)) || Number(c) < 1 || Number(c) > quadras;
      })) return invalid('quadra inválida');
      if (b.kind === 'groups') {
        var list = groupLists[b.category] || [], first = Number(b.groupStart) - 1;
        if (!Number.isInteger(first) || first < 0 || first + b.courts.length > list.length) return invalid('grupo ausente');
        for (var ci = 0; ci < b.courts.length; ci++) {
          var series = list[first + ci];
          if (!series || series.length !== 3 || series.some(function (m) { return covered[String(m.id)]; })) return invalid('quarteto incompleto');
          series.sort(function (a, z) {
            function stage(m) {
              var id = String(m.id || ''), rr = /-g\d+-(\d+)(?:-|$)/.exec(id);
              var simple = /-j(\d+)(?:-|$)/.exec(id), tail = /-(\d+)$/.exec(id);
              return rr ? Number(rr[1]) : (simple ? Number(simple[1]) - 1 : (tail ? Number(tail[1]) : 0));
            }
            return stage(a) - stage(z) || String(a.id).localeCompare(String(z.id));
          });
          for (var si = 0; si < 3; si++) {
            number++;
            var minutes = si === 0 ? (Number(t.gameDuration) || 30) + (Number(t.callTime) || 0) + (Number(t.warmupTime) || 0) : (Number(t.gameDuration) || 30);
            var offset = si === 0 ? 0 : (Number(t.gameDuration) || 30) + (Number(t.callTime) || 0) +
              (Number(t.warmupTime) || 0) + (si - 1) * (Number(t.gameDuration) || 30);
            if (!reserve(series[si], courtNames[ci], at + offset * _MIN, minutes, day)) return invalid('conflito de grupo');
          }
        }
      } else {
        var key = b.category + '|' + String(b.round), matches = elimination[key] || [];
        matches.sort(function (a, z) {
          return Number(!!a.isThirdPlace) - Number(!!z.isThirdPlace) || String(a.id).localeCompare(String(z.id), undefined, { numeric:true });
        });
        var materialized = t.phaseCategoryMaterialized && t.phaseCategoryMaterialized[b.category];
        var partialOfficial = !materialized && matches.length > 0 &&
          matches.length < expectedElimination[key] && matches.every(function (m) { return m.officialGroupBracket === true; });
        if ((matches.length !== 0 && matches.length !== expectedElimination[key] && !partialOfficial) ||
            (materialized && matches.length !== expectedElimination[key])) return invalid('rodada eliminatória incompleta');
        var length = Number(plan.eliminationMinutes);
        var playMinutes = Number(plan.eliminationPlayMinutes);
        if (!Number.isInteger(length) || length < 1 || !Number.isInteger(playMinutes) ||
            playMinutes < 1 || length !== playMinutes + (Number(t.callTime) || 0) +
              (Number(t.warmupTime) || 0)) return invalid('duração eliminatória inválida');
        var cursor = eliminationCursor[key] || 0;
        for (var ei = 0; ei < b.courts.length; ei++) {
          number++;
          if (!reserve(matches[cursor + ei] || null, courtNames[ei], at, length, day)) return invalid('conflito eliminatório');
        }
        eliminationCursor[key] = cursor + b.courts.length;
      }
    }
    if (real.some(function (m) { return !covered[String(m.id)]; })) return invalid('jogo fora da grade');
    if (Number(plan.totalGames) !== number) return invalid('número total divergente');
    return { interleaved:true, atomica:true, cabe:true, slots:slots, reservedGameCount:number,
      quadras:quadras, dias:jan.dias.length, cadenceValid:false, fimMs:jan.dias[jan.dias.length - 1].fimMs,
      extraPorDia:jan.dias.map(function () { return 0; }), extraMs:0,
      executionOrder:'interleaved', slotMin:Number(plan.eliminationMinutes) };
  }

  // Um quarteto Rei/Rainha ocupa a mesma quadra nos seus três confrontos. A
  // chamada e o aquecimento pertencem ao primeiro confronto do bloco.
  function _schGradeMonarchAtomica(t, jan, jogos, all, quadras) {
    if (jan.dias.length !== 1 || !jogos.length) return null;
    var canonicos = {}, ordem = [], duplicadoDivergente = false;
    function registrar(m) {
      if (!m || m.id == null) return;
      var id = String(m.id);
      if (canonicos[id] && canonicos[id] !== m) duplicadoDivergente = true;
      if (!canonicos[id]) { canonicos[id] = m; ordem.push(id); }
    }
    (t.matches || []).forEach(registrar);
    (t.rounds || []).forEach(function (rd) { (rd && rd.matches || []).forEach(registrar); });
    if (duplicadoDivergente || !ordem.length) return null;
    var extras = (all || []).some(function (m) {
      return m && m.id != null && !m.isSitOut && !(window._isByeMatch ? window._isByeMatch(m) : m.isBye) && !canonicos[String(m.id)];
    });
    if (extras) return null;
    // `monarchGroups.matches` é hidratado por referência no formato atual. Uma
    // cópia legada separada poderia mostrar número/horário diferente no grupo.
    var grupoDivergente = (t.rounds || []).some(function (rd) {
      return (rd && rd.monarchGroups || []).some(function (g) {
        return (g && g.matches || []).some(function (m) {
          return !m || m.id == null || canonicos[String(m.id)] !== m;
        });
      });
    });
    if (grupoDivergente) return null;
    var reais = ordem.map(function (id) { return canonicos[id]; }).filter(function (m) {
      return !m.isSitOut && !(window._isByeMatch ? window._isByeMatch(m) : m.isBye);
    });
    var eligibleIds = new Set(jogos.map(function (m) { return String(m.id); }));
    if (reais.length !== eligibleIds.size || reais.some(function (m) {
      return !m.isMonarch || !m.category || !_schGroupKey(m) ||
        (typeof window._schPartidaImovel === 'function' && window._schPartidaImovel(m)) ||
        m.scheduleLocked === true || (m.court && m.scheduleSource !== 'estimate') ||
        (m.scheduleSource && m.scheduleSource !== 'estimate') ||
        (m.scheduledAt && m.scheduledKind !== 'estimate') ||
        (m.scheduledKind && m.scheduledKind !== 'estimate') ||
        (m.requiredDay && String(m.requiredDay).slice(0, 10) !== jan.dias[0].ymd);
    })) return null;
    var groups = {}, keys = [];
    reais.forEach(function (m) {
      var key = _schGroupKey(m);
      if (!groups[key]) { groups[key] = []; keys.push(key); }
      groups[key].push(m);
    });
    if (keys.some(function (key) { return groups[key].length !== 3; })) return null;
    keys.forEach(function (key) {
      groups[key].sort(function (a, b) {
        function stage(m) {
          var id = String(m.id || ''), rr = /-g\d+-(\d+)(?:-|$)/.exec(id), simple = /-j(\d+)(?:-|$)/.exec(id), tail = /-(\d+)$/.exec(id);
          return rr ? Number(rr[1]) : (simple ? Number(simple[1]) - 1 : (tail ? Number(tail[1]) : 0));
        }
        return stage(a) - stage(b) || ordem.indexOf(String(a.id)) - ordem.indexOf(String(b.id));
      });
    });
    var rank = {};
    (t.categoryDefinitions || []).forEach(function (c, index) {
      if (c && c.label != null) rank[String(c.label)] = index;
      if (c && c.id != null) rank[String(c.id)] = index;
    });
    keys.sort(function (a, b) {
      var A = groups[a][0], B = groups[b][0], ac = _schCategoriaDoJogo(A), bc = _schCategoriaDoJogo(B);
      var categoryOrder = (rank[ac] == null ? 9999 : rank[ac]) - (rank[bc] == null ? 9999 : rank[bc]) || ac.localeCompare(bc, 'pt-BR');
      var roundOrder = Number(A.round || 0) - Number(B.round || 0);
      var ai = Number(A.monarchGroup == null ? A.groupIdx : A.monarchGroup), bi = Number(B.monarchGroup == null ? B.groupIdx : B.monarchGroup);
      return Number(A.phaseIndex || 0) - Number(B.phaseIndex || 0) ||
        (jan.dias[0].categoryFlow === 'rounds' ? roundOrder || categoryOrder : categoryOrder || roundOrder) ||
        (isFinite(ai) && isFinite(bi) ? ai - bi : 0) || ordem.indexOf(String(A.id)) - ordem.indexOf(String(B.id));
    });
    var names = Array.isArray(t.courtNames) ? t.courtNames.filter(Boolean).map(String) : [];
    while (names.length < quadras) names.push('Quadra ' + (names.length + 1));
    names = names.slice(0, quadras);
    var chosen = Array.isArray(t.courtOrder) ? t.courtOrder.map(String) : [];
    var courts = chosen.filter(function (c, index) { return names.indexOf(c) >= 0 && chosen.indexOf(c) === index; });
    names.forEach(function (c) { if (courts.indexOf(c) < 0) courts.push(c); });
    var day = jan.dias[0], available = courts.map(function () { return day.iniMs; }), athleteAvailable = {}, slots = [], fail = false, extraNeeded = 0, firstSlotMin = 0;
    var windows = t.scheduleWindow && t.scheduleWindow.categoryWindows || [];
    var withWindow = {};
    windows.forEach(function (w) { if (w && w.category) withWindow[String(w.category)] = true; });
    keys.forEach(function (key) {
      if (fail) return;
      var group = groups[key], category = _schCategoriaDoJogo(group[0]);
      var range = windows.find(function (w) { return w && String(w.category) === category && String(w.day).slice(0, 10) === day.ymd; });
      if (withWindow[category] && !range) { fail = true; extraNeeded = _MIN; return; }
      var start = range ? Math.max(day.iniMs, _ms(day.ymd, range.startTime)) : day.iniMs;
      var end = range ? Math.min(day.fimMs, _ms(day.ymd, range.endTime)) : day.fimMs;
      var phase = window._faseDoTorneio(t, group[0].phaseIndex || 0);
      var gameMin = (parseInt(t.gameDuration, 10) || 30) * (window._setsEsperadosDaFase ? window._setsEsperadosDaFase(t, phase) : 1);
      var firstMin = window._minutosDaPartida(t, phase) || gameMin;
      if (!firstSlotMin) firstSlotMin = firstMin;
      var lengths = [firstMin, gameMin, gameMin].map(function (minutes) { return minutes * _MIN; });
      var total = lengths[0] + lengths[1] + lengths[2], best = -1, at = Infinity;
      var athletes = Array.from(new Set(group.reduce(function (uids, m) { return uids.concat(_schMatchUids(t, m)); }, [])));
      var athleteStart = athletes.reduce(function (ms, uid) { return Math.max(ms, athleteAvailable[uid] || day.iniMs); }, day.iniMs);
      available.forEach(function (freeAt, index) {
        var candidate = Math.max(freeAt, start, athleteStart);
        if (candidate + total <= end && candidate < at) { at = candidate; best = index; }
      });
      if (best < 0) {
        fail = true;
        extraNeeded = Math.max(_MIN, Math.min.apply(null, available.map(function (freeAt) {
          return Math.max(freeAt, start, athleteStart) + total - end;
        })));
        return;
      }
      group.forEach(function (m, index) {
        slots.push({ matchId:String(m.id), ms:at, iso:new Date(at).toISOString(), dia:0,
          onda:Math.floor((at - day.iniMs) / (firstMin * _MIN)), courtIndex:best, court:courts[best],
          durationMs:lengths[index], scheduledGameNumber:slots.length + 1, extrapolaJanela:false });
        at += lengths[index];
      });
      available[best] = at;
      athletes.forEach(function (uid) { athleteAvailable[uid] = at; });
    });
    return { atomica:true, slots:fail ? [] : slots, quadras:quadras, dias:1, cabe:!fail,
      cadenceValid:false, fimMs:Math.max.apply(null, available), extraPorDia:[extraNeeded],
      extraMs:extraNeeded, executionOrder:'groups', slotMin:firstSlotMin };
  }
  window._schCategorySchedule = function (t) {
    var raw = t && t.categorySchedule, slots = raw && Array.isArray(raw.slots) ? raw.slots : [];
    var out = {}, used = {};
    slots.forEach(function (slot, index) {
      var category = String(slot && slot.category || '').trim();
      var day = String(slot && slot.day || '').slice(0, 10);
      var key = category + '|' + day;
      if (!category || !/^\d{4}-\d{2}-\d{2}$/.test(day) || used[key]) return;
      used[key] = true;
      (out[category] || (out[category] = [])).push({ day:day, order:Math.max(1, Number(slot.order) || (index + 1)) });
    });
    Object.keys(out).forEach(function (category) { out[category].sort(function (a, b) { return a.day.localeCompare(b.day) || a.order - b.order; }); });
    return out;
  };

  // Janelas específicas dividem as mesmas quadras. O encaixe é por instante,
  // não por categoria inteira: Diamante 08–15 e Ouro 09:30–16 podem se sobrepor
  // nas quadras livres, sem empurrar Ouro para depois das 15h.
  function _schGradeComJanelasCategorias(t, jan, jogos, quadras) {
    var configured = t.scheduleWindow.categoryWindows || [], agenda = window._schCategorySchedule(t);
    var porCategoria = {}, categoriesWithWindow = {};
    configured.forEach(function (item) {
      var cat = String(item.category || ''), day = String(item.day || '');
      (porCategoria[cat] || (porCategoria[cat] = {}))[day] = item;
      categoriesWithWindow[cat] = true;
    });
    var blocks = {}, list = [], slots = [], booked = [];
    jogos.forEach(function (m) {
      var cat = _schCategoriaDoJogo(m), phase = m.phaseIndex == null ? (t.currentPhaseIndex || 0) : m.phaseIndex, round = m.round == null ? 0 : m.round;
      var key = cat + '\u0000' + phase + '\u0000' + round + '\u0000' + (m.requiredDay || '');
      if (!blocks[key]) { blocks[key] = { cat:cat, phase:phase, round:round, requiredDay:m.requiredDay || '', games:[] }; list.push(blocks[key]); }
      blocks[key].games.push(m);
    });
    var byCategory = {};
    list.forEach(function (block) { (byCategory[block.cat] || (byCategory[block.cat] = [])).push(block); });
    Object.keys(byCategory).forEach(function (cat) {
      var group = byCategory[cat].sort(function (a, b) { return a.phase - b.phase || a.round - b.round; });
      var planned = agenda[cat] || [];
      if (planned.length) group.forEach(function (block, index) {
        if (!block.requiredDay) block.plannedDay = planned[Math.min(planned.length - 1, Math.floor(index * planned.length / group.length))].day;
      });
    });
    function windows(block) {
      return jan.dias.map(function (day, dayIndex) {
        if (block.requiredDay && block.requiredDay !== day.ymd) return null;
        if (block.plannedDay && block.plannedDay !== day.ymd) return null;
        var catWindow = (porCategoria[block.cat] || {})[day.ymd];
        if (categoriesWithWindow[block.cat] && !catWindow) return null;
        return { dayIndex:dayIndex, start:catWindow ? _ms(day.ymd, catWindow.startTime) : day.iniMs,
          end:catWindow ? _ms(day.ymd, catWindow.endTime) : day.fimMs };
      }).filter(Boolean);
    }
    list.sort(function (a, b) {
      var aw = windows(a), bw = windows(b);
      var ad = aw.length ? aw[aw.length - 1].end : 0, bd = bw.length ? bw[bw.length - 1].end : 0;
      return ad - bd || a.phase - b.phase || a.round - b.round || a.cat.localeCompare(b.cat);
    });
    var lastBlockEnd = {}, failure = false, slotMin = 30;
    list.forEach(function (block) {
      if (failure) return;
      var allowed = windows(block), priorEnd = lastBlockEnd[block.cat] || 0, blockEnd = priorEnd;
      if (!allowed.length) { failure = true; return; }
      // Um quarteto joga a primeira parceria antes de qualquer quarteto repetir.
      // Isto reordena somente os jogos dentro do bloco da categoria; a ordem e
      // as janelas configuradas para as categorias continuam intactas.
      var groups = {}, groupOrder = [], orderedGames = [];
      block.games.forEach(function (m) {
        var key = _schGroupKey(m) || 'match:' + String(m.id);
        if (!groups[key]) { groups[key] = []; groupOrder.push(key); }
        groups[key].push(m);
      });
      for (var pass = 0, remaining = true; remaining; pass++) {
        remaining = false;
        groupOrder.forEach(function (key) {
          if (groups[key][pass]) { orderedGames.push(groups[key][pass]); remaining = true; }
        });
      }
      orderedGames.forEach(function (m) {
        if (failure) return;
        var duration = (window._minutosDaPartida(t, window._faseDoTorneio(t, block.phase)) || 30) * _MIN;
        slotMin = Math.min(slotMin, duration / _MIN);
        var uids = _schMatchUids(t, m), units = _schMatchRestUnits(m), found = null;
        var groupUnit = _schGroupKey(m);
        if (groupUnit) units.push(groupUnit);
        allowed.some(function (range) {
          for (var ms = Math.max(range.start, priorEnd); ms + duration <= range.end; ms += 5 * _MIN) {
            var overlaps = booked.filter(function (other) { return ms < other.end && other.ms < ms + duration; });
            if (overlaps.length >= quadras) continue;
            if (overlaps.some(function (other) {
              return uids.some(function (uid) { return other.uids.indexOf(uid) !== -1; }) ||
                units.some(function (unit) { return other.units.indexOf(unit) !== -1; });
            })) continue;
            found = { matchId:String(m.id), ms:ms, iso:new Date(ms).toISOString(), dia:range.dayIndex,
              onda:Math.floor((ms - jan.dias[range.dayIndex].iniMs) / duration), extrapolaJanela:false };
            booked.push({ ms:ms, end:ms + duration, uids:uids, units:units });
            blockEnd = Math.max(blockEnd, ms + duration);
            slots.push(found);
            return true;
          }
          return false;
        });
        if (!found) failure = true;
      });
      lastBlockEnd[block.cat] = blockEnd;
    });
    return { slots:slots, quadras:quadras, dias:jan.dias.length, cabe:!failure && slots.length === jogos.length,
      fimMs:slots.reduce(function (max, slot) { return Math.max(max, slot.ms); }, jan.dias[0].iniMs),
      extraPorDia:jan.dias.map(function () { return 0; }), extraMs:failure ? slotMin * _MIN : 0,
      executionOrder:'categories', slotMin:slotMin };
  }

  // Num sorteio de três jogos por dupla, "rodada" do documento pode ser a
  // posição visual na grade (R1..R7). A cadência esportiva deve ser derivada
  // dos confrontos: cada estágio contém exatamente um jogo de cada dupla.
  function _schPackTeamDayStrict(t, matches, day, dayIndex, courts, slotMs) {
    var count = Math.floor((day.fimMs - day.iniMs) / slotMs);
    // count === 0 continua gerando o rascunho completo: a organização precisa
    // enxergar todos os jogos zebrados mesmo se a janela for menor que um slot.
    if (count > 30) return null;
    var order = (t.categorySchedule && t.categorySchedule.slots || [])
      .filter(function (slot) { return slot.day === day.ymd; })
      .sort(function (a, b) { return Number(a.order || 0) - Number(b.order || 0); })
      .map(function (slot) { return String(slot.category || ''); });
    var categories = Array.from(new Set(order.concat(matches.map(_schCategoriaDoJogo))));
    var staged = {}, totalStages = 0;
    for (var ci = 0; ci < categories.length; ci++) {
      var category = categories[ci];
      var games = matches.filter(function (game) { return _schCategoriaDoJogo(game) === category; })
        .slice().sort(function (a, b) { return String(a.id).localeCompare(String(b.id)); });
      if (!games.length) continue;
      var incidence = Object.create(null), edges = [];
      for (var gi = 0; gi < games.length; gi++) {
        var game = games[gi], left = String(game.team1Obj && game.team1Obj.fixedPairId || ''),
          right = String(game.team2Obj && game.team2Obj.fixedPairId || '');
        if (!left || !right || left === right) return null;
        edges.push([left, right]);
        (incidence[left] || (incidence[left] = [])).push(gi);
        (incidence[right] || (incidence[right] = [])).push(gi);
      }
      var degrees = Object.keys(incidence).map(function (key) { return incidence[key].length; });
      var stages = day.categoryFlow === 'rounds' ? degrees[0] : Math.max(degrees[0], Math.ceil(games.length / courts));
      if (!stages || stages > 8 || degrees.some(function (degree) { return degree !== degrees[0]; }) ||
          games.length * 2 !== degrees.length * degrees[0]) return null;
      var colors = games.map(function () { return -1; }), usedColors = Object.create(null), colorCounts = Array(stages).fill(0), steps = 0;
      Object.keys(incidence).forEach(function (key) { usedColors[key] = 0; });
      function color(remaining) {
        if (!remaining) return true;
        if (++steps > 200000) return false;
        var chosen = -1, options = null;
        for (var ei = 0; ei < edges.length; ei++) {
          if (colors[ei] >= 0) continue;
          var pair = edges[ei], mask = usedColors[pair[0]] | usedColors[pair[1]], available = [];
          for (var stage = 0; stage < stages; stage++) if (!(mask & (1 << stage)) &&
              (day.categoryFlow === 'rounds' || colorCounts[stage] < courts)) available.push(stage);
          if (!available.length) return false;
          if (!options || available.length < options.length) { chosen = ei; options = available; if (available.length === 1) break; }
        }
        var ends = edges[chosen];
        for (var oi = 0; oi < options.length; oi++) {
          var value = options[oi], bit = 1 << value;
          colors[chosen] = value; usedColors[ends[0]] |= bit; usedColors[ends[1]] |= bit; colorCounts[value]++;
          if (color(remaining - 1)) return true;
          usedColors[ends[0]] &= ~bit; usedColors[ends[1]] &= ~bit; colorCounts[value]--; colors[chosen] = -1;
        }
        return false;
      }
      if (!color(games.length)) return null;
      staged[category] = Array.from({ length:stages }, function () { return []; });
      games.forEach(function (game, index) { staged[category][colors[index]].push(game); });
      totalStages = Math.max(totalStages, stages);
    }
    var ordered = [];
    if (day.categoryFlow === 'rounds') {
      var byStage = [];
      for (var round = 0; round < totalStages; round++) {
        var pending = categories.map(function (category) { return (staged[category] && staged[category][round] || []).slice(); });
        var stageGames = [];
        while (pending.some(function (list) { return list.length; })) {
          for (var c = 0; c < pending.length; c++) if (pending[c].length) stageGames.push(pending[c].shift());
        }
        byStage.push(stageGames);
      }
      if (byStage.some(function (stage) {
        var ids = [];
        stage.forEach(function (game) {
          ids.push(String(game.team1Obj.fixedPairId), String(game.team2Obj.fixedPairId));
        });
        return new Set(ids).size !== ids.length;
      })) return null;
      // Com 32 duplas e 48 jogos, cada estágio tem 16 partidas. As duas
      // quadras livres nas fronteiras recebem jogos do estágio seguinte,
      // desde que nenhuma dupla jogue duas vezes na mesma faixa.
      var fullEightWaves = courts === 6 && matches.length === 48 &&
        byStage.length === 3 && byStage.every(function (stage) { return stage.length === 16; });
      if (fullEightWaves) {
        function pairIds(game) {
          return [String(game.team1Obj.fixedPairId), String(game.team2Obj.fixedPairId)];
        }
        function disjoint(game, others) {
          var ids = pairIds(game);
          return others.every(function (other) {
            var occupied = pairIds(other);
            return ids.every(function (id) { return occupied.indexOf(id) === -1; });
          });
        }
        function interleave(source, afterCategory) {
          var queues = categories.map(function (category) {
            return source.filter(function (game) { return _schCategoriaDoJogo(game) === category; });
          });
          var result = [], cursor = Math.max(0, categories.indexOf(afterCategory) + 1) % categories.length;
          while (result.length < source.length) {
            var found = false;
            for (var tries = 0; tries < categories.length; tries++) {
              var index = (cursor + tries) % categories.length;
              if (!queues[index].length) continue;
              result.push(queues[index].shift());
              cursor = (index + 1) % categories.length;
              found = true;
              break;
            }
            if (!found) return null;
          }
          return result;
        }
        function takeInCategoryCycle(source, boundary, amount, afterCategory) {
          var selected = [], available = source.slice(), cursor = Math.max(0, categories.indexOf(afterCategory) + 1) % categories.length;
          while (selected.length < amount) {
            var found = false;
            for (var tries = 0; tries < categories.length; tries++) {
              var index = (cursor + tries) % categories.length;
              var choice = available.findIndex(function (game) {
                return _schCategoriaDoJogo(game) === categories[index] && disjoint(game, boundary);
              });
              if (choice < 0) continue;
              selected.push(available.splice(choice, 1)[0]);
              cursor = (index + 1) % categories.length;
              found = true;
              break;
            }
            if (!found) return null;
          }
          return { selected:selected, remaining:interleave(available, _schCategoriaDoJogo(selected[selected.length - 1])) };
        }
        var first = byStage[0], second = byStage[1], third = byStage[2];
        var lastFirst = first.slice(12), earlySecond = takeInCategoryCycle(second, lastFirst, 2,
          _schCategoriaDoJogo(lastFirst[lastFirst.length - 1]));
        if (!earlySecond || !earlySecond.remaining) return null;
        var lateSecond = earlySecond.remaining.slice(12);
        var earlyThird = takeInCategoryCycle(third, lateSecond, 4,
          _schCategoriaDoJogo(lateSecond[lateSecond.length - 1]));
        if (!earlyThird || !earlyThird.remaining) return null;
        ordered = first.slice(0, 12).concat(lastFirst, earlySecond.selected,
          earlySecond.remaining.slice(0, 12), lateSecond, earlyThird.selected,
          earlyThird.remaining);
      } else {
        byStage.forEach(function (stage) {
          ordered = ordered.concat(stage);
          while (ordered.length % courts) ordered.push(null);
        });
      }
    } else {
      categories.forEach(function (category) {
        (staged[category] || []).forEach(function (stageGames) {
          ordered = ordered.concat(stageGames);
          while (ordered.length % courts) ordered.push(null);
        });
      });
    }
    var waves = Math.ceil(ordered.length / courts);
    return ordered.filter(Boolean).map(function (game) {
      var position = ordered.indexOf(game), wave = Math.floor(position / courts), at = day.iniMs + wave * slotMs;
      return { matchId:String(game.id), ms:at, iso:new Date(at).toISOString(), dia:dayIndex, onda:wave,
        extrapolaJanela:at + slotMs > day.fimMs };
    });
  }

  // Empacota partidas independentes de TODAS as categorias no mesmo horário.
  // A agenda estruturada por equipes ocupa a capacidade global de quadras;
  // reservar ondas inteiras para uma categoria fabricava quadras vazias.
  function _schPackStructuredDay(t, matches, day, dayIndex, courts, slotMs) {
    var count = Math.floor((day.fimMs - day.iniMs) / slotMs), capacity = count * courts;
    if (!count || count > 30 || matches.length > capacity) return null;
    // A organização pode concentrar categorias em vez de intercalar rodadas.
    // Nesse modo conservamos o primeiro encaixe histórico, sem reordená-lo.
    var optimizeDistribution = day.categoryFlow === 'rounds' && matches.length <= 128;
    var entries = matches.map(function (m) {
      var left = m.team1Obj || {}, right = m.team2Obj || {};
      function key(obj, side) {
        var pair = String(obj.fixedPairId || '');
        var ids = _schMatchUids(t, m);
        var label = String((side === 'p1' ? m.p1 : m.p2) || obj.displayName || obj.name || '').trim();
        return pair ? 'pair:' + pair : (ids.length ? 'side:' + side + ':' + ids.join('|') : (label ? 'side:' + label : 'match:' + String(m.id) + ':' + side));
      }
      var pairUnits = [key(left, 'p1'), key(right, 'p2')];
      var groupUnit = _schGroupKey(m), allUnits = pairUnits.concat(_schMatchUids(t, m).map(function (id) { return 'uid:' + id; }));
      if (groupUnit) allUnits.push(groupUnit);
      var restUnits = pairUnits.some(function (unit) { return unit.indexOf('pair:') === 0; }) ? pairUnits : _schMatchUids(t, m).map(function (id) { return 'uid:' + id; });
      if (groupUnit) restUnits.push(groupUnit);
      return { m:m, round:Number(m.round || 0),
        units:Array.from(new Set(allUnits)),
        restUnits:restUnits,
        teams:Array.from(new Set([m.p1CompetitionTeamId || left.competitionTeamId, m.p2CompetitionTeamId || right.competitionTeamId].filter(Boolean).map(String))) };
    });
    var related = entries.map(function (entry) { return entries.map(function (other, index) {
      return entry !== other && entry.units.some(function (unit) { return other.units.indexOf(unit) >= 0; }) ? index : -1;
    }).filter(function (index) { return index >= 0; }); });
    var waves = Array.from({ length:count }, function () { return []; }), used = {}, assignedWave = entries.map(function () { return -1; }), nodes = 0, limit = 200000;
    var threeRoundFullGrid = count === 8 && matches.length === capacity && entries.every(function (entry) { return entry.round >= 1 && entry.round <= 3; });
    function available(index, wave) {
      var entry = entries[index];
      if (threeRoundFullGrid && ((entry.round === 1 && wave >= 4) || (entry.round === 3 && wave < 4))) return false;
      return waves[wave].length < courts && entry.units.every(function (unit) { return !((used[unit] || 0) & (1 << wave)); }) &&
        related[index].every(function (otherIndex) {
          var otherWave = assignedWave[otherIndex], otherRound = entries[otherIndex].round;
          return otherWave < 0 || otherRound === entry.round || (otherRound < entry.round ? otherWave < wave : otherWave > wave);
        });
    }
    function fastPack(seed) {
      waves.forEach(function (wave) { wave.length = 0; }); used = {};
      assignedWave.fill(-1);
      var remaining = entries.map(function (_, index) { return index; });
      for (var wave = 0; wave < count && remaining.length; wave++) {
        while (waves[wave].length < courts && remaining.length) {
          var ready = remaining.filter(function (index) {
            return available(index, wave) && related[index].every(function (other) {
              return entries[other].round >= entries[index].round || (assignedWave[other] >= 0 && assignedWave[other] < wave);
            });
          });
          if (!ready.length) break;
          ready.sort(function (a, b) {
            if (entries[a].round !== entries[b].round) return entries[a].round - entries[b].round;
            function rank(index) { var n = (index + 1) * 2654435761 + (seed + 1) * 2246822519; return (n ^ (n >>> 16)) >>> 0; }
            return rank(a) - rank(b);
          });
          var selected = ready[0], entry = entries[selected];
          waves[wave].push(selected); assignedWave[selected] = wave;
          entry.units.forEach(function (unit) { used[unit] = (used[unit] || 0) | (1 << wave); });
          remaining.splice(remaining.indexOf(selected), 1);
        }
      }
      return remaining.length === 0;
    }
    function solve(remaining) {
      if (!remaining.length) return true;
      if (++nodes > limit) return false;
      var chosen = -1, choices = null;
      for (var i = 0; i < remaining.length; i++) {
        var possible = [];
        for (var w = 0; w < count; w++) if (available(remaining[i], w)) possible.push(w);
        if (!possible.length) return false;
        if (!choices || possible.length < choices.length || (possible.length === choices.length && entries[remaining[i]].round < entries[remaining[chosen]].round)) { chosen = i; choices = possible; if (choices.length === 1) break; }
      }
      var index = remaining[chosen], entry = entries[index];
      choices.sort(function (a, b) { return waves[b].length - waves[a].length || a - b; });
      var next = remaining.slice(); next.splice(chosen, 1);
      for (var j = 0; j < choices.length; j++) {
        var wave = choices[j]; waves[wave].push(index); assignedWave[index] = wave;
        entry.units.forEach(function (unit) { used[unit] = (used[unit] || 0) | (1 << wave); });
        if (solve(next)) return true;
        waves[wave].pop(); assignedWave[index] = -1;
        entry.units.forEach(function (unit) { used[unit] &= ~(1 << wave); });
      }
      return false;
    }
    // A primeira grade válida costumava amontoar os três jogos de uma dupla
    // em horários consecutivos. Descanso e diversidade são preferências, mas
    // capacidade, dia, ordem das rodadas e ausência de simultaneidade são leis.
    function quality() {
      var unitWaves = {}, penalty = 0;
      waves.forEach(function (wave, waveIndex) {
        var teams = {};
        wave.forEach(function (index) {
          entries[index].restUnits.forEach(function (unit) { (unitWaves[unit] || (unitWaves[unit] = [])).push(waveIndex); });
          entries[index].teams.forEach(function (team) { teams[team] = (teams[team] || 0) + 1; });
        });
        Object.keys(teams).forEach(function (team) { penalty += 120 * Math.max(0, teams[team] - 1) ** 2; });
      });
      Object.keys(unitWaves).forEach(function (unit) {
        var times = unitWaves[unit].sort(function (a, b) { return a - b; });
        for (var i = 1; i < times.length; i++) if (times[i] - times[i - 1] === 1) penalty += 1000;
        if (times.length > 1) penalty -= 30 * (times[times.length - 1] - times[0]);
      });
      return penalty;
    }
    var solved = false, best = null, bestQuality = Infinity;
    for (var seed = 0; seed < 256 && (optimizeDistribution || !solved); seed++) {
      if (!fastPack(seed)) continue;
      solved = true;
      var candidateQuality = quality();
      if (candidateQuality < bestQuality) {
        bestQuality = candidateQuality;
        best = waves.map(function (wave) { return wave.slice(); });
      }
    }
    if (best) {
      best.forEach(function (wave, index) { waves[index] = wave; });
      assignedWave.fill(-1);
      waves.forEach(function (wave, index) { wave.forEach(function (entry) { assignedWave[entry] = index; }); });
    }
    if (!solved) {
      waves.forEach(function (wave) { wave.length = 0; }); used = {}; assignedWave.fill(-1);
      solved = solve(entries.map(function (_, index) { return index; }));
    }
    if (!solved) return null;
    if (!isFinite(bestQuality)) bestQuality = quality();
    // Trocas preservam o número de quadras ocupadas em cada horário. Aceitamos
    // apenas melhorias estritas: empate conserva a grade determinística.
    function canMove(index, target) {
      var entry = entries[index];
      if (threeRoundFullGrid && ((entry.round === 1 && target >= 4) || (entry.round === 3 && target < 4))) return false;
      return related[index].every(function (other) {
        var otherWave = assignedWave[other], otherRound = entries[other].round;
        return otherWave !== target && (otherRound === entry.round || (otherRound < entry.round ? otherWave < target : otherWave > target));
      });
    }
    for (var pass = 0; optimizeDistribution && pass < 64; pass++) {
      var improvement = 0, bestSwap = null;
      for (var a = 0; a < entries.length; a++) for (var b = a + 1; b < entries.length; b++) {
        var wa = assignedWave[a], wb = assignedWave[b];
        if (wa === wb) continue;
        assignedWave[a] = wb; assignedWave[b] = wa;
        if (canMove(a, wb) && canMove(b, wa)) {
          var posA = waves[wa].indexOf(a), posB = waves[wb].indexOf(b);
          waves[wa][posA] = b; waves[wb][posB] = a;
          var gain = bestQuality - quality();
          if (gain > improvement) { improvement = gain; bestSwap = [a, b]; }
          waves[wa][posA] = a; waves[wb][posB] = b;
        }
        assignedWave[a] = wa; assignedWave[b] = wb;
      }
      if (!bestSwap) break;
      var first = bestSwap[0], second = bestSwap[1], firstWave = assignedWave[first], secondWave = assignedWave[second];
      waves[firstWave][waves[firstWave].indexOf(first)] = second;
      waves[secondWave][waves[secondWave].indexOf(second)] = first;
      assignedWave[first] = secondWave; assignedWave[second] = firstWave;
      bestQuality -= improvement;
    }
    var result = [];
    waves.forEach(function (wave, waveIndex) { wave.forEach(function (index) {
      var at = day.iniMs + waveIndex * slotMs;
      result.push({ matchId:String(entries[index].m.id), ms:at, iso:new Date(at).toISOString(), dia:dayIndex, onda:waveIndex, extrapolaJanela:false });
    }); });
    return result;
  }

  // Plano PURO: devolve { slots: [{matchId, ms, iso, dia, onda}], slotMin, quadras,
  // dias, cabe } sem tocar em nada. Testável sem DOM e sem Firebase.
  //
  // A regra de paralelismo tem DUAS metades e as duas importam:
  //   1. jogos da MESMA rodada podem ser simultâneos — um por quadra;
  //   2. …MENOS quando dividem jogador. Rei/Rainha é exatamente esse caso: os 3 jogos
  //      de um grupo são os MESMOS 4 uids, e ninguém joga em duas quadras ao mesmo
  //      tempo. Sem esta metade, um grupo do Confra "aconteceria" todo às 09:00.
  window._schGradeEstimada = function (t) {
    try {
      t = t || {};
      var scheduleMode = t.scheduleWindow && t.scheduleWindow.mode;
      if (scheduleMode === 'participants') return null;
      if (scheduleMode === 'organizer' && !(t.scheduleWindow && Array.isArray(t.scheduleWindow.days) && t.scheduleWindow.days.length)) return null;
      // Uma faixa de semanas ou meses sem dias/horários declarados é jogo
      // combinado pelos participantes. Não inventar uma grade nos oito
      // primeiros dias só porque o torneio tem início e fim.
      var explicitDays = t.scheduleWindow && Array.isArray(t.scheduleWindow.days) && t.scheduleWindow.days.length;
      var startDay = String(t.startDate || '').slice(0, 10);
      var endDay = String(t.endDate || '').slice(0, 10);
      if (!scheduleMode && !explicitDays && /^\d{4}-\d{2}-\d{2}$/.test(startDay) && /^\d{4}-\d{2}-\d{2}$/.test(endDay) &&
          Date.parse(endDay + 'T00:00:00Z') - Date.parse(startDay + 'T00:00:00Z') > 7 * 86400000) return null;
      var jan = window._schJanelaTorneio(t);
      // A presença de dias com horários planejados define o modo agendado;
      // a duração entre a primeira e a última data não altera essa escolha.
      if (!jan || jan.invalida || !jan.dias.length) return null;
      var quadras = Math.max(1, parseInt(t.courtCount, 10) || (Array.isArray(t.courtNames) ? t.courtNames.length : 0) || 1);
      var all = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : (Array.isArray(t.matches) ? t.matches : []);
      if (t.scheduleWindow && t.scheduleWindow.interleavedPlan) return _schGradeIntercalada(t, jan, all, quadras);
      var jogos = (all || []).filter(function (m) {
        return m && !m.isBye && !m.isSitOut && !m.winner;
      });
      if (!jogos.length) return null;
      var atomica = _schGradeMonarchAtomica(t, jan, jogos, all, quadras);
      if (atomica) return atomica;
      if (t.scheduleWindow && Array.isArray(t.scheduleWindow.categoryWindows) && t.scheduleWindow.categoryWindows.length) {
        return _schGradeComJanelasCategorias(t, jan, jogos, quadras);
      }

      // Agrupa por categoria/fase/rodada. Quando há agenda de categorias,
      // cada bloco começa no dia e na posição explicitamente escolhidos; sem
      // agenda, a chave histórica continua usando apenas fase/rodada.
      var agendaCategorias = window._schCategorySchedule(t), indiceDia = {};
      jan.dias.forEach(function (dia, index) { indiceDia[dia.ymd] = index; });
      var chaves = [], porChave = {};
      jogos.forEach(function (m) {
        var f = (m.phaseIndex != null) ? m.phaseIndex : (t.currentPhaseIndex || 0);
        var r = (m.round == null) ? 0 : m.round;
        var categoria = _schCategoriaDoJogo(m), agenda = agendaCategorias[categoria];
        var requiredDay = String(m.requiredDay || '').slice(0, 10);
        var fixedSlot = requiredDay && agenda && agenda.find(function (slot) { return slot.day === requiredDay; });
        // ⛔ A dupla Fem Light da sexta jamais pode migrar para quinta por
        // balanceamento automático de rodadas ou janela curta.
        if (requiredDay && !fixedSlot) throw new Error('Dia obrigatório da partida ausente da agenda.');
        var k = (agenda ? categoria : '') + '|' + f + '|' + r + '|' + requiredDay;
        if (!porChave[k]) {
          porChave[k] = { fase:f, rodada:r, categoria:categoria, agendas:agenda || null, agenda:fixedSlot || null, requiredDay:requiredDay, ms:[] };
          chaves.push(k);
        }
        porChave[k].ms.push(m);
      });
      // Distribui blocos consecutivos de cada categoria pelos dias escolhidos.
      // Ex.: 4 rodadas em dois dias = R1/R2 no primeiro, R3/R4 no segundo.
      var keysByCategory = {};
      chaves.forEach(function (key) { var block = porChave[key], name = block.categoria; if (block.agendas && name && !block.requiredDay) (keysByCategory[name] || (keysByCategory[name] = [])).push(key); });
      Object.keys(keysByCategory).forEach(function (category) {
        var keys = keysByCategory[category];
        keys.sort(function (a, b) { var A = porChave[a], B = porChave[b]; return (A.fase - B.fase) || (A.rodada - B.rodada); });
        var agendas = porChave[keys[0]].agendas;
        keys.forEach(function (key, index) { porChave[key].agenda = agendas[Math.min(agendas.length - 1, Math.floor(index * agendas.length / keys.length))]; });
      });
      // A organização escolhe se conclui uma categoria antes da seguinte ou se
      // intercala R1 de todas, depois R2 de todas etc. A preferência pertence à
      // agenda das categorias e não ao modo estruturado/livre dos confrontos.
      // A cadência pertence a CADA dia. Mantemos executionOrder apenas como
      // compatibilidade com sorteios anteriores à escolha por dia.
      var ordemLegada = t.categorySchedule && t.categorySchedule.executionOrder === 'rounds' ? 'rounds' : 'categories';
      function ordemDoDia(index) {
        return jan.dias[index] && jan.dias[index].categoryFlow === 'rounds' ? 'rounds' :
          (jan.dias[index] && jan.dias[index].categoryFlow === 'categories' ? 'categories' : ordemLegada);
      }
      chaves.sort(function (a, b) {
        var A = porChave[a], B = porChave[b];
        var ad = A.agenda && indiceDia[A.agenda.day] != null ? indiceDia[A.agenda.day] : 0;
        var bd = B.agenda && indiceDia[B.agenda.day] != null ? indiceDia[B.agenda.day] : 0;
        var ao = A.agenda ? A.agenda.order : 9999, bo = B.agenda ? B.agenda.order : 9999;
        if (ad !== bd) return ad - bd;
        if (ordemDoDia(ad) === 'rounds') return (A.fase - B.fase) || (A.rodada - B.rodada) || (ao - bo) || A.categoria.localeCompare(B.categoria);
        return (ad - bd) || (ao - bo) || A.categoria.localeCompare(B.categoria) || (A.fase - B.fase) || (A.rodada - B.rodada);
      });

      var teamSchedule = t.teamCompetition && t.teamCompetition.schedule;
      // Livre altera os confrontos, não a obrigação de ocupar a grade. O
      // encaixe por blocos abaixo deixava buracos mesmo com 48 jogos por dia.
      var packedTeamDay = teamSchedule && teamSchedule.enabled === true &&
        (teamSchedule.mode === 'structured' || teamSchedule.mode === 'free') &&
        t.categorySchedule && t.categorySchedule.confirmed === true && jogos.some(function (m) { return !!m.requiredDay; });
      var strictTeamDay = packedTeamDay && Number(teamSchedule.gamesPerTeam) === 3 &&
        Array.isArray(teamSchedule.pairDayAssignments) && teamSchedule.pairDayAssignments.length > 0 &&
        // Replanejar a partir de um torneio já em andamento não pode exigir
        // que o subgrafo de partidas restantes continue 3-regular.
        (all || []).filter(function (m) { return m && !m.isBye && !m.isSitOut; }).length === jogos.length;
      var strictFailed = false;
      if (packedTeamDay) {
        var byDay = jan.dias.map(function () { return []; }), assigned = true;
        chaves.forEach(function (key) {
          var block = porChave[key], day = block.agenda && indiceDia[block.agenda.day];
          if (day == null) assigned = false;
          else byDay[day] = byDay[day].concat(block.ms);
        });
        var durationMinutes = window._minutosDaPartida(t, window._faseDoTorneio(t, (jogos[0] && jogos[0].phaseIndex) || 0)) || 30;
        var sameDuration = jogos.every(function (m) { return (window._minutosDaPartida(t, window._faseDoTorneio(t, m.phaseIndex || 0)) || 30) === durationMinutes; });
        if (strictTeamDay && (!assigned || !sameDuration)) strictFailed = true;
        if (assigned && sameDuration) {
          var packed = [], full = true;
          byDay.forEach(function (matches, index) {
            var result = strictTeamDay ? _schPackTeamDayStrict(t, matches, jan.dias[index], index, quadras, durationMinutes * _MIN) :
              _schPackStructuredDay(t, matches, jan.dias[index], index, quadras, durationMinutes * _MIN);
            if (!result) full = false; else packed = packed.concat(result);
          });
          if (full && packed.length === jogos.length && new Set(packed.map(function (slot) { return slot.matchId; })).size === jogos.length) {
            var extraPacked = jan.dias.map(function () { return 0; });
            packed.forEach(function (slot) {
              extraPacked[slot.dia] = Math.max(extraPacked[slot.dia], Math.max(0, slot.ms + durationMinutes * _MIN - jan.dias[slot.dia].fimMs));
            });
            var manualOutside = strictTeamDay && jogos.some(function (m) {
              if (!m.scheduledAt || (m.scheduledKind === 'estimate' && m.scheduleLocked !== true)) return false;
              var at = Date.parse(m.scheduledAt);
              var day = jan.dias.find(function (d) { return d.ymd === String(m.requiredDay || '').slice(0, 10); });
              return !day || !isFinite(at) || at < day.iniMs || at + durationMinutes * _MIN > day.fimMs;
            });
            return {
            slots:packed, quadras:quadras, dias:jan.dias.length,
            cabe:!manualOutside && extraPacked.every(function (value) { return value === 0; }),
            cadenceValid:strictTeamDay && !manualOutside,
            fimMs:packed.reduce(function (max, slot) { return Math.max(max, slot.ms + durationMinutes * _MIN); }, jan.dias[0].iniMs),
            extraPorDia:extraPacked, extraMs:extraPacked.reduce(function (sum, value) { return sum + value; }, 0),
            executionOrder:ordemLegada, slotMin:durationMinutes
          }; }
          if (strictTeamDay) strictFailed = true;
        }
        // Se o plano estrito não couber, o caminho histórico abaixo ainda
        // permite visualizar partidas e excedentes no mesmo dia. Porém a
        // prévia continua cabe:false mesmo quando esse desenho frouxo couber:
        // quadras ocupadas não autorizam quebrar a cadência escolhida.
      }

      var slots = [], cursores = jan.dias.map(function (dia) { return dia.iniMs; }), onda = 0, estourou = false, fimMs = cursores[0], extraPorDia = jan.dias.map(function () { return 0; });
      // A memória é por categoria: uma espera em Fem Light não compra nem
      // consome descanso em Masc Light. O número guarda a última onda em que a
      // dupla jogou; quem está há mais ondas sem jogar vem primeiro na rodada
      // seguinte. Assim uma dupla não recebe uma segunda folga enquanto outra
      // da mesma categoria ainda aguarda a primeira oportunidade de descansar.
      var ultimaOndaPorCategoria = {}, proximaOndaPorCategoria = {};
      chaves.forEach(function (k) {
        var bloco = porChave[k];
        var diaIdx = bloco.agenda && indiceDia[bloco.agenda.day] != null ? indiceDia[bloco.agenda.day] : 0;
        var cursor = cursores[diaIdx];
        var slotMin = window._minutosDaPartida(t, window._faseDoTorneio(t, bloco.fase)) || 30;
        // Monta as ondas da rodada por prioridade de descanso. Entre jogos
        // igualmente viáveis, entram antes as duplas cuja última partida foi
        // mais antiga. Ainda respeitamos a capacidade das quadras e nunca
        // colocamos o mesmo jogador em duas partidas simultâneas.
        var ondas = [];
        var pendentes = bloco.ms.map(function (m, index) {
          var group = _schGroupKey(m);
          var units = _schMatchRestUnits(m);
          if (group) units.push(group);
          return { m:m, index:index, uids:_schMatchUids(t, m), units:units, group:group };
        });
        var categoriaDescanso = bloco.categoria || '__sem_categoria__';
        var ultimas = ultimaOndaPorCategoria[categoriaDescanso] || (ultimaOndaPorCategoria[categoriaDescanso] = {});
        var ondaCategoria = proximaOndaPorCategoria[categoriaDescanso] || 0;
        while (pendentes.length) {
          var candidatos = pendentes.slice().sort(function (a, b) {
            function prioridade(item) {
              // Nunca jogou nesta categoria = mais antigo; mantém a ordem
              // original apenas como desempate determinístico.
              return item.units.reduce(function (sum, unit) { return sum + (Object.prototype.hasOwnProperty.call(ultimas, unit) ? ultimas[unit] : -1000000); }, 0);
            }
            return prioridade(a) - prioridade(b) || a.index - b.index;
          });
          var alvo = { jogos: [], uids: {}, units: [] };
          candidatos.forEach(function (item) {
            if (alvo.jogos.length >= quadras) return;
            var conflita = item.uids.some(function (u) { return alvo.uids[u]; }) ||
              (item.group && alvo.units.indexOf(item.group) !== -1);
            if (conflita) return;
            alvo.jogos.push(item.m);
            alvo.units = alvo.units.concat(item.units);
            item.uids.forEach(function (u) { alvo.uids[u] = 1; });
            var pos = pendentes.indexOf(item);
            if (pos !== -1) pendentes.splice(pos, 1);
          });
          // Um jogo sem uid ainda precisa ocupar uma onda; este fallback evita
          // qualquer laço caso o documento antigo esteja incompleto.
          if (!alvo.jogos.length) {
            var unico = pendentes.shift();
            alvo.jogos.push(unico.m);
            alvo.units = unico.units;
            unico.uids.forEach(function (u) { alvo.uids[u] = 1; });
          }
          alvo.units.forEach(function (unit) { ultimas[unit] = ondaCategoria; });
          ondaCategoria++;
          ondas.push(alvo);
        }
        proximaOndaPorCategoria[categoriaDescanso] = ondaCategoria;
        ondas.forEach(function (o) {
          // Categoria marcada para um dia nunca muda de dia, mas NENHUM jogo
          // necessário pode desaparecer da prévia quando a janela é curta.
          // Mantemos o slot no próprio dia e o marcamos como excedente: assim a
          // organização vê exatamente o que falta acomodar, em vez de acreditar
          // que uma chave incompleta é uma agenda viável.
          var extrapolaJanela = cursor + slotMin * _MIN > jan.dias[diaIdx].fimMs;
          if (extrapolaJanela) {
            estourou = true;
            extraPorDia[diaIdx] = Math.max(extraPorDia[diaIdx], cursor + slotMin * _MIN - jan.dias[diaIdx].fimMs);
          }
          o.jogos.forEach(function (m) {
            slots.push({ matchId: String(m.id), ms: cursor, iso: new Date(cursor).toISOString(), dia: diaIdx, onda: onda, extrapolaJanela:extrapolaJanela });
          });
          cursor += slotMin * _MIN;
          onda++;
        });
        cursores[diaIdx] = cursor;
        if (cursor > fimMs) fimMs = cursor;
      });
      /*
       * ⛔ NUNCA deixe uma quadra livre se existir jogo independente que caiba na
       * mesma onda. O cursor por categoria acima preserva ordem e descansos, mas
       * uma categoria com só quatro confrontos deixava duas das seis quadras
       * vazias e empurrava a categoria seguinte para depois — chegando a estourar
       * a janela do torneio. Compactamos SOMENTE para trás, na mesma data: não
       * atravessa a agenda escolhida, não antecipa rodada dependente e nunca põe
       * uma dupla duas vezes no mesmo horário.
       *
       * "Concentradas" continua significando que a categoria tem prioridade; as
       * vagas que ela não consegue ocupar são usadas por partidas independentes,
       * pois quadra ociosa não é descanso nem preserva regra esportiva alguma.
       */
      function _compactarSlotsNaMesmaJanela() {
        var porId = {};
        jogos.forEach(function (m) { porId[String(m.id)] = m; });
        slots.forEach(function (s) {
          var m = porId[s.matchId];
          s._categoria = _schCategoriaDoJogo(m);
          s._fase = (m && m.phaseIndex != null) ? m.phaseIndex : (t.currentPhaseIndex || 0);
          s._rodada = (m && m.round != null) ? m.round : 0;
          s._uids = _schMatchUids(t, m);
          s._group = _schGroupKey(m);
          s._duracao = (window._minutosDaPartida(t, window._faseDoTorneio(t, s._fase)) || 30) * _MIN;
        });
        function anterior(a, b) {
          return a._fase < b._fase || (a._fase === b._fase && a._rodada < b._rodada);
        }
        function podeAdiantar(slot, destino) {
          /* Toda rodada anterior da mesma categoria precisa já estar encerrada. */
          for (var i = 0; i < slots.length; i++) {
            var outro = slots[i];
            if (outro === slot || outro.dia !== slot.dia || outro._categoria !== slot._categoria) continue;
            if (anterior(outro, slot) && outro.ms >= destino) return false;
          }
          /* O mesmo atleta/dupla não pode ocupar duas partidas sobrepostas. */
          for (var j = 0; j < slots.length; j++) {
            var ocupante = slots[j];
            if (ocupante === slot || ocupante.dia !== slot.dia ||
                !(destino < ocupante.ms + ocupante._duracao && ocupante.ms < destino + slot._duracao)) continue;
            if ((slot._group && slot._group === ocupante._group) ||
                slot._uids.some(function (uid) { return ocupante._uids.indexOf(uid) !== -1; })) return false;
          }
          /* Preencher uma quadra vazia não pode fabricar uma sequência de dois
           * jogos sem descanso. A compactação só antecipa; portanto este freio
           * nunca alonga a agenda nem altera o desenho já salvo — apenas deixa
           * o card na sua onda original quando o avanço o colocaria logo após
           * outro jogo do mesmo atleta. [[regression_compaction_never_creates_back_to_back]] */
          for (var k = 0; k < slots.length; k++) {
            var anteriorDireto = slots[k];
            if (anteriorDireto === slot || anteriorDireto.dia !== slot.dia || anteriorDireto.ms + anteriorDireto._duracao !== destino) continue;
            if ((slot._group && slot._group === anteriorDireto._group) ||
                slot._uids.some(function (uid) { return anteriorDireto._uids.indexOf(uid) !== -1; })) return false;
          }
          return true;
        }
        /*
         * A passagem precisa chegar a um ponto fixo. Um único forEach deixa
         * lacunas artificiais quando uma R1 posterior ocupa uma vaga só DEPOIS
         * de a R2 já ter sido examinada: a R2 não é reavaliada e uma onda inteira
         * fica vazia. Isso apareceu no Neon como 19:10, 20:55 e 22:40 livres,
         * embora houvesse jogos independentes para as seis quadras.
         *
         * Cada movimento é estritamente para trás e só para um horário já
         * existente; portanto o processo termina. Não é "tempo de respiro":
         * havendo jogo elegível, a próxima onda deve ocupar as quadras livres.
         */
        var mudouCompactacao = true, passagensCompactacao = 0;
        while (mudouCompactacao && passagensCompactacao++ < slots.length) {
          mudouCompactacao = false;
          slots.forEach(function (slot) {
            var horarios = {}, inicioDoDia = jan.dias[slot.dia] && jan.dias[slot.dia].iniMs;
            if (inicioDoDia != null && inicioDoDia < slot.ms) horarios[inicioDoDia] = true;
            slots.forEach(function (s) {
              if (s.dia !== slot.dia || s === slot) return;
              // O próximo horário possível é o fim de uma onda já ocupada, não
              // apenas o começo de outra. Sem isto, 19:10 não existe como alvo
              // depois que 18:35 foi preenchido, e a quadra fica vazia sem razão.
              var fim = s.ms + s._duracao;
              if (fim < slot.ms) horarios[fim] = true;
            });
            Object.keys(horarios).map(Number).sort(function (a, b) { return a - b; }).some(function (destino) {
              var ocupados = slots.filter(function (s) {
                return s !== slot && s.dia === slot.dia &&
                  destino < s.ms + s._duracao && s.ms < destino + slot._duracao;
              }).length;
              if (ocupados >= quadras || !podeAdiantar(slot, destino)) return false;
              slot.ms = destino;
              slot.iso = new Date(destino).toISOString();
              mudouCompactacao = true;
              return true;
            });
          });
        }
        slots.forEach(function (s) { delete s._categoria; delete s._fase; delete s._rodada; delete s._uids; delete s._group; delete s._duracao; });
      }
      _compactarSlotsNaMesmaJanela();
      // A compactação pode trazer para dentro uma partida que inicialmente
      // ultrapassava a janela. Recalculamos a marca e o excedente pelo slot
      // definitivo: a faixa zebrada representa a agenda que a tela exibe.
      estourou = false;
      extraPorDia = jan.dias.map(function () { return 0; });
      var jogoPorId = {};
      jogos.forEach(function (m) { jogoPorId[String(m.id)] = m; });
      slots.forEach(function (slot) {
        var jogo = jogoPorId[slot.matchId], fase = jogo && jogo.phaseIndex != null ? jogo.phaseIndex : (t.currentPhaseIndex || 0);
        var duracao = (window._minutosDaPartida(t, window._faseDoTorneio(t, fase)) || 30) * _MIN;
        var dia = jan.dias[slot.dia];
        slot.extrapolaJanela = !!(dia && slot.ms + duracao > dia.fimMs);
        if (slot.extrapolaJanela) {
          estourou = true;
          extraPorDia[slot.dia] = Math.max(extraPorDia[slot.dia], slot.ms + duracao - dia.fimMs);
        }
      });
      return {
        // A janela expõe `dias` como array; a grade expõe a QUANTIDADE para a
        // UI. `slots` é sempre a lista canônica de {matchId, ms} consumida pela
        // agenda operacional — manter esse contrato entre cliente e vendor.
        slots: slots, quadras: quadras, dias: jan.dias.length,
        cabe: !estourou && !strictFailed, cadenceValid:false, fimMs: fimMs, extraPorDia:extraPorDia,
        extraMs: extraPorDia.reduce(function (sum, value) { return sum + value; }, 0),
        executionOrder:ordemLegada,
        // slotMin da 1ª fase — só informativo (cada fase tem o seu, ver o loop acima)
        slotMin: window._minutosDaPartida(t, window._faseDoTorneio(t, (jogos[0] && jogos[0].phaseIndex) || 0)) || 30
      };
    } catch (e) { return null; }
  };

  window._schPartidaImovel = function (m) {
    if (!m || typeof m !== 'object') return false;
    // Uma chamada já ocupa fisicamente a quadra, mesmo antes de sair o placar.
    if (m.courtCalledAt || m.liveScored === true || m.startedAt || m.resultAt || m.completedAt || m.wo === true || m.winner != null ||
        (m.pendingResult && m.pendingResult.proposedAt)) return true;
    if (Array.isArray(m.sets) && m.sets.length) return true;
    return (typeof m.scoreP1 === 'number' && m.scoreP1 > 0) || (typeof m.scoreP2 === 'number' && m.scoreP2 > 0);
  };

  // GRAVA o plano nos jogos. Devolve quantos carimbou. Nunca toca em data combinada
  // por gente (kind 'organizer'/'consensus') — a invariante do topo desta seção.
  // Jogo legado com scheduledAt e SEM kind é tratado como combinado: veio de antes
  // desta régua existir, e o único jeito de ter data lá era alguém ter combinado.
  window._schAplicarGrade = function (t, alterados) {
    var plano = window._schGradeEstimada(t);
    if (!plano || !plano.slots.length || (!plano.cabe && plano.cadenceValid !== true && !(plano.interleaved && plano.complete && plano.allowOverflow))) return 0;
    var n = 0;
    plano.slots.forEach(function (s) {
      var m = _schFindMatch(t, s.matchId);
      if (!m) return;
      if (window._schPartidaImovel(m)) return;
      if (plano.atomica === true) {
        if (m.scheduleLocked === true || (m.court && m.scheduleSource !== 'estimate') ||
            (m.scheduleSource && m.scheduleSource !== 'estimate') ||
            (m.scheduledAt && m.scheduledKind !== 'estimate') ||
            (m.scheduledKind && m.scheduledKind !== 'estimate')) return;
        var changed = m.scheduledAt !== s.iso || m.scheduledKind !== 'estimate' ||
          Number(m.scheduledGameNumber) !== s.scheduledGameNumber || m.court !== s.court ||
          m.scheduleSource !== 'estimate' || m.scheduledBy !== '' ||
          (s.groupAssignment && (m.scheduledGroupLabel!==s.groupAssignment.label || m.scheduledGroupEntry!==s.groupAssignment.entry));
        if (!changed) return;
        m.scheduledAt = s.iso;
        m.scheduledBy = '';
        m.scheduledKind = 'estimate';
        m.scheduledGameNumber = s.scheduledGameNumber; m.scheduledCourt = s.court;
        if (s.groupAssignment) {
          m.scheduledGroupLabel=s.groupAssignment.label;
          m.scheduledGroupEntry=s.groupAssignment.entry;
        }
        m.court = s.court;
        m.scheduleSource = 'estimate';
        if (Array.isArray(alterados)) alterados.push(m);
        n++;
        return;
      }
      if (m.scheduledAt && m.scheduledKind !== 'estimate') return; // combinado manda
      if (m.scheduledAt === s.iso && m.scheduledKind === 'estimate') return; // já está lá
      m.scheduledAt = s.iso;
      m.scheduledBy = '';
      m.scheduledKind = 'estimate';
      if (Array.isArray(alterados)) alterados.push(m);   // quem persiste precisa saber QUAIS
      n++;
    });
    return n;
  };

  // ─── chip / botão no card ──────────────────────────────────────────────────────
  // Pílula da data já definida. Azul-claro = gente marcou (organizador ou consenso),
  // âmbar com "≈" = conta do sistema (grade estimada). Cor NUNCA é o único sinal —
  // o "≈" e o title dizem a mesma coisa em texto, pra quem não distingue as duas.
  function _chipData(iso, kind, onClick) {
    var est = (kind === 'estimate');
    var cor = est ? '245,158,11' : '56,189,248';
    var txt = est ? '#fbbf24' : '#7dd3fc';
    var tit = est ? 'Horário estimado pelo sistema — muda quando o organizador aponta ou os jogadores combinam' : 'Horário definido';
    var tag = onClick ? 'button type="button" class="btn btn-micro hover-lift" onclick="' + onClick + '"' : 'span';
    return '<' + tag + ' title="' + tit + (onClick ? ' — toque para alterar' : '') + '" style="display:inline-flex;align-items:center;gap:5px;background:rgba(' + cor + ',0.14);border:1px solid rgba(' + cor + ',0.45);color:' + window._spCor(txt, 'color') + ';font-weight:800;font-size:0.78rem;border-radius:999px;padding:5px 12px;">📅 ' + (est ? '≈ ' : '') + _esc(_fmtDateTime(iso)) + '</' + (onClick ? 'button' : 'span') + '>';
  }
  window._schChipData = _chipData;

  // Atualização otimista do trecho canônico do card. A chave e Novidades usam o
  // mesmo render; trocar este slot evita deixar o botão "Propor datas" na tela
  // depois de o organizador ou os jogadores já terem marcado o horário.
  window._schRefreshCardChip = function (t, m) {
    try {
      if (!m || m.id == null || !document || typeof document.querySelectorAll !== 'function') return;
      var slots = document.querySelectorAll('[data-schedule-chip]');
      var html = window._schCardChip(t, m);
      for (var i = 0; i < slots.length; i++) {
        if (String(slots[i].getAttribute('data-schedule-match-id')) === String(m.id)) slots[i].innerHTML = html;
      }
      // O mesmo card exibe a data abaixo de "JOGO N". Atualiza-a no instante da
      // confirmação local, antes de qualquer snapshot do Firestore chegar, para a
      // pessoa não continuar vendo o prazo antigo depois de agendar.
      var timelineSlots = document.querySelectorAll('[data-match-time-status]');
      var timelineHtml = (typeof window._matchCardTimelineTextHtml === 'function')
        ? window._matchCardTimelineTextHtml(t, m) : '';
      for (var j = 0; j < timelineSlots.length; j++) {
        var sameMatch = String(timelineSlots[j].getAttribute('data-match-time-match-id')) === String(m.id);
        var sameTournament = !t || t.id == null || String(timelineSlots[j].getAttribute('data-match-time-tournament-id')) === String(t.id);
        if (sameMatch && sameTournament) {
          var groupLabel = timelineSlots[j].getAttribute('data-operations-group');
          timelineSlots[j].innerHTML = groupLabel && typeof window._bracketOperationalCategoryHtml === 'function'
            ? window._bracketOperationalCategoryHtml(timelineHtml, groupLabel,
                window._isConcentratedTournament && window._isConcentratedTournament(t)
                  ? (m.category || m.tierLabel || '') : '')
            : timelineHtml;
        }
      }
    } catch (e) {}
  };

  window._schCardChip = function (t, m) {
    try {
      if (!t || !m) return '';
      // v1.2.2: retorna elemento PURO (sem wrapper próprio), igual ao _schGroupChip.
      // Quem centraliza é o rodapé do card (_cardFooterChips em bracket.js), que agora
      // divide a linha com o "💬 Criar grupo" (wa-group.js). Único call site.
      // ⚠️ v2.0.75 · A DATA VEM ANTES DE QUALQUER SUPRESSÃO — inclusive a do Rei/Rainha.
      // O `if (m.isMonarch) return ''` era a PRIMEIRA linha desta função, e o efeito
      // colateral é que um jogo de grupo nunca mostrava a data fora da tela da chave:
      // quem a mostrava era o botão do GRUPO (_schGroupChip), que mora no cabeçalho do
      // grupo — e as "📣 Novidades no seu torneio" da dashboard renderizam o CARD
      // (renderMatchCard), não o cabeçalho. Pedido do dono: a data aparece no botão
      // _inclusive nas novidades_. A supressão do monarch continua valendo pra AÇÃO
      // (propor é único por grupo); ela só não vale mais pra INFORMAÇÃO.
      /* ⛔⛔ JOGO JÁ DISPUTADO NÃO MOSTRA DATA MARCADA. Relato do dono, 27/set/2026, jogo 120:
       * o card dizia "Jogado em 26/09 08:33" no topo e, embaixo, um botão "📅 18/09 às 11:00" —
       * a data em que se combinou jogar, já passada e já cumprida. Duas informações sobre o mesmo
       * jogo, uma delas obsoleta, e a obsoleta com cara de botão.
       * ⛔ O DEFEITO ERA DE ORDEM: este bloco devolvia a data ANTES da linha que descarta jogo
       * decidido, logo ele sobrevivia ao resultado. A ordem existia por um motivo real — fazer a
       * data aparecer nas Novidades, onde o botão do grupo não chega — e esse motivo continua
       * valendo para jogo AINDA NÃO disputado. O que faltava era o outro lado da borda.
       * ⇒ o critério é o MESMO que acende "Jogado em" no topo do card
       * (`_matchCardTimelineTextHtml`): havendo resultado, a linha do tempo manda, e o combinado
       * some. Não pode haver duas datas discordando no mesmo card.
       * [[feedback_a_defesa_vaza_pela_borda]] */
      var _jaDisputado = window._schPartidaImovel(m);
      var _staleSchedule = m.schedule && !_schKnownSidesValid(m.schedule.knownSides, m);
      if (m.scheduledAt && !_jaDisputado && !_staleSchedule) {
        var open = 'event.stopPropagation(); window._schOpenMatch(\'' + _attr(t.id) + '\',\'' + _attr(m.id) + '\')';
        return _chipData(m.scheduledAt, m.scheduledKind, open);
      }
      if (m.isMonarch) return '';
      if (m.winner || m.isBye || m.isSitOut) return '';
      if (!_schPodePrepararJogo(t, m)) return '';
      var cu = _cu(); if (!cu || !cu.uid) return '';
      // 2.1.7: PORTA ÚNICA — jogador do confronto OU organizador/co-host.
      if (!_schPodeGerirJogo(t, m, cu)) return '';
      // O rival pode estar pendente: proposta é preparação, não confirmação.
      var n = (!_staleSchedule && m.schedule && Array.isArray(m.schedule.options)) ? m.schedule.options.length : 0;
      // v4.1.25: volume + altura PADRÃO (mesmas classes dos botões do header do card):
      // .btn dá o volume almofadado, .btn-shine o brilho, .btn-micro a altura padrão.
      // ⭐ COM PROPOSTA NA MESA o botão MUDA (pedido do dono, 03/set): recebe o brilho PADRÃO que
      // varre o botão da esquerda pra direita (`sp-shine-dica`, finito — regra 1.9.90) e diz o que
      // há pra ver — "Veja data proposta", em fonte menor — em vez de convidar a propor de novo.
      // O dado é POR JOGO (m.schedule deste confronto), nunca do grupo vizinho.
      var _temProposta = n > 0;
      return window._spMatchActionButtonHtml('schedule',
        // ⭐ DUAS LINHAS, COMO OS VIZINHOS (dono, 04/set/2026: _"o veja data proposta pode ter
        // menos largura se dividir o texto em 2 linhas como no aplicar WO e seu grupo de whats
        // de jogo"_). O idioma da casa é o `<br>` no próprio rótulo — 'Aplicar<br>W.O.'
        // ([[project_wo_button_standard]]) e 'Seu grupo<br>de whats de jogo' (wa-group.js).
        // ⛔ E A FONTE NÃO SOBE. Eu ia devolver o 0.72rem dos irmãos "já que agora cabe" — mas
        // o pedido era MENOS LARGURA, e no celular a fileira de botões do card já está
        // estourando a tela. Aumentar a fonte andaria na direção contrária do que ele pediu.
        (_temProposta ? '📅 Veja<br>data proposta' : '📅 Propor datas') +
        (n ? ' <span style="background:var(--sp-g-255-255-255-025,rgba(255,255,255,0.25));border-radius:999px;padding:1px 7px;font-size:0.62rem;">' + n + '</span>' : ''),
        'event.stopPropagation(); window._schOpenMatch(\'' + _attr(t.id) + '\',\'' + _attr(m.id) + '\')',
        { extraClass: _temProposta ? 'sp-match-action--compact' : '' });
    } catch (e) { return ''; }
  };

  // ─── grupo Rei/Rainha: 1 enquete pros 3 jogos (mesmos 4 jogadores) ──────────────
  // O portador do schedule é o 1º match jogável do grupo (m0). Os 3 jogos
  // compartilham os MESMOS 4 uids → m0 já resolve o grupo todo. Ao combinar,
  // espelha scheduledAt nos 3 jogos (consumidores downstream leem por match).
  var _schGroupMode = null; // = id do m0 quando o overlay está em modo grupo

  // Índice do grupo — MESMA leitura do phases-engine (groupIdx, com monarchGroup
  // como o nome histórico do bracket-logic). É o que o motor GRAVA no jogo.
  function _schGroupIdx(m) {
    if (!m) return null;
    if (m.groupIdx != null) return m.groupIdx;
    if (m.monarchGroup != null) return m.monarchGroup;
    return null;
  }
  function _schGroupKey(m) {
    var index = _schGroupIdx(m);
    if (!m || !m.isMonarch || index == null) return '';
    // O índice recomeça em cada categoria; a categoria faz parte da identidade.
    return 'grp:' + JSON.stringify([m.phaseIndex == null ? null : m.phaseIndex,
      m.round == null ? null : m.round, String(m.category || ''), String(index)]);
  }
  window._schGroupKey = _schGroupKey;

  // Quem são os IRMÃOS de grupo do m0 (os outros jogos das mesmas 4 pessoas).
  //
  // A resposta vem da ÂNCORA ESTRUTURAL que o motor grava — fase + rodada + índice
  // do grupo — e NÃO de uma chave derivada dos jogadores. Derivar era o desenho
  // anterior e ele falhou catastroficamente: com o nome removido das entradas pelo
  // strip do save, a chave saía VAZIA pra todo mundo, os 27 grupos do Confra viraram
  // "um grupo só" e o link de WhatsApp de um grupo foi espelhado nos 81 jogos.
  // Chave derivada de dado que pode faltar não é identidade — o índice do grupo é.
  function _schGroupMatches(t, m0) {
    if (!m0) return [];
    var all = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : (Array.isArray(t.matches) ? t.matches : []);
    all = all || [];
    var round = m0.round;
    var gi = _schGroupIdx(m0);
    var ph = (m0.phaseIndex != null) ? m0.phaseIndex : null;
    if (gi != null) {
      var sibs = all.filter(function (m) {
        if (!m || !m.isMonarch || m.round !== round) return false;
        if (_schGroupIdx(m) !== gi) return false;
        if (((m.phaseIndex != null) ? m.phaseIndex : null) !== ph) return false;
        // Dados antigos sem categoria ainda seguem a identidade estrutural.
        return !m.category || !m0.category || String(m.category) === String(m0.category);
      });
      if (sibs.length) return _sane(sibs, m0);
    }
    // Legado sem índice de grupo no jogo: cai na chave de uids. Aqui a regra dura —
    // CHAVE VAZIA NUNCA AGRUPA. Sem saber quem joga, o grupo é só o próprio jogo;
    // é melhor perder o espelho (o outro card mostra "Criar grupo") do que espalhar
    // o link/horário de um grupo pelo torneio inteiro.
    var key = _schMatchUids(t, m0).slice().sort().join(',');
    if (!key) return [m0];
    var byKey = all.filter(function (m) {
      return m && m.isMonarch && m.round === round && _schMatchUids(t, m).slice().sort().join(',') === key;
    });
    return byKey.length ? _sane(byKey, m0) : [m0];
  }

  // TRAVA DE SANIDADE — última linha de defesa dos dois espelhos (link do WhatsApp
  // e horário combinado). `_buildMonarchGroup` é a FONTE ÚNICA que cria grupo
  // Rei/Rainha e ela sempre produz 4 jogadores → 3 jogos (AB×CD, AC×BD, AD×BC).
  // Um "grupo" com mais que isso é bug de agrupamento, não um grupo grande — e o
  // preço do bug é escrever o dado de um grupo em cima dos outros (foi o que
  // aconteceu no Confra: 81 jogos com o mesmo link). Na dúvida, não espalha.
  var MONARCH_GROUP_MAX = 3;
  function _sane(sibs, m0) {
    if (sibs.length <= MONARCH_GROUP_MAX) return sibs;
    try { console.error('[schedule-poll] agrupamento suspeito:', sibs.length, 'jogos pro grupo de', m0 && m0.id, '— espelho cancelado'); } catch (e) {}
    return [m0];
  }
  // Exposto pro wa-group.js — no Rei/Rainha o grupo do WhatsApp é ÚNICO por
  // grupo (3 jogos, mesmas 4 pessoas), então ele espelha pelos irmãos igual ao
  // _schMirrorToGroup faz com o scheduledAt.
  window._schGroupMatches = _schGroupMatches;
  function _schGroupFirst(groupMatches) {
    if (!Array.isArray(groupMatches) || !groupMatches.length) return null;
    return groupMatches.find(function (m) { return m && !m.isBye && !m.isSitOut; }) || groupMatches[0];
  }

  // chip ÚNICO do grupo (vai no cabeçalho do grupo, ao lado de "Faltou alguém?").
  window._schGroupChip = function (t, groupMatches) {
    try {
      if (!t || !Array.isArray(groupMatches) || !groupMatches.length) return '';
      var m0 = _schGroupFirst(groupMatches); if (!m0) return '';
      var _comData = m0.scheduledAt ? m0 : (groupMatches.find(function (m) { return m && m.scheduledAt; }) || null);
      var schedISO = _comData && _comData.scheduledAt;
      // ⚠️ v2.0.75 · A DATA vem ANTES do gate de "sou jogador deste grupo". O gate
      // continua valendo pra AÇÃO (só quem joga propõe), mas a data definida é
      // informação do torneio — quem olha o grupo de fora tem que ver quando ele joga.
      // Mesmo motivo do irmão _schCardChip: sem isto, a data sumia fora da chave.
      var open = 'event.stopPropagation(); window._schOpenGroup(\'' + _attr(t.id) + '\',\'' + _attr(m0.id) + '\')';
      if (schedISO) {
        var _est = (_comData.scheduledKind === 'estimate');
        var _c = _est ? '245,158,11' : '16,185,129', _tx = _est ? '#fbbf24' : '#34d399';
        return '<button type="button" class="btn btn-sm hover-lift" onclick="' + open + '" title="' + (_est ? 'Horário estimado pelo sistema' : 'Horário definido') + '" style="display:inline-flex;align-items:center;gap:5px;background:rgba(' + _c + ',0.14);border:1px solid rgba(' + _c + ',0.45);color:' + window._spCor(_tx, 'color') + ';font-weight:800;font-size:0.72rem;border-radius:8px;padding:4px 10px;">📅 ' + (_est ? '≈ ' : '') + _esc(_fmtDateTime(schedISO)) + '</button>';
      }
      var cu = _cu(); if (!cu || !cu.uid) return '';
      // 2.1.7: PORTA ÚNICA — membro do grupo OU organizador/co-host (que vê em TODOS os
      // grupos). Era aqui que o botão sumia: o gate só falava de jogador.
      if (!_schPodeGerirJogo(t, m0, cu)) return '';
      if (!_schEhAdmin(t, cu) && !_schJogoLiberado(t, m0)) return '';
      // Grupo inteiro decidido = sem botão PRA NINGUÉM, inclusive o organizador. Não é o
      // bug: não há agenda a marcar pra jogo que já aconteceu. (Difere do WhatsApp de
      // propósito — o grupo sobrevive ao jogo, a agenda não.)
      if (groupMatches.every(function (m) { return m.winner || m.isBye || m.isSitOut; })) return '';
      var n = (m0.schedule && Array.isArray(m0.schedule.options)) ? m0.schedule.options.length : 0;
      // Azul via INLINE (não .btn-primary — responsive.css força .btn-primary a
      // width:100% no mobile, o que estourava o tamanho e jogava o botão pra outra linha).
      // v1.8.65 (print do dono): o badge de propostas era irmão SOLTO dentro do botão —
      // e .btn é inline-flex, então ele virava um item de flex ao LADO do texto,
      // alargando o botão e empurrando o "editar" do grupo de WhatsApp. Agora o
      // conteúdo é UMA pilha (coluna, alinhada à esquerda) e o badge mora na linha
      // de baixo, ao lado de "jogos" — a largura do botão é a de "📅 Combinar",
      // com ou sem badge.
      var _badge = n ? '<span style="background:var(--sp-g-255-255-255-025,rgba(255,255,255,0.25));border-radius:999px;padding:0 6px;font-size:0.66rem;">' + n + '</span>' : '';
      // ⭐ mesma regra do card: com proposta na mesa (deste GRUPO — m0 é o portador), o
      // botão brilha e diz "Veja data proposta", em fonte menor.
      var _temPropostaG = n > 0;
      return '<button type="button" class="btn btn-micro btn-shine hover-lift" onclick="' + open + '" style="background:#3b82f6;color:#fff;font-size:' + (_temPropostaG ? '0.62rem' : '0.72rem') + ';font-weight:800;padding:4px 9px;line-height:1.05;text-align:left;' +
        (_temPropostaG ? '' : '') + '">' +
        '<span style="display:flex;flex-direction:column;align-items:flex-start;gap:1px;">' +
          '<span>📅 ' + (_temPropostaG ? 'Veja data' : 'Propor') + '</span>' +
          '<span style="display:inline-flex;align-items:center;gap:5px;">' + (_temPropostaG ? 'proposta' : 'datas') + _badge + '</span>' +
        '</span></button>';
    } catch (e) { return ''; }
  };

  window._schOpenGroup = function (tId, firstMatchId) {
    var t = _findT(tId); if (!t) return;
    var m0 = _schFindMatch(t, firstMatchId); if (!m0) return;
    _schGroupMode = String(m0.id);
    _renderMatch(t, m0);
    _schSeedOwnProfile(t, m0);
  };

  // ─── overlay por jogo ──────────────────────────────────────────────────────────
  window._schOpenMatch = function (tId, matchId) {
    var t = _findT(tId); if (!t) return;
    var m = _schFindMatch(t, matchId); if (!m) return;
    _schGroupMode = null;
    _renderMatch(t, m);
    _schSeedOwnProfile(t, m);
  };

  // A preferência recorrente vira proposta DO PRÓPRIO JOGADOR neste confronto,
  // nunca voto nem horário confirmado. A identidade da opção é estável: reabrir
  // não duplica; editar o perfil substitui apenas opções geradas pelo perfil.
  var _schSeeding = {}, _schSeedRetryAt = {};
  window._schProfileOptions = function(cu, sport, limit) {
    var slots = (((cu || {}).availabilityBySport || {})[sport] || []);
    if (!Array.isArray(slots)) return [];
    var unavailable = slots.filter(function(x) { return x && x.status === 'unavailable'; });
    var prefix = 'sp_av_' + cu.uid + '_';
    var desired = slots.filter(function(x) {
      return x && x.status === 'available' && Number.isInteger(x.day) && /^\d\d:\d\d$/.test(x.start) &&
        !unavailable.some(function(no) { return no.day === x.day && no.start <= x.start && x.start < no.end; });
    }).slice(0, Math.max(0, Math.min(24, limit))).map(function(x) {
      return { id: prefix + x.day + '_' + x.start.replace(':', ''), kind: 'weekly', weekdays: [x.day], time: x.start, byUid: cu.uid };
    });
    return desired.filter(function(o, i, all) { return all.findIndex(function(x) { return x.id === o.id; }) === i; });
  };
  function _schProfileHint(cu, sport, day, time) {
    var slots = (((cu || {}).availabilityBySport || {})[sport] || []);
    if (!Array.isArray(slots)) return '';
    var hit = slots.filter(function(x) { return x && x.day === day && x.start <= time && time < x.end; });
    if (hit.some(function(x) { return x.status === 'unavailable'; })) return '🚫 Seu perfil: não posso';
    if (hit.some(function(x) { return x.status === 'available'; })) return '✅ Seu perfil: posso';
    return '';
  }
  function _schSeedOwnProfile(t, m) {
    var cu = _cu();
    if (!cu || !cu.uid || !cu._profileLoaded || !_schUserIsPlayer(t, m, cu) ||
        m.scheduledAt || (m.schedule && !_schKnownSidesValid(m.schedule.knownSides, m))) return;
    var key = String(t.id) + ':' + String(m.id) + ':' + cu.uid;
    if (_schSeeding[key] || Date.now() < (_schSeedRetryAt[key] || 0)) return;
    var sport = String(t.sport || '');
    var prefix = 'sp_av_' + cu.uid + '_';
    var old = (m.schedule && m.schedule.options || []).filter(function(o) { return o && o.byUid === cu.uid && String(o.id || '').indexOf(prefix) === 0; });
    var otherCount = (m.schedule && m.schedule.options || []).length - old.length;
    var win = window._schWindow(t);
    var desired = window._schProfileOptions(cu, sport, 80 - otherCount).filter(function(o) {
      var occurrence = _schResolveDayISO(o.time, o.weekdays[0], t);
      return occurrence && new Date(occurrence).getTime() <= win.endMs &&
        (!m.requiredDay || _schYmdNoFuso(new Date(occurrence).getTime(), t) === String(m.requiredDay));
    });
    var fingerprint = function(list) { return JSON.stringify(list.map(function(o) { return [o.id, o.kind, o.weekdays, o.time, o.byUid]; }).sort(function(a,b) { return a[0].localeCompare(b[0]); })); };
    if (fingerprint(old) === fingerprint(desired)) return;
    var DB = window.FirestoreDB;
    if (!DB || typeof DB._callFn !== 'function') return;
    _schSeeding[key] = true;
    var opKey = _schOpKey(t.id, [m.id]) + ':profile:' + cu.uid;
    Promise.resolve(DB._callFn('setMatchSchedule', {
      tournamentId: String(t.id), sandbox: t.isSandbox === true,
      operationId: _schOpIdPara(opKey),
      jogos: [{ matchId: String(m.id), profileOptions: desired }]
    })).then(function(result) {
      _schOpQueimar(opKey);
      var saved = result && result.jogos && result.jogos[0];
      if (saved && saved.schedule) {
        m.schedule = saved.schedule;
        if (typeof window._schRefreshCardChip === 'function') window._schRefreshCardChip(t, m);
        _renderMatch(t, m);
      }
    }).catch(function(err) {
      _schSeedRetryAt[key] = Date.now() + 60000;
      try { console.warn('[schedule-poll] proposta do perfil não enviada:', err); } catch (e) {}
    }).finally(function() { delete _schSeeding[key]; });
  }

  function _userName(t, u) { return (typeof window._opVoterName === 'function') ? window._opVoterName(t, u) : 'Jogador'; }
  function _avatarImg(t, u, size) {
    var nm = _userName(t, u); var sz = size || 24;
    // ⭐ ponto único — `u` é o uid, então o ícone hidrata quando o perfil chegar
    return window._personAvatarHtml(u, nm,
      'width:' + sz + 'px;height:' + sz + 'px;border-radius:50%;object-fit:cover;border:2px solid var(--bg-card);',
      ' title="' + _esc(nm) + '" alt="' + _esc(nm) + '"');
  }
  function _avatarsFor(t, uids) {
    if (!uids || !uids.length) return '';
    return uids.map(function (u) {
      var nm = _userName(t, u);
      return window._personAvatarHtml(u, nm,
        'width:24px;height:24px;border-radius:50%;object-fit:cover;border:2px solid var(--bg-card);margin-left:-6px;',
        ' title="' + _esc(nm) + '" alt="' + _esc(nm) + '"');
    }).join('');
  }

  // ── ORGANIZADOR APONTA A DATA DIRETO (2.0.75) ─────────────────────────────────
  // Decisão do dono: _"o organizador pode apontar direto a data/hora"_, e quando ele
  // aponta, VALE A DELE — a enquete daquele jogo fecha. Não é um atalho pro consenso;
  // é a autoridade de quem monta a grade (num torneio de 1 dia é ele quem sabe qual
  // quadra vaga às 14h). Ele desfaz e a enquete volta a valer — o caminho de volta é
  // o MESMO _schUnconfirm que os jogadores já usam, não um segundo jeito de desfazer.
  function _brtHm(ms) {
    try { return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Sao_Paulo' }); }
    catch (e) { return '17:00'; }
  }
  // Rótulo da ORIGEM da data. Existe porque as três origens não valem a mesma coisa:
  // a estimada o sistema pode recalcular, as outras duas não.
  function _origemLabel(kind) {
    if (kind === 'estimate') return '≈ estimado pelo sistema';
    if (kind === 'organizer') return 'definido pelo organizador';
    return 'combinado pelos jogadores';
  }
  function _orgBloco(t, m) {
    var ms = m.scheduledAt ? new Date(m.scheduledAt).getTime() : NaN;
    // Sem horário no jogo, abrir no DIA DE HOJE. Abrir na data de início de um
    // torneio longo levava o organizador para meses atrás (no Confra, 02/08),
    // justamente quando ele quer marcar a semana corrente. Se já está marcado,
    // preserva a própria data para facilitar a alteração.
    var ymd = isNaN(ms) ? _schYmdNoFuso(Date.now(), t) : _schYmdNoFuso(ms, t);
    var hm = isNaN(ms) ? '09:00' : _schHmNoFuso(ms, t);
    return '<div style="margin-top:14px;background:rgba(59,130,246,0.10);border:1px solid rgba(59,130,246,0.35);border-radius:12px;padding:12px;">' +
      '<div style="font-size:0.78rem;font-weight:800;color:var(--sp-c-60a5fa,#60a5fa);margin-bottom:2px;">🛠️ Organizador</div>' +
      '<div style="font-size:0.72rem;color:var(--text-muted);margin-bottom:9px;">Apontar a data/hora aqui DEFINE o jogo na hora e encerra as propostas. Dá pra desfazer.</div>' +
      '<div class="sp-org-schedule-datetime" style="display:flex;gap:8px;margin-bottom:9px;">' +
        // ⛔ NÃO trocar por input de texto: date/time abrem o seletor NATIVO no desktop e
        // celular. O dispositivo decide o formato localizado; o valor salvo continua ISO.
        '<input type="date" class="sp-schedule-native-input" id="sch-org-date" value="' + _esc(ymd) + '" aria-label="Data do jogo" style="flex:1;min-width:0;background:var(--bg-darker,#0b1220);border:1px solid var(--sp-b-255-255-255-014,rgba(255,255,255,0.14));border-radius:8px;padding:8px;color:var(--text-bright);box-sizing:border-box;">' +
        '<input type="time" class="sp-schedule-native-input" id="sch-org-time" value="' + _esc(hm) + '" aria-label="Horário do jogo" style="width:96px;flex-shrink:0;background:var(--bg-darker,#0b1220);border:1px solid var(--sp-b-255-255-255-014,rgba(255,255,255,0.14));border-radius:8px;padding:8px;color:var(--text-bright);box-sizing:border-box;">' +
      '</div>' +
      '<button type="button" onclick="window._schOrgDefinir(\'' + _attr(t.id) + '\',\'' + _attr(m.id) + '\')" class="btn btn-shine" style="width:100%;background:linear-gradient(135deg,#3b82f6,#2563eb);color:#fff;font-weight:800;border:none;border-radius:10px;padding:10px;font-size:0.85rem;">📌 Definir data e hora</button>' +
    '</div>';
  }

  // Grava a data do organizador. `kind='organizer'` é o que faz a enquete colapsar
  // (o render já colapsa em cima de m.scheduledAt) e o que impede a grade estimada de
  // sobrescrever depois — ver a INVARIANTE na seção da grade.
  window._schOrgDefinir = function (tId, matchId) {
    var t = _findT(tId); if (!t || !_isOrg(t)) return;
    var m = _schFindMatch(t, matchId); if (!m) return;
    var d = document.getElementById('sch-org-date'), h = document.getElementById('sch-org-time');
    var dataDigitada = String((d && d.value) || '').trim();
    // `input[type=date]` entrega YYYY-MM-DD, qualquer que seja o formato que o sistema
    // mostra. Não parsear texto localizado: é justamente o que quebrava o calendário nativo.
    var ymd = /^\d{4}-\d{2}-\d{2}$/.test(dataDigitada) ? dataDigitada : '';
    var hm = (h && h.value) || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || '')) || !/^\d{2}:\d{2}$/.test(String(hm))) {
      if (typeof showNotification === 'function') showNotification('Data inválida', 'Escolha a data e a hora.', 'warning');
      return;
    }
    var ms = _schMsNoFuso(ymd, hm, t);
    if (isNaN(ms)) { if (typeof showNotification === 'function') showNotification('Data inválida', 'Não consegui ler essa data.', 'warning'); return; }
    var prev = { schedule: JSON.parse(JSON.stringify(m.schedule || {})), scheduledAt: m.scheduledAt, scheduledBy: m.scheduledBy, scheduledKind: m.scheduledKind };
    m.scheduledAt = new Date(ms).toISOString();
    m.scheduledBy = (_cu() || {}).uid || '';
    m.scheduledKind = 'organizer';
    _schMirrorToGroup(t, m);
    _saveSchedule(t, m, prev, true);
    window._schCloseOverlay();
    if (typeof showNotification === 'function') showNotification('📌 Definido', 'Jogo marcado pra ' + _fmtDateTime(m.scheduledAt) + '.', 'success');
  };

  function _renderMatch(t, m) {
    // Render é leitura: proposta de adversário substituído fica OCULTA, com aviso,
    // mas não apagamos o modelo local até uma ação de salvar. _ensureSchedule no
    // save limpa o estado obsoleto; o servidor valida o confronto fresco de novo.
    var staleProposal = !!(m.schedule && !_schKnownSidesValid(m.schedule.knownSides, m));
    var cu = _cu();
    var uid = cu && cu.uid;
    var isPlayer = _schUserIsPlayer(t, m, cu);
    var isOrg = _isOrg(t);
    var win = window._schWindow(t);
    var allUids = _schMatchUids(t, m);
    var sched = staleProposal ? { options: [], votes: {}, dayVotes: {} } :
      (m.scheduledAt ? (m.schedule || {}) : _ensureSchedule(m));
    // modo GRUPO Rei/Rainha: m é o m0 portador; mesmos 4 jogadores nos 3 jogos.
    var groupMode = !!(_schGroupMode && String(m.id) === _schGroupMode);
    var titleTxt = '📅 Propor datas';
    var header =
      '<div style="padding:0.85rem 1rem;display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid var(--border-color);background:linear-gradient(135deg,#065f46,#047857);border-radius:16px 16px 0 0;position:sticky;top:0;z-index:2;">' +
        '<button type="button" onclick="window._schCloseOverlay()" class="btn btn-sm" style="display:inline-flex;align-items:center;gap:5px;background:var(--sp-g-255-255-255-015,rgba(255,255,255,0.15));color:#fff;border:1px solid var(--sp-b-255-255-255-025,rgba(255,255,255,0.25));font-weight:700;">‹ Voltar</button>' +
        '<span style="font-weight:800;color:#fff;font-size:0.92rem;">' + titleTxt + '</span>' +
        '<button type="button" onclick="window._schCloseOverlay()" class="btn btn-sm" style="background:rgba(16,185,129,0.9);color:#fff;border:1px solid var(--sp-b-255-255-255-035,rgba(255,255,255,0.35));font-weight:800;">Confirmar</button>' +
      '</div>';
    var matchLine;
    if (groupMode) {
      var gnames = (Array.isArray(m.team1) ? m.team1 : []).concat(Array.isArray(m.team2) ? m.team2 : []);
      matchLine = '<div style="font-weight:800;font-size:1.0rem;color:var(--text-bright);margin-bottom:2px;">👑 ' + _esc(gnames.join(' · ')) + '</div>' +
        '<div style="font-size:0.7rem;color:var(--text-muted);margin-bottom:2px;">Os 3 jogos do grupo acontecem na mesma data combinada.</div>';
    } else {
      matchLine = '<div style="font-weight:800;font-size:1.02rem;color:var(--text-bright);margin-bottom:2px;">' + _esc(m.p1 || '') + ' <span style="color:var(--text-muted);font-weight:600;">vs</span> ' + _esc(m.p2 || '') + '</div>';
    }

    // ── estado AGENDADO (colapsado) ──
    if (m.scheduledAt && !staleProposal) {
      var canUndo = isPlayer && !(typeof window._matchHasRealPlay === 'function' && window._matchHasRealPlay(m));
      var body =
        '<div style="padding:1.1rem;">' + matchLine +
          '<div style="margin-top:14px;text-align:center;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.4);border-radius:14px;padding:18px;">' +
            '<div style="font-size:2rem;line-height:1;">📅</div>' +
            '<div style="font-weight:900;font-size:1.1rem;color:var(--sp-c-34d399,#34d399);margin-top:8px;">' + (groupMode ? 'Jogos marcados' : 'Jogo marcado') + '</div>' +
            '<div style="font-size:0.95rem;color:var(--text-bright);margin-top:4px;">' + _esc(_fmtDateTime(m.scheduledAt)) + '</div>' +
            // A ORIGEM em texto: estimada pelo sistema ≠ marcada por gente. Sem isto o
            // jogador não tem como saber se aquele horário é combinado ou chute do app.
            '<div style="font-size:0.72rem;color:var(--text-muted);margin-top:5px;">' + _esc(_origemLabel(m.scheduledKind)) + '</div>' +
          '</div>' +
          // Desfazer: quem joga desfaz o que foi combinado/estimado. O organizador não
          // precisa deste botão — ele reaponta direto no bloco abaixo (e pode limpar ali).
          (canUndo ? '<button type="button" onclick="window._schUnconfirm(\'' + _attr(t.id) + '\',\'' + _attr(m.id) + '\')" class="btn" style="width:100%;margin-top:12px;background:rgba(239,68,68,0.12);color:var(--sp-c-f87171,#f87171);border:1px solid rgba(239,68,68,0.4);font-weight:700;border-radius:11px;padding:9px;font-size:0.82rem;">↩️ Desfazer</button>' : '') +
          (isOrg ? _orgBloco(t, m) : '') +
        '</div>';
      _overlay('sch-overlay', header + body);
      return;
    }

    // ── opções (agrupadas por quem propôs) + voto posso/não posso ──
    var votes = sched.votes || {}, dayVotes = sched.dayVotes || {};
    var myVotes = votes[uid] || {}, myDayVotes = dayVotes[uid] || {};
    var minD = _brtYmd(win.startMs), maxD = _brtYmd(win.endMs);

    // botão de voto (posso=1 / não posso=-1). `mine` = meu voto atual nesta célula.
    // Glifo CANÔNICO via window._opVoteGlyph: ✅ posso / 🚫 não posso (🚫 = proibido,
    // pra não confundir com o ✕ de apagar a opção).
    function _voteBtn(val, mine, onclick, big) {
      var on = mine === val, pos = val === 1;
      var bg = on ? (pos ? 'linear-gradient(135deg,#10b981,#059669)' : 'linear-gradient(135deg,#ef4444,#dc2626)') : 'rgba(255,255,255,0.05)';
      var col = on ? '#fff' : (pos ? '#34d399' : '#f87171');
      var bd = on ? 'none' : ('1px solid ' + window._spCor((pos ? 'rgba(16,185,129,0.4)' : 'rgba(239,68,68,0.4)'), 'borda'));
      var pad = big ? '8px' : '5px 8px', fs = big ? '0.82rem' : '0.8rem';
      var g = (typeof window._opVoteGlyph === 'function') ? window._opVoteGlyph(pos ? 'yes' : 'no') : (pos ? '✅' : '🚫');
      var label = big ? (g + (pos ? ' Posso' : ' Não')) : g;
      return '<button type="button" onclick="' + onclick + '" class="btn" style="' + (big ? 'flex:1;' : '') + 'background:' + window._spCor(bg, 'background') + ';color:' + window._spCor(col, 'color') + ';border:' + bd + ';font-weight:800;border-radius:9px;padding:' + pad + ';font-size:' + fs + ';line-height:1;">' + label + '</button>';
    }

    function _renderOption(o) {
      var mine = o.byUid === uid;
      var canManage = mine || isOrg;
      var editing = _schEdit && _schEdit.matchId === String(m.id) && _schEdit.optId === o.id;
      var oa = "'" + _attr(t.id) + "','" + _attr(m.id) + "','" + _attr(o.id) + "'";

      // ── modo edição inline ──
      if (editing && canManage) {
        var ed;
        if (o.kind === 'date') {
          ed = '<div style="display:flex;gap:8px;margin-bottom:8px;">' +
            '<input type="date" id="sch-edit-date" value="' + _esc(o.dateISO || '') + '" min="' + minD + '" max="' + maxD + '" style="flex:1;min-width:0;background:var(--bg-darker,#0b1220);border:1px solid var(--sp-b-255-255-255-014,rgba(255,255,255,0.14));border-radius:8px;padding:8px;color:var(--text-bright);font-size:0.85rem;box-sizing:border-box;">' +
            '<input type="time" id="sch-edit-time" value="' + _esc(o.time || '17:00') + '" style="width:96px;flex-shrink:0;background:var(--bg-darker,#0b1220);border:1px solid var(--sp-b-255-255-255-014,rgba(255,255,255,0.14));border-radius:8px;padding:8px;color:var(--text-bright);font-size:0.85rem;box-sizing:border-box;"></div>';
        } else {
          var wsel = (o.weekdays || []);
          ed = '<div id="sch-edit-weekdays" style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;">' +
            WD.map(function (w, i) { var on = wsel.indexOf(i) !== -1; return '<button type="button" data-wd="' + i + '" data-on="' + (on ? '1' : '0') + '" onclick="window._schToggleWd(this)" style="background:' + window._spCor((on ? 'linear-gradient(135deg,#10b981,#059669)' : 'var(--bg-darker,#0b1220)'), 'background') + ';border:1px solid ' + window._spCor((on ? '#10b981' : 'rgba(255,255,255,0.14)'), 'borda') + ';color:' + window._spCor((on ? '#fff' : 'var(--text-muted)'), 'color') + ';border-radius:8px;padding:6px 9px;font-size:0.78rem;font-weight:700;cursor:pointer;">' + w + '</button>'; }).join('') +
            '</div>' +
            '<input type="time" id="sch-edit-weekly-time" value="' + _esc(o.time || '17:00') + '" style="width:96px;background:var(--bg-darker,#0b1220);border:1px solid var(--sp-b-255-255-255-014,rgba(255,255,255,0.14));border-radius:8px;padding:8px;color:var(--text-bright);font-size:0.85rem;box-sizing:border-box;margin-bottom:8px;">';
        }
        return '<div style="background:rgba(99,102,241,0.06);border:1px solid rgba(99,102,241,0.4);border-radius:11px;padding:11px 12px;margin-bottom:9px;">' + ed +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" onclick="window._schCancelEdit(' + oa + ')" class="btn" style="flex:1;background:rgba(239,68,68,0.10);color:var(--sp-c-ef4444,#ef4444);border:1px solid rgba(239,68,68,0.45);font-weight:700;border-radius:9px;padding:8px;font-size:0.8rem;">Cancelar</button>' +
            '<button type="button" onclick="window._schSaveEdit(' + oa + ')" class="btn" style="flex:1;background:linear-gradient(135deg,#10b981,#059669);color:#fff;border:none;font-weight:800;border-radius:9px;padding:8px;font-size:0.8rem;">Salvar</button>' +
          '</div></div>';
      }

      // ── ícones gerenciar (lápis / X) ──
      var manage = canManage ? (
        '<span style="display:inline-flex;gap:4px;flex-shrink:0;">' +
          '<button type="button" title="Editar" onclick="window._schEditOption(' + oa + ')" class="btn" style="background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--sp-c-cbd5e1,#cbd5e1);border:1px solid var(--border-color);border-radius:7px;padding:3px 7px;font-size:0.82rem;line-height:1;">' + (window._editPencilHtml?.() || '<span class="sp-edit-pencil-fallback" aria-hidden="true">✏️</span>') + '</button>' +
          '<button type="button" title="Apagar" onclick="window._schDeleteOption(' + oa + ')" class="cancel-x-btn" style="--cx-size:20px;">✕</button>' +
        '</span>') : '';

      var rows = '';
      if (o.kind === 'date') {
        var yesU = allUids.filter(function (u) { return (votes[u] || {})[o.id] === 1; });
        var noN = allUids.filter(function (u) { return (votes[u] || {})[o.id] === -1; }).length;
        var dateDay = new Date(String(o.dateISO || '') + 'T12:00:00-03:00').getDay();
        var dateHint = isPlayer ? _schProfileHint(cu, t.sport, dateDay, o.time || '') : '';
        rows =
          (dateHint ? '<div style="font-size:0.7rem;color:var(--text-muted);margin-top:5px;">' + dateHint + ' · confirme seu voto para este jogo</div>' : '') +
          (yesU.length ? '<div style="display:flex;align-items:center;padding-left:6px;margin-top:8px;">' + _avatarsFor(t, yesU) + '</div>' : '') +
          (isPlayer ? '<div style="display:flex;gap:8px;margin-top:9px;">' +
            _voteBtn(1, myVotes[o.id], 'window._schVote(' + oa + ',1)', true) +
            _voteBtn(-1, myVotes[o.id], 'window._schVote(' + oa + ',-1)', true) +
          '</div>' : '');
        return '<div style="background:rgba(16,185,129,0.05);border:1px solid rgba(16,185,129,0.22);border-radius:11px;padding:10px 12px;margin-bottom:9px;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '<span style="font-weight:800;font-size:0.95rem;color:var(--text-bright);">' + _esc(_optLabel(o)) + '</span>' +
            '<span style="display:inline-flex;align-items:center;gap:6px;flex-shrink:0;"><span style="font-size:0.72rem;color:var(--text-muted);font-weight:700;">' + yesU.length + '/' + (allUids.length || '?') + ' ✅' + (noN ? ' · ' + noN + ' 🚫' : '') + '</span>' + manage + '</span>' +
          '</div>' + rows + '</div>';
      }
      // weekly → uma linha por dia, com voto por dia
      var wds = (o.weekdays || []).slice().sort(function (a, b) { return a - b; });
      var dayRows = wds.map(function (wd) {
        var yc = allUids.filter(function (u) { return (((dayVotes[u] || {})[o.id]) || {})[wd] === 1; }).length;
        var nc = allUids.filter(function (u) { return (((dayVotes[u] || {})[o.id]) || {})[wd] === -1; }).length;
        var mv = (myDayVotes[o.id] || {})[wd];
        var da = oa + ',' + wd;
        var profileHint = isPlayer ? _schProfileHint(cu, t.sport, wd, o.time || '') : '';
        return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid var(--sp-b-255-255-255-006,rgba(255,255,255,0.06));">' +
          '<span style="font-weight:700;font-size:0.85rem;color:var(--text-bright);min-width:52px;">' + WD[wd] + (o.time ? ' <span style="color:var(--text-muted);font-weight:600;">' + _esc(o.time) + '</span>' : '') + (profileHint ? '<small style="display:block;font-weight:500;color:var(--text-muted);">' + profileHint + '</small>' : '') + '</span>' +
          '<span style="font-size:0.7rem;color:var(--text-muted);font-weight:700;flex:1;text-align:right;">' + yc + '/' + (allUids.length || '?') + ' ✅' + (nc ? ' · ' + nc + ' 🚫' : '') + '</span>' +
          (isPlayer ? '<span style="display:inline-flex;gap:5px;flex-shrink:0;">' +
            _voteBtn(1, mv, 'window._schVoteDay(' + da + ',1)', false) +
            _voteBtn(-1, mv, 'window._schVoteDay(' + da + ',-1)', false) +
          '</span>' : '') +
        '</div>';
      }).join('');
      return '<div style="background:rgba(16,185,129,0.05);border:1px solid rgba(16,185,129,0.22);border-radius:11px;padding:10px 12px;margin-bottom:9px;">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
          '<span style="font-weight:800;font-size:0.9rem;color:var(--sp-c-34d399,#34d399);">📆 Dias da semana ' + (o.time ? '· ' + _esc(o.time) : '') + (String(o.id || '').indexOf('sp_av_') === 0 ? ' <small style="font-weight:500;color:var(--text-muted);">(do perfil)</small>' : '') + '</span>' + manage +
        '</div>' + dayRows + '</div>';
    }

    // agrupa por quem propôs; meu box primeiro, depois por nome
    var byUser = {}, order = [];
    (sched.options || []).forEach(function (o) { if (!byUser[o.byUid]) { byUser[o.byUid] = []; order.push(o.byUid); } byUser[o.byUid].push(o); });
    order.sort(function (a, b) { if (a === uid) return -1; if (b === uid) return 1; return _userName(t, a).localeCompare(_userName(t, b)); });

    var optsHtml = order.map(function (puid) {
      var nm = _userName(t, puid) + (puid === uid ? ' (você)' : '');
      var inner = byUser[puid].map(_renderOption).join('');
      return '<div style="background:var(--sp-g-255-255-255-002,rgba(255,255,255,0.02));border:1px solid var(--border-color);border-radius:14px;padding:10px 11px 4px;margin-bottom:12px;">' +
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:9px;">' + _avatarImg(t, puid, 24) +
          '<span style="font-weight:800;font-size:0.86rem;color:var(--text-bright);">' + _esc(nm) + '</span>' +
          '<span style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">propôs</span></div>' +
        inner + '</div>';
    }).join('');
    if (!(sched.options || []).length) optsHtml = '<div style="text-align:center;color:var(--text-muted);font-size:0.8rem;padding:8px 0;">Nenhum horário proposto ainda 👇</div>';

    var addHtml = isPlayer ? (
      '<div style="margin-top:6px;padding-top:14px;border-top:1px solid var(--border-color);">' +
        '<div style="font-size:0.78rem;font-weight:800;color:var(--sp-c-34d399,#34d399);margin-bottom:8px;">Propor até ' + _esc(_fmtDateTime(win.endMs)) + '</div>' +
        // data + hora
        '<div style="display:flex;gap:8px;margin-bottom:8px;">' +
          '<input type="date" class="sp-schedule-native-input" id="sch-date" min="' + minD + '" max="' + maxD + '" style="flex:1;min-width:0;background:var(--bg-darker,#0b1220);border:1px solid var(--sp-b-255-255-255-014,rgba(255,255,255,0.14));border-radius:8px;padding:8px;color:var(--text-bright);box-sizing:border-box;">' +
          '<input type="time" class="sp-schedule-native-input" id="sch-date-time" value="17:00" style="width:96px;flex-shrink:0;background:var(--bg-darker,#0b1220);border:1px solid var(--sp-b-255-255-255-014,rgba(255,255,255,0.14));border-radius:8px;padding:8px;color:var(--text-bright);box-sizing:border-box;">' +
        '</div>' +
        '<button type="button" onclick="window._schProposeDate(\'' + _attr(t.id) + '\',\'' + _attr(m.id) + '\')" class="btn" style="width:100%;background:rgba(16,185,129,0.12);border:1px dashed rgba(16,185,129,0.5);color:var(--sp-c-34d399,#34d399);font-weight:700;border-radius:9px;padding:9px;font-size:0.82rem;margin-bottom:14px;">＋ propor data e hora</button>' +
        // combo de dias
        '<div style="font-size:0.74rem;color:var(--text-muted);margin-bottom:6px;">ou combo de dias da semana:</div>' +
        '<div id="sch-weekdays" style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;">' +
          WD.map(function (w, i) { return '<button type="button" data-wd="' + i + '" data-on="0" onclick="window._schToggleWd(this)" style="background:var(--bg-darker,#0b1220);border:1px solid var(--sp-b-255-255-255-014,rgba(255,255,255,0.14));color:var(--text-muted);border-radius:8px;padding:6px 9px;font-size:0.78rem;font-weight:700;cursor:pointer;">' + w + '</button>'; }).join('') +
        '</div>' +
        '<div style="display:flex;gap:8px;">' +
          '<input type="time" class="sp-schedule-native-input" id="sch-weekly-time" value="17:00" style="width:96px;flex-shrink:0;background:var(--bg-darker,#0b1220);border:1px solid var(--sp-b-255-255-255-014,rgba(255,255,255,0.14));border-radius:8px;padding:8px;color:var(--text-bright);box-sizing:border-box;">' +
          '<button type="button" onclick="window._schProposeWeekly(\'' + _attr(t.id) + '\',\'' + _attr(m.id) + '\')" class="btn" style="flex:1;background:rgba(16,185,129,0.12);border:1px dashed rgba(16,185,129,0.5);color:var(--sp-c-34d399,#34d399);font-weight:700;border-radius:9px;padding:9px;font-size:0.82rem;">＋ propor dias</button>' +
        '</div>' +
      '</div>'
    ) : (isOrg ? '<div style="margin-top:10px;font-size:0.78rem;color:var(--text-muted);text-align:center;">Você não joga este confronto — acompanhando como organizador.</div>' : '');

    var body = '<div style="padding:1rem 1.1rem;">' + matchLine +
      (staleProposal ? '<div role="status" style="color:var(--sp-c-fbbf24,#fbbf24);font-size:0.76rem;margin:8px 0;">Os participantes deste jogo mudaram. Propostas do confronto anterior não serão reutilizadas; proponha uma nova data.</div>' : '') +
      '<div style="font-size:0.7rem;color:var(--text-muted);margin:0 0 8px;">' +
        (_schJogoLiberado(t, m) ? 'Proponha horários e marque os que consegue. Todos ✅ no mesmo = jogo marcado.' :
          'Você já pode propor horários. O jogo só será marcado por consenso depois que o adversário estiver definido.') +
      '</div>' +
      optsHtml + addHtml + (isOrg ? _orgBloco(t, m) : '') + '</div>';
    _overlay('sch-overlay', header + body);
  }

  // toggle visual dos chips de dia da semana
  window._schToggleWd = function (btn) {
    if (!btn) return; var on = btn.getAttribute('data-on') === '1';
    btn.setAttribute('data-on', on ? '0' : '1');
    if (on) { btn.style.background = 'var(--bg-darker,#0b1220)'; btn.style.color = 'var(--text-muted)'; btn.style.borderColor = 'rgba(255,255,255,0.14)'; }
    else { btn.style.background = 'linear-gradient(135deg,#10b981,#059669)'; btn.style.color = '#fff'; btn.style.borderColor = '#10b981'; }
  };

  // ─── mutadores (otimista + save/revert, espelhando _opVote) ────────────────────
  function _guardPlayer(t, m) {
    var cu = _cu();
    if (!cu || !cu.uid) { if (typeof showNotification === 'function') showNotification('Entre pra combinar', 'Faça login pra combinar o jogo.', 'warning'); return null; }
    if (!_schUserIsPlayer(t, m, cu)) { if (typeof showNotification === 'function') showNotification('Só os jogadores', 'Só quem joga este confronto pode combinar.', 'warning'); return null; }
    return cu;
  }
  function _saveSchedule(t, m, prevClone, scheduledNow) {
    var _espelhar = !!(_schGroupMode && String(m.id) === _schGroupMode);
    // O valor acabou de ser escolhido no dispositivo. Pinta-o já no card e só
    // desfaz se a Callable recusar — esperar o snapshot contradizia o toast.
    if (typeof window._schRefreshCardChip === 'function') window._schRefreshCardChip(t, m);
    return _persistJogos(t, [m], _espelhar).then(function () {
      if (typeof window._schRefreshCardChip === 'function') window._schRefreshCardChip(t, m);
      _renderMatch(t, m);
      if (scheduledNow) { try { _schNotifyScheduled(t, m); } catch (e) {} }
      if (typeof window._softRefreshView === 'function') window._softRefreshView();
      // ⛔ 2.1.98 apagou `var _crCache` e deixou DUAS atribuições órfãs aqui e no organizador.
      // Em 'use strict' isso é ReferenceError DEPOIS do _save: o servidor gravava, o `.catch`
      // revertia a tela e dizia "Não salvou (_crCache is not defined)". Medido pelo dono na 2.1.115.
    }).catch(function (err) {
      m.schedule = prevClone.schedule; m.scheduledAt = prevClone.scheduledAt; m.scheduledBy = prevClone.scheduledBy; m.scheduledKind = prevClone.scheduledKind;
      _schMirrorToGroup(t, m); // reverte também o espelho nos jogos do grupo
      if (typeof window._schRefreshCardChip === 'function') window._schRefreshCardChip(t, m);
      var _msg = (err && (err.code || err.message)) ? String(err.code || err.message) : 'tente novamente';
      if (typeof showNotification === 'function') showNotification('⚠️ Não salvou', 'Não foi possível registrar no servidor (' + _msg + ').', 'error');
      try { console.error('[schedule-poll] rejeitado:', err); } catch (e) {}
      _renderMatch(t, m);
    });
  }
  function _snapshot(m) {
    return {
      schedule: m.schedule ? JSON.parse(JSON.stringify(m.schedule)) : undefined,
      scheduledAt: m.scheduledAt, scheduledBy: m.scheduledBy
    };
  }

  window._schProposeDate = function (tId, matchId) {
    var t = _findT(tId); if (!t) return; var m = _schFindMatch(t, matchId); if (!m) return;
    var cu = _guardPlayer(t, m); if (!cu) return;
    var dEl = document.getElementById('sch-date'), tEl = document.getElementById('sch-date-time');
    var dateISO = dEl && dEl.value; var time = (tEl && tEl.value) || '17:00';
    if (!dateISO) { if (typeof showNotification === 'function') showNotification('Escolha a data', '', 'warning'); return; }
    var win = window._schWindow(t);
    var ms = new Date(dateISO + 'T' + time + ':00-03:00').getTime();
    if (isNaN(ms) || ms < win.startMs - DAY || ms > win.endMs + DAY) { if (typeof showNotification === 'function') showNotification('Fora do prazo', 'Escolha uma data dentro da janela da rodada.', 'warning'); return; }
    var prev = _snapshot(m); var s = _ensureSchedule(m);
    s.options.push({ id: 'so_' + Date.now() + '_' + _rand(), kind: 'date', dateISO: dateISO, time: time, byUid: cu.uid });
    _saveSchedule(t, m, prev, false);
  };

  window._schProposeWeekly = function (tId, matchId) {
    var t = _findT(tId); if (!t) return; var m = _schFindMatch(t, matchId); if (!m) return;
    var cu = _guardPlayer(t, m); if (!cu) return;
    var wds = [];
    document.querySelectorAll('#sch-weekdays [data-wd][data-on="1"]').forEach(function (b) { wds.push(parseInt(b.getAttribute('data-wd'), 10)); });
    var tEl = document.getElementById('sch-weekly-time'); var time = (tEl && tEl.value) || '17:00';
    if (!wds.length) { if (typeof showNotification === 'function') showNotification('Escolha os dias', 'Marque ao menos um dia da semana.', 'warning'); return; }
    var prev = _snapshot(m); var s = _ensureSchedule(m);
    s.options.push({ id: 'so_' + Date.now() + '_' + _rand(), kind: 'weekly', weekdays: wds, time: time, byUid: cu.uid });
    _saveSchedule(t, m, prev, false);
  };

  // voto posso(1)/não posso(-1) numa opção 'date'. Clicar no voto ativo → neutro.
  window._schVote = function (tId, matchId, optId, val) {
    var t = _findT(tId); if (!t) return; var m = _schFindMatch(t, matchId); if (!m) return;
    var cu = _guardPlayer(t, m); if (!cu) return;
    var prev = _snapshot(m); var s = _ensureSchedule(m);
    var mine = s.votes[cu.uid] = s.votes[cu.uid] || {};
    if (mine[optId] === val) delete mine[optId]; else mine[optId] = val;
    if (!Object.keys(mine).length) delete s.votes[cu.uid];
    var scheduledNow = _schTrySchedule(t, m);
    _saveSchedule(t, m, prev, scheduledNow);
  };

  // voto posso/não posso POR DIA numa opção 'weekly'.
  window._schVoteDay = function (tId, matchId, optId, wd, val) {
    var t = _findT(tId); if (!t) return; var m = _schFindMatch(t, matchId); if (!m) return;
    var cu = _guardPlayer(t, m); if (!cu) return;
    wd = parseInt(wd, 10);
    var prev = _snapshot(m); var s = _ensureSchedule(m);
    var mine = s.dayVotes[cu.uid] = s.dayVotes[cu.uid] || {};
    var perOpt = mine[optId] = mine[optId] || {};
    if (perOpt[wd] === val) delete perOpt[wd]; else perOpt[wd] = val;
    if (!Object.keys(perOpt).length) delete mine[optId];
    if (!Object.keys(mine).length) delete s.dayVotes[cu.uid];
    var scheduledNow = _schTrySchedule(t, m);
    _saveSchedule(t, m, prev, scheduledNow);
  };

  // apagar opção (proponente ou organizador) + votos associados.
  window._schDeleteOption = function (tId, matchId, optId) {
    var t = _findT(tId); if (!t) return; var m = _schFindMatch(t, matchId); if (!m) return;
    var cu = _cu(); if (!cu || !cu.uid) return;
    var s = _ensureSchedule(m);
    var opt = (s.options || []).find(function (o) { return o.id === optId; }); if (!opt) return;
    if (opt.byUid !== cu.uid && !_isOrg(t)) { if (typeof showNotification === 'function') showNotification('Sem permissão', 'Só quem propôs (ou o organizador) pode apagar.', 'warning'); return; }
    var run = function () {
      var prev = _snapshot(m);
      s.options = s.options.filter(function (o) { return o.id !== optId; });
      Object.keys(s.votes).forEach(function (u) { delete s.votes[u][optId]; if (!Object.keys(s.votes[u]).length) delete s.votes[u]; });
      Object.keys(s.dayVotes).forEach(function (u) { delete s.dayVotes[u][optId]; if (!Object.keys(s.dayVotes[u]).length) delete s.dayVotes[u]; });
      _saveSchedule(t, m, prev, false);
    };
    if (typeof showConfirmDialog === 'function') showConfirmDialog('Apagar opção?', 'Remove "' + _optLabel(opt) + '" e os votos dela.', run, null, 'Apagar', 'Cancelar');
    else run();
  };

  // entrar/sair do modo edição inline de uma opção.
  window._schEditOption = function (tId, matchId, optId) {
    var t = _findT(tId); if (!t) return; var m = _schFindMatch(t, matchId); if (!m) return;
    var cu = _cu(); if (!cu || !cu.uid) return;
    var s = _ensureSchedule(m);
    var opt = (s.options || []).find(function (o) { return o.id === optId; }); if (!opt) return;
    if (opt.byUid !== cu.uid && !_isOrg(t)) { if (typeof showNotification === 'function') showNotification('Sem permissão', 'Só quem propôs (ou o organizador) pode editar.', 'warning'); return; }
    _schEdit = { matchId: String(m.id), optId: optId };
    _renderMatch(t, m);
  };
  window._schCancelEdit = function (tId, matchId, optId) {
    _schEdit = null;
    var t = _findT(tId); var m = t && _schFindMatch(t, matchId);
    if (t && m) _renderMatch(t, m);
  };
  window._schSaveEdit = function (tId, matchId, optId) {
    var t = _findT(tId); if (!t) return; var m = _schFindMatch(t, matchId); if (!m) return;
    var cu = _cu(); if (!cu || !cu.uid) return;
    var s = _ensureSchedule(m);
    var opt = (s.options || []).find(function (o) { return o.id === optId; }); if (!opt) { _schEdit = null; _renderMatch(t, m); return; }
    if (opt.byUid !== cu.uid && !_isOrg(t)) return;
    var prev = _snapshot(m);
    if (opt.kind === 'date') {
      var dEl = document.getElementById('sch-edit-date'), tEl = document.getElementById('sch-edit-time');
      var dateISO = dEl && dEl.value; var time = (tEl && tEl.value) || '17:00';
      if (!dateISO) { if (typeof showNotification === 'function') showNotification('Escolha a data', '', 'warning'); return; }
      var win = window._schWindow(t);
      var ms = new Date(dateISO + 'T' + time + ':00-03:00').getTime();
      if (isNaN(ms) || ms < win.startMs - DAY || ms > win.endMs + DAY) { if (typeof showNotification === 'function') showNotification('Fora do prazo', 'Escolha uma data dentro da janela da rodada.', 'warning'); return; }
      opt.dateISO = dateISO; opt.time = time;
    } else {
      var wds = [];
      document.querySelectorAll('#sch-edit-weekdays [data-wd][data-on="1"]').forEach(function (b) { wds.push(parseInt(b.getAttribute('data-wd'), 10)); });
      var wt = document.getElementById('sch-edit-weekly-time'); var wtime = (wt && wt.value) || '17:00';
      if (!wds.length) { if (typeof showNotification === 'function') showNotification('Escolha os dias', 'Marque ao menos um dia da semana.', 'warning'); return; }
      opt.weekdays = wds; opt.time = wtime;
      // limpa votos por dia em dias que não existem mais
      Object.keys(s.dayVotes).forEach(function (u) { var po = s.dayVotes[u][optId]; if (po) Object.keys(po).forEach(function (wd) { if (wds.indexOf(parseInt(wd, 10)) === -1) delete po[wd]; }); });
    }
    _schEdit = null;
    var scheduledNow = _schTrySchedule(t, m);
    _saveSchedule(t, m, prev, scheduledNow);
  };

  window._schUnconfirm = function (tId, matchId) {
    var t = _findT(tId); if (!t) return; var m = _schFindMatch(t, matchId); if (!m) return;
    var cu = _guardPlayer(t, m); if (!cu) return;
    var groupMode = !!(_schGroupMode && String(m.id) === _schGroupMode);
    var playCheck = groupMode ? _schGroupMatches(t, m) : [m];
    if (typeof window._matchHasRealPlay === 'function' && playCheck.some(function (mm) { return window._matchHasRealPlay(mm); })) {
      if (typeof showNotification === 'function') showNotification('Jogo já começou', 'Não dá pra desfazer — o jogo já tem placar.', 'warning'); return;
    }
    var prev = _snapshot(m); var s = _ensureSchedule(m);
    // remove meu voto na opção/dia agendado pra quebrar o consenso e não reagendar
    var oid = s.scheduledOptId, swd = s.scheduledWd;
    if (oid) {
      if (swd != null) { if (s.dayVotes[cu.uid] && s.dayVotes[cu.uid][oid]) { delete s.dayVotes[cu.uid][oid][swd]; } }
      else { if (s.votes[cu.uid]) delete s.votes[cu.uid][oid]; }
    }
    s.scheduledOptId = null; s.scheduledWd = null; m.scheduledAt = ''; m.scheduledBy = ''; m.scheduledKind = '';
    _schMirrorToGroup(t, m); // espelha o "desfeito" nos outros jogos do grupo
    _saveSchedule(t, m, prev, false);
  };

  // ─── overlay do organizador (kickoff + overview) ───────────────────────────────
  window._schOpenOrganizer = function (tId) {
    var t = _findT(tId); if (!t || !_isOrg(t)) return;
    var cr = window._schCurrentRoundMatches(t);
    var rows = (cr.matches || []).map(function (m) {
      var status, color;
      if (m.scheduledAt) { status = '📅 ' + _fmtDateTime(m.scheduledAt); color = '#34d399'; }
      else if (m.schedule && (m.schedule.options || []).length) { status = '⏳ combinando (' + m.schedule.options.length + ' opç.)'; color = '#fbbf24'; }
      else { status = 'sem propostas'; color = 'var(--text-muted)'; }
      return '<div onclick="window._schOpenMatch(\'' + _attr(t.id) + '\',\'' + _attr(m.id) + '\')" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;background:var(--sp-g-255-255-255-003,rgba(255,255,255,0.03));border:1px solid var(--border-color);border-radius:10px;margin-bottom:8px;cursor:pointer;">' +
        '<span style="font-size:0.88rem;color:var(--text-bright);font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + _esc((m.p1 || '') + ' vs ' + (m.p2 || '')) + '</span>' +
        '<span style="font-size:0.74rem;font-weight:700;color:' + window._spCor(color, 'color') + ';flex-shrink:0;">' + _esc(status) + '</span>' +
      '</div>';
    }).join('');
    if (!rows) rows = '<div style="text-align:center;color:var(--text-muted);font-size:0.85rem;padding:14px 0;">Sem jogos na rodada atual.</div>';
    var header =
      '<div style="padding:0.85rem 1rem;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border-color);background:linear-gradient(135deg,#065f46,#047857);border-radius:16px 16px 0 0;position:sticky;top:0;z-index:2;">' +
        '<span style="font-weight:800;color:#fff;font-size:0.92rem;">📅 Propor datas</span>' +
        '<button type="button" onclick="window._schCloseOverlay()" class="btn btn-sm" style="background:var(--sp-g-255-255-255-015,rgba(255,255,255,0.15));color:#fff;border:1px solid var(--sp-b-255-255-255-025,rgba(255,255,255,0.25));">Fechar</button>' +
      '</div>';
    // Botão da grade: só aparece quando o torneio CABE na régua (até 3 dias). Em torneio
    // longo não há grade a calcular — ali quem marca são os jogadores, e oferecer o botão
    // seria prometer uma conta que não vai acontecer.
    var _plano = window._schGradeEstimada(t);
    var _gradeBtn = _plano ? (
      '<button type="button" onclick="window._schRecalcularGrade(\'' + _attr(t.id) + '\')" class="btn" style="width:100%;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.45);color:var(--sp-c-fbbf24,#fbbf24);font-weight:800;border-radius:11px;padding:10px;font-size:0.85rem;margin-bottom:10px;">🧮 Recalcular horários estimados</button>' +
      '<div style="font-size:0.7rem;color:var(--text-muted);text-align:center;margin-bottom:12px;">' + _plano.slots.length + ' jogo(s) · ' + _plano.quadras + ' quadra(s) · ' + _plano.dias + ' dia(s)' +
        (_plano.cabe ? '' : ' · ⚠️ faltam ' + Math.ceil((_plano.extraMs || 0) / _MIN) + ' min nas janelas configuradas') + '. Datas já marcadas por você ou pelos jogadores não são tocadas.</div>'
    ) : '';
    var body = '<div style="padding:1rem 1.1rem;">' +
      '<div style="font-size:0.78rem;color:var(--text-muted);margin-bottom:12px;">Toque num jogo pra apontar a data/hora, ou pra acompanhar o que os jogadores propuseram.</div>' +
      _gradeBtn +
      rows +
      '<button type="button" onclick="window._schNotifyRound(\'' + _attr(t.id) + '\')" class="btn btn-shine" style="width:100%;background:linear-gradient(135deg,#10b981,#059669);color:#fff;font-weight:800;border:none;border-radius:11px;padding:11px;font-size:0.9rem;margin-top:6px;">📣 Notificar jogadores da rodada</button>' +
    '</div>';
    _overlay('sch-org-overlay', header + body);
  };

  // Recalcula e grava a grade estimada. Idempotente: rodar duas vezes seguidas não muda
  // nada. Serve pro dia em que a 1ª rodada atrasa e o resto da grade tem que andar junto —
  // que é o preço conhecido de GRAVAR a estimativa em vez de recalculá-la a cada render.
  window._schRecalcularGrade = function (tId) {
    var t = _findT(tId); if (!t || !_isOrg(t)) return;
    var plano = window._schGradeEstimada(t);
    if (plano && !plano.cabe && !(plano.interleaved && plano.complete && plano.allowOverflow)) {
      if (typeof showNotification === 'function') showNotification('Agenda excedente', 'Faltam ' + Math.ceil((plano.extraMs || 0) / _MIN) + ' min nas janelas configuradas. Confira os jogos zebrados na prévia antes de publicar.', 'warning');
      return;
    }
    var _alterados = [];
    var n = window._schAplicarGrade(t, _alterados);
    if (!n) {
      if (typeof showNotification === 'function') showNotification('Nada a mudar', 'Os horários estimados já estão em dia.', 'info');
      return;
    }
    _persistJogos(t, _alterados, false).then(function () {
      window._schCloseOverlay();
      if (typeof window._softRefreshView === 'function') window._softRefreshView();
      if (typeof showNotification === 'function') showNotification('🧮 Grade atualizada', n + ' jogo(s) com horário estimado.', 'success');
    }).catch(function (err) {
      if (typeof showNotification === 'function') showNotification('⚠️ Não salvou', 'Não foi possível gravar a grade (' + String((err && (err.code || err.message)) || 'tente novamente') + ').', 'error');
    });
  };

  window._schNotifyRound = function (tId) {
    var t = _findT(tId); if (!t || !_isOrg(t)) return;
    if (t.isSandbox === true || t.notificationsMuted === true) return;
    if (typeof window._sendUserNotification !== 'function') { if (typeof showNotification === 'function') showNotification('Indisponível', 'Notificações indisponíveis.', 'warning'); return; }
    var cr = window._schCurrentRoundMatches(t);
    var n = 0;
    var _abertos = [];
    (cr.matches || []).forEach(function (m) {
      if (m.scheduledAt) return; // já combinado
      _ensureSchedule(m); _abertos.push(m);
      _schMatchUids(t, m).forEach(function (u) { window._sendUserNotification(u, _schKickoffData(t, m)); n++; });
    });
    try { _persistJogos(t, _abertos, false).catch(function () {}); } catch (e) {}
    window._schCloseOverlay();
    if (typeof showNotification === 'function') showNotification('📣 Notificados', n + ' aviso(s) enviado(s).', 'success');
  };
})();
