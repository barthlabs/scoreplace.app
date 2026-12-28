// tournaments-draw.js — Draw generation & bracket building (extracted from tournaments.js)
(function() {
var _t = window._t || function(k) { return k; };

// `teamOrigins` nasceu indexado pelo texto "Ana / Bia". Centralizar a ponte
// aqui impede que a chave de apresentação volte a ser identidade durante o
// sorteio. A leitura aceita o documento legado; a escrita usa a chave da dupla.
function _teamOriginOf(origins, entry) {
  var label = typeof entry === 'string' ? entry : ((typeof window._pName === 'function' && window._pName(entry, '')) || (entry && (entry.displayName || entry.name)) || '');
  return (typeof window._getTeamOrigin === 'function')
    ? window._getTeamOrigin(origins, entry)
    : ((origins || {})[label] || '');
}
// O adaptador de chaves também usa esta ponte durante a integração tardia na
// Cloud Function. Expô-la evita que cada módulo recrie (ou deixe de encontrar)
// a regra canônica de uid → rótulo legado.
window._teamOriginOf = _teamOriginOf;
function _setTeamOriginOf(origins, entry, origin) {
  if (typeof window._setTeamOrigin === 'function') return window._setTeamOrigin(origins, entry, origin);
  if (origins && entry) origins[typeof entry === 'string' ? entry : (entry.displayName || entry.name || '')] = origin;
  return '';
}
window._setTeamOriginOf = _setTeamOriginOf;

// v1.3.73: o SORTEIO limpa a presença de quem ENTROU na chave (acabou de sortear), MAS PRESERVA
// a de quem foi pro RESTO/LISTA DE ESPERA — estava presente ANTES do sorteio, continua presente
// (e por isso aparece PRIMEIRO na fila de espera, pronto pra ser chamado num W.O./desistência).
// Regra do dono. Fonte única chamada pelo motor (draw-core/CF) e pelo builder Suíço.
// Ver [[project_ready_to_call_queue]] / [[project_presence_explicit_only]].
function _clearPresenceKeepWaitlist(t) {
  if (!t) return;
  var _oldCI = t.checkedIn || {};
  var _keepCI = {};
  var _sbwl = (Array.isArray(t.standbyParticipants) ? t.standbyParticipants : []).concat(Array.isArray(t.waitlist) ? t.waitlist : []);
  _sbwl.forEach(function (p) {
    var _keys = [];
    var _u = (typeof window._participantUids === 'function') ? window._participantUids(p) : [];
    if (_u) _u.forEach(function (u) { if (u) _keys.push(u); });
    if (typeof p === 'string') { if (p) _keys.push(p); }
    else if (p) { ['p1Name', 'p2Name', 'displayName', 'name'].forEach(function (f) { if (p[f]) _keys.push(p[f]); }); }
    _keys.forEach(function (k) { if (_oldCI[k] != null) _keepCI[k] = _oldCI[k]; });
  });
  t.checkedIn = _keepCI;
  t.absent = {};
}
window._clearPresenceKeepWaitlist = _clearPresenceKeepWaitlist;

// v4.0.86 — FONTE ÚNICA dos flags RUNTIME de sorteio/jogo. Princípio do dono:
// "resetar o status do torneio deveria resetar tudo menos os inscritos e duplas
// formadas que não por sorteio". Estes campos são TODOS derivados de sorteio/jogo
// (resolução escolhida em painel, estado de play, snapshots) — NUNCA config nem
// inscrição. Confirmado por auditoria: nenhum é setado em create-tournament.js /
// tournaments-enrollment.js (exceções de config como swissRounds/ligaRRSchedule-config
// ficam de fora de propósito). Chamado por _clearTournamentDraw (reset) E pelo reabrir
// inscrições (toggleRegistrationStatus) pra as duas listas NUNCA divergirem.
// Ver memória project_draw_once_canonical_order.
window._clearDrawRuntimeFlags = function (t) {
  if (!t) return;
  // CRÍTICO: saveTournament usa set({merge:true}) (firebase-db.js:285). `delete t[k]`
  // vira `undefined` → _cleanUndefined o STRIPA → o merge PRESERVA o valor velho do
  // banco (ex.: classifyFormat='swiss' fica grudado, o listener re-hidrata, e cai de
  // novo no "Tudo Pronto"). Por isso atribuímos `null` (que _cleanUndefined MANTÉM):
  // `set({classifyFormat:null},{merge:true})` SOBRESCREVE o 'swiss' por null no doc, e
  // todos os consumidores comparam `=== 'swiss'`/truthy → null = limpo. Mesmo padrão
  // que o resto de _clearTournamentDraw já usa (standings=null, rodadas=null…).
  [
    // resolução de potência de 2 / ímpar / falta-de-dupla (curto-circuitavam o painel)
    'classifyFormat', 'p2Resolution', 'oddResolution', '_soloResolved',
    'incompleteResolution', 'p2CrossSeed', 'p2TargetCount', 'gruposAdvanceTotal',
    'hasRepechage', 'repechageConfig', 'standbyMode', 'standbyPick',
    // suspensão de painel / estágio corrente
    '_suspendedByPanel', '_previousStatus', 'currentStage', '_reopenIfDrawCancelled',
    // v4.5.10: marca de auto-fecho por prazo vencido (só afeta o gate do Sortear) — limpa no reset/reabrir
    '_autoClosedByDeadline',
    // Sorteio de Vagas + snapshots + flags internos do motor
    'drawSelectionDone', 'waitlistOrder', 'preDrawEnrollees', 'pendingDraw',
    // recibos de posição pertencem à chave publicada, nunca à configuração do torneio.
    // null é necessário para limpar também no documento salvo com merge:true.
    'sobraUnicaDecisoesV1',
    '_drawBalanceMode', '_canonicalDraw', '_cleanupApplied',
    // v1.2.53: "Flexibilizar equilíbrio" formou as duplas mesmo-gênero → o resto vira só
    // os avulsos (não a sobra pow2). Cancelar/resetar volta ao estado sem-flexibilizar.
    '_flexibilized',
    // pacote de decisões do pré-sorteio (vai pra CF na chamada; cancelar zera junto)
    '_drawDecisions',
    // estado de PLAY derivado do sorteio (standings/eliminação/W.O./substituição)
    'swissEliminated', 'swissRoundsData', 'swissStandings', 'classification',
    'phaseCategoryMaterialized',
    'opponentHistory', 'woClaims', 'ligaSubInvites', 'ligaRRSchedule',
    'superEightOrders', 'superEightClosedRounds'
    // NOTA: checkedIn/absent NÃO entram aqui — são mapas por-uid lidos com Object.keys
    // sem guarda (participants.js:99/117) e _idMapSet vira no-op se o mapa for null
    // (quebraria o próximo check-in). Não são o bug e nunca foram limpos no reset.
  ].forEach(function (k) { t[k] = null; });
};

// v2.6.98 — limpa TODOS os artefatos de sorteio + estado do construtor de fases +
// flags de encerramento, MANTENDO inscritos (t.participants/memberUids) e config
// (t.phases, t.scoring, categorias, tiebreakers…). Base do re-sorteio e do reset.
window._clearTournamentDraw = function (t) {
  if (!t) return;
  // A nova chave começa sem alterações operacionais herdadas do sorteio anterior.
  t.organizerDistributionOverride = null;
  t.organizerDistributionRevision = Number(t.organizerDistributionRevision || 0) + 1;
  t.organizerDistributionGeneration = Number(t.organizerDistributionGeneration || 0) + 1;
  // re-sorteio começa com a lousa limpa: o registro de integração tardia não pode sobreviver.
  try { delete t.lateIntegrated; } catch (e) { t.lateIntegrated = null; }
  // v4.5.6: o reset já restaura o elenco (waitlist/standby → participants abaixo). Descarta
  // qualquer snapshot de draw-prep pendente pra não restaurar um elenco obsoleto num cancel
  // posterior. "O botão de reset do sorteio reseta tudo também" (pedido do dono).
  try { if (window._drawPrepSnapshots && t.id != null) delete window._drawPrepSnapshots[String(t.id)]; } catch (_eSnap) {}
  // v3.0.x: o reset volta ao estado de INSCRIÇÕES — então desmonta as duplas
  // FORMADAS PELO SORTEIO (teamOrigins[...] === 'sorteada') de volta pros
  // indivíduos, devolve os suplentes da lista de espera pros inscritos e dedup.
  // Duplas pré-formadas / inscritas como time (origin manual) são PRESERVADAS.
  try {
    var _origins = t.teamOrigins || {};
    var _arr = Array.isArray(t.participants) ? t.participants.slice() : (t.participants ? Object.values(t.participants) : []);
    // CANÔNICO: pega a espera dos TRÊS storages (via _getWaitlist) pra devolver TODOS
    // ao pool — não só waitlist + standbyParticipants (monarchWaitlist ficava de fora).
    var _wait = (typeof window._getWaitlist === 'function')
      ? window._getWaitlist(t)
      : (Array.isArray(t.waitlist) ? t.waitlist : []).concat(Array.isArray(t.standbyParticipants) ? t.standbyParticipants : []);
    if (_wait.length) _arr = _arr.concat(_wait);
    var _out = [];
    _arr.forEach(function (p) {
      // v1.2.45: o rótulo da dupla resolve AO VIVO (_pName monta "A / B" pelos uids).
      // Antes lia só `p.displayName || p.name` — e o strip do ITEM 3 APAGA esses campos
      // de quem tem perfil, então `nm` vinha VAZIO, `_origins[nm]` nunca casava e o
      // Resetar NÃO desfazia as duplas sorteadas (bug real, "Duplas Mistas Sorteadas").
      // O nome gravado fica de fallback (guest/dupla legada). Isto é remendo: teamOrigins
      // é chaveado por NOME, o que o cânone de identidade proíbe — a chave certa é o par
      // de uids. Ver [[project_uid_identity_canon_locked]].
      var nm = (p && typeof p === 'object')
        ? ((window._pName ? window._pName(p, '') : '') || p.displayName || p.name || '')
        : String(p || '');
      var isTeam = (p && typeof p === 'object' && Array.isArray(p.participants) && p.participants.length) || (p && typeof p === 'object' && (p.p1Uid || p.p1ManualId || p.p1Name) && (p.p2Uid || p.p2ManualId || p.p2Name)) || (nm.indexOf(' / ') !== -1);
      if (nm && _teamOriginOf(_origins, p) === 'sorteada' && isTeam) {
        if (Array.isArray(p.participants) && p.participants.length) {
          p.participants.forEach(function (s) { _out.push(s); });
        } else if ((p.p1Uid || p.p1ManualId || p.p1Name) && (p.p2Uid || p.p2ManualId || p.p2Name)) {
          // FASE 2: nome do membro resolve pelo uid (perfil ao vivo); nome gravado só fallback (guest/cache frio)
          var _dnA = window._displayNameForUid ? window._displayNameForUid(p.p1Uid, p.p1Name) : (p.p1Name || p.p1Uid || '');
          var _dnB = window._displayNameForUid ? window._displayNameForUid(p.p2Uid, p.p2Name) : (p.p2Name || p.p2Uid || '');
          // v1.2.45: devolve o nº de inscrição de CADA um (p1Seq→enrollSeq). O número é da
          // PESSOA e desfazer dupla não pode mexer nele — sem isto o reset renumerava todo
          // mundo. Ver tests/enroll-number-canon.test.js.
          _out.push({ name: _dnA, displayName: _dnA, uid: p.p1Uid, manualParticipantId: p.p1ManualId, photoURL: p.p1Photo, enrollSeq: (p.p1Seq != null ? p.p1Seq : undefined) });
          _out.push({ name: _dnB, displayName: _dnB, uid: p.p2Uid, manualParticipantId: p.p2ManualId, photoURL: p.p2Photo, enrollSeq: (p.p2Seq != null ? p.p2Seq : undefined) });
        } else {
          nm.split('/').map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (x) { _out.push({ name: x, displayName: x }); });
        }
      } else {
        _out.push(p);
      }
    });
    var _seen = {}, _final = [];
    _out.forEach(function (p) {
      // UID/manualParticipantId são as únicas chaves de uma pessoa criada hoje.
      // O nome continua somente como rótulo legado sem ID; e-mail jamais pode
      // fundir duas inscrições diferentes durante uma restauração.
      var k = (p && typeof p === 'object' && typeof window._participantEntryKey === 'function') ? window._participantEntryKey(p) : '';
      if (!k && p && typeof p === 'object') {
        // Harness/artefato parcial: reproduz o contrato tipado sem cair em e-mail.
        k = p.uid ? 'uid:' + String(p.uid) : (p.manualParticipantId ? 'manual:' + String(p.manualParticipantId) : '');
      }
      // Sem UID/manualParticipantId não existe chave segura. Preserve a vaga
      // separadamente; nunca deduplique por nome e nunca a transforme em uma
      // inscrição mutável até a materialização canônica.
      if (!k) { _final.push(p); return; }
      if (!_seen[k]) { _seen[k] = 1; _final.push(p); }
    });
    t.participants = _final;
    t.waitlist = [];
    t.standbyParticipants = [];
    t.monarchWaitlist = {}; // CANÔNICO: limpa também a 3ª fonte (Rei/Rainha por categoria)
    if (typeof window._deleteTeamOriginsByValue === 'function') window._deleteTeamOriginsByValue(t.teamOrigins, 'sorteada');
    else if (t.teamOrigins) Object.keys(t.teamOrigins).forEach(function (k) { if (t.teamOrigins[k] === 'sorteada') delete t.teamOrigins[k]; });
  } catch (e) { if (window._error) window._error('[clearDraw dismantle]', e); }
  t.matches = [];
  t.rounds = [];
  t.groups = [];
  t.standings = null;
  t.thirdPlaceMatch = null;
  t.rodadas = null;
  // estado do construtor de fases
  t.currentPhaseIndex = 0;
  t.currentStage = null;
  t._phaseMaterialized = 0;
  // v4.3.1 — RESET COMPLETO (bug: "resetei mas voltou pra fase 2"). O storage das
  // fases POSTERIORES (t.phaseRounds — rodadas de Liga incremental namespaced por fase)
  // NÃO era limpo → _collectAllMatches ainda via os jogos da fase 2 → o torneio
  // "voltava" pra fase 2. Limpa TODO o estado derivado do sorteio/fase.
  // null (não {}) = merge-safe: set({merge:true}) SOBRESCREVE null, mas com {} as
  // sub-chaves antigas (rodadas da fase 2) sobreviveriam. _collectAllMatches trata
  // null como vazio. storePhase re-inicializa com {} quando precisar.
  t.phaseRounds = null;
  // O reset autorizado em sandbox também descarta o retrato da classificação
  // anterior; um novo sorteio não pode herdar a ordem de uma fase já apagada.
  t.phaseGroupStandings = null;
  t.phaseLeagueState = null;
  t._canonicalDraw = false;
  // v1.4.17: limpa TAMBÉM o registro por id (o contexto vive fora do objeto pra sobreviver
  // ao snapshot do Firestore) — senão o reset deixaria o contexto velho ressuscitar.
  if (typeof window._clearPhaseResInfo === 'function') window._clearPhaseResInfo(t);
  else { try { delete t._phaseResInfo; } catch (e) { t._phaseResInfo = null; } }
  // PRESENÇA — "sem nenhuma presença marcada" (pedido do dono). O reset roda por
  // commitTournamentTx (transaction.set SEM merge = overwrite total), então {} limpa.
  t.checkedIn = {};
  t.absent = {};
  // W.O. — "sem nenhum wo". opponentHistory/woClaims/ligaSubInvites também são zerados
  // (null, merge-safe) por _clearDrawRuntimeFlags logo abaixo; woHistory fica aqui.
  t.woHistory = null;
  // v2.7.96: bracketResolution é decisão de RUNTIME (escolhida no painel de potência
  // de 2 ao avançar de fase), não config do construtor. Sem limpar, o re-avanço após
  // reset PULAVA o painel — "avancei e não veio a página de solução de potência de 2".
  if (Array.isArray(t.phases)) t.phases.forEach(function (ph) { if (ph && ph.bracketResolution != null) { try { delete ph.bracketResolution; } catch (e) { ph.bracketResolution = null; } } });
  // v4.0.86: limpa TODOS os flags RUNTIME de sorteio/jogo (resolução de pow2/ímpar/
  // falta-de-dupla, estado de play, snapshots). Sem isso, o re-sorteio curto-circuitava
  // pro "Tudo Pronto" ("atingida via: swiss"), pulando sem-dupla e potência de 2.
  window._clearDrawRuntimeFlags(t);
  // flags de encerramento / relógio
  if (t.status === 'finished') t.status = 'closed';
  t.finishedAt = null;
  t.finishNotifiedAt = null;
  t.durationMs = null;
  t.tournamentStarted = null;
  // derivados do sorteio
  t.sitOutHistory = null;
  t.ligaGhosts = null;
  t.nextDrawAt = null;
  // v2.7.96: lastAutoDrawAt é estado de sorteio (quando rolou o último auto-draw).
  // Sem zerar, o cálculo da próxima data/contagem ficava preso no horário antigo
  // mesmo após resetar — "o tempo de início não reseta". Agora a próxima data
  // recomputa limpa a partir de drawFirstDate (config, preservada de propósito).
  t.lastAutoDrawAt = null;
};

// v2.6.98 — "Resetar para inscrições (manter inscritos)": apaga sorteio/rodadas/
// fases e volta o torneio para inscrições ABERTAS, preservando todos os inscritos.
// Pensado para o ciclo de testes (rodar um cenário, zerar, montar outro com a mesma
// galera). Ação destrutiva → dupla confirmação.
window._resetTournamentToEnrollment = function (tId) {
  var t = window.AppStore.tournaments.find(function (x) { return String(x.id) === String(tId); });
  if (!t) return;
  // CANÔNICO: PESSOAS (dupla=2), nunca entradas. Ver _countCompetitors / project_count_people_not_entries.
  var n = (typeof window._countCompetitors === 'function') ? window._countCompetitors(t).people : (t.participants || []).length;
  var _refresh = function () {
    var c = document.getElementById('view-container');
    if (c && typeof window.renderTournaments === 'function') window.renderTournaments(c, String(tId));
  };
  if (typeof showAlertDialog !== 'function') return;
  var _wasAuto = (t.drawManual !== true && t.drawFirstDate);
  var _isSB = (window._isSandboxTournament && window._isSandboxTournament(t));
  // Este reset genérico é exclusivamente do Sandbox. A restauração de um
  // torneio real tem uma intenção, permissão e mensagem próprias abaixo.
  if (!_isSB) return;
  showAlertDialog(_isSB ? '🔄 Resetar o Sandbox?' : '🔄 Resetar para inscrições?',
    _isSB
      ? 'Isto <strong>re-sincroniza o Sandbox com o estado ATUAL do original</strong> e apaga o sorteio/resultados. Some tudo que você adicionou no teste (duplas formadas, +participante, placeholders). Não dá pra desfazer.'
      : ('Isto apaga TODO o sorteio, rodadas e fases e volta o torneio para "inscrições abertas". Os <strong>' + n + '</strong> inscritos são MANTIDOS.' + (_wasAuto ? ' O sorteio automático <strong>continua ligado</strong>; como a data programada já passou, ele é <strong>reagendado pra amanhã</strong> (ajuste no Editar) — ou use <strong>Sortear (manual)</strong> agora.' : '') + ' Não dá pra desfazer.'),
    function () {
      var done = function () {
        if (typeof showNotification === 'function') showNotification(_isSB ? '🔄 Sandbox resetado' : 'Torneio resetado', _isSB ? 'Re-sincronizado com o estado atual do original; sorteio/testes apagados.' : ('Voltou para inscrições abertas — ' + n + ' inscritos mantidos.' + (_wasAuto ? ' Sorteio automático reagendado pra amanhã.' : '')), 'success');
        _refresh();
      };
      // Confirmação fica na UI; limpeza, reagendamento e persistência são uma transação da CF.
      if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
      window.FirestoreDB._callFn('resetTournamentToEnrollment', { tournamentId: String(tId), restoreMode: 'sandbox' })
        .then(done)
        .catch(function (err) {
          window._error && window._error('[resetToEnrollment] server error:', err);
          if (typeof showNotification === 'function') showNotification('Erro ao resetar', (err && err.message) || 'Tente novamente.', 'error');
        });
    },
    { type: 'danger', confirmText: 'Sim, resetar', cancelText: 'Cancelar' }
  );
};

// Ensaio no torneio real: apenas o criador desenvolvedor pode capturar e
// restaurar a fotografia. Sorteio e jogos continuam nas portas canônicas.
function _applyRestoredTournamentState(tId, tournament) {
  var id = String(tId);
  if (typeof window._invalidatePendingDrawReview === 'function') window._invalidatePendingDrawReview(id);
  if (window._teamDrawReviewApproved) delete window._teamDrawReviewApproved[id];
  var courtCache = window._bracketCourtReleaseCache;
  var courtEntry = courtCache && courtCache[id];
  if (courtEntry) {
    if (courtEntry.retryTimer) clearTimeout(courtEntry.retryTimer);
    if (typeof courtEntry.unsubscribe === 'function') {
      try { courtEntry.unsubscribe(); } catch (e) { window._warn && window._warn('[restoreTournament] court listener cleanup:', e); }
    }
    delete courtCache[id];
  }
  var oldSchedule = document.getElementById('sp-pending-schedule-overlay');
  if (oldSchedule) oldSchedule.remove();
  window._applyCFTournament(id, tournament);
  if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
  if (typeof window._hideLoading === 'function') window._hideLoading();
  var currentHash = String((window.location && window.location.hash) || '');
  var detailHash = '#tournaments/' + encodeURIComponent(id);
  var container = document.getElementById('view-container');
  if (container && (currentHash === detailHash || currentHash.indexOf(detailHash + '?') === 0 ||
      currentHash.indexOf(detailHash + '/') === 0) &&
      typeof window.renderTournaments === 'function') {
    window.renderTournaments(container, id);
  }
}

window._realTournamentRehearsalAction = function (tId, action) {
  var t = window.AppStore && window.AppStore.tournaments.find(function (item) { return String(item.id) === String(tId); });
  var uid = window.AppStore && window.AppStore.currentUser && window.AppStore.currentUser.uid;
  if (!t || uid !== 'B17n7JCXYOfqahlcLZ0fKxGGyUu1' || t.creatorUid !== uid || t.isSandbox === true ||
      t.status === 'finished' || t._finished === true || t.isPublic !== false || t.organizerOnly !== true ||
      !window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function' || typeof showAlertDialog !== 'function') return;
  var isFinish = action === 'finish';
  var isReset = action === 'reset' || isFinish;
  if (isFinish && (!t.rehearsal || t.rehearsal.state !== 'active' || t.rehearsal.mode !== 'preDraw')) return;
  if (isReset && t.rehearsal && t.rehearsal.state === 'capturing') return;
  var postDrawReset = action === 'reset' && t.preserveDrawOnTestReset === true &&
    t.drawCheckpoint && ['active', 'capturing', 'resetting'].includes(t.drawCheckpoint.state);
  if (isReset ? !(t.rehearsal && (t.rehearsal.state === 'active' || t.rehearsal.state === 'resetting' || t.rehearsal.step === 'verification-failed'))
              : !!(t.rehearsal && t.rehearsal.state && t.rehearsal.state !== 'capturing')) return;
  showAlertDialog(isReset && t.rehearsal.state === 'resetting' ? window._t('org.resumeTestResetConfirm') : isFinish ? 'Encerrar ensaio e restaurar o pré-sorteio?' :
    (isReset ? (postDrawReset ? '🔄 Resetar teste para os grupos sorteados?' : '🔄 Restaurar estado anterior ao teste?') : '🧪 Iniciar teste com restauração?'),
    isFinish
      ? 'O servidor vai apagar o sorteio, jogos e resultados do teste, conferir a fotografia pré-sorteio e então liberar as inscrições e notificações. O botão de reset deixará de aparecer.'
      : isReset
      ? (postDrawReset
        ? 'O servidor vai apagar placares, chamadas, W.O. e dados criados no teste. Os grupos sorteados e seus jogos voltarão sem resultados. As configurações da TV salvas durante o teste serão preservadas.'
        : 'O servidor vai apagar todo o sorteio, jogos, placares, W.O. e dados criados no ensaio. Só concluirá depois de comparar o banco com a fotografia anterior. Os inscritos, números e categorias voltarão exatamente ao estado capturado.')
      : 'O servidor vai fotografar as inscrições e configurações atuais antes de qualquer sorteio. Durante o ensaio, inscrições ficam congeladas e notificações silenciadas. Ao final, use o botão de restaurar.',
    function () {
      (isReset
        ? window.FirestoreDB._callFn('resetTournamentToEnrollment', { tournamentId: String(tId),
            restoreMode: postDrawReset ? 'testModePostDraw' : 'rehearsal', finalize: isFinish })
        : window.FirestoreDB._callFn('startTournamentRehearsal', { tournamentId: String(tId), mode: 'preDraw' }))
        .then(function (result) {
          if (!result || result.ok !== true) throw new Error('O servidor não confirmou a operação.');
          if (postDrawReset && (result.mode !== 'testModePostDraw' || !result.tournament ||
              !result.tournament.drawCheckpoint || result.tournament.drawCheckpoint.state !== 'active' ||
              typeof window._applyCFTournament !== 'function')) {
            throw new Error('A restauração não devolveu o estado canônico confirmado. Atualize e tente novamente.');
          }
          if (isReset && result.tournament && typeof window._applyCFTournament === 'function') {
            _applyRestoredTournamentState(tId, result.tournament);
          } else if (!isReset && typeof window._applyCFTournament === 'function') {
            window._applyCFTournament(String(tId), Object.assign({}, t, {
              rehearsal: { state: 'active', mode: 'preDraw', epoch: result.epoch, hash: result.hash }, notificationsMuted: true
            }));
          }
          if (typeof showNotification === 'function') showNotification(
            isFinish ? 'Ensaio encerrado' : (isReset ? 'Ensaio restaurado' : 'Ensaio iniciado'),
            isFinish ? 'Pré-sorteio restaurado e conferido; inscrições e notificações liberadas.' :
            isReset ? (postDrawReset ? 'Grupos e jogos restaurados sem placares ou chamadas; TV preservada.' :
              'Inscrições e categorias restauradas; sorteio, placares e W.O. removidos e conferidos.') : 'Fotografia conferida. Pode testar o sorteio.',
            'success');
        })
        .catch(function (error) {
          if (typeof showNotification === 'function') showNotification('Ensaio não concluído',
            (error && error.message) || 'Verifique o estado do torneio antes de prosseguir.', 'error');
        });
    }, { type: isReset ? 'danger' : 'warning', confirmText: isFinish ? 'Encerrar ensaio' : (isReset ? 'Sim, restaurar' : 'Iniciar teste'), cancelText: 'Cancelar' });
};

// Restauração explicitamente habilitada pela organização para repetir um teste
// de sorteio. Não é um "novo torneio": volta exatamente ao estado configurado
// antes de publicar a chave. `_clearTournamentDraw` preserva categorias, janelas,
// inscritos e duplas de origem manual; remove somente jogos, horários e resultados.
window._restoreTournamentPrePublication = function (tId) {
  var t = window.AppStore.tournaments.find(function (x) { return String(x.id) === String(tId); });
  var testMode = !!(t && t.testModeEnabled === true &&
    typeof window._isDeveloperIdentity === 'function' && window._isDeveloperIdentity());
  if (!t || !testMode || typeof showAlertDialog !== 'function') return;
  var preserveDraw = t.preserveDrawOnTestReset === true;
  var n = (typeof window._countCompetitors === 'function') ? window._countCompetitors(t).people : (t.participants || []).length;
  showAlertDialog('🔄 ' + window._t('org.resetTestConfirm'),
    preserveDraw
      ? 'Apaga os dados do teste e restaura exatamente o torneio como estava no momento do sorteio preservado. Inscrições, duplas e configurações alteradas depois desse momento também serão revertidas. O teste recomeça depois do sorteio.'
      : 'Apaga todos os jogos, placares e resultados do teste. Mantém os <strong>' + n +
        ' inscritos</strong> e a configuração. As inscrições continuam fechadas e o torneio volta para antes do sorteio.',
    function () {
      if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
      var restoreMode = preserveDraw ? 'testModePostDraw' : 'testModePreDraw';
      window.FirestoreDB._callFn('resetTournamentToEnrollment', { tournamentId: String(tId), restoreMode: restoreMode })
        .then(function (result) {
          /* A callable devolve a fotografia canônica JÁ sem partidas. Não esperar o
           * onSnapshot é essencial: redesenhar antes com o objeto velho do AppStore
           * faz a chave e os placares continuarem visíveis mesmo depois de o servidor
           * tê-los apagado. [[regression_prepublication_restore_stale_screen]] */
          if (!result || result.ok !== true || !result.tournament ||
              (!preserveDraw && (result.tournament.pendingDraw != null ||
              !Array.isArray(result.tournament.matches) || result.tournament.matches.length ||
              !Array.isArray(result.tournament.rounds) || result.tournament.rounds.length)) ||
              (preserveDraw && (result.mode !== 'testModePostDraw' ||
                !result.tournament.drawCheckpoint || result.tournament.drawCheckpoint.state !== 'active')) ||
              typeof window._applyCFTournament !== 'function') {
            throw new Error('A restauração não devolveu o estado canônico confirmado. Atualize e tente novamente.');
          }
          _applyRestoredTournamentState(tId, result.tournament);
          if (typeof showNotification === 'function') showNotification('🔄 Teste resetado',
            preserveDraw
              ? 'O estado completo do torneio no momento do sorteio foi restaurado; alterações posteriores foram revertidas.'
              : 'O torneio voltou para antes do sorteio; inscritos e configuração foram mantidos.', 'success');
        })
        .catch(function (err) {
          window._error && window._error('[restorePrePublication] server error:', err);
          if (typeof showNotification === 'function') showNotification('Erro ao restaurar', (err && err.message) || 'Tente novamente.', 'error');
        });
    },
    { type:'danger', confirmText:'Sim, restaurar', cancelText:'Cancelar' }
  );
};

// v2.7.62: DEV — simula os resultados da FASE ATUAL (só SP_TEST_IDENTITIES via
// _isTestIdentity). Preenche vencedor + placar E os horários (startedAt/resultAt)
// IGUAL ao lançamento real, com resultAt escalonado terminando AGORA — assim o
// painel de tempo da rodada congela certo (DECORRIDO→DUROU, FINAL ESTIMADO→FINAL REAL).
// Botão visível só pro dono, ao lado do "Resetar". Não toca em jogos já decididos.
window._devSimulateCurrentPhase = function (tId) {
  if (typeof window._isDeveloperIdentity !== 'function' || !window._isDeveloperIdentity()) return;
  var t = window.AppStore.tournaments.find(function (x) { return String(x.id) === String(tId); });
  if (!t || t.testModeEnabled !== true || t.status === 'finished' || t._finished === true) return;
  function realTeam(s) { return s && s !== 'TBD' && s !== 'BYE' && s !== '—'; }
  function byeSlot(s) { return !s || s === 'BYE' || s === '—'; } // BYE/vazio (NÃO TBD — TBD = não pronto)
  // FONTE ÚNICA: os jogos a preencher vêm do MOTOR, não de uma varredura própria.
  // _phasesEngine.pendingMatches é o ESPELHO EXATO de phaseComplete — o mesmo enumerador
  // que decide se a fase acabou. Antes o simulador varria por conta própria
  // (_collectAllMatches), um SEGUNDO caminho que podia divergir do motor: um grupo ficava
  // de fora do simular e a fase era dada por encerrada sem ele (bug do grupo Y, Rei/Rainha).
  // Agora simular preenche EXATAMENTE o que o motor exige pra fechar a fase atual — sem
  // caminho alternativo. Torneio de fase única legado (sem t.phases) cai no fallback.
  var pend;
  if (window._phasesEngine && typeof window._phasesEngine.isMultiPhase === 'function' &&
      window._phasesEngine.isMultiPhase(t) && typeof window._phasesEngine.pendingMatches === 'function') {
    pend = window._phasesEngine.pendingMatches(t).map(function (x) { return x && x.match; });
  } else {
    pend = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : [];
  }
  // v1.4.44: INCLUI os jogos TARDIOS (isExtra — o "jogo 5" criado por integração/formar dupla) que
  // o enumerador de fase (pendingMatches) pode NÃO listar. Sem isto o simulador pula o jogo novo →
  // ele fica sem vencedor → a rodada não fecha → a repescagem (melhor derrotado) nunca dispara. É o
  // que o dono viu: "jogo 5 sem vencedor + R2 não repescou o Nei". Ver project_late_dupla_fills_awaiting_slot.
  try {
    var _allSim = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : [];
    var _haveSim = {}; pend.forEach(function (m) { if (m && m.id != null) _haveSim[m.id] = 1; });
    _allSim.forEach(function (m) { if (m && m.isExtra && !m.winner && m.id != null && !_haveSim[m.id]) pend.push(m); });
  } catch (_eSim) {}
  var todo = pend.filter(function (m) {
    if (!m || m.winner || m.isSitOut || m.isBye) return false;
    var p1ok = realTeam(m.p1), p2ok = realTeam(m.p2);
    if (p1ok && p2ok) return true;            // jogo normal
    if (p1ok && byeSlot(m.p2)) return true;   // time vs BYE → time vence
    if (p2ok && byeSlot(m.p1)) return true;   // BYE vs time → time vence
    return false;                             // TBD / ambos vazios → não simula
  });
  if (!todo.length) { if (typeof showNotification === 'function') showNotification('Simular', 'Nenhum jogo pendente na fase atual.', 'info'); return; }

  // Em torneios reais, cada placar passa pela callable canônica. A simulação
  // nunca grava o documento inteiro diretamente do navegador.
  if (t.isSandbox !== true) {
    window._devSimulationPending = window._devSimulationPending || {};
    if (window._devSimulationPending[String(tId)]) return;
    window._devSimulationPending[String(tId)] = true;
    (async function () {
      var done = 0;
      try {
        for (var i = 0; i < todo.length; i++) {
          var fresh = window.AppStore.tournaments.find(function (x) { return String(x.id) === String(tId); });
          if (!fresh || fresh.testModeEnabled !== true) break;
          var m = typeof window._findMatch === 'function' && window._findMatch(fresh, String(todo[i].id));
          if (!m || m.winner || m.isBye || m.isSitOut || !realTeam(m.p1) || !realTeam(m.p2)) continue;
          var sc = typeof window._effectiveScoring === 'function' ? window._effectiveScoring(fresh, m) : fresh.scoring || {};
          var sim = typeof window._simularPartida === 'function' ? window._simularPartida(sc, { sport: fresh.sport }) : null;
          var payload;
          if (sim) {
            payload = { gsmFinal: true, s1: sim.scoreP1, s2: sim.scoreP2,
              sets: sim.sets, setsWonP1: sim.setsWonP1, setsWonP2: sim.setsWonP2,
              isFixedSet: !!sc.fixedSet };
          } else {
            var target = Math.max(1, Number(sc && sc.gamesPerSet) || 6);
            var loser = Math.floor(Math.random() * Math.max(1, target - 1));
            var firstWins = Math.random() < 0.5;
            payload = { s1: firstWins ? target : loser, s2: firstWins ? loser : target,
              useSets: !!(window._scoringUsesSets && window._scoringUsesSets(sc)),
              isFixedSet: !!sc.fixedSet };
          }
          var saved = await window.AppStore.commitResultTx(String(tId), String(m.id), payload, 'Resultado simulado no modo de teste');
          if (!saved) break;
          done++;
        }
        if (typeof showNotification === 'function') showNotification('Simulação', done + ' placares gravados.', done === todo.length ? 'success' : 'warning');
      } catch (err) {
        if (typeof showNotification === 'function') showNotification('Simulação interrompida', (err && err.message) || 'Tente novamente.', 'error');
      } finally {
        delete window._devSimulationPending[String(tId)];
      }
    })();
    return;
  }

  var _run = function () {
    var now = Date.now();
    // SIMULAR = "acabou de jogar agora" — janela CURTA (~1min/jogo, teto ~15min), NÃO 3h atrás.
    // Antes era `now - 3h` fixo → a barra mostrava "início 3h atrás / 3h de duração" mesmo o
    // usuário tendo simulado agorinha (parecia erro de fuso porque 3h = UTC-3). Liga com data
    // programada ainda usa a data real (abaixo). Pedido do dono.
    var startMs = now - Math.min(15 * 60000, Math.max(1, todo.length) * 60000);
    try {
      var ri = (Array.isArray(t.rounds) && t.rounds.length) ? t.rounds.length - 1 : 0;
      var fdStr = String(t.drawFirstDate || '').indexOf('T') > -1 ? t.drawFirstDate : (t.drawFirstDate ? (t.drawFirstDate + 'T' + (t.drawFirstTime || '19:00')) : '');
      var fdMs = fdStr ? new Date(fdStr).getTime() : NaN;
      var intv = parseInt(t.drawIntervalDays) || 7; if (intv < 1) intv = 1;
      if (!isNaN(fdMs)) { var cand = fdMs + ri * intv * 86400000; if (cand < now) startMs = cand; }
    } catch (e) {}
    var span = Math.max(60000, now - startMs);
    var byId = {};
    todo.forEach(function (m, i) {
      var p1ok = realTeam(m.p1), p2ok = realTeam(m.p2);
      // ⭐ SIMULAR JOGA O FORMATO DA FASE, não um set solto. Ordem do dono (23/ago/2026):
      // _"o simular fase (dev) está simulando 1 set e entregando o ganhador do jogo com
      // apenas 1 set. O certo seria simular o melhor de 3 ou de 5 quando for o caso."_
      // A régua é a MESMA do card e do Confirmar (`_matchSetPlan`, via `_simularPartida`);
      // aqui não existe segunda ideia de quantos sets a partida tem. Em 1 set (e em Beach
      // Tennis de set fixo) `_simularPartida` devolve null e o caminho antigo segue igual.
      // [[project_placar_por_sets_no_card]] · [[project_formato_da_partida_por_fase]]
      var _simSc = (typeof window._effectiveScoring === 'function') ? window._effectiveScoring(t, m) : t.scoring;
      var _sim = (p1ok && p2ok && typeof window._simularPartida === 'function')
        ? window._simularPartida(_simSc, { sport: t.sport }) : null;
      if (_sim) {
        m.sets = _sim.sets;
        m.setsWonP1 = _sim.setsWonP1; m.setsWonP2 = _sim.setsWonP2;
        m.scoreP1 = _sim.scoreP1; m.scoreP2 = _sim.scoreP2;
        m.totalGamesP1 = _sim.totalGamesP1; m.totalGamesP2 = _sim.totalGamesP2;
        if (typeof window._stampWinner === 'function') window._stampWinner(m, _sim.p1Venceu ? 1 : 2);
        else m.winner = _sim.p1Venceu ? m.p1 : m.p2;
        m.draw = false;
      } else {
      var s1, s2;
      if (p1ok && p2ok) {
        if (Math.random() < 0.5) { s1 = 6; s2 = Math.floor(Math.random() * 5); } else { s2 = 6; s1 = Math.floor(Math.random() * 5); }
      } else if (p1ok) { s1 = 6; s2 = 0; } else { s1 = 0; s2 = 6; } // BYE → time real vence
      m.scoreP1 = s1; m.scoreP2 = s2;
      if (typeof window._stampWinner === 'function') window._stampWinner(m, (s1 > s2) ? 1 : 2);
      else m.winner = (s1 > s2) ? m.p1 : m.p2;
      m.draw = false;
      }
      m.startedAt = startMs;
      m.resultAt = Math.round(startMs + ((i + 1) / todo.length) * span); // último = agora
      if (m.id != null) byId[String(m.id)] = m;
    });
    // v4.4.69: sync Rei/Rainha REMOVIDO — group.matches são REFERÊNCIAS de round.matches
    // (FONTE ÚNICA, hidratada no load). Mutar o jogo no plano já reflete no grupo.
    // Simular resultado É JOGAR: marca PRESENÇA dos jogadores (igual ao lançamento real, que
    // passa por _applyResultToTournament) e registra o INÍCIO. Sem isso, a seção "prontos para
    // chamar" (exige presença) e a barra (exige início) ficavam vazias após simular. (dono)
    if (!t.checkedIn) t.checkedIn = {};
    if (!t.absent) t.absent = {};
    todo.forEach(function (m) {
      [m.p1, m.p2].forEach(function (side) {
        if (!side || side === 'TBD' || side === 'BYE') return;
        var _nm = side.indexOf(' / ') !== -1 ? side.split(' / ').map(function (n) { return n.trim(); }).filter(Boolean) : [side];
        _nm.forEach(function (nm) {
          if (window._idMapHas && !window._idMapHas(t, t.checkedIn, nm)) window._idMapSet(t, t.checkedIn, nm, m.resultAt || now);
          if (window._idMapDel) window._idMapDel(t, t.absent, nm);
        });
      });
    });
    if (!t.tournamentStarted) t.tournamentStarted = startMs;
    // avança vencedores em chaves eliminatórias (não-rodada, não-grupo)
    if (typeof window._advanceWinner === 'function') {
      todo.forEach(function (m) {
        var isRound = m.roundIndex !== undefined || (Array.isArray(t.rounds) && t.rounds.some(function (r) { return (r.matches || []).some(function (rm) { return rm.id === m.id; }); }));
        var isGroup = m.group !== undefined;
        if (!isRound && !isGroup) { try { window._advanceWinner(t, m); } catch (e) {} }
      });
    }
    t.updatedAt = new Date().toISOString();
    var done = function () {
      if (typeof showNotification === 'function') showNotification('✅ Simulado', todo.length + ' jogos preenchidos com horários.', 'success');
      var c = document.getElementById('view-container');
      if (typeof window._rerenderBracket === 'function') window._rerenderBracket(String(tId));
      else if (c && typeof window.renderTournaments === 'function') window.renderTournaments(c, String(tId));
    };
    /* ⚠️ A QUEDA PARA `AppStore.sync()` SAIU com ele (13/set/2026). Era o `else` de um `if`
     * que pergunta se `saveTournament` existe — nunca rodava, e era o ÚNICO chamador do
     * último caminho paralelo de escrita. Sem porta, o simulador de dev apenas não grava. */
    if (window.FirestoreDB && typeof window.FirestoreDB.saveTournament === 'function') {
      window.FirestoreDB.saveTournament(t).then(done).catch(function (err) { window._error && window._error('[devSimulate] save error:', err); done(); });
    } else { done(); }
  };

  if (typeof showAlertDialog === 'function') {
    showAlertDialog('🎲 Simular resultados? (dev)',
      'Preenche <strong>' + todo.length + '</strong> jogos pendentes da fase atual com placar e horários aleatórios — como se tivessem sido jogados do início da rodada até agora. Jogos já decididos não são tocados.',
      _run, { type: 'warning', confirmText: 'Simular', cancelText: 'Cancelar' });
  } else { _run(); }
};

// v1.9.85: forma duplas/times preservando a IDENTIDADE (uid/email/foto) de
// cada membro. ANTES, o sorteio convertia os participantes em STRINGS de nome
// ("A / B") via name.join(' / ') — destruindo todos os uids. Consequências
// (bugs reportados): (1) memberUids encolhia e o torneio sumia para os
// participantes; (2) _resultNeedsApproval não achava o adversário (era string)
// → o placar lançado por participante ia DIRETO pra definitivo, pulando o
// fluxo de 4 fases. Agora cada time vira um OBJETO {displayName:"A / B",
// p1Name/p1Uid, p2Name/p2Uid, participants:[...]} — a geração do bracket já lê
// `displayName || name`, então nada quebra, e a identidade sobrevive.
function _formDoublesTeams(origParticipants, teamSize, teamOrigins, balanceMode, pairingConfig) {
  var origByName = {};
  origParticipants.forEach(function(p) {
    if (p && typeof p === 'object') {
      var nm = p.displayName || p.name || '';
      if (nm) origByName[nm] = p;
    }
  });
  // v3.0.x CANON: recebe os PARTICIPANTES (objetos) — o uid vem DIRETO do objeto, NÃO por
  // lookup de nome (origByName), que misturava o uid entre homônimos. String só pra membro
  // placeholder/legado (sem conta). Aceita objeto OU string por compat dos call-sites legados.
  function mkTeamObj(members) {
    var subs = (members || []).map(function(m) {
      return (m && typeof m === 'object') ? m : (origByName[m] || { name: String(m || ''), displayName: String(m || '') });
    });
    var displayName = subs.map(function(s) { return s.displayName || s.name || ''; }).join(' / ');
    var obj = { displayName: displayName, name: displayName, participants: subs };
    // Categoria é do torneio. Dupla formada dentro da mesma categoria preserva
    // o rótulo para a grade e para os próximos passos do sorteio.
    var _teamCat = subs.length ? String(subs[0].category || ((subs[0].categories || [])[0]) || '').trim() : '';
    if (_teamCat && subs.every(function (s) { return String(s.category || ((s.categories || [])[0]) || '').trim().toLowerCase() === _teamCat.toLowerCase(); })) {
      obj.category = _teamCat;
      obj.categories = [_teamCat];
      obj.categorySource = subs[0].categorySource || undefined;
    }
    /* ⛔ A DECISÃO DE GÊNERO DO ORGANIZADOR ATRAVESSA A FORMAÇÃO DA DUPLA (23/set/2026). Cada
     * membro entra aqui como inscrito individual, e se o par {valor, marca} não for projetado para
     * `pNGender`/`pNGenderSource` a decisão some ao formar a dupla — e o sanitizador, que exige a
     * marca, apagaria o resto no save seguinte. ⛔ `misto` nunca é gênero de pessoa. */
    var _GEN_OK = { feminino: 1, masculino: 1, outro: 1 };
    subs.forEach(function(s, i) {
      obj['p' + (i + 1) + 'Name'] = s.displayName || s.name || '';
      if (s.uid) obj['p' + (i + 1) + 'Uid'] = s.uid;        // uid AUTORITATIVO do objeto
      if (s.email) obj['p' + (i + 1) + 'Email'] = s.email;
      if (s.photoURL) obj['p' + (i + 1) + 'Photo'] = s.photoURL;
      if (s.genderSource === 'organizador' && _GEN_OK[s.gender] === 1) {
        obj['p' + (i + 1) + 'Gender'] = s.gender;
        obj['p' + (i + 1) + 'GenderSource'] = 'organizador';
      }
    });
    return obj;
  }
  var individuals = [];
  var preFormed = [];
  origParticipants.forEach(function(p) {
    var name = (typeof p === 'string') ? p : (p.displayName || p.name || '');
    // v3.0.x: time/dupla por ESTRUTURA (slots p1/p2 ou participants[]) — preserva intacto
    // (com uids) mesmo quando o displayName não tem '/'. Antes caía em "individual" e era
    // RE-SORTEADO, quebrando a dupla. '/' só serve de fallback pra time em STRING legada.
    var _struct = (p && typeof p === 'object') ? window._entryTeamMembers(p) : null;
    if (_struct) {
      preFormed.push(p); // dupla estrutural — mantém uids/slots
    } else if (name.indexOf(' / ') !== -1) {
      // Legado: time só em string "A / B" (sem slots) — desmembra pra formar.
      if (p && typeof p === 'object') {
        if (!p.displayName) p.displayName = name;
        preFormed.push(Object.assign({}, p, mkTeamObj(name.split(' / ').map(function(s){ return s.trim(); }))));
      } else {
        preFormed.push(mkTeamObj(name.split(' / ').map(function(s){ return s.trim(); })));
      }
    } else {
      individuals.push((p && typeof p === 'object') ? p : { name: name, displayName: name });
    }
  });
  // Embaralha individuais antes de agrupar
  for (var i = individuals.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var tmp = individuals[i]; individuals[i] = individuals[j]; individuals[j] = tmp;
  }
  var newTeams = [];
  var allMaleCount = 0;
  /* ⛔ CATEGORIA CONFIGURADA + RIGOR NÃO CASUAL: a formação automática obedece
   * a mesma regra da Function formPair. Não basta proteger o drag-drop: o
   * sorteio não pode cruzar categorias. Em Misto, 50/50 é uma mulher + um
   * homem; quem não tiver par compatível permanece avulso.
   * [[regression_auto_pairing_respects_categories]] */
  var _strictCats = pairingConfig && String(pairingConfig.rigor || 'casual').toLowerCase() !== 'casual' &&
    ['combinedCategories', 'genderCategories', 'skillCategories', 'customCategories'].some(function (key) {
      return Array.isArray(pairingConfig[key]) && pairingConfig[key].length > 0;
    });
  if (_strictCats && teamSize === 2) {
    var _byCategory = {}, _catOrder = [];
    individuals.forEach(function (p, idx) {
      var cat = String(p.category || ((p.categories || [])[0]) || '').trim();
      // Sem categoria não pode ser unido aleatoriamente a outra pessoa.
      var key = cat ? cat.toLowerCase() : ('__sem_categoria_' + idx);
      if (!_byCategory[key]) { _byCategory[key] = { label: cat, people: [] }; _catOrder.push(key); }
      _byCategory[key].people.push(p);
    });
    individuals = [];
    _catOrder.forEach(function (key) {
      var bucket = _byCategory[key], people = bucket.people;
      if (/^misto(?:\b|\s)/i.test(bucket.label)) {
        var women = [], men = [], pending = [];
        people.forEach(function (p) {
          var g = String(p.gender || '').toLowerCase();
          if (g.indexOf('fem') === 0 || g === 'f') women.push(p);
          else if (g.indexOf('masc') === 0 || g === 'm') men.push(p);
          else pending.push(p);
        });
        while (women.length && men.length) newTeams.push(mkTeamObj([women.shift(), men.shift()]));
        individuals = individuals.concat(women, men, pending);
      } else {
        while (people.length >= 2) newTeams.push(mkTeamObj([people.shift(), people.shift()]));
        individuals = individuals.concat(people);
      }
    });
  } else if (balanceMode === 'equilibrado' && teamSize === 2 && !(pairingConfig && pairingConfig.genderRatioDisabled === true)) {
    // v2.1.20: sorteio EQUILIBRADO — distribui não-homens (mulheres + outros)
    // pra MINIMIZAR duplas 100% masculinas. Cada não-homem "cobre" um homem.
    // Homens que sobram formam duplas masculinas (inevitável se faltarem
    // não-homens). individuals já está embaralhado, então os pools preservam
    // a aleatoriedade.
    var _isMale = function(p) { return window._pGender(p) === 'masculino'; }; // v1.3.39: gênero perfil-first
    var men = [], nonMale = [];
    individuals.forEach(function(p) { (_isMale(p) ? men : nonMale).push(p); });
    individuals = [];
    var _pushTeam = function(a, b) {
      newTeams.push(mkTeamObj([a, b])); // v3.0.x: passa objetos (uid autoritativo)
      if (_isMale(a) && _isMale(b)) allMaleCount++;
    };
    while (nonMale.length && men.length) _pushTeam(nonMale.shift(), men.shift());
    while (men.length >= 2) _pushTeam(men.shift(), men.shift());       // duplas masc. (sobra)
    while (nonMale.length >= 2) _pushTeam(nonMale.shift(), nonMale.shift());
    individuals = nonMale.concat(men); // 0–1 sobra
  } else {
    while (individuals.length >= teamSize) {
      var group = individuals.splice(0, teamSize);
      newTeams.push(mkTeamObj(group)); // v3.0.x: passa objetos (uid autoritativo, sem lookup por nome)
    }
  }
  if (teamOrigins) newTeams.forEach(function(to){ _setTeamOriginOf(teamOrigins, to, 'sorteada'); });
  return {
    participants: preFormed.concat(newTeams, individuals),
    newTeamsCount: newTeams.length,
    leftoverCount: individuals.length,
    allMaleCount: allMaleCount
  };
}
// v2.1.22: exposto pra reuso (jogos extras de tardios em torneios "expand").
window._formDoublesTeams = _formDoublesTeams;

// ── Classificatória por rodadas + eliminatória (canonizado na CF) ─────────────────────────
// Monta uma classificatória por rodadas (fase 0, K rodadas) + a eliminatória original (fase 1,
// puxando o top-lo = maior pow2 ≤ N da classificação) e gera a primeira rodada. PURA: muta
// t, SEM DOM/toast/commit — o cliente (generateDrawFunction) e o servidor
// (draw-core.drawInitial) rodam ESTA função, nunca duas versões (anti-drift; vendorada).
// Pressupõe t.participants já com as entradas finais (duplas já formadas por _formDoublesTeams;
// entram COMO ESTÃO — a classificatória de entradas fixas não re-pareia).
window._buildClassificationRoundsDraw = function (t) {
    var participants = Array.isArray(t.participants) ? t.participants.slice() : Object.values(t.participants || {});
    var _swissNames = participants.map(function (p) {
        return (typeof window._entryDisplayName === 'function')
            ? window._entryDisplayName(p)
            : (typeof p === 'string' ? p : (p.displayName || p.name || ''));
    });
    for (var _si = _swissNames.length - 1; _si > 0; _si--) {
        var _sj = Math.floor(Math.random() * (_si + 1));
        var _stmp = _swissNames[_si]; _swissNames[_si] = _swissNames[_sj]; _swissNames[_sj] = _stmp;
    }
    var _swCount = _swissNames.length;
    var _swLo = 1;
    while (_swLo * 2 <= _swCount) _swLo *= 2;          // pow2 inferior = nº de classificados
    var _transition = t.classificationTransition || {};
    var _rounds = (parseInt(_transition.rounds, 10) || 0) >= 1 ? parseInt(_transition.rounds, 10) : Math.max(2, Math.ceil(Math.log2(_swCount)));
    var _origFormat = t.format || 'Eliminatórias Simples';
    var _origIsDouble = _origFormat === 'Dupla Eliminatória';
    t.phases = [
        // `round_robin` é a única estrutura de uma classificatória sem grupos.
        // O número de rodadas e o pareamento por ranking são configuração da fase,
        // não uma terceira estrutura chamada "rounds". Isso mantém o caminho de
        // corte para pow2 no mesmo contrato dos torneios criados hoje.
        { name: 'Classificatória', kind: 'classification', classification: { structure: 'round_robin', pairing: Object.assign({ strategy: 'ranking_clusters', entryMode: 'fixed', rematchPolicy: 'exhaust_cluster_before_repeat' }, _transition.pairing || {}) }, formatCode: 'classification_rounds', rounds: _rounds, source: { type: 'enrollment' } },
        { name: _origFormat, kind: 'elimination', elimination: { bracketType: _origIsDouble ? 'double' : 'single' }, formatCode: _origIsDouble ? 'elim_dupla' : 'elim_simples', format: _origFormat, source: { type: 'previous_phase', mapping: [{ dest: 'main', rankFrom: 1, rankTo: _swLo }] }, fixedPairs: false }
    ];
    t.currentPhaseIndex = 0;
    // A fase, e não t.format, determina o comportamento. t.format continua sendo
    // a eliminatória final para compatibilidade de exibição antiga.
    delete t.classifyFormat;
    delete t.currentStage;
    t.p2Resolution = null;
    t.p2TargetCount = null;
    delete t.swissRounds;
    delete t.classificationTransition;
    t.standings = _swissNames.map(function (name) {
        return { name: name, points: 0, wins: 0, losses: 0, draws: 0, pointsDiff: 0, played: 0 };
    });
    _clearPresenceKeepWaitlist(t);     // v1.3.73: limpa presença de quem entrou; PRESERVA do resto/espera
    t.rounds = [];
    t.status = 'active';
    window._generateNextRound(t);      // 1ª rodada (storage nativo t.rounds)
    var _r1 = (t.rounds[0] && t.rounds[0].matches) || [];
    return {
        rounds: _rounds, lo: _swLo, origFormat: _origFormat,
        // REGRESSÃO: o retorno deste sorteio vira texto de sucesso. BYE e folga
        // descrevem a estrutura, mas nunca podem ser anunciados como partidas.
        roundMatches: _r1.filter(function (m) { return m && !m.isSitOut && !m.isBye; }).length,
        sitOuts: _r1.filter(function (m) { return m.isSitOut; }).length
    };
};

// Ponte executável apenas para clientes/cache antigos. Nenhuma chamada nova deve
// usar este nome; mantê-lo evita que uma versão em cache interrompa um sorteio.
window._buildSwissClassifDraw = window._buildClassificationRoundsDraw;

// v1.2.48: PREVIEW dos pares que o sorteio EQUILIBRADO formaria a partir dos avulsos,
// SEM formar nada — mesma lógica de _formDoublesTeams (mistas primeiro; depois mesmo-gênero
// da sobra). Alimenta a opção "Flexibilizar equilíbrio" no painel do resto: em vez de
// deixar N pessoas de fora pra bater potência de 2, forma a(s) dupla(s) mesmo-gênero da
// sobra (inclusão acima de pow2 — ver [[project_inclusion_philosophy_canon]]) e resolve a
// pow2 depois. `_isMale` idêntico ao da formação: gênero !== 'masculino' conta como não-homem.
window._equilibradoPairPreview = function(individuals) {
  var men = 0, nonMale = 0;
  (individuals || []).forEach(function(p){
    if (p && typeof p === 'object' && window._pGender(p) === 'masculino') men++; else nonMale++; // v1.3.39: perfil-first
  });
  var mixed = Math.min(men, nonMale);
  var remMen = men - mixed, remNon = nonMale - mixed;
  var malePairs = Math.floor(remMen / 2);
  var femalePairs = Math.floor(remNon / 2);
  return {
    men: men, nonMale: nonMale,
    mixedPairs: mixed, malePairs: malePairs, femalePairs: femalePairs,
    sameGenderPairs: malePairs + femalePairs,
    maxTeams: mixed + malePairs + femalePairs,
    leftover: (remMen % 2) + (remNon % 2) // 0 ou 1 (só um gênero sobra ímpar)
  };
};

// v2.2.46: separação por origem da dupla no modo MISTO.
// Quando t.mixedPairingSeparated está ligado, duplas formadas manualmente e
// duplas sorteadas viram CATEGORIAS distintas — o pipeline de chaveamento por
// categoria (já existente e testado) gera brackets separados, então formadas
// só enfrentam formadas e sorteadas só enfrentam sorteadas, cada lado com seu
// campeão. Cruza com categorias existentes (ex.: "Masculino · Duplas sorteadas").
// Deve ser chamado DEPOIS de _formDoublesTeams (que popula t.teamOrigins).
window._MIXED_ORIGIN_FORMED = 'Duplas formadas';
window._MIXED_ORIGIN_DRAWN = 'Duplas sorteadas';
window._applyMixedOriginCategories = function(t, participants) {
  if (!t || !Array.isArray(participants)) return;
  var origins = t.teamOrigins || {};
  var newCatSet = {};
  participants.forEach(function(p) {
    if (!p || typeof p !== 'object') return;
    var nm = p.displayName || p.name || '';
    if (!window._entryTeamMembers(p)) return; // v3.0.x: só duplas/times (estrutura), não por '/'
    var originLbl = (_teamOriginOf(origins, p) === 'sorteada') ? window._MIXED_ORIGIN_DRAWN : window._MIXED_ORIGIN_FORMED;
    var existing = (typeof window._getParticipantCategories === 'function') ? window._getParticipantCategories(p) : [];
    // Não cruzar com rótulos de origem já aplicados (idempotência em re-sorteio).
    existing = existing.filter(function(c) {
      return c.indexOf(window._MIXED_ORIGIN_FORMED) === -1 && c.indexOf(window._MIXED_ORIGIN_DRAWN) === -1;
    });
    var crossed = (existing.length > 0)
      ? existing.map(function(c) { return c + ' · ' + originLbl; })
      : [originLbl];
    if (typeof window._setParticipantCategories === 'function') window._setParticipantCategories(p, crossed);
    else { p.categories = crossed; p.category = crossed[0]; }
    crossed.forEach(function(c) { newCatSet[c] = true; });
  });
  var newCats = Object.keys(newCatSet);
  if (newCats.length > 0) t.combinedCategories = newCats;
};

// ─── v2.1.26: Inscritos tardios entram NA chave (integração real) ─────────────
// Em eliminatória com inscrição tardia 'expand', quando ≥4 acumulam na espera,
// formamos duplas (sorteio). Elas viram INSCRITOS (presença/W.O.) e cada par de
// duplas vira um JOGO da rodada 1 (cor roxa). A chave é então RECONSTRUÍDA pra
// próxima potência de 2: as rodadas se renomeiam sozinhas (quartas→1ª rodada,
// semis→quartas…), vencedores avançam e, ao terminar a R1, os melhores
// derrotados (originais + tardios) entram por repescagem pra fechar a potência
// de 2. Reusa o motor de repescagem/avanço que já existe.
// Constrói o POOL da fase 0 (entradas com displayName) do jeito EXATO do sorteio inicial.
// Extraído de generateDrawFunction pra ser reusado pela regeneração de dupla-elim quando
// duplas tardias entram (window._integrateLateDuplas). isMon = Rei/Rainha (decompõe em pessoas);
// ts = teamSize efetivo (duplas mantidas como 1 entrada). NÃO forma duplas — assume que
// t.participants já tem as entradas certas (o sorteio inicial já rodou _formDoublesTeams).
window._buildPhase0Pool = function (t, isMon, ts) {
  // A reserva criada pela organização ocupa uma vaga no sorteio como qualquer
  // participante. O manualParticipantId preserva sua identidade sem exigir conta.
  var _raw = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
  var _pName = window._pName ? window._pName : function (p) { return typeof p === 'string' ? p : (p && (p.displayName || p.name) || ''); };
  var pool;
  if (isMon) {
    pool = [];
    _raw.forEach(function (p) {
      if (p && typeof p === 'object' && Array.isArray(p.participants) && p.participants.length) {
        p.participants.forEach(function (s) { var nm = (s && (s.displayName || s.name)) || String(s || ''); pool.push((s && typeof s === 'object') ? Object.assign({ displayName: nm }, s) : { displayName: nm }); });
      } else if (p && typeof p === 'object' && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name)) {
        /* ⛔ AQUI A DUPLA VIRA PESSOAS DE NOVO, e é onde a decisão do organizador se perdia: o
         * `pNGender` entrava SEM a marca, o sanitizador o apagaria no save seguinte, e antes disso
         * um valor LEGADO sem marca venceria o perfil vivo. Então o par viaja junto — e só ele
         * ganha precedência; sem marca, o perfil vem primeiro, como em todo o resto. */
        var _GEN_OK = { feminino: 1, masculino: 1, outro: 1 };
        var _lado = function (n) {
          var g = p['p' + n + 'Gender'], f = p['p' + n + 'GenderSource'];
          var uid = p['p' + n + 'Uid'];
          var decidido = (f === 'organizador' && _GEN_OK[g] === 1);
          var o = { displayName: (window._displayNameForUid ? window._displayNameForUid(uid, p['p' + n + 'Name']) : (p['p' + n + 'Name'] || uid || '')),
            uid: uid || null, name: p['p' + n + 'Name'] || null,
            gender: decidido ? g : ((uid && window._genderForUid(uid)) || g || p.gender) };
          if (decidido) o.genderSource = 'organizador';
          return o;
        };
        pool.push(_lado(1));
        pool.push(_lado(2));
      } else {
        var nm = _pName(p); pool.push((typeof p === 'object') ? Object.assign({ displayName: nm }, p) : { displayName: nm });
      }
    });
  } else {
    pool = _raw
      .filter(function (p) { return ts <= 1 || !!window._entryTeamMembers(p) || (typeof p === 'object' && !p.p1Name && !Array.isArray(p.participants)); })
      .map(function (p) { var nm = _pName(p); return (typeof p === 'object') ? Object.assign({ displayName: nm }, p) : { displayName: nm }; });
  }
  return pool;
};

// INCREMENT 2 (regra do dono): duplas formadas na lista de espera durante a R1 (janela de
// inscrição tardia aberta) entram na chave "como se tivessem sido sorteadas no sorteio
// original" — vencedor segue no upper, derrotado cai pro lower, e o ajuste de pow2 (repescagem/
// bye) é REFEITO pela resolução escolhida pelo organizador. Como a estrutura da dupla-elim
// (repescagem: quem vai direto pro upper vs. play-in, tamanho do lower) é derivada do TOTAL de
// duplas e a semeadura re-pareia a R1, a única forma correta e segura é REGENERAR a fase 0 com o
// pool completo (originais + tardias) — reusando o MESMO motor do sorteio inicial. Só roda
// enquanto NENHUM jogo da R1 tem resultado (re-semear não pode atropelar jogo já jogado); se já
// houver resultado, retorna -1 (o chamador mantém as duplas como suplentes e avisa).
// Retorna: nº de duplas integradas (>0), 0 (nada a fazer), -1 (travado por jogo já jogado).
//
// ⚠️ DESABILITADA (v4.5.22): a abordagem de REGENERAR estava ERRADA (pedido do dono). O modelo
// correto é APPEND por progressão: 2 duplas (ou 1 numa vaga sem adversário) → jogo na R1 do UPPER
// se a R2 do upper não começou; se a R2 do upper já começou → jogo na R1 do LOWER; se a R2 do
// lower já começou → suplentes individuais (duplas desfeitas). Sendo reconstruída nesse modelo.
// Modelo de APPEND por progressão (repescagem/playin). Retorno:
//   >0  = nº de duplas integradas — Tier 1 (R2 upper não começou → R1 do upper, vencedor sobe/
//         derrotado cai) OU Tier 2 (R2 upper já começou → R1 da chave inferior, vencedor segue/
//         derrotado eliminado).
//    0  = nada a fazer (sem duplas formadas, ou 1 dupla sem par disponível → aguarda)
//   -3  = Tier 3 (R2 do lower já começou) → suplentes individuais (caller dissolve as duplas)
// CÂNONE (dono, 21/jul): "Novos Confrontos" e "Abertas" são INDEPENDENTES. Abertas = aceitar
// novos inscritos após o sorteio (viram suplentes na espera). Com inscrições abertas,
// a organização decide se entram apenas como suplentes ou geram novos confrontos.
// Inscrições fechadas desativam a geração de novos confrontos.
// Compat: torneios antigos só têm lateEnrollment; 'expand' implicava Novos Confrontos ON.
window._allowsNewMatchups = function (t) {
  if (!t) return false;
  // POR FASE primeiro (v1.4.6): cada fase tem a SUA regra — a ELIMINATÓRIA não é obrigada a
  // repetir a da classificatória. Lia só o top-level, então na elim o "Novos Confrontos" só
  // existia disfarçado de lateEnrollment='expand' → voltava a depender de "Abertas" (o que o
  // dono viu). Ordem: fase corrente → torneio → compat legado (lateEnrollment efetivo).
  var ph = (Array.isArray(t.phases) && t.phases[t.currentPhaseIndex || 0]) || null;
  var le = window._effectiveLateEnrollment ? window._effectiveLateEnrollment(t) : (ph && ph.lateEnrollment || t.lateEnrollment);
  if (t.rulesContractVersion >= 2 && le === 'closed') return false;
  if (ph && ph.newMatchups != null) return ph.newMatchups === true;
  if (t.newMatchups != null) return t.newMatchups === true;
  return le === 'expand';
};

// ═══════════════════════════════════════════════════════════════════════════════════════
// IDEMPOTÊNCIA DA INTEGRAÇÃO TARDIA (v1.3.148) — registro POR ENTRADA, nunca "nome na chave".
// Bug do dono: a integração roda 1× por toggle de presença E de novo ao ligar "aceitar entradas";
// uma 2ª passada criava um SEGUNDO jogo pra mesma dupla ("criou 2 jogos em vez de 1" — JOGO 7 e
// JOGO 8 idênticos).
// ⚠️ POR QUE NÃO DÁ PRA USAR "já está na chave" (ressalva do dono): na REPESCAGEM um time aparece
// LEGITIMAMENTE em 2 jogos — perdeu a R1 e volta como repescado (o cânone que flexibiliza a regra
// das 2 derrotas). "Nome na chave → pula" inviabilizaria a repescagem. Por isso o registro é da
// ENTRADA TARDIA que já foi COLOCADA (t.lateIntegrated[key]), e não da presença do nome na chave.
// Zerado no reset do sorteio (_clearTournamentDraw) → re-sorteio começa com a lousa limpa.
// PERTENCE À CHAVE? — POR UID, nunca por nome (v1.3.150). PROVA do doc real do dono: o MESMO par
// de uids estava em 2 jogos com NOMES DIFERENTES — "Jogador sem perfil (aL7U) / (EABk)" num e
// "Marcello Martins de Souza / Karla Fernandes" no outro (um resolveu o perfil, o outro caiu no
// fallback). Todos os guards de "já está na chave" eram por NOME → nenhum casou → o par entrou 2×.
// Cânone: identidade é UID. [[project_uid_identity_canon_locked]]
window._bracketUidKeySet = function (t) {
  var set = {};
  var ms = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : ((t && t.matches) || []);
  (ms || []).forEach(function (m) {
    if (!m) return;
    [['team1Uids', 'p1Uid', 'p1'], ['team2Uids', 'p2Uid', 'p2']].forEach(function (tr) {
      var uids = (Array.isArray(m[tr[0]]) && m[tr[0]].length) ? m[tr[0]] : (m[tr[1]] ? [m[tr[1]]] : []);
      uids = (uids || []).filter(Boolean).map(String);
      if (uids.length) set[uids.sort().join('|')] = 1;
      if (m[tr[2]]) set['NM:' + m[tr[2]]] = 1;   // guest sem uid: só aí o nome vale
    });
  });
  return set;
};
window._entryInBracket = function (t, p, set) {
  set = set || window._bracketUidKeySet(t);
  var uids = (typeof window._participantUids === 'function') ? window._participantUids(p) : [];
  uids = (uids || []).filter(Boolean).map(String);
  if (uids.length && set[uids.sort().join('|')]) return true;
  var nm = window._pName ? window._pName(p, '') : ((p && (p.displayName || p.name)) || '');
  return !!(nm && set['NM:' + nm]);
};
// Chaves novas são tipadas: um UID, um manualParticipantId e um rótulo legado podem ter o
// mesmo texto, mas nunca podem representar a mesma entrada. A função legada fica apenas na
// leitura para não reabrir entradas já integradas antes desta migração local.
window._lateLegacyEntryKey = function (p) {
  if (!p || typeof p !== 'object') return String(p || '');
  var a = String(p.p1Uid || p.p1Name || ''), b = String(p.p2Uid || p.p2Name || '');
  if (a && b) return [a, b].sort().join('|');
  var u = String(p.uid || '');
  return u || (window._pName ? window._pName(p, '') : (p.displayName || p.name || ''));
};
window._lateEntryKey = function (p) {
  if (!p || typeof p !== 'object') return p ? 'n:' + String(p) : '';
  // REGRESSÃO: numa dupla mista, p1Uid + p2Name fazia a identidade depender do nome do
  // convidado manual. Renomear esse convidado liberava uma segunda integração tardia;
  // dois manuais de mesmo rótulo também se confundiam. Toda vaga criada hoje tem
  // manualParticipantId, portanto ele vem antes do nome. Nome só mantém a compatibilidade
  // de documentos antigos que realmente não guardam identidade alguma.
  var memberKey = function (uid, manualId, name) {
    return uid ? 'u:' + String(uid) : (manualId ? 'm:' + String(manualId) : (name ? 'n:' + String(name) : ''));
  };
  var a = memberKey(p.p1Uid, p.p1ManualId, p.p1Name), b = memberKey(p.p2Uid, p.p2ManualId, p.p2Name);
  if (a && b) return 't:' + [a, b].sort().join('|');
  if (p.uid) return 'u:' + String(p.uid);
  if (p.manualParticipantId) return 'm:' + String(p.manualParticipantId);
  var name = window._pName ? window._pName(p, '') : (p.displayName || p.name || '');
  return name ? 'n:' + String(name) : '';
};

function _drawIsDoubleElimination(t) {
  return typeof window._isDoubleEliminationPhase === 'function'
    ? window._isDoubleEliminationPhase(t)
    : /dupla/i.test(String((t && t.format) || ''));
}
// Há rotinas legadas de integração tardia depois do fechamento deste módulo.
// Elas precisam da mesma política de fase, não de uma cópia por regex de formato.
window._drawIsDoubleElimination = _drawIsDoubleElimination;

function _drawIsSingleElimination(t) {
  if (typeof window._phaseEliminationKind === 'function') return window._phaseEliminationKind(t) === 'single';
  var format = (t && t.format) || '';
  return format === 'Eliminatórias Simples' || format === 'Eliminatória Simples';
}

window._lateAlreadyIntegrated = function (t, p) {
  var k = window._lateEntryKey(p);
  var legacy = window._lateLegacyEntryKey(p);
  return !!(k && t && t.lateIntegrated && (t.lateIntegrated[k] || (legacy && t.lateIntegrated[legacy])));
};
window._markLateIntegrated = function (t, p) {
  var k = window._lateEntryKey(p);
  if (!k || !t) return;
  if (!t.lateIntegrated || typeof t.lateIntegrated !== 'object') t.lateIntegrated = {};
  t.lateIntegrated[k] = Date.now();
};

window._integrateLateDuplas = function (t) {
  if (!t) return 0;
  if (!window._allowsNewMatchups(t)) return 0;
  if (!_drawIsDoubleElimination(t)) return 0; // Eliminatória Simples: _createExtraGamesFromWaitlist
  if (!Array.isArray(t.matches) || t.matches.length === 0) return 0; // sorteio ainda não feito
  if (window._isMulticategoria(t)) return 0; // multi-cat: fora do escopo

  var _isPair = function (p) { return p && typeof p === 'object' && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name); };
  var _nm = function (p) { return window._pName ? window._pName(p, '') : (p && (p.displayName || p.name)) || ''; };
  // DEDUP por identidade (uid dos membros; nome pra guest): a MESMA dupla pode estar nos DOIS
  // stores (standby E waitlist). Sem isto ela entrava 2× em `formed` e o pareamento 2-a-2 abaixo
  // a colocava como ADVERSÁRIA DE SI MESMA. Mesma classe do bug do print "JOGO 7".
  var _entryKeyD = function (p) {
    if (!p || typeof p !== 'object') return String(p || '');
    var a = String(p.p1Uid || p.p1Name || ''), b = String(p.p2Uid || p.p2Name || '');
    return (a && b) ? [a, b].sort().join('|') : (_nm(p) || '');
  };
  var _seenD = {};
  var formed = [];
  ['standbyParticipants', 'waitlist'].forEach(function (k) {
    if (Array.isArray(t[k])) t[k].forEach(function (p) {
      if (!(_isPair(p) && p._lateJoin)) return;
      var _k = _entryKeyD(p);
      if (!_k || _seenD[_k]) return;
      _seenD[_k] = 1; formed.push(p);
    });
  });
  // v1.3.x — ÓRFÃO DE ROSTER: dupla FORMADA À MÃO (teamOrigins==='formada') depois do sorteio funde
  // 2 solos direto em t.participants — NÃO passa pela lista de espera, então não tem _lateJoin. Ela
  // fica em participants mas FORA da chave. Entra pela MESMA cascata (Tier 1/2) da dupla tardia da
  // espera — em vez de cair no REDRAW completo da CF (que re-embaralharia a repescagem e descartaria
  // o repescado já definido). Só dupla com teamOrigins==='formada' conta (nunca solos de roster de
  // duplas SORTEADAS — esses NÃO são _isPair). Ver [[project_formed_pair_roster_orphan]] /
  // [[project_dupla_elim_late_integration_cascade]].
  // presença: mesmo-dia exige TODOS os membros presentes (por uid) — canônico "só presentes"
  // (espelha _createExtraGamesFromWaitlist / _fillRepFillWithLateDuplas / CF redraw). Multi-dia ignora.
  var _orphPresent = function (p) {
    if ((typeof window._tournamentIsSameDay === 'function') && !window._tournamentIsSameDay(t)) return true;
    var _ci = window._presencaViva(t), _ab = t.absent || {};
    var _uids = (typeof window._participantUids === 'function') ? window._participantUids(p) : [];
    if (_uids && _uids.length) return _uids.every(function (u) { return window._idMapHas(t, _ci, { uid: u }) && !window._idMapHas(t, _ab, { uid: u }); });
    return false;
  };
  // v1.3.165 — "já na chave" é POR UID, nunca por rótulo. No doc real, a dupla estava na chave
  // sob o rótulo cru "Jogador sem perfil (N618)…" enquanto o roster já tinha o nome resolvido —
  // a comparação por nome falhava e a MESMA dupla era re-coletada como órfã (re-integração
  // fantasma: "Luigi/Adriana nos jogos 7 e 8"). [[project_uid_identity_canon_locked]]
  var _brkLabels = {};
  t.matches.forEach(function (m) { if (m) { if (m.p1) _brkLabels[m.p1] = 1; if (m.p2) _brkLabels[m.p2] = 1; } });
  var _brkSetD = (typeof window._bracketUidKeySet === 'function') ? window._bracketUidKeySet(t) : null;
  var _inBracketD = function (p) {
    if (_brkSetD && typeof window._entryInBracket === 'function' && window._entryInBracket(t, p, _brkSetD)) return true;
    return !!_brkLabels[_nm(p)];
  };
  var _formedNames = {}; formed.forEach(function (p) { _formedNames[_nm(p)] = 1; });
  if (Array.isArray(t.participants) && t.teamOrigins) {
    t.participants.forEach(function (p) {
      if (!_isPair(p)) return;
      var nm = _nm(p);
      if (!nm || _inBracketD(p) || _formedNames[nm]) return;         // já na chave (POR UID) ou já coletado
      if (_teamOriginOf(t.teamOrigins, p) !== 'formada' || !_orphPresent(p)) return; // só dupla formada à mão E presente
      formed.push(p); _formedNames[nm] = 1;
    });
  }
  if (!formed.length) return 0;

  // Só a estrutura de REPESCAGEM (playin) tem repR1 round 0 (todos jogam a "R1 do upper").
  // Pow2 puro (needsDoubleElim, byes na upper R1) fica pra depois.
  // v1.3.165 — jogo TARDIO da R0 (isExtra/isPhaseRepGame, criado pelo fill/placer) É um jogo da
  // 1ª rodada: promove a isPhaseRepR1 pra ser PRESERVADO e contado no rebuild. Antes o
  // `t.matches = allRep.slice()` do Tier 1 o DESCARTAVA silenciosamente (dupla sumia da chave —
  // medido no doc real). O repFill pendente (se houver) segue e resolve normalmente.
  t.matches.forEach(function (m) {
    if (m && m.round === 0 && m.bracket === 'upper' && !m.isPhaseRepR1 && (m.isExtra || m.isPhaseRepGame)) {
      m.isPhaseRepR1 = true;
    }
  });
  var repR1 = t.matches.filter(function (m) { return m && m.round === 0 && m.isPhaseRepR1 && m.bracket === 'upper'; });
  if (!repR1.length) return 0;

  // Tier: "R1 upper" = round 0; "R2 upper" = round 1. "R1 lower" = round 1; "R2 lower" = round 2.
  var _hasResult = function (m) { return m && (m.winner || m.scoreP1 != null || m.scoreP2 != null || (m.sets && m.sets.length) || m.startedAt); };
  var upperR2Started = t.matches.some(function (m) { return m && m.bracket === 'upper' && m.round >= 1 && _hasResult(m); });
  var lowerR2Started = t.matches.some(function (m) { return m && m.bracket === 'lower' && m.round >= 2 && _hasResult(m); });
  if (lowerR2Started) return -3; // TIER 3
  if (upperR2Started) {
    // ===== TIER 2: append no LOWER R1 (pré-rodada) — R2 do upper já em curso =====
    // Não dá pra re-semear o upper (tem resultados). As duplas tardias entram como jogo(s)
    // NOVO(s) na R1 da chave inferior; a inferior round>=2 + grande final são reconstruídas
    // religando os perdedores de TODO o upper. Preserva o upper inteiro e a R1 inferior.
    // W = nº de rodadas do upper (playin: upper rounds 1..W). mergeUppers = upper[1..W].
    var upperRounds = {};
    t.matches.forEach(function (m) {
      if (m && m.bracket === 'upper' && m.round >= 1) { (upperRounds[m.round] = upperRounds[m.round] || []).push(m); }
    });
    var W2 = 0; Object.keys(upperRounds).forEach(function (r) { r = +r; if (r > W2) W2 = r; });
    if (!W2) return 0; // upper não estruturado (defensivo)
    var mergeUppers2 = [];
    for (var r2 = 1; r2 <= W2; r2++) {
      mergeUppers2.push((upperRounds[r2] || []).slice().sort(function (a, b) { return (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }));
    }
    var upperChamp2 = (upperRounds[W2] && upperRounds[W2][0]) || null;

    // satout (n ímpar) = entrada DIRETA no 1º merge da chave inferior (round mínimo >= 2): slot
    // com nome real que NÃO é alimentado por sobrevivente da pré-rodada (nextMatchId) nem por
    // perdedor do upper (loserMatchId). Detectado direto na chave atual — robusto e independe de
    // t.participants (que o motor pode não ter populado no fluxo de teste).
    var lowerMerges2 = t.matches.filter(function (m) { return m && m.bracket === 'lower' && m.round >= 2; });
    var minMergeR = null; lowerMerges2.forEach(function (m) { if (minMergeR == null || m.round < minMergeR) minMergeR = m.round; });
    var satout2 = null;
    lowerMerges2.filter(function (m) { return m.round === minMergeR; }).forEach(function (mg) {
      ['p1', 'p2'].forEach(function (slot) {
        if (satout2) return;
        var v = mg[slot];
        if (!v || v === 'TBD' || v === 'BYE (Avança Direto)') return;
        var fedByLower = t.matches.some(function (x) { return x && x.bracket === 'lower' && x.round === 1 && x.nextMatchId === mg.id && x.nextSlot === slot; });
        var fedByUpper = t.matches.some(function (x) { return x && x.bracket === 'upper' && x.loserMatchId === mg.id && x.loserSlot === slot; });
        if (!fedByLower && !fedByUpper) satout2 = { name: v, obj: (slot === 'p1' ? mg.team1Obj : mg.team2Obj) || null };
      });
    });

    // Pré-rodada existente (lower round 1) + jogo(s) novo(s) com as duplas tardias (2 a 2).
    var lowerR1 = t.matches.filter(function (m) { return m && m.bracket === 'lower' && m.round === 1; });
    var idp2 = 'p0-lj2-' + Date.now();
    var newLow = [], usedNames2 = {};
    for (var k2 = 0; k2 + 1 < formed.length; k2 += 2) {
      var a2 = formed[k2], b2 = formed[k2 + 1];
      var _u1a = (typeof window._participantUids === 'function') ? window._participantUids(a2) : [];
      var _u2a = (typeof window._participantUids === 'function') ? window._participantUids(b2) : [];
      newLow.push({
        id: idp2 + '-lowR1-' + newLow.length, round: 1, bracket: 'lower',
        p1: _nm(a2), p2: _nm(b2), team1Obj: a2, team2Obj: b2,
        team1Uids: _u1a, team2Uids: _u2a,
        p1Uid: (_u1a.length === 1 ? _u1a[0] : null), p2Uid: (_u2a.length === 1 ? _u2a[0] : null),
        winner: null, phaseIndex: 0, category: null
      });
      usedNames2[_nm(a2)] = 1; usedNames2[_nm(b2)] = 1;
    }
    // 1 dupla ímpar sobrando: a pré-rodada playin nasce SEMPRE cheia (toLower par) → não há
    // vaga livre; a dupla aguarda na lista de espera até formar par. (Regra do dono: "senão
    // aguarda".) Se um dia o bye-mode deixar slot BYE real na R1 inferior, preenche aqui.
    var BYE2 = 'BYE (Avança Direto)';
    if (formed.length % 2 === 1) {
      var lone = formed[formed.length - 1];
      for (var li = 0; li < lowerR1.length; li++) {
        var lm = lowerR1[li];
        if (lm.winner) continue;
        if (lm.p1 === BYE2) { lm.p1 = _nm(lone); lm.team1Obj = lone; delete lm.p1FromBye; usedNames2[_nm(lone)] = 1; break; }
        if (lm.p2 === BYE2) { lm.p2 = _nm(lone); lm.team2Obj = lone; delete lm.p2FromBye; usedNames2[_nm(lone)] = 1; break; }
      }
    }
    if (!newLow.length && !Object.keys(usedNames2).length) return 0; // <2 duplas e sem vaga livre → aguarda

    // Persiste jogos novos e move duplas da lista de espera → participantes.
    newLow.forEach(function (m) {
      if (typeof window._appendCanonicalColumn === 'function') { window._appendCanonicalColumn(t, { phase: 'elim', bracket: 'lower', round: 1, matches: [m] }); }
      else { t.matches.push(m); }
    });
    if (!Array.isArray(t.participants)) t.participants = [];
    if (!t.teamOrigins) t.teamOrigins = {};
    var integrated2 = 0;
    formed.forEach(function (d) {
      if (!usedNames2[_nm(d)]) return; // sobra: continua na lista de espera
      var _dn2 = _nm(d);
      var _already2 = t.participants.some(function (p) { return _nm(p) === _dn2; }); // órfão de roster já existe
      if (!_already2) { var clone = Object.assign({}, d); delete clone._lateJoin; t.participants.push(clone); }
      _setTeamOriginOf(t.teamOrigins, d, 'formada'); integrated2++;
    });
    ['standbyParticipants', 'waitlist'].forEach(function (k) {
      if (Array.isArray(t[k])) t[k] = t[k].filter(function (p) { return !(_isPair(p) && p._lateJoin && usedNames2[_nm(p)]); });
    });

    // Reconstrói lower round>=2 + grande final com a pré-rodada ESTENDIDA (existentes + novos).
    var preRound2 = lowerR1.concat(newLow);
    window._rebuildLowerBracket(t, {
      preRound: preRound2, mergeUppers: mergeUppers2, satout: satout2,
      upperChamp: upperChamp2, W: W2, mode: 'playin', cat: null, phaseIndex: 0,
      idPrefix: idp2, ts: Date.now(), wipe: true
    });
    t.matches.forEach(function (m) { if (m.phaseIndex == null) m.phaseIndex = 0; });

    // Re-propaga: upper JÁ decididos dropam perdedor na nova vaga inferior; lower R1 decididos
    // avançam. Ordem: upper (round asc) antes de lower (round asc) → cascata correta.
    var decided2 = t.matches.filter(function (m) { return m && m.winner && (m.bracket === 'upper' || m.bracket === 'lower'); })
      .sort(function (a, b) {
        var ba = (a.bracket === 'upper') ? 0 : 1, bb = (b.bracket === 'upper') ? 0 : 1;
        return (ba - bb) || ((a.round || 0) - (b.round || 0));
      });
    decided2.forEach(function (m) { if (typeof window._advanceWinner === 'function') { try { window._advanceWinner(t, m); } catch (e) {} } });
    if (typeof window._resolveRepFills === 'function') { try { window._resolveRepFills(t); } catch (e) {} }
    // dona única da inferior reconcilia (re-materializa derrotados, fiação, sobra). v1.3.165.
    if (typeof window._syncLowerBracket === 'function') { try { window._syncLowerBracket(t); } catch (e) {} }

    if (typeof window._computeMemberUids === 'function') { try { window._computeMemberUids(t); } catch (e) {} }
    if (window.AppStore && typeof window.AppStore.logAction === 'function') {
      window.AppStore.logAction(t.id, integrated2 + ' dupla(s) tardia(s) → R1 da chave inferior (append) — chave estendida');
    }
    if (!integrated2) return 0;
    return integrated2;
  }

  // ===== TIER 1: append no upper R1 (round-0 repR1) preservando resultados + rebuild + re-propaga =====
  // satTeam atual = dupla inscrita que NÃO está em nenhum jogo repR1 (ficou de fora / foi pro lower).
  var inRep = {};
  repR1.forEach(function (m) { if (m.p1) inRep[m.p1] = 1; if (m.p2) inRep[m.p2] = 1; });
  var parts = Array.isArray(t.participants) ? t.participants : [];
  var satTeam = null;
  // NÃO pegar um ÓRFÃO DE ROSTER formado como satTeam: ele já está em `formed` (entra como jogo
  // NOVO ou como a dupla ímpar/repGame). Se virasse satTeam seria pareado consigo mesmo.
  for (var pi = 0; pi < parts.length && !satTeam; pi++) {
    if (_isPair(parts[pi]) && !inRep[_nm(parts[pi])] && !_formedNames[_nm(parts[pi])] && !_inBracketD(parts[pi])) satTeam = parts[pi];
  }

  // v1.2.57 (dono 17/jul): a dupla ÍMPAR normalmente está DENTRO de um repGame esperando
  // adversário — "JOGO N: Kelly/Rodrigo VS A definir" (isPhaseRepGame, um lado real + outro
  // TBD/awaitsBestLoser). O loop acima NÃO a acha (ela está em inRep). Detecta aqui: a dupla
  // real vira o PAR da tardia e o repGame é REMOVIDO (ela passa a jogar um repR1 real vs a
  // tardia). A repescagem/pow2 é recomputada com o nº novo (_buildRepechageDoubleElim),
  // honrando a resolução do organizador. Só se o repGame ainda NÃO foi jogado.
  var satRepGame = null;
  var _slotEmpty = function (v) { return !v || v === 'TBD' || v === 'BYE (Avança Direto)'; };
  if (!satTeam) {
    for (var rgi = 0; rgi < repR1.length && !satRepGame; rgi++) {
      var _rg = repR1[rgi];
      if (!_rg || !_rg.isPhaseRepGame || _rg.winner) continue;
      var _p1e = _slotEmpty(_rg.p1), _p2e = _slotEmpty(_rg.p2);
      if (_p1e && _p2e) continue; // ambos vazios: não há dupla real pra puxar
      if (_p1e || _p2e || _rg.awaitsBestLoser) {
        satTeam = _p1e ? (_rg.team2Obj || { displayName: _rg.p2, name: _rg.p2 })
                       : (_rg.team1Obj || { displayName: _rg.p1, name: _rg.p1 });
        satRepGame = _rg;
      }
    }
  }
  // repR1 usado no rebuild EXCLUI o repGame puxado (ela vira um repR1 real, sem duplicar).
  var repR1Base = satRepGame ? repR1.filter(function (m) { return m !== satRepGame; }) : repR1;

  // Pool não-pareado = [satTeam?] + duplas tardias. Forma jogos 2-a-2; SOBRA de 1 dupla nova aguarda.
  // (A dupla ÍMPAR/lone que precisaria de um NOVO repescado NÃO é reconstruída aqui — reconstruir a
  // repescagem inteira re-deriva os repFills e DUPLICA um repescado já congelado. Esse caso é resolvido
  // ANTES, cirurgicamente, por _fillRepFillWithLateDuplas — [[project_late_dupla_fills_awaiting_slot]].)
  var unpaired = (satTeam ? [satTeam] : []).concat(formed);
  var idp = 'p0-lj-' + Date.now();
  var newGames = [], usedNames = {};
  var base = repR1Base.length;
  for (var i = 0; i + 1 < unpaired.length; i += 2) {
    var a = unpaired[i], b = unpaired[i + 1];
    var gnum = base + newGames.length;
    // v1.3.165 — IDENTIDADE no jogo novo (uid canon): sem team*Uids, o lado gravado com rótulo
    // cru ("Jogador sem perfil (…)" de dupla só-com-uid) ficava INVISÍVEL pra toda checagem
    // "já está na chave" → a mesma dupla era re-integrada na passada seguinte (doc real).
    var _u1b = (typeof window._participantUids === 'function') ? window._participantUids(a) : [];
    var _u2b = (typeof window._participantUids === 'function') ? window._participantUids(b) : [];
    newGames.push({
      id: idp + '-rep' + gnum, round: 0, bracket: 'upper', isPhaseRepR1: true,
      p1: _nm(a), p2: _nm(b), team1Obj: a, team2Obj: b,
      team1Uids: _u1b, team2Uids: _u2b,
      p1Uid: (_u1b.length === 1 ? _u1b[0] : null), p2Uid: (_u2b.length === 1 ? _u2b[0] : null),
      p1Seed: gnum * 2, p2Seed: gnum * 2 + 1, winner: null, phaseIndex: 0, category: null
    });
    usedNames[_nm(a)] = 1; usedNames[_nm(b)] = 1;
  }
  if (!newGames.length) return 0; // 1 dupla nova sem par (e sem satTeam) → aguarda na lista de espera

  // As duplas NOVAS que entraram num jogo viram inscritas; saem da lista de espera. A que sobrou fica.
  // Órfão de roster já está em participants → push IDEMPOTENTE (não duplica).
  if (!Array.isArray(t.participants)) t.participants = [];
  if (!t.teamOrigins) t.teamOrigins = {};
  var integrated = 0;
  formed.forEach(function (d) {
    if (!usedNames[_nm(d)]) return; // sobra: continua na lista de espera
    var _dn = _nm(d);
    var _already = t.participants.some(function (p) { return _nm(p) === _dn; });
    if (!_already) { var clone = Object.assign({}, d); delete clone._lateJoin; t.participants.push(clone); }
    _setTeamOriginOf(t.teamOrigins, d, 'formada'); integrated++;
  });
  ['standbyParticipants', 'waitlist'].forEach(function (k) {
    if (Array.isArray(t[k])) t[k] = t[k].filter(function (p) { return !(_isPair(p) && p._lateJoin && usedNames[_nm(p)]); });
  });

  // Conjunto repR1 final = antigos (com resultados, MENOS o repGame puxado) + novos.
  // Downstream é reconstruído do zero.
  var allRep = repR1Base.concat(newGames);
  t.matches = allRep.slice();
  if (t.thirdPlaceMatch) delete t.thirdPlaceMatch;

  // meta nova (todos pareados → sem satTeam; n par). Mesma matemática de _duplaR1FromPool.
  var g = allRep.length;
  var T = 1; while (T < g) T *= 2;
  var meta = {
    g: g, T: T, promote: (T - g), toLower: (2 * g - T), n: (2 * g),
    hasSat: false, satName: null, satObj: null, idPrefix: idp, category: null, mode: 'playin'
  };
  window._buildRepechageDoubleElim(t, meta);
  t.matches.forEach(function (m) { if (m.phaseIndex == null) m.phaseIndex = 0; });

  // Re-propaga os vencedores JÁ decididos dos repR1 (winner→upper); _resolveRepFills fecha o resto.
  allRep.forEach(function (m) { if (m.winner && typeof window._advanceWinner === 'function') { try { window._advanceWinner(t, m); } catch (e) {} } });
  if (typeof window._resolveRepFills === 'function') { try { window._resolveRepFills(t); } catch (e) {} }
  // dona única da inferior reconcilia (re-materializa derrotados perdidos no rebuild, fiação,
  // sobra→repescagem). Era AQUI que a inferior "apagava": o rebuild recriava a R1 inferior vazia
  // e ninguém devolvia os derrotados já decididos. v1.3.165, medido no doc real.
  if (typeof window._syncLowerBracket === 'function') { try { window._syncLowerBracket(t); } catch (e) {} }

  if (typeof window._computeMemberUids === 'function') { try { window._computeMemberUids(t); } catch (e) {} }
  if (window.AppStore && typeof window.AppStore.logAction === 'function') {
    window.AppStore.logAction(t.id, integrated + ' dupla(s) tardia(s) → R1 upper (append) — chave estendida');
  }
  return integrated;
};

window._createExtraGamesFromWaitlist = function(t) {
  if (!t) return 0;
  if (!window._allowsNewMatchups(t)) return 0; // v1.3.x: gate independente (ver _allowsNewMatchups)
  if (!_drawIsSingleElimination(t)) return 0;
  if (window._isMulticategoria(t)) return 0; // multi-categoria: fora do escopo por ora
  if (!Array.isArray(t.matches) || t.matches.length === 0) return 0; // sorteio já feito
  // v1.3.57: 1ª rodada = MENOR round (CF numera round 0; legado round 1). Jogos tardios entram
  // NESTA rodada; _rebuildIntegratedBracket re-resolve o pow2 a partir dela.
  var _firstRound = Math.min.apply(null, t.matches.map(function (m) { return (m && typeof m.round === 'number') ? m.round : 1; }));
  // trava: se a 2ª RODADA da fase já começou a ser jogada, a qualificação fechou (não cresce
  // mais). v4.5.16: usa a regra canônica window._lateEnrollR2Started — "R2" = 2ª rodada DISTINTA
  // (não `round===2` literal, que quebrava com play-in/repescagem onde a 2ª rodada é round=1).
  if (typeof window._lateEnrollR2Started === 'function' && window._lateEnrollR2Started(t)) return 0;

  var _name = function(p){ return window._pName ? window._pName(p) : (typeof p === 'string' ? p : (p && (p.displayName || p.name) || '')); };
  var _sp = Array.isArray(t.standbyParticipants) ? t.standbyParticipants : [];
  var _wl = Array.isArray(t.waitlist) ? t.waitlist : [];
  var seen = {}; var pool = [];
  var _brkSet = window._bracketUidKeySet(t);   // membership POR UID (nome não identifica)
  _sp.concat(_wl).forEach(function(p){
    var n = _name(p), key = window._lateEntryKey(p);
    if (!n || !key || seen[key]) return;
    if (window._lateAlreadyIntegrated(t, p)) return;   // já COLOCADA antes → não cria 2º jogo
    if (window._entryInBracket(t, p, _brkSet)) return; // já ESTÁ na chave (por uid)
    seen[key] = true; pool.push(p);
  });
  // v1.3.146: ÓRFÃO DE ROSTER (dupla FORMADA à mão, `teamOrigins==='formada'`, que entrou em
  // t.participants sem passar pela espera) também entra por AQUI — jogo NOVO vs "a definir", com os
  // jogos existentes INTOCADOS. Sem isto ele não era visto (este coletor só lia a espera) e caía no
  // fallback de REDRAW da CF, que APAGAVA a chave inteira e re-sorteava tudo (o desastre do dono:
  // "era pra entrarem no jogo 7 sem mudar nenhum dos demais 6"). Ver [[project_formed_pair_roster_orphan]].
  (function () {
    if (!Array.isArray(t.participants) || !t.teamOrigins) return;
    var _brk = {};
    (window._collectAllMatches ? window._collectAllMatches(t) : (t.matches || [])).forEach(function (m) {
      if (m) { if (m.p1) _brk[m.p1] = 1; if (m.p2) _brk[m.p2] = 1; }
    });
    t.participants.forEach(function (p) {
      var n = _name(p), key = window._lateEntryKey(p);
      if (!n || !key || seen[key]) return;
      if (window._entryInBracket(t, p, _brkSet)) return;  // já na chave (POR UID)
      if (_teamOriginOf(t.teamOrigins, p) !== 'formada') return;        // só dupla formada à mão
      if (window._lateAlreadyIntegrated(t, p)) return;   // já COLOCADA antes
      seen[key] = true; pool.push(p);
    });
  })();
  // v1.2.56: duplas JÁ FORMADAS (nome "A / B") TAMBÉM entram na Eliminatória Simples — mesmo
  // princípio da chave superior do Dupla Elim (dono, 17/jul): a dupla tardia entra na R1,
  // vencedor avança, derrotado eliminado. Antes eram descartadas aqui ("só indivíduos"),
  // deixando o single-elim sem integração de duplas tardias. O split duplas-prontas × avulsos
  // acontece abaixo (após o filtro de presença). Ver [[project_late_enrollment_elimination]].
  // v3.1.22: regra canônica — MESMO DIA conta presença (só check-in, não-ausentes);
  // multi-dia ignora presença. v2.2.39: ausentes nunca entram. Sem helper → mesmo-dia.
  if ((typeof window._tournamentIsSameDay !== 'function') || window._tournamentIsSameDay(t)) {
    var _ci = window._presencaViva(t), _ab = t.absent || {};
    // v1.3.57: presença de PAR = TODOS os membros presentes (por uid). Antes checava o par como
    // um todo — mas o par não tem uid único e a presença é gravada por uid de MEMBRO → o par
    // nunca "batia" e a dupla tardia era filtrada fora (nunca integrava). Ver [[project_id_maps_uid_keyed]].
    pool = pool.filter(function (p) {
      // (1) presente por NOME do par inteiro (par marcado como um todo — legado).
      var _byWhole = window._idMapHas(t, _ci, p) && !window._idMapHas(t, _ab, p);
      if (_byWhole) return true;
      // (2) TODOS os membros presentes por UID (caso conta: presença gravada por uid de membro).
      var _uids = (typeof window._participantUids === 'function') ? window._participantUids(p) : [];
      if (_uids && _uids.length && _uids.every(function (u) { return window._idMapHas(t, _ci, { uid: u }) && !window._idMapHas(t, _ab, { uid: u }); })) return true;
      // (3) v1.3.61: TODOS os membros presentes pelo NOME individual (par de GUESTS sem uid —
      // ex.: "Jogador 01"/"Jogador 02" fictícios: a presença é gravada por nome de membro, o par
      // não tem uid nenhum e o nome combinado "A / B" não está em checkedIn). Sem esta via o par
      // formado de guests nunca "batia" presença e a dupla tardia não integrava. Ver [[project_orphan_uid_entries]].
      var _members = [];
      if (p && typeof p === 'object') {
        if (p.p1Name || p.p1Uid) _members.push({ uid: p.p1Uid || '', name: p.p1Name || '' });
        if (p.p2Name || p.p2Uid) _members.push({ uid: p.p2Uid || '', name: p.p2Name || '' });
        if (!_members.length && Array.isArray(p.participants)) p.participants.forEach(function (m) { _members.push({ uid: (m && m.uid) || '', name: (m && (m.displayName || m.name)) || '' }); });
      }
      if (_members.length) {
        return _members.every(function (m) {
          var key = m.uid ? { uid: m.uid } : m.name;
          return key && window._idMapHas(t, _ci, key) && !window._idMapHas(t, _ab, key);
        });
      }
      return false;
    });
  }
  // v4.1.37: respeitar o teamSize. Torneio de DUPLAS (teamSize>1 ou modo time/misto)
  // agrupa 4 solos tardios → 2 duplas formadas → 1 jogo. Torneio INDIVIDUAL (teamSize
  // 1) pareia 2 solos tardios → 1 jogo solo-vs-solo (NUNCA formar dupla numa chave
  // individual — decisão do dono 1-jul). O mínimo do pool de AVULSOS muda: 4 (duplas) vs 2 (indiv).
  var _teamSize = parseInt(t.teamSize) || 1;
  var _isTeams = _teamSize > 1 || window._isTeamEnrollMode(t.enrollmentMode);
  var _minPool = _isTeams ? 4 : 2;
  // v1.2.56: separa duplas pré-formadas (par ESTRUTURAL — nunca includes('/'),
  // [[project_dupla_entry_structural_not_slash]]) dos avulsos. Só num torneio de duplas
  // uma dupla pronta é um LADO direto; num individual não existe dupla tardia.
  var _isPairEntry = function(p){ return p && typeof p === 'object' && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name); };
  var preDuplas = _isTeams ? pool.filter(_isPairEntry) : [];
  var solos = pool.filter(function(p){ return !(_isTeams && _isPairEntry(p)); });
  // nada a fazer? v1.3.59: 1 time/solo tardio ISOLADO TAMBÉM integra (entra vs "a definir" —
  // repescagem, com recálculo de pow2). Antes exigia PAR de duplas (>=2) ou GRUPO de avulsos
  // (>=_minPool) e a dupla única formada pelo dono ia parar em "Duplas formadas" sem entrar na
  // chave. Time mode: 1 dupla pronta OU avulsos suficientes. Individual: 1 solo basta.
  var _somethingToDo = _isTeams ? (preDuplas.length >= 1 || solos.length >= _minPool) : (solos.length >= 1);
  if (!_somethingToDo) return 0;
  // v3.1.22: sorteia a ordem do pareamento (os jogos já criados ficam inalterados).
  var _shuf = function(arr){
    if (typeof window._plainShuffle === 'function') return window._plainShuffle(arr);
    for (var _i = arr.length - 1; _i > 0; _i--) { var _j = Math.floor(Math.random() * (_i + 1)); var _tmp = arr[_i]; arr[_i] = arr[_j]; arr[_j] = _tmp; }
    return arr;
  };
  preDuplas = _shuf(preDuplas); solos = _shuf(solos);

  if (!Array.isArray(t.participants)) t.participants = [];
  if (!t.teamOrigins) t.teamOrigins = {};
  var ts = Date.now();
  var created = 0;
  var _rm = function(used, arr){ return Array.isArray(arr) ? arr.filter(function(p){ return used.indexOf(_name(p)) === -1; }) : arr; };
  var _pu = function(x){ return (typeof window._participantUids === 'function') ? window._participantUids(x) : []; };
  var _addPart = function(entry, nm){
    var exists = t.participants.some(function(p){ var n = (typeof p === 'string') ? p : (p.displayName || p.name || ''); return n === nm; });
    if (!exists) t.participants.push(entry);
    window._markLateIntegrated(t, entry);   // registro POR ENTRADA (não bloqueia repescagem)
  };
  var _pushExtraGame = function(n1, n2, u1, u2){
    // novo JOGO da rodada 1 (cor roxa via isExtra) — mesma apresentação dos demais
    t.matches.push({
      id: 'xr1-' + t.id + '-' + ts + '-' + created,
      round: _firstRound, p1: n1, p2: n2, winner: null, isExtra: true,
      // v4.5.71: identidade por uid nos slots (jogo tardio).
      p1Uid: (u1.length === 1 ? u1[0] : null), team1Uids: u1,
      p2Uid: (u2.length === 1 ? u2[0] : null), team2Uids: u2,
      // v4.1.36: carimbar fase+chave — o renderer canônico (_renderPhaseBracket →
      // colsFor) filtra por m.bracket==='main' E o numerador global por phaseIndex.
      // Sem isso, jogos tardios ficam invisíveis (sem card, sem "Jogo N").
      phaseIndex: (t.currentPhaseIndex || 0), bracket: 'main',
      createdAt: new Date().toISOString()
    });
    if (window.AppStore && typeof window.AppStore.logAction === 'function') {
      window.AppStore.logAction(t.id, 'Tardios na chave (rodada 1): ' + n1 + ' vs ' + n2);
    }
    created++;
  };

  // (1) DUPLAS já formadas: cada dupla é um LADO; pareia 2 a 2 → 1 jogo. Sobra de 1 aguarda
  // (mesmo comportamento do Tier 1 do Dupla Elim: "1 dupla sem par → aguarda").
  while (preDuplas.length >= 2) {
    var da = preDuplas.shift(), db = preDuplas.shift();
    var dn1 = da.displayName || da.name, dn2 = db.displayName || db.name;
    _addPart(da, dn1); _setTeamOriginOf(t.teamOrigins, da, 'formada');
    _addPart(db, dn2); _setTeamOriginOf(t.teamOrigins, db, 'formada');
    var usedD = [dn1, dn2];
    t.standbyParticipants = _rm(usedD, t.standbyParticipants);
    t.waitlist = _rm(usedD, t.waitlist);
    _pushExtraGame(dn1, dn2, _pu(da), _pu(db));
  }

  // (2) AVULSOS: torneio de duplas agrupa 4→2 duplas → 1 jogo; individual pareia 2→1 jogo.
  while (solos.length >= _minPool) {
    var n1, n2, used, u1 = [], u2 = [];
    if (_isTeams) {
      var four = solos.splice(0, 4);
      var formed = window._formDoublesTeams(four, 2, t.teamOrigins, null, t);
      var teams = (formed.participants || []).filter(function(x){ return x && (x.displayName || x.name || '').indexOf(' / ') !== -1; });
      if (teams.length < 2) break;
      var tm1 = teams[0], tm2 = teams[1];
      n1 = tm1.displayName || tm1.name; n2 = tm2.displayName || tm2.name;
      u1 = _pu(tm1); u2 = _pu(tm2);
      // tardios viram INSCRITOS (duplas) — para aparecer na lista, marcar presença/W.O.
      [tm1, tm2].forEach(function(tm){ var nm = tm.displayName || tm.name; _addPart(tm, nm); _setTeamOriginOf(t.teamOrigins, tm, 'formada'); });
      used = four.map(_name);
    } else {
      // INDIVIDUAL: 2 solos tardios → 1 jogo solo-vs-solo (sem formar dupla).
      var two = solos.splice(0, 2);
      var s1 = two[0], s2 = two[1];
      n1 = _name(s1); n2 = _name(s2);
      u1 = _pu(s1); u2 = _pu(s2);
      [s1, s2].forEach(function(sp){ _addPart(sp, _name(sp)); });
      used = two.map(_name);
    }
    t.standbyParticipants = _rm(used, t.standbyParticipants);
    t.waitlist = _rm(used, t.waitlist);
    _pushExtraGame(n1, n2, u1, u2);
  }
  // v1.3.59: SOBRA de 1 time tardio (sem par) → entra SOZINHO vs "a definir" (repescagem).
  // Jogo novo na 1ª rodada com repFill no p2; _rebuildIntegratedBracket re-resolve o pow2 e um
  // best-loser completa o "a definir" via _resolveRepFills. Enquanto a 2ª rodada não começou
  // (guard no topo). Pedido do dono: "1 time novo já entra na R1 vs a definir + recalcula pow2".
  var _lastSolo = null;
  if (_isTeams && preDuplas.length === 1) _lastSolo = preDuplas.shift();
  else if (!_isTeams && solos.length === 1) _lastSolo = solos.shift();
  if (_lastSolo) {
    var _ln = _name(_lastSolo), _lu = _pu(_lastSolo);
    _addPart(_lastSolo, _ln); if (_isTeams) _setTeamOriginOf(t.teamOrigins, _lastSolo, 'formada');
    t.standbyParticipants = _rm([_ln], t.standbyParticipants);
    t.waitlist = _rm([_ln], t.waitlist);
    // v1.3.78: a ENTRADA tardia é sempre um qualifier — o novo time joga o MELHOR derrotado da 1ª
    // rodada (repFill rank 0), nos DOIS modos. Só o DOWNSTREAM honra a escolha (repescagem = árvore
    // mínima; bye = pow2 com folgas). Assim o recém-chegado sempre ENTRA jogando (justo), e a chave
    // resolve o resto pela fórmula escolhida. Fonte = jogos reais da 1ª rodada.
    t.matches.push({
      id: 'xr1-' + t.id + '-' + ts + '-' + created, round: _firstRound,
      p1: _ln, p2: 'TBD', winner: null, isExtra: true, isPhaseRepGame: true, isPhaseRepR1: true,
      repFill: [{ slot: 'p2', srcBracket: 'main', srcRound: _firstRound, rank: 0, tagRep: true }],
      p1Uid: (_lu.length === 1 ? _lu[0] : null), team1Uids: _lu, p2Uid: null, team2Uids: [],
      phaseIndex: (t.currentPhaseIndex || 0), bracket: 'main', createdAt: new Date().toISOString()
    });
    if (window.AppStore && typeof window.AppStore.logAction === 'function') window.AppStore.logAction(t.id, 'Tardio na chave (vs a definir): ' + _ln);
    created++;
  }
  if (created > 0) {
    window._rebuildIntegratedBracket(t);
    if (typeof window._computeMemberUids === 'function') { try { window._computeMemberUids(t); } catch (e) {} }
  }
  return created;
};

// v1.2.58 (dono 17/jul, com screenshot real tour_1783511910924): DUPLA formada na lista de
// espera ENTRA NO LUGAR DO REPESCADO na chave PLAYIN (Elim Simples ou Dupla Elim). A dupla
// ímpar espera um repescado num slot `repFill` — "JOGO N: Kelly/Rodrigo VS A definir". Quando
// uma dupla é formada na espera, ela PREENCHE esse slot (Kelly/Rodrigo vs dupla-nova) e aquele
// `repFill` é REMOVIDO → 1 repescado a menos. O downstream já está TODO fiado (nextMatchId),
// então NÃO precisa reconstruir nada: some 1 repescado, os vencedores + os melhores derrotados
// restantes fecham a pow2 sozinhos (via `_resolveRepFills`, a mecânica que já existe). Prioriza
// o slot do repGame (a ímpar esperando) e o MAIOR rank (troca o repescado mais fraco). O jogo da
// ímpar deixa de ser `isPhaseRepGame` → vira confronto real (seu perdedor volta a poder repescar
// entre os melhores). Ver [[project_late_dupla_fills_awaiting_slot]]. Retorna nº de duplas integradas.
window._fillRepFillWithLateDuplas = function (t) {
  if (!t) return 0;
  if (!window._allowsNewMatchups(t)) return 0; // v1.3.x: gate independente (ver _allowsNewMatchups)
  if (typeof window._lateEnrollR2Started === 'function' && window._lateEnrollR2Started(t)) return 0;
  var all = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : (Array.isArray(t.matches) ? t.matches : []);
  var _isPair = function (p) { return p && typeof p === 'object' && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name); };
  var _nm = function (p) { return window._pName ? window._pName(p, '') : (p && (p.displayName || p.name)) || ''; };
  var _pu = function (x) { return (typeof window._participantUids === 'function') ? window._participantUids(x) : []; };

  // v1.3.87 (dono, SB Casais): PRESENÇA de par na espera — mesma regra do _createExtraGamesFromWaitlist
  // (mesmo-dia conta check-in por uid/nome de MEMBRO; multi-dia ignora). Sem isto, duplas PRÉ-FORMADAS
  // que estavam AUSENTES (mandadas à espera pelo sorteio "só presentes") e voltaram PRESENTES não
  // batiam — só `_lateJoin` (duplas formadas TARDE) entrava. Resultado: cada uma abria um jogo novo
  // "vs a definir" em vez de PREENCHER o "a definir" existente. Ver [[project_late_dupla_fills_awaiting_slot]].
  var _pairPresent = function (p) {
    if ((typeof window._tournamentIsSameDay === 'function') && !window._tournamentIsSameDay(t)) return true; // multi-dia ignora presença
    var _ci = window._presencaViva(t), _ab = t.absent || {};
    if (window._idMapHas(t, _ci, p) && !window._idMapHas(t, _ab, p)) return true; // par marcado como um todo (legado)
    var _uids = _pu(p);
    if (_uids && _uids.length && _uids.every(function (u) { return window._idMapHas(t, _ci, { uid: u }) && !window._idMapHas(t, _ab, { uid: u }); })) return true;
    var _mem = [];
    if (p.p1Name || p.p1Uid) _mem.push(p.p1Uid ? { uid: p.p1Uid } : p.p1Name);
    if (p.p2Name || p.p2Uid) _mem.push(p.p2Uid ? { uid: p.p2Uid } : p.p2Name);
    return _mem.length > 0 && _mem.every(function (k2) { return window._idMapHas(t, _ci, k2) && !window._idMapHas(t, _ab, k2); });
  };
  // duplas na espera prontas pra entrar: formadas TARDE (_lateJoin, já auto-presentes) OU pré-formadas
  // PRESENTES. Estrutural (nunca includes('/')) — [[project_dupla_entry_structural_not_slash]].
  // IDENTIDADE da entrada (uid dos membros; nome só pra guest) — a MESMA dupla pode estar nos DOIS
  // stores (standbyParticipants E waitlist). Sem dedup ela entrava 2×: a 1ª passada abria
  // "dupla vs a definir" (caso B) e a 2ª preenchia ESSE MESMO "a definir" (caso A) → a dupla
  // acabava dos DOIS LADOS do confronto (bug do dono, print "JOGO 7"). Ver [[project_uid_identity_canon_locked]].
  var _entryKey = function (p) {
    if (!p || typeof p !== 'object') return String(p || '');
    var a = String(p.p1Uid || p.p1Name || ''), b = String(p.p2Uid || p.p2Name || '');
    return (a && b) ? [a, b].sort().join('|') : (_nm(p) || '');
  };
  var _seenFormed = {};
  var _brkSetF = window._bracketUidKeySet(t);   // membership POR UID (nome não identifica)
  var formed = [];
  ['standbyParticipants', 'waitlist'].forEach(function (k) {
    if (Array.isArray(t[k])) t[k].forEach(function (p) {
      if (!(_isPair(p) && (p._lateJoin || _pairPresent(p)))) return;
      var _k = _entryKey(p);
      if (!_k || _seenFormed[_k]) return;   // já coletada do outro store → NÃO duplica
      if (window._lateAlreadyIntegrated(t, p)) return;  // já COLOCADA numa passada anterior
      if (window._entryInBracket(t, p, _brkSetF)) return; // já ESTÁ na chave (POR UID)
      _seenFormed[_k] = 1; formed.push(p);
    });
  });
  // ÓRFÃO DE ROSTER: dupla FORMADA À MÃO (teamOrigins==='formada') que entrou em t.participants sem
  // passar pela espera — entra AQUI, cirurgicamente, no lugar de um repescado (sem reconstruir a
  // chave, preservando o repescado JÁ congelado). Só dupla 'formada' presente (nunca solos de duplas
  // SORTEADAS — não são _isPair). Ver [[project_formed_pair_roster_orphan]] [[project_late_dupla_fills_awaiting_slot]].
  var _brkLbls = {};
  (Array.isArray(t.matches) ? window._collectAllMatches(t) : []).forEach(function (m) { if (m) { if (m.p1) _brkLbls[m.p1] = 1; if (m.p2) _brkLbls[m.p2] = 1; } });
  // reusa o MESMO `_seenFormed` do scan dos stores (não redeclarar — zerava a dedup e a dupla
  // que já veio da espera voltava a entrar como "órfã").
  if (Array.isArray(t.participants) && t.teamOrigins) {
    t.participants.forEach(function (p) {
      if (!_isPair(p)) return;
      var nm = _nm(p), _k = _entryKey(p);
      if (!nm || _seenFormed[_k] || window._entryInBracket(t, p, _brkSetF)) return;
      if (_teamOriginOf(t.teamOrigins, p) !== 'formada' || !_pairPresent(p)) return;
      formed.push(p); _seenFormed[_k] = 1;
    });
  }
  if (!formed.length) return 0;

  var _cpi = (t.currentPhaseIndex || 0);
  var _empty = function (v) { return !v || v === 'TBD'; };
  var _setSide = function (m, s, d) {
    var uids = _pu(d);
    m[s] = _nm(d);
    if (s === 'p1') { m.team1Obj = d; m.team1Uids = uids; m.p1Uid = (uids.length === 1 ? uids[0] : null); }
    else { m.team2Obj = d; m.team2Uids = uids; m.p2Uid = (uids.length === 1 ? uids[0] : null); }
  };

  if (!Array.isArray(t.participants)) t.participants = [];
  if (!t.teamOrigins) t.teamOrigins = {};
  var integrated = 0, usedNames = {}, ts = Date.now();

  formed.forEach(function (d) {
    var cur = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : (t.matches || []);
    // (A) COMPLETA um jogo da 1ª rodada (R0) que está SEM ADVERSÁRIO: um repGame (a ímpar) ou um
    //     jogo novo aberto por um par anterior. A dupla toma o slot (que aguardava um repescado).
    // GUARD ANTI-AUTO-CONFRONTO (dono, print "JOGO 7"): NUNCA preencher o "a definir" de um jogo
    // em que a PRÓPRIA dupla já ocupa o outro lado — senão ela joga contra si mesma. Acontecia
    // quando ela já tinha aberto o jogo numa passada anterior (caso B) e voltava a ser coletada.
    // Compara por UID de membro (cânone) e, pra guest, por nome. O adversário fica "a definir"
    // até vir OUTRO time. Ver [[project_uid_identity_canon_locked]].
    var _dKey = _entryKey(d), _dNm = _nm(d);
    var _isSelf = function (m, slot) {
      var other = (slot === 'p1') ? 'p2' : 'p1';
      if (m[other] && String(m[other]) === String(_dNm)) return true;
      var oObj = (other === 'p1') ? m.team1Obj : m.team2Obj;
      if (oObj && _entryKey(oObj) === _dKey) return true;
      var oUids = ((other === 'p1') ? m.team1Uids : m.team2Uids) || [];
      var dUids = _pu(d) || [];
      return !!(oUids.length && dUids.length && oUids.length === dUids.length &&
        oUids.slice().sort().join('|') === dUids.slice().sort().join('|'));
    };
    var openRep = null;
    cur.forEach(function (m) {
      if (openRep || !m || m.round !== 0 || !m.isPhaseRepGame || !Array.isArray(m.repFill) || !m.repFill.length) return;
      // v1.5.3: jogo "tardio × a definir" (awaitsLatePartner) é do _placeLateEntriesSurgically —
      // o _fillOpenAdefinir dele preenche o slot na mesma passada, com as flags certas. Esta função
      // é do motor de ÁRVORE MÍNIMA (R0); mexer ali carimbaria isPhaseRepR1 numa chave de potência
      // de 2 e ligaria o _syncLowerBracket sobre outra convenção de fiação (slot morto).
      if (m.awaitsLatePartner) return;
      var rf = null; m.repFill.forEach(function (x) { if (!rf && x && x.slot && _empty(m[x.slot]) && !_isSelf(m, x.slot)) rf = x; });
      if (rf) openRep = { m: m, rf: rf };
    });
    // v1.3.163 (dono): "se o tardio ja estivesse ali ele nunca teria descido" — um REPESCADO ocupa
    // a vaga só porque faltava adversário. Chegando um competidor de verdade, ele assume, e o
    // repescado VOLTA À INFERIOR (continua jogando, com a derrota que já tinha). Promover é ganho;
    // TIRAR DE JOGAR é proibido — por isso só desloca se conseguir reacomodá-lo. Sem isto, cada
    // tardio abria um jogo NOVO: 2 tardios davam 8 jogos em vez de 7, com repescado repetido.
    if (!openRep) {
      var ocup = null;
      cur.forEach(function (m) {
        if (ocup || !m || m.round !== 0 || m.winner) return;
        ['p1', 'p2'].forEach(function (sl) {
          if (ocup) return;
          var veioDeRep = (sl === 'p1') ? m.p1FromRepechage : m.p2FromRepechage;
          if (!veioDeRep || _isSelf(m, sl) || _empty(m[sl])) return;
          ocup = { m: m, slot: sl, nome: m[sl], obj: (sl === 'p1') ? m.team1Obj : m.team2Obj };
        });
      });
      // v1.3.164: precheck ANTES de deslocar (vaga pronta OU inferior pode crescer) — e o
      // deslocamento acontece ANTES da reacomodação, senão o _syncLowerBracket ainda veria a
      // promoção de pé e puxaria o repescado de volta. Ordem: tira a flag → devolve → sync.
      if (ocup && window._canReturnRepescadoToLower && window._canReturnRepescadoToLower(t, ocup.nome, ocup.obj)) {
        var _nomeRep = ocup.nome, _objRep = ocup.obj;
        _setSide(ocup.m, ocup.slot, d);
        if (ocup.slot === 'p1') delete ocup.m.p1FromRepechage; else delete ocup.m.p2FromRepechage;
        // t1 × t2, completo e sem vaga pendente ⇒ jogo REAL da 1ª rodada (preservado no rebuild)
        if (!(ocup.m.repFill || []).length && ocup.m.p1 && ocup.m.p2 && ocup.m.p2 !== 'TBD') {
          delete ocup.m.isPhaseRepGame; ocup.m.isPhaseRepR1 = true;
        }
        var _volta = window._returnRepescadoToLower(t, _nomeRep, _objRep, ocup.m);
        if (typeof window._syncLowerBracket === 'function') {
          try { window._syncLowerBracket(t, { forceRebuild: _volta === 'grow' }); } catch (e) {}
        }
        var _dn2 = _nm(d);
        if (!t.participants.some(function (p) { return _nm(p) === _dn2; })) {
          var _cl2 = Object.assign({}, d); delete _cl2._lateJoin; t.participants.push(_cl2);
        }
        _setTeamOriginOf(t.teamOrigins, d, 'formada');
        window._markLateIntegrated(t, d);
        usedNames[_dn2] = 1; integrated++;
        return;
      }
    }
    if (openRep) {
      _setSide(openRep.m, openRep.rf.slot, d);
      openRep.m.repFill = openRep.m.repFill.filter(function (x) { return x !== openRep.rf; });
      // sem mais repFill: a ímpar deixa de "esperar" — vira jogo REAL da R0 (perdedor pode repescar).
      if (!(Array.isArray(openRep.m.repFill) && openRep.m.repFill.length)) { delete openRep.m.isPhaseRepGame; openRep.m.isPhaseRepR1 = true; }
    } else {
      // (B) NÃO há jogo sem adversário → cria um jogo NOVO na R0 (dupla vs A definir). O repescado
      //     de MENOR prioridade (maior rank) migra da rodada seguinte pra completar ESTE jogo (mesma
      //     rodada); o vencedor deste jogo passa a alimentar o slot que o repescado ocupava. NÃO é
      //     play-in: é um confronto normal que um repescado completa por falta de adversário.
      var steal = null;
      cur.forEach(function (m) {
        if (!m || m.round < 1 || !Array.isArray(m.repFill) || !m.repFill.length) return;
        // v1.5.3: NÃO roubar a vaga de repescagem de um jogo "tardio × a definir" — ela É a vaga
        // dele (o melhor derrotado quando a rodada fechar). Roubando, nascia um play-in fantasma
        // "dupla × a definir" na R0 alimentando o slot do tardio: dois jogos vazios em cadeia.
        if (m.awaitsLatePartner) return;
        m.repFill.forEach(function (rf) {
          if (!rf || !rf.slot || !_empty(m[rf.slot])) return;
          if (!steal || (rf.rank || 0) > (steal.rf.rank || 0)) steal = { m: m, rf: rf };
        });
      });
      if (!steal) return; // chave cheia (sem repescado pra migrar) → aguarda
      // v1.3.161: o `bracket` era 'main' FIXO. Em Eliminatória Simples isso é certo, mas na Dupla
      // Eliminatória os jogos da 1ª rodada são 'upper' — o jogo novo virava órfão ('main' não é
      // desenhado em nenhuma das duas chaves) e o tardio sumia. Herda dos IRMÃOS da R0.
      var _sibR0 = cur.filter(function (m) { return m && m.round === 0 && m.bracket; })[0];
      var _r0Brk = (_sibR0 && _sibR0.bracket) || 'main';
      var newG = {
        id: 'p0-lj-' + ts + '-' + integrated, round: 0, bracket: _r0Brk, phaseIndex: _cpi,
        isPhaseRepGame: true, p1: null, p2: 'TBD', winner: null,
        nextMatchId: steal.m.id, nextSlot: steal.rf.slot,
        repFill: [{ slot: 'p2', srcBracket: steal.rf.srcBracket || 'main', srcRound: (steal.rf.srcRound != null ? steal.rf.srcRound : 0), rank: steal.rf.rank, tagRep: true }]
      };
      _setSide(newG, 'p1', d);
      steal.m.repFill = steal.m.repFill.filter(function (x) { return x !== steal.rf; }); // agora vem do vencedor do jogo novo
      if (typeof window._appendCanonicalColumn === 'function') { try { window._appendCanonicalColumn(t, { phase: 'elim', bracket: _r0Brk, round: 0, matches: [newG] }); } catch (e) { t.matches.push(newG); } }
      else { t.matches.push(newG); }
      // 1ª superior cresceu ⇒ 1ª inferior cresce junto e o perdedor deste jogo tem pra onde ir.
      try { if (typeof window._wireLateLoserToLower === 'function') window._wireLateLoserToLower(t, newG, _cpi); } catch (e) {}
    }
    var _dn = _nm(d);
    var _already = t.participants.some(function (p) { return _nm(p) === _dn; });
    if (!_already) { var clone = Object.assign({}, d); delete clone._lateJoin; t.participants.push(clone); }
    _setTeamOriginOf(t.teamOrigins, d, 'formada');
    window._markLateIntegrated(t, d);
    usedNames[_dn] = 1; integrated++;
  });
  if (!integrated) return 0;
  // v1.3.87: remove QUALQUER par integrado (não só `_lateJoin`) — senão a dupla pré-formada que
  // acabou de preencher o slot fica na espera e o _createExtraGamesFromWaitlist a re-processa (jogo
  // duplicado). O critério é usedNames (quem realmente entrou nesta passada).
  ['standbyParticipants', 'waitlist'].forEach(function (k) {
    if (Array.isArray(t[k])) t[k] = t[k].filter(function (p) { return !(_isPair(p) && usedNames[_nm(p)]); });
  });
  // se a R1 já fechou, resolve os repescados restantes na hora (idempotente).
  if (typeof window._resolveRepFills === 'function') { try { window._resolveRepFills(t); } catch (e) {} }
  // …e a DONA ÚNICA da inferior reconcilia (pull do promovido, tamanho, fiação). v1.3.164.
  if (typeof window._syncLowerBracket === 'function') { try { window._syncLowerBracket(t); } catch (e) {} }
  if (typeof window._computeMemberUids === 'function') { try { window._computeMemberUids(t); } catch (e) {} }
  if (window.AppStore && typeof window.AppStore.logAction === 'function') {
    window.AppStore.logAction(t.id, integrated + ' dupla(s) tardia(s) → entrou no lugar do repescado (chave playin)');
  }
  return integrated;
};

// Reconstrói R2+ a partir da R1 (originais + tardios), preservando os resultados
// de R1. R2 = próxima potência de 2 dos vencedores de R1; a sobra vira repescagem
// (os melhores derrotados preenchem os slots awaitsBestLoser quando a R1 acaba,
// via _assignRepechageLosers — o mesmo motor do sorteio normal). Os nomes de
// rodada são derivados do nº de rodadas (automático no render).
window._rebuildIntegratedBracket = function(t) {
  if (!t || !Array.isArray(t.matches)) return false;
  if (!_drawIsSingleElimination(t)) return false;
  // v1.3.57: ROUND-AGNOSTIC — a 1ª rodada é o MENOR round das matches. O sorteio da CF numera a
  // 1ª rodada como round 0; o legado assumia round 1 e pegava a rodada errada (semis) → chave
  // reconstruída torta. firstRound=1 pros brackets legados (backward-compat). Ver [[project_late_enrollment_elimination]].
  var _rnums = t.matches.map(function(m){ return (m && typeof m.round === 'number') ? m.round : null; }).filter(function(r){ return r != null; });
  if (!_rnums.length) return false;
  var firstRound = Math.min.apply(null, _rnums);
  // não reconstrói se a rodada SEGUINTE já tem resultado (qualificação travada)
  var r2HasResult = t.matches.some(function(m){ return m && m.round > firstRound && (m.winner || m.scoreP1 != null || m.scoreP2 != null || (m.sets && m.sets.length)); });
  if (r2HasResult) return false;
  var r1 = t.matches.filter(function(m){ return m && m.round === firstRound; });
  var R1count = r1.length;
  if (R1count < 2) return false;
  // v1.3.77: FONTE ÚNICA — a integração tardia reconstrói a árvore com a MESMA fórmula do sorteio
  // inicial: window._buildMinimalElimTree (phases-engine). Regra do dono ("sempre a mesma fórmula
  // matemática"): ⌈E/2⌉ jogos por rodada; o ímpar fecha puxando o melhor derrotado AINDA NÃO
  // repescado da rodada-fonte (rank incremental); 3º lugar canônico (isThirdPlace + loserNext).
  // Antes tinha um downstream DUPLICADO (awaitsBestLoser/repechageConfig) que divergia do inicial
  // (pow2 vs mínimo) → conflito e corrupção quando um rodava sobre o outro. Escolha bye×repescagem
  // via t.p2Resolution. O jogo tardio (repFill = "a definir") É o "jogo do satout" (rank 0).
  var _useByes = (t.p2Resolution === 'bye');
  r1.forEach(function(m){ delete m.nextMatchId; delete m.nextSlot; delete m.isRepechageR1; });
  // remove as rodadas SEGUINTES e 3º lugar (serão reconstruídos); mantém a 1ª rodada intacta
  t.matches = t.matches.filter(function(m){ return m && m.round === firstRound; });
  if (t.thirdPlaceMatch) delete t.thirdPlaceMatch;

  var ts = Date.now(), mc = 0;
  var _mkId = function(){ return 'ir-' + ts + '-' + (mc++); };
  // cada jogo tardio (repGame com repFill = "a definir") já consumiu o rank 0 dos derrotados da
  // sua rodada → o próximo repescado da MESMA rodada pega o rank seguinte (evita 2 no mesmo derrotado).
  var _rankSeed = {};
  var _lateGames = r1.filter(function(m){ return m.repFill && m.repFill.length; }).length;
  if (_lateGames > 0) _rankSeed[firstRound] = _lateGames;
  if (_useByes && typeof window._buildByeElimTree === 'function') {
    // BYE tem fórmula PRÓPRIA (pow2 + folgas pros melhores) — não é "mínimo com bye".
    window._buildByeElimTree(t.matches, r1, _mkId, 'main', true, firstRound);
  } else if (typeof window._buildMinimalElimTree === 'function') {
    window._buildMinimalElimTree(t.matches, r1, _mkId, 'main', true, false, _rankSeed, firstRound);
  } else { return false; }
  t.repechageConfig = null; t.hasRepechage = false; // fórmula única usa repFill/_resolveRepFills

  // propaga vencedores de R1 já decididos + resolve repFills cujas fontes já fecharam
  r1.forEach(function(m){
    if (m.winner && m.nextMatchId) {
      var nx = t.matches.find(function(x){ return x.id === m.nextMatchId; });
      if (nx) { if (m.nextSlot === 'p2') nx.p2 = m.winner; else nx.p1 = m.winner; if (typeof _autoResolveBye === 'function') _autoResolveBye(t, nx); }
    }
  });
  if (typeof window._resolveRepFills === 'function') { try { window._resolveRepFills(t); } catch (e) {} }
  // v4.1.36: carimbar TODA a chave reconstruída com fase+chave. O renderer canônico
  // (_renderPhaseBracket → colsFor) só pega matches com m.bracket==='main' e o
  // numerador global só numera os da fase atual — os R2/R3 recriados aqui (e a R1
  // extra preservada) nasciam sem esses campos → sumiam do render (só 2 de N cards).
  var _cpi = (t.currentPhaseIndex || 0);
  (t.matches || []).forEach(function(m){
    if (!m) return;
    if (m.phaseIndex == null) m.phaseIndex = _cpi;
    if (m.bracket == null) m.bracket = 'main';
  });
  // v1.3.74: o 3º lugar já foi criado acima na forma CANÔNICA (isThirdPlace + loserNextMatchId),
  // igual ao sorteio inicial — não chama mais _maybeGenerate3rdPlace (que criava t.thirdPlaceMatch
  // separado = 2ª representação). Ver [[project_third_place_always]].
  if (typeof _maybeFinishElimination === 'function') _maybeFinishElimination(t);
  return true;
};

// v4.4.x: FONTE ÚNICA — o torneio forma as duplas MANUALMENTE (participantes/organizador
// montam), em vez de por SORTEIO? Sinal definitivo = fmt2.formacaoDupla === 'manual'; legado =
// manualPairing === 'open'. Quando manual, os avulsos (sem dupla) são PENDÊNCIA a resolver
// (reabrir/formar/lista/exclusão), NÃO gente pra auto-parear nem pra contar como time na pow2.
window._isManualPairing = function (t) {
  if (!t) return false;
  if (t.fmt2 && typeof t.fmt2 === 'object' && t.fmt2.formacaoDupla) return t.fmt2.formacaoDupla === 'manual';
  return t.manualPairing === 'open' || t.manualPairing === 'athletes_only';
};
// v4.5.94: formar dupla à mão passa a regra pra "Já formadas" — grava na FONTE que
// _isManualPairing lê (fmt2.formacaoDupla p/ format2; manualPairing p/ legado). Assim o
// seletor "Duplas na eliminatória" mostra "🤝 Já formadas" E o sorteio para de auto-formar
// os avulsos (viram "sem dupla" na resolução), coerente com o que o organizador fez à mão.
window._markDuplasManual = function (t) {
  if (!t) return;
  if (t.fmt2 && typeof t.fmt2 === 'object') t.fmt2.formacaoDupla = 'manual';
  else t.manualPairing = 'open';
};

// ─── A TELA DO SORTEIO EQUILIBRADO/LIVRE — UMA SÓ, PRAS DUAS PORTAS ──────────
// "⚖️ Sorteio de duplas" (`_showDrawBalanceOverlay`) é a tela aprovada dessa decisão.
// Ela serve as DUAS portas: o sorteio MANUAL (aqui, na hora de sortear) e o
// AUTOMÁTICO (no salvar do torneio, quando o sorteio acontece sozinho na data
// marcada — create-tournament.js). NUNCA criar outra tela pra essa escolha.

// ── Gênero do PERFIL, quente, ANTES do sorteio ───────────────────────────────
// MEDIDO no Confra em 31/jul/2026 (105 inscritos): o motor conhecia o gênero de 4
// pessoas. As outras 101 tinham gênero no PERFIL (91 F / 14 M) e ninguém tinha
// CARREGADO — o "equilibrado" não equilibrava nada (3 homens num grupo, vários
// grupos sem nenhum), porque `_monarchGenderOf` resolve por uid no
// `_userProfileCache` e o cache estava frio.
// Não adianta "gravar o gênero no inscrito": o inscrito grava SÓ O UID por cânone
// (identity-core._stripStoredNamesForUidEntries apaga gender/email/phone… em TODO
// save). No servidor quem re-resolve é a CF (_enrichParticipantsFromProfiles). Aqui
// o que faltava era só carregar o perfil antes de sortear.
window._hydrateParticipantGenders = function (t) {
  if (!t || !Array.isArray(t.participants)) return Promise.resolve(0);
  if (typeof window._preloadUserProfiles !== 'function') return Promise.resolve(0);
  var uids = [];
  t.participants.forEach(function (p) {
    if (!p || typeof p !== 'object') return;
    [p.uid, p.p1Uid, p.p2Uid].forEach(function (u) { if (u && uids.indexOf(u) === -1) uids.push(u); });
  });
  if (!uids.length) return Promise.resolve(0);
  // "misto" é CATEGORIA, não gênero de pessoa — nunca vira gênero de ninguém.
  var _limpo = function (g) { g = String(g == null ? '' : g).trim(); return /^misto/i.test(g) ? '' : g; };
  var _aplicar = function (alvo) {
    var n = 0;
    ((alvo && alvo.participants) || []).forEach(function (p) {
      if (!p || typeof p !== 'object') return;
      [['uid', 'gender', 'genderSource'], ['p1Uid', 'p1Gender', 'p1GenderSource'],
        ['p2Uid', 'p2Gender', 'p2GenderSource']].forEach(function (par) {
        var uid = p[par[0]]; if (!uid) return;
        /* ⛔ DECISÃO DO ORGANIZADOR NÃO É SOBRESCRITA (23/set/2026). As portas do sorteio pararam
         * de empurrar gênero ao perfil de terceiro; a decisão vive aqui, marcada. Sem esta guarda
         * a hidratação a apagava e o SORTEIO usaria o gênero do perfil — regressão silenciosa. */
        if (window._generoDecididoPeloOrganizador
          && window._generoDecididoPeloOrganizador(p, par[1], par[2])) return;
        var g = _limpo(window._genderForUid && window._genderForUid(uid));
        if (!g || _limpo(p[par[1]]) === g) return;
        p[par[1]] = g; n++;
      });
    });
    return n;
  };
  return window._preloadUserProfiles(uids).then(function () {
    // memória apenas — o save vai apagar (é o cânone só-uid). Serve pros leitores
    // que ainda olham p.gender direto durante ESTE sorteio.
    var n = _aplicar(t);
    if (window._dtrace) window._dtrace('genderHydrate', { perfis: uids.length, campos: n });
    return n;
  }).catch(function () { return 0; });
};

// Quem AINDA está sem gênero depois do perfil — é essa a lista que a tela mostra.
window._drawBalanceRows = function (t, done) {
  var parts = (t && Array.isArray(t.participants)) ? t.participants : [];
  var solos = parts.filter(function (p) { return !(window._entryTeamMembers && window._entryTeamMembers(p)); });
  var _pName = function (p) {
    if (typeof p === 'string') return p;
    return (typeof window._pName === 'function') ? window._pName(p, '?') : ((p && (p.displayName || p.name)) || '?');
  };
  var _tem = function (p) { var g = window._pGender ? window._pGender(p) : (p && p.gender); return typeof p === 'object' && !!g && !!String(g).trim(); };
  var _fim = function () {
    // o gênero AUTORITATIVO é o do PERFIL: enriquece o snapshot antes de decidir quem falta
    solos.forEach(function (p) {
      if (t?.canonicalRegistrationMigration?.fingerprint || typeof p !== 'object' || _tem(p)) return;
      var prof = window._partProfileByName && window._partProfileByName[String(_pName(p)).toLowerCase()];
      if (prof && prof.gender && String(prof.gender).trim()) p.gender = String(prof.gender).trim();
    });
    done(solos.filter(function (p) { return !_tem(p); })
              .map(function (p) { return { name: _pName(p), uid: (typeof p === 'object' && p.uid) || '', manualParticipantId:p?.manualParticipantId || '', categoryId:p?.categoryId || '', gender: '' }; }));
  };
  if(t?.canonicalRegistrationMigration?.fingerprint){_fim();return;}
  if (solos.length > 0 && typeof window._loadParticipantProfilesByName === 'function') {
    try { window._loadParticipantProfilesByName(solos).then(_fim).catch(_fim); } catch (e) { _fim(); }
  } else { _fim(); }
};

// A TELA. `rows` = quem está sem gênero; `mode` = como ela abre; `onConfirm(mode, atribuídos)`.
window._showDrawBalanceOverlay = function (opts) {
  opts = opts || {};
  var _sh = window._safeHtml || function (s) { return String(s == null ? '' : s); };
  var rows = Array.isArray(opts.rows) ? opts.rows : [];
  // v1.7.16: a tela do sorteio equilibrado passa a mostrar a PROPORÇÃO e o toggle
  // "Travar proporção" (no livre não existe nem um nem outro).
  window._gdCtx = { rows: rows, mode: (opts.mode === 'equilibrado' ? 'equilibrado' : 'livre'),
    ratio: (opts.ratio || window._GENDER_RATIO_DEFAULT || '50/50'),
    locked: (opts.locked !== false),
    enabled: (opts.enabled !== false),
    // v1.7.19: com categorias por gênero (Fem/Masc/Misto separados) NÃO há proporção — o
    // sorteio já roda por categoria e o pool é homogêneo. A caixa nem aparece.
    ratioApplies: (opts.ratioApplies !== false),
                    onConfirm: opts.onConfirm, onCancel: opts.onCancel };

  var old = document.getElementById('gender-draw-overlay'); if (old) old.remove();
  var ov = document.createElement('div');
  ov.id = 'gender-draw-overlay';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);backdrop-filter:blur(4px);z-index:100200;display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;padding:3rem 1rem 2rem;';

  var rowsHtml = rows.map(function (r, i) {
    return '<div style="display:flex;align-items:center;gap:8px;padding:8px 10px;background:var(--bg-dark,#0f172a);border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08));border-radius:10px;">' +
      '<span style="flex:1;min-width:0;font-size:0.88rem;color:var(--text-bright,#f1f5f9);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _sh(r.name) + '</span>' +
      '<button id="gd-f-' + i + '" onclick="window._gdSetGender(' + i + ',\'feminino\')" style="padding:5px 12px;border-radius:8px;border:1px solid rgba(236,72,153,0.4);background:rgba(236,72,153,0.08);color:var(--sp-c-f9a8d4,#f9a8d4);font-size:0.78rem;font-weight:700;cursor:pointer;">♀ Fem</button>' +
      '<button id="gd-m-' + i + '" onclick="window._gdSetGender(' + i + ',\'masculino\')" style="padding:5px 12px;border-radius:8px;border:1px solid rgba(59,130,246,0.4);background:rgba(59,130,246,0.08);color:var(--sp-c-93c5fd,#93c5fd);font-size:0.78rem;font-weight:700;cursor:pointer;">♂ Masc</button>' +
    '</div>';
  }).join('');

  // ⭐ 2.1: o controle de proporção é o MESMO da tela de configuração (gender-ratio-core).
  // Ordem do dono (22/ago/2026): "mudou aqui muda lá na lista de espera o texto e a proporção.
  // mesma coisa o toggle que trava a proporção." Antes havia pílulas desenhadas aqui, com texto
  // de trava próprio — duas telas contando histórias diferentes da mesma regra.
  var _ratioCtrl = (typeof window._ratioSliderHtml === 'function')
    ? window._ratioSliderHtml({ idp: 'gd', ratio: window._gdCtx.ratio, locked: !!window._gdCtx.locked,
                                enabled: !!window._gdCtx.enabled, onRatio: 'window._gdSetRatio',
                                onLock: 'window._gdSetLock', onEnabled: 'window._gdSetRatioEnabled' })
    : '';

  ov.innerHTML =
    '<div style="background:var(--bg-card,#1e293b);border-radius:18px;width:100%;max-width:460px;box-shadow:0 20px 60px rgba(0,0,0,0.5);margin:auto;overflow:hidden;">' +
      '<div style="padding:16px 18px;border-bottom:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08));">' +
        // O título diz o que ESTA porta vai sortear. "duplas" só quando são duplas
        // mesmo — na Liga/Rei-Rainha o sorteio é de GRUPO, e chamar de dupla mente.
        '<div style="font-weight:800;font-size:1rem;color:var(--text-bright,#f1f5f9);">' + _sh(opts.title || '⚖️ Sorteio') + '</div>' +
        '<div style="font-size:0.78rem;color:var(--text-muted,#94a3b8);margin-top:3px;">' + _sh(opts.subtitle || 'Defina o gênero de quem está sem, e escolha como formar as duplas.') + '</div>' +
        '<div style="display:flex;gap:8px;margin-top:12px;">' +
          '<button onclick="window._gdCancel()" style="flex:1;padding:11px;border-radius:10px;border:1px solid rgba(239,68,68,0.45);background:rgba(239,68,68,0.10);color:var(--sp-c-ef4444,#ef4444);font-weight:700;cursor:pointer;font-size:0.85rem;">Cancelar</button>' +
          '<button onclick="window._gdConfirm()" style="flex:2;padding:11px;border-radius:10px;border:none;background:linear-gradient(135deg,#16a34a,#22c55e);color:#fff;font-weight:800;font-size:0.88rem;cursor:pointer;">✓ Confirmar</button>' +
        '</div>' +
      '</div>' +
      '<div style="padding:16px 18px;">' +
        '<div style="font-size:0.72rem;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted,#94a3b8);margin-bottom:8px;">Modo de sorteio</div>' +
        '<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:18px;">' +
          '<button id="gd-mode-livre" onclick="window._gdSetMode(\'livre\')" style="text-align:left;padding:11px 14px;border-radius:12px;border:2px solid var(--sp-b-255-255-255-012,rgba(255,255,255,0.12));background:var(--bg-dark,#0f172a);color:var(--text-bright,#f1f5f9);cursor:pointer;">' +
            '<div style="font-weight:700;font-size:0.9rem;">🎲 Livre</div><div style="font-size:0.74rem;color:var(--text-muted,#94a3b8);margin-top:2px;">Sorteio puro, sem olhar gênero.</div></button>' +
          '<button id="gd-mode-equilibrado" onclick="window._gdSetMode(\'equilibrado\')" style="text-align:left;padding:11px 14px;border-radius:12px;border:2px solid var(--sp-b-255-255-255-012,rgba(255,255,255,0.12));background:var(--bg-dark,#0f172a);color:var(--text-bright,#f1f5f9);cursor:pointer;">' +
            '<div style="font-weight:700;font-size:0.9rem;">⚖️ Equilibrado</div><div style="font-size:0.74rem;color:var(--text-muted,#94a3b8);margin-top:2px;">Espalha a minoria conforme a proporção escolhida abaixo. Se não der pra todos, faz o melhor possível.</div></button>' +
        '</div>' +
        // PROPORÇÃO + TRAVA — só aparecem no equilibrado (_gdSetMode mostra/esconde).
        // A caixa só existe no EQUILIBRADO (_gdSetMode mostra/esconde). O conteúdo é do núcleo.
        '<div id="gd-ratio-box" style="display:none;margin:-10px 0 18px;">' + _ratioCtrl +
          '<div id="gd-ratio-hint" style="font-size:0.72rem;color:var(--text-muted,#94a3b8);margin-top:-8px;margin-bottom:4px;line-height:1.35;"></div>' +
        '</div>' +
        (rows.length > 0
          ? '<div style="font-size:0.72rem;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted,#94a3b8);margin-bottom:8px;">Inscritos sem gênero (' + rows.length + ')</div>' +
            '<div style="display:flex;flex-direction:column;gap:6px;max-height:34%;overflow-y:auto;">' + rowsHtml + '</div>'
          : '<div style="font-size:0.8rem;color:var(--text-muted,#94a3b8);">' + _sh(opts.emptyText || 'Todos os inscritos já têm gênero definido. ✓') + '</div>') +
      '</div>' +
    '</div>';

  document.body.appendChild(ov);
  window._gdSetMode(window._gdCtx.mode);   // pinta o modo com que a tela abriu
  if (window._dtrace) window._dtrace('genderDialog:shown', { noGender: rows.length, mode: window._gdCtx.mode });
};

// O EFEITO da escolha — também um só, pras duas portas.
window._applyDrawBalanceChoice = function (t, mode, assigned, opts) {
  opts = opts || {};
  assigned = Array.isArray(assigned) ? assigned : [];
  // A criação ainda não tem tournamentId nem documento remoto. Nesta única porta,
  // `persist:false` prepara o payload NOVO em memória e o salvamento de criação o
  // inclui de uma vez. Não há escrita de torneio existente, nem sincronização de perfil.
  if (t && opts.persist === false) {
    (t.participants || []).forEach(function (p) {
      if (typeof p !== 'object') return;
      var assignment = assigned.find(function (r) {
        return (r.uid && p.uid && r.uid === p.uid) || (!r.uid && (p.displayName || p.name) === r.name);
      });
      /* ⛔ O PAR, também aqui (23/set/2026). Este é o caminho LOCAL do equilíbrio (editar torneio,
       * sem persistir na hora): gravar só o valor fazia o sanitizador apagá-lo no save seguinte —
       * a escolha do organizador sumiria entre a tela e o banco. */
      if (assignment) {
        p.gender = assignment.gender;
        if (assignment.gender) p.genderSource = 'organizador';
        else delete p.genderSource;
      }
    });
    t._drawBalanceMode = mode;
    t.equilibrado = (mode === 'equilibrado');
    if (opts.enabled === false) t.genderRatioDisabled = true;
    else if (Object.prototype.hasOwnProperty.call(t, 'genderRatioDisabled')) t.genderRatioDisabled = false;
    if (mode === 'equilibrado' && opts.enabled !== false && opts.ratio && window._GENDER_RATIOS && window._GENDER_RATIOS[opts.ratio] &&
        (typeof window._ratioAppliesTo !== 'function' || window._ratioAppliesTo(t))) {
      var _pi = t.currentPhaseIndex || 0;
      if (Array.isArray(t.phases) && t.phases[_pi]) t.phases[_pi].genderRatio = opts.ratio;
      else t.genderRatio = opts.ratio;
      t.wlGroupBalance = (opts.locked === false) ? 'livre' : 'equilibrado';
    }
    return Promise.resolve({ ok: true, localDraft: true });
  }
  if (!t || !window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') {
    return Promise.reject(new Error('Comando de sorteio indisponível.'));
  }
  // L7: a tela somente descreve a escolha. A Function relê o torneio, autoriza a
  // organização, atualiza inscrição + perfil e grava todos os campos do motor numa
  // única transação; iniciar o sorteio antes disso poderia usar o estado anterior.
  return window.FirestoreDB._callFn('setDrawBalanceChoice', {
    tournamentId: String(t.id || ''),
    mode: mode,
    assignments: assigned.map(function (r) { return { uid: r.uid || '', manualParticipantId:r.manualParticipantId || '', categoryId:r.categoryId || '', name: r.name || '', gender: r.gender || '' }; }),
    ratio: opts.ratio || '',
    locked: opts.locked !== false,
    genderRatioDisabled: opts.enabled === false
  }).then(function (result) {
    if (typeof window._softRefreshView === 'function') window._softRefreshView();
    return result;
  }).catch(function (e) {
    if (typeof showNotification === 'function') showNotification('Não foi possível salvar o modo do sorteio', (e && e.message) || 'Tente novamente.', 'error');
    throw e;
  });
};

// ─── PORTA 1: sorteio MANUAL (v2.1.20) ───────────────────────────────────────
// Mostra ANTES do sorteio quando: duplas (teamSize 2) formadas por pareamento de
// indivíduos, SEM categoria masc/fem separada. Retorna true se exibiu (e chamará
// onProceed no confirmar); false se não se aplica (o chamador segue direto).
window._genderDrawPools=function(t) {
  if(!t || !window._ratioAppliesTo?.(t)) return [];
  var index=Number(t.currentPhaseIndex || 0),phase=t.phases?.[index];
  if(phase?.classification?.partnerRotation==='groups' || phase?.superEight ||
    (!index && ['rotation_groups','rotation_groups_8','super_eight'].includes(t.fmt2?.parceria))) return [];
  var people=(t.participants || []).filter(p=>!window._entryTeamMembers?.(p));
  var categories=t.combinedCategories?.length?t.combinedCategories:[''];
  return categories.filter(function(category){
    var pool=category?people.filter(p=>window._participantInCategory?.(p,category) || p.categoryId===category):people;
    return window._ratioVisivel?.(t,category,pool.map(p=>window._pGender?window._pGender(p):p.gender || ''))===true;
  });
};
window._maybeShowGenderDrawDialog = function(tId, onProceed) {
  var t = window.AppStore && window.AppStore.tournaments &&
          window.AppStore.tournaments.find(function(x){ return String(x.id) === String(tId); });
  if (!t) return false;
  var phaseIndex=Number(t.currentPhaseIndex || 0),phase=t.phases?.[phaseIndex];
  if(phase?.classification?.partnerRotation==='groups' || phase?.superEight ||
    (!phaseIndex && ['rotation_groups','rotation_groups_8','super_eight'].includes(t.fmt2?.parceria))) return false;
  // Liga/Pontos Corridos forma os pares DENTRO de cada rodada (Rei/Rainha =
  // grupos de 4 com parceiros ROTATIVOS; padrão = duplas aleatórias por rodada) — NÃO
  // existe dupla FIXA pra formar antes do sorteio. O diálogo "Sorteio de duplas"
  // (gênero + Livre/Equilibrado) só faz sentido em Eliminatórias/Grupos de duplas fixas.
  // A decisão é da FASE atual: um torneio que começou como Liga pode estar hoje
  // na eliminatória, onde este diálogo volta a ser necessário.
  var isCurrentLeague = Array.isArray(t.phases)
    ? (typeof window._faseCorrenteEhLiga === 'function' && window._faseCorrenteEhLiga(t))
    : (window._isLigaFormat && window._isLigaFormat(t));
  if (isCurrentLeague) return false;
  // v4.4.x: DUPLAS FORMADAS (manual) — as duplas são montadas pelos participantes/organizador,
  // NÃO se auto-formam por sorteio. Os avulsos (sem dupla) são PENDÊNCIA (reabrir/formar/lista/
  // exclusão), não gente pra parear ao acaso. Então esse diálogo (Livre/Equilibrado) não se
  // aplica — pular. Só vale quando a formação é por SORTEIO (formacaoDupla !== 'manual').
  if (typeof window._isManualPairing === 'function' && window._isManualPairing(t)) return false;
  var enrMode = t.enrollmentMode || t.enrollment || 'individual';
  var teamSize = parseInt(t.teamSize) || 1;
  if (window._isTeamEnrollMode(enrMode) && teamSize < 2) teamSize = 2;
  if (teamSize !== 2) return false; // só duplas
  var gc = Array.isArray(t.genderCategories) ? t.genderCategories : [];
  var hasGenderSplit = gc.some(function(c){ return /masc/i.test(String(c)) || /fem/i.test(String(c)); });
  if (hasGenderSplit) return false; // já separa masc/fem por categoria → não mistura

  var parts = Array.isArray(t.participants) ? t.participants : [];
  // indivíduos a parear (sem ' / ' = ainda não estão em dupla)
  var individuals = parts.filter(function(p){
    return !window._entryTeamMembers(p); // v3.0.x: ainda-não-em-dupla por estrutura, não por '/'
  });
  if (individuals.length < 2) return false; // nada pra formar dupla por sorteio

  var proceedOnce=false;
  function proceed(){if(!proceedOnce){proceedOnce=true;if(typeof onProceed==='function') onProceed();}}
  Promise.resolve(window._hydrateParticipantGenders?.(t)).then(function(){
    var applicable=window._genderDrawPools(t);
    if(!applicable.length){proceed();return;}
    window._drawBalanceRows(t, function (rows) {
    window._showDrawBalanceOverlay({
      rows: rows,
      title: '⚖️ Sorteio de duplas',   // aqui SÃO duplas (teamSize 2, formadas por sorteio)
      // abre no que ESTÁ configurado — a tela mostra a verdade, não um default próprio
      mode: (t.equilibrado === false) ? 'livre' : 'equilibrado',
      // abre já com a proporção/trava do torneio (a tela mostra a verdade, não um default)
      ratio: (typeof window._ratioStored === 'function' && window._ratioStored(t)) ||
             (window._GENDER_RATIO_DEFAULT || '25/75'),
      enabled: t.genderRatioDisabled !== true,
      locked: (typeof window._ratioIsLocked === 'function') ? window._ratioIsLocked(t) : true,
      // ⭐ 2.1: mesma regra da tela de configuração — some com categoria de gênero E some
      // quando a disputa toda é de um gênero só (aí não há proporção a fazer).
      ratioApplies: (typeof window._ratioVisivel === 'function')
        ? window._ratioVisivel(t, null, (typeof window._ratioGenerosDoTorneio === 'function') ? window._ratioGenerosDoTorneio(t) : null)
        : ((typeof window._ratioAppliesTo === 'function') ? window._ratioAppliesTo(t) : true),
      onConfirm: function (mode, assigned, ratioOpts) {
        window._applyDrawBalanceChoice(t, mode, assigned,
          { ratio: (ratioOpts && ratioOpts.ratio), locked: (ratioOpts && ratioOpts.locked),
            enabled: (ratioOpts && ratioOpts.enabled) })
          .then(function () { proceed(); })
          .catch(function () {});
      }
    });
  });
  }).catch(function(error){if(typeof showNotification==='function') showNotification('Sorteio indisponível',error.message || 'Tente novamente.','error');});
  return true;
};

window._gdSetGender = function(i, gender){
  if (!window._gdCtx || !window._gdCtx.rows[i]) return;
  window._gdCtx.rows[i].gender = gender;
  var f = document.getElementById('gd-f-' + i), m = document.getElementById('gd-m-' + i);
  if (f) { f.style.background = gender === 'feminino' ? 'rgba(236,72,153,0.35)' : 'rgba(236,72,153,0.08)'; f.style.borderColor = gender === 'feminino' ? '#ec4899' : 'rgba(236,72,153,0.4)'; }
  if (m) { m.style.background = gender === 'masculino' ? 'rgba(59,130,246,0.35)' : 'rgba(59,130,246,0.08)'; m.style.borderColor = gender === 'masculino' ? '#3b82f6' : 'rgba(59,130,246,0.4)'; }
};
window._gdSetMode = function(mode){
  if (!window._gdCtx) return;
  window._gdCtx.mode = mode;
  var l = document.getElementById('gd-mode-livre'), e = document.getElementById('gd-mode-equilibrado');
  if (l) { l.style.borderColor = mode === 'livre' ? '#6366f1' : 'rgba(255,255,255,0.12)'; l.style.background = mode === 'livre' ? 'rgba(99,102,241,0.15)' : 'var(--bg-dark,#0f172a)'; }
  if (e) { e.style.borderColor = mode === 'equilibrado' ? '#22c55e' : 'rgba(255,255,255,0.12)'; e.style.background = mode === 'equilibrado' ? 'rgba(34,197,94,0.15)' : 'var(--bg-dark,#0f172a)'; }
  // v1.7.16: proporção e trava existem SÓ no equilibrado — no livre não há regra pra afinar.
  var box = document.getElementById('gd-ratio-box');
  if (box) box.style.display = (mode === 'equilibrado' && window._gdCtx.ratioApplies) ? 'block' : 'none';
  window._gdPaintRatio();
};

// A frase que explica o efeito da combinação (o resto do desenho é do núcleo, e ele se
// repinta sozinho ao arrastar). Aqui fica só o que é DESTA tela: para onde vai quem sobra.
window._gdPaintRatio = function(){
  var ctx = window._gdCtx; if (!ctx) return;
  var hint = document.getElementById('gd-ratio-hint');
  if (!hint) return;
  var lbl = (typeof window._ratioLabel === 'function') ? window._ratioLabel(ctx.ratio) : ctx.ratio;
  hint.textContent = !ctx.enabled ? 'Sem proporção de gênero neste torneio.' : ctx.locked
    ? ('Quem não couber em ' + lbl + ' vai para a lista de espera.')
    : ('Quem está sem gênero declarado entra por último.');
};
window._gdSetRatio = function(r){
  if (!window._gdCtx || !window._GENDER_RATIOS || !window._GENDER_RATIOS[r]) return;
  window._gdCtx.ratio = r;
  window._gdPaintRatio();
};
window._gdSetLock = function(travada){
  if (!window._gdCtx) return;
  window._gdCtx.locked = !!travada;
  window._gdPaintRatio();
};
window._gdSetRatioEnabled = function(enabled){
  if (!window._gdCtx) return;
  window._gdCtx.enabled = !!enabled;
  window._gdPaintRatio();
};
window._gdCancel = function(){
  var ctx = window._gdCtx; window._gdCtx = null;
  var o = document.getElementById('gender-draw-overlay'); if (o) o.remove();
  if (ctx && typeof ctx.onCancel === 'function') ctx.onCancel();
};
window._gdConfirm = function(){
  var ctx = window._gdCtx; if (!ctx) return;
  var assigned = ctx.rows.filter(function(r){ return r.gender; });
  var o = document.getElementById('gender-draw-overlay'); if (o) o.remove();
  window._gdCtx = null;
  if (window._dtrace) window._dtrace('genderConfirm', { mode: ctx.mode });
  // 3º argumento novo (aditivo): a proporção escolhida e se ela está travada.
  if (typeof ctx.onConfirm === 'function') ctx.onConfirm(ctx.mode, assigned,
    { ratio: ctx.ratio, locked: ctx.locked, enabled: ctx.enabled });
};

/* Uma linha do log, um lugar só. A busca preguiçosa do log completo (abaixo) reusa
 * ESTA função — duas marcações pro mesmo dado divergem, e hoje três bugs saíram disso. */
window._linhaDoHistorico = function (log) {
  return '<div style="margin-bottom:5px;display:flex;gap:8px;">' +
    '<span style="color:var(--sp-c-64748b,#64748b);flex-shrink:0;">[' +
      new Date(log.date).toLocaleTimeString() + ']</span>' +
    '<span>' + window._safeHtml(log.message) + '</span></div>';
};

// Documentos criados antes do seletor `mode` já guardam a grade com dias e blocos.
// O CAMIS real tem essa estrutura, mas não tem `scheduleWindow.mode`; exigir o
// campo deixava Sortear cair no painel verde antigo e pulava a revisão da grade.
window._requiresMonarchPreDrawReview = function (t) {
    // O Super 8 já define os 14 confrontos pelo ciclo de parcerias. A grade
    // opcional de horários de Rei/Rainha não é pré-requisito para esse sorteio.
    if (t?.scheduleWindow?.interleavedPlan?.schema===2 && t.scheduleWindow.mode!=='participants') return true;
    if (t && (t.superEight === true || (Array.isArray(t.phases) && t.phases.some(function (p) { return p && p.superEight === true; })))) return false;
    var schedule = t && t.scheduleWindow;
    if (!schedule || schedule.mode === 'participants') return false;
    var plan = schedule.interleavedPlan;
    var hasGrid = Array.isArray(schedule.days) && schedule.days.length > 0 &&
        plan && Array.isArray(plan.blocks) && plan.blocks.length > 0;
    if (schedule.mode !== 'organizer' && !hasGrid) return false;
    return Array.isArray(t.phases)
        ? (typeof window._sorteioDaFaseEhReiRainha === 'function' && window._sorteioDaFaseEhReiRainha(t))
        : (typeof window._isMonarchFormat === 'function' && window._isMonarchFormat(t));
};

window.showFinalReviewPanel = function (tId) {
    const t = window._findTournamentById(tId);
    if (!t) return;

    // Torneios Rei/Rainha com horário definido revisam a grade real antes do sorteio.
    if (window._requiresMonarchPreDrawReview(t)) {
        if (typeof window._openMonarchPreDrawReview === 'function') window._openMonarchPreDrawReview(tId);
        else if (typeof window.showAlertDialog === 'function') window.showAlertDialog('Revisão da grade indisponível',
            'Recarregue a página antes de sortear. É necessário conferir quadras e horários.', null, { type:'warning' });
        return;
    }

    const existing = document.getElementById('final-review-panel');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'final-review-panel';
    overlay.style.cssText = 'position:fixed;inset:0;width:100%;min-height:100%;min-height:100%;background:rgba(0,0,0,0.96);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:0.75rem;overflow:hidden;';
    document.body.style.overflow = 'hidden';

    const tIdSafe = String(tId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");

    overlay.innerHTML = `
        <div style="background:var(--bg-card,#1e293b);width:94%;max-width:600px;border-radius:24px;border:1px solid rgba(34,197,94,0.3);box-shadow:0 30px 100px rgba(0,0,0,0.8);overflow:hidden;display:flex;flex-direction:column;max-height:94svh;animation:modalFadeIn 0.3s ease-out;">
            <!-- Header (sticky-like, doesn't scroll) -->
            <div style="background:linear-gradient(135deg,#14532d 0%,#22c55e 100%);padding:1rem 1.25rem;flex-shrink:0;">
                <div style="display:flex;align-items:center;gap:12px;">
                    <span style="font-size:1.8rem;">🎉</span>
                    <div>
                        <h3 style="margin:0;color:var(--sp-c-f0fdf4,#f0fdf4);font-size:1.05rem;font-weight:800;letter-spacing:-0.01em;">${_t('tdraw.readyTitle')}</h3>
                        <p style="margin:2px 0 0;color:var(--sp-c-bbf7d0,#bbf7d0);font-size:0.78rem;line-height:1.35;">${_t('tdraw.readySubtitle')}</p>
                    </div>
                </div>
            </div>

            <!-- Scrollable middle -->
            <div style="overflow-y:auto;flex:1;padding:1rem 1.25rem;">
                <!-- Summary Checklist -->
                <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:1rem;">
                    <div style="display:flex;align-items:center;gap:10px;background:rgba(34,197,94,0.1);padding:9px 12px;border-radius:10px;border:1px solid rgba(34,197,94,0.2);">
                        <span style="color:var(--sp-c-22c55e,#22c55e);font-size:1.05rem;flex-shrink:0;">✅</span>
                        <div style="flex:1;min-width:0;">
                            <div style="font-weight:700;color:white;font-size:0.85rem;">${_t('tdraw.enrollClosed')}</div>
                            <div style="font-size:0.7rem;color:var(--sp-c-94a3b8,#94a3b8);line-height:1.3;">${_t('tdraw.enrollClosedDesc')}</div>
                        </div>
                    </div>

                    <div style="display:flex;align-items:center;gap:10px;background:rgba(34,197,94,0.1);padding:9px 12px;border-radius:10px;border:1px solid rgba(34,197,94,0.2);">
                        <span style="color:var(--sp-c-22c55e,#22c55e);font-size:1.05rem;flex-shrink:0;">✅</span>
                        <div style="flex:1;min-width:0;">
                            <div style="font-weight:700;color:white;font-size:0.85rem;">${_t('tdraw.teamsConsolidated')}</div>
                            <div style="font-size:0.7rem;color:var(--sp-c-94a3b8,#94a3b8);line-height:1.3;">${_t('tdraw.teamsConsolidatedDesc')}</div>
                        </div>
                    </div>

                    <div style="display:flex;align-items:center;gap:10px;background:rgba(34,197,94,0.1);padding:9px 12px;border-radius:10px;border:1px solid rgba(34,197,94,0.2);">
                        <span style="color:var(--sp-c-22c55e,#22c55e);font-size:1.05rem;flex-shrink:0;">✅</span>
                        <div style="flex:1;min-width:0;">
                            <div style="font-weight:700;color:white;font-size:0.85rem;">${_t('tdraw.bracketStructure')}</div>
                            <div style="font-size:0.7rem;color:var(--sp-c-94a3b8,#94a3b8);line-height:1.3;">${_t('tdraw.p2AchievedVia', {resolution: window._safeHtml(t.p2Resolution || 'Natural')})}</div>
                        </div>
                    </div>
                </div>

                <!-- History / Log -->
                <div>
                    <h4 style="margin:0 0 6px;color:var(--sp-c-94a3b8,#94a3b8);font-size:0.7rem;text-transform:uppercase;letter-spacing:1px;">${_t('tdraw.resolutionHistory')}</h4>
                    <div id="final-review-history" style="background:var(--sp-g-0-0-0-02,rgba(0,0,0,0.2));border-radius:12px;padding:0.75rem;max-height:100px;overflow-y:auto;font-family:monospace;font-size:0.72rem;color:var(--sp-c-cbd5e1,#cbd5e1);">
                        ${(t.history || []).slice().reverse().map(log => window._linhaDoHistorico(log)).join('')}
                    </div>
                </div>
            </div>

            <!-- Sticky footer (always visible) -->
            <div style="padding:0.85rem 1.25rem;border-top:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08));background:var(--bg-card,#1e293b);display:flex;flex-direction:column;gap:8px;flex-shrink:0;">
                <button onclick="window._drawBtnBusy&&window._drawBtnBusy(this); window.generateDrawFunction('${tIdSafe}')" style="background:linear-gradient(135deg,#16a34a,#22c55e);color:white;border:none;padding:13px;border-radius:14px;font-weight:800;font-size:1rem;cursor:pointer;box-shadow:0 8px 24px rgba(34,197,94,0.3);display:flex;align-items:center;justify-content:center;gap:8px;">
                    <span>🎲</span> ${_t('tdraw.rollDrawNow')}
                </button>
                <button onclick="document.getElementById('final-review-panel').remove();document.body.style.overflow='';" style="background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));color:var(--sp-c-94a3b8,#94a3b8);border:none;padding:10px;border-radius:10px;font-weight:600;font-size:0.85rem;cursor:pointer;">
                    ${_t('tdraw.backAndReview')}
                </button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    /* ── O QUE FOI PODADO VOLTA AQUI ──────────────────────────────────────────────
     * O documento guarda só a CAUDA do log (o campo é o único que cresce pra sempre e o
     * doc tem teto de 1 MB). Esta é a ÚNICA tela que mostra o log inteiro — `rules.js` já
     * corta em 20 por conta própria —, então é ela que tem que ir buscar o resto.
     * ⛔ Sem isto, podar faria o rastro sumir da tela em silêncio, que é o oposto do
     * motivo de existir um rastro.
     * ⚠️ Preguiçoso de propósito: só busca quando o documento DIZ que foi podado
     * (`historyTotal` maior que o que veio), e a falha não derruba nada — a cauda já está
     * pintada. Torneio não podado não paga leitura nenhuma.
     */
    try {
      // `historyPodados` é CUMULATIVO, não "total": total ficaria velho a cada linha nova
      // e a tela deixaria de buscar o resto justo depois de um placar. Com o contador,
      // "existe mais lá fora?" é simplesmente "já podaram alguma vez?".
      var _podados = Number(t.historyPodados) || 0;
      if (_podados > 0 && window.FirestoreDB && typeof window.FirestoreDB.carregarHistoricoCompleto === 'function') {
        window.FirestoreDB.carregarHistoricoCompleto(tId).then(function (todos) {
          if (!Array.isArray(todos) || !todos.length) return;
          var box = document.getElementById('final-review-history');
          if (!box) return;   // painel já fechado
          box.innerHTML = todos.slice().reverse().map(function (l) { return window._linhaDoHistorico(l); }).join('');
        });
      }
    } catch (_hErr) { /* a cauda já está na tela; log completo é melhoria, não requisito */ }
};


// v2.7.82: Sortear MANUAL num torneio de SORTEIO AUTOMÁTICO. O botão fica omitido
// por padrão (o auto-draw é o responsável), mas o organizador pode forçar o sorteio
// na mão — ex.: auto-draw sem data agendada. Confirma avisando que é auto-draw, e
// que o automático segue valendo pras próximas rodadas. Não é dev-only.
window._confirmManualAutoDraw = function (tId) {
    var t = window.AppStore.tournaments.find(function (tour) { return tour.id.toString() === tId.toString(); });
    if (!t) return;
    var _hasDraw = (Array.isArray(t.rounds) && t.rounds.length > 0) ||
        (Array.isArray(t.matches) && t.matches.length > 0) ||
        (Array.isArray(t.groups) && t.groups.length > 0);
    // SEM sorteio ainda → é o SORTEIO INICIAL (não "rodada extra").
    if (!_hasDraw) {
        if (typeof showConfirmDialog !== 'function') { window.generateDrawFunction(tId); return; }
        showConfirmDialog('🎲 Sortear agora?', 'Fazer o sorteio inicial <b>manualmente</b> agora?', function () { if (typeof window.generateDrawFunction === 'function') window.generateDrawFunction(tId); }, null, { type: 'warning', confirmText: 'Sortear agora', cancelText: 'Cancelar' });
        return;
    }
    // v4.1.79: "Rodada Extra" NÃO avança de fase (quem avança é "Avançar de Fase" →
    // _advanceMultiPhase) e NÃO re-sorteia (generateDrawFunction re-sortearia). Gera mais
    // UMA rodada na FASE ATUAL via _generateExtraRound (a fase passa de N pra N+1 rodadas).
    if (typeof showConfirmDialog !== 'function') { window._generateExtraRound(tId); return; }
    var _isMP = window._isMultiPhase && window._isMultiPhase(t);
    var _msg = _isMP
        ? 'Isto gera <b>mais uma rodada</b> (rodada extra) na <b>fase atual</b> — no mesmo formato das outras rodadas dela. A próxima fase <b>fica adiada</b>: você precisa terminar esta rodada nova pra os resultados contarem na classificação. Confirmar?'
        : 'Isto gera <b>mais uma rodada</b> no mesmo formato das anteriores. Confirmar?';
    showConfirmDialog(
        '🎲 Gerar rodada extra?',
        _msg,
        function () { window._generateExtraRound(tId); },
        null,
        { type: 'warning', confirmText: 'Gerar rodada extra', cancelText: 'Cancelar' }
    );
};

// Gera UMA rodada extra na FASE ATUAL (Liga/Suíço/Rei-Rainha incremental) via o motor
// canônico _generateNextRound (mesmo do fecho de rodada e do autoDraw) + persiste + navega.
// Guarda: torneio no modelo ANTIGO (fase Rei/Rainha de rodada única em t.matches, t.rounds
// vazio) NÃO pode ganhar rodada extra sem re-sortear — gerar em t.rounds criaria um storage
// paralelo invisível. Nesse caso avisa pra re-sortear (o sorteio novo nasce league/multi-rodada).
function _extraRoundRng(seed) {
    // Pequeno PRNG estável: a transação pode reexecutar, mas o mesmo clique precisa
    // chegar exatamente ao mesmo pareamento. Não é segurança criptográfica; só fixa
    // o sorteio dentro de uma intenção já autorizada pelo organizador.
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

window._generateExtraRound = function (tId) {
    var t = window._findTournamentById ? window._findTournamentById(tId) : (window.AppStore.tournaments || []).find(function (x) { return String(x.id) === String(tId); });
    if (!t) return;
    if (t.superEight === true && t.superEightDrawMode === 'single') {
        if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
        return;
    }
    if (typeof window._generateNextRound !== 'function') { if (typeof showNotification === 'function') showNotification('Indisponível', 'Motor de rodadas não carregado.', 'warning'); return; }
    var _cur = t.currentPhaseIndex || 0;
    var _phaseMonarchInMatches = (t.rounds || []).length === 0 &&
        (t.matches || []).some(function (m) { return m && m.isMonarch && (m.phaseIndex || 0) === _cur; });
    if (_phaseMonarchInMatches) {
        if (typeof showAlertDialog === 'function') showAlertDialog('Re-sorteie pra habilitar rodadas extras',
            'Esta fase foi sorteada no modelo antigo (rodada única). Pra ter rodadas extras, <b>re-sorteie o torneio</b> — o novo sorteio nasce em Pontos Corridos multi-rodada e aí "Rodada Extra" funciona.', null, { type: 'warning' });
        if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
        return;
    }
    var _expectedRound = (t.rounds || []).reduce(function(mx, round) { return Math.max(mx, (round && round.round) || 0); }, 0) + 1;
    var _intentTs = Date.now();
    if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') {
        if (typeof showNotification === 'function') showNotification('Rodada extra não salva', 'Atualize o aplicativo e tente novamente.', 'error');
        return;
    }
    window.FirestoreDB._callFn('generateExtraTournamentRound', { tournamentId: tId, expectedRound: _expectedRound, intentTs: _intentTs }).then(function(result) {
        if (!result || !result.changed) {
            if (typeof showNotification === 'function') showNotification('Rodada extra não gerada', 'A chave mudou em outro aparelho. Atualize e tente novamente.', 'warning');
            return;
        }
        // Reflete o documento canônico antes de montar a mensagem individual da rodada nova.
        if (result.tournament && typeof window._applyCFTournament === 'function') window._applyCFTournament(tId, result.tournament);
        var notifiedTournament = (typeof window._findTournamentById === 'function' && window._findTournamentById(tId)) || t;
        window.location.hash = '#bracket/' + tId;
        setTimeout(function () {
            if (typeof showNotification === 'function') showNotification('Rodada extra gerada', 'Rodada ' + _expectedRound + ' com ' + (result.matchCount || 0) + ' jogo(s).', 'success');
            // Preserva o aviso individual que existia antes da migração da escrita para a CF.
            if (typeof window._notifyDrawPersonalized === 'function') {
                try { window._notifyDrawPersonalized(notifiedTournament, tId, { type: 'new_round', roundIndex: _expectedRound - 1 }); } catch (e) {}
            }
        }, 140);
    }).catch(function(e) {
        if (typeof showNotification === 'function') showNotification('Rodada extra não gerada', (e && e.message) || 'Tente novamente.', 'error');
    });
};

// Monta a cfg da fase 0 (índice 0) a partir do torneio — a inscrição é a ENTRADA da
// fase (source.type='enrollment'). Os eixos (modo de sorteio, cabeças, categoria, pot-2,
// cadência) viram propriedades da cfg que o motor único (generatePhase) honra. Rei/Rainha
// é MODO (drawMode/reiRainha), não formato.
window._buildPhase0Cfg = function (t) {
    var phase0 = ((t && t.phases) || [])[0] || null;
    var projectedNoPhase = null;
    if (phase0) {
        if (!window._phasesEngine || typeof window._phasesEngine.projectPhaseCfg !== 'function') {
            throw new Error('Motor de fases indisponível; sorteio não iniciado.');
        }
        phase0 = window._phasesEngine.projectPhaseCfg(phase0, t, 0);
    } else {
        if (!window.FORMAT2 || typeof window.FORMAT2.projectLegacyPhases !== 'function') {
            throw new Error('Tradutor de fases indisponível; sorteio não iniciado.');
        }
        var synthesized = window.FORMAT2.projectLegacyPhases(t);
        projectedNoPhase = synthesized && synthesized.phases && synthesized.phases[0];
        if (!projectedNoPhase || !window._phasesEngine || typeof window._phasesEngine.classifyPhaseFormat !== 'function') {
            throw new Error('Configuração de fase indisponível; sorteio não iniciado.');
        }
        window._phasesEngine.classifyPhaseFormat(projectedNoPhase);
        phase0 = projectedNoPhase;
    }
    var fmt = (phase0 && phase0.format) || t.format || 'Eliminatórias Simples';
    var code;
    // A projeção acima é obrigatória mesmo sem phases[]. Os rótulos antigos não
    // podem reclassificar uma fase depois que o domínio foi resolvido.
    if (phase0 && phase0.kind === 'classification') {
        code = (phase0.classification && phase0.classification.structure === 'groups') ? 'grupos_mata' : 'liga';
    } else if (phase0 && phase0.kind === 'elimination') {
        code = (phase0.elimination && phase0.elimination.bracketType === 'double') ? 'elim_dupla' : 'elim_simples';
    } else throw new Error('Domínio da fase inicial inválido; sorteio não iniciado.');
    var phaseDrawMode = phase0 && phase0.drawMode;
    var rei = (phase0 && phase0.reiRainha === true) || phaseDrawMode === 'rei_rainha'
        || (t.drawMode === 'rei_rainha') || (t.ligaRoundFormat === 'rei_rainha')
        || (!(t.rulesContractVersion >= 2) && /Rei|Rainha/i.test(fmt));
    var cfg = {
        format: fmt, formatCode: code,
        kind: phase0.kind,
        classification: phase0.kind === 'classification' ? Object.assign({}, phase0.classification) : undefined,
        elimination: phase0.kind === 'elimination' ? Object.assign({}, phase0.elimination) : undefined,
        /* ⛔⛔ A POLÍTICA DA CHAVE ENTRA AQUI, E ESTE É O CAMINHO MAIS IMPORTANTE DE TODOS: a fase 0 é
         * o SORTEIO INICIAL. Achado na 3ª revisão do plano do bloco 7 — eu já havia consertado o
         * adapter, as chaves por linha e o recálculo do tardio, e a fase 0 tinha ficado. Sem esta
         * linha, escolher `bye` ou `sobra_unica` não mudava NADA no sorteio do torneio; mudaria só
         * em recálculo e em fase posterior, o que é pior que não funcionar — funcionaria pela metade.
         * ⚠️ A Cloud Function do sorteio monta esta MESMA cfg pelo vendor. Um caminho só.
         * [[feedback_enumerar_todos_os_caminhos_antes_de_dar_por_pronto]] */
        politicaDaChave: (phase0 && phase0.politicaDaChave) || t.politicaDaChave || null,
        drawMode: phaseDrawMode || t.drawMode || (rei ? 'rei_rainha' : 'sorteio'),
        reiRainha: rei,
        superEight: !!(phase0 && phase0.superEight === true),
        gruposCount: parseInt((phase0 && phase0.gruposCount) != null ? phase0.gruposCount : t.gruposCount, 10) || 4,
        groupFormation: (phase0 && phase0.groupFormation) || (t.fmt2 && t.fmt2.groupFormation) || undefined,
        gruposClassified: parseInt((phase0 && phase0.gruposClassified) != null ? phase0.gruposClassified : t.gruposClassified, 10) || 2,
        gruposEqualOnly: (phase0 && phase0.gruposEqualOnly) === true || t.gruposEqualOnly === true,
        // Time representado é uma camada sobre as duplas/categorias. A fase 0 precisa
        // receber a mesma configuração gravada no torneio; sem ela o sorteio do servidor
        // respeitaria o toggle e o caminho legado da tela redesenharia confrontos internos.
        // A configuração pode pertencer ao torneio inteiro ou à primeira fase
        // de uma estrutura multifase. O servidor executa esta mesma função
        // vendorada: a fonte precisa ser idêntica ao modal de pré-sorteio.
        // A mesma resolução do modal e da Cloud Function: uma cópia parcial no
        // topo não pode ocultar o plano completo guardado na fase inicial.
        teamCompetition: (window.ScoreplaceTeamCompetition && window.ScoreplaceTeamCompetition.configurationForTournament
          ? window.ScoreplaceTeamCompetition.configurationForTournament(t)
          : (t.teamCompetition || ((t.phases || [])[0] || {}).teamCompetition || null)),
        teamSize: parseInt(t.teamSize, 10) || 1,
        // Elim: cabeças VIP SEMPRE sobem ao topo (recebem os BYEs = "VIP folga"). Grupos:
        // só quando o organizador liga o toggle (gruposSeedVip → espalha pelos grupos).
        seedVip: (code === 'elim_simples' || code === 'elim_dupla') ? true : !!t.gruposSeedVip,
        seedCategory: !!t.gruposSeedCategory,
        // RESOLUÇÃO AUTOMÁTICA (planilha do dono): em Dupla Eliminatória fora de pow2, a lógica
        // escolhe bye (pad pra cima) OU play-in (reduz pra baixo) pela de MENOS intervenções —
        // não pergunta ao organizador. Overrides explícitos de OUTRA natureza (swiss/exclusion/
        // standby) são respeitados. Ver _autoP2Resolution / project_bye_rep_auto_resolution.
        bracketResolution: (function () {
            var pr = t.p2Resolution || 'bye';
            if ((code === 'elim_dupla' || code === 'elim_simples') && (pr === 'bye' || pr === 'playin') && typeof window._autoP2Resolution === 'function') return window._autoP2Resolution(t);
            return pr;
        })(),
        thirdPlace: true,   // 3º lugar sempre — não é opcional [[project_third_place_always]]
        categories: (Array.isArray(t.combinedCategories) && t.combinedCategories.length) ? t.combinedCategories.slice() : null,
        source: { type: 'enrollment' }
    };
    if (code === 'liga') cfg.ligaCadence = ((phase0 && phase0.ligaDrawMode) || t.ligaDrawMode) === 'round_robin' ? 'round_robin' : 'incremental';
    // v4.4.x: ida-e-volta em Fase de Grupos (tabela única de duplas fixas) — propaga o
    // turnos pro genGroupsFromPool. Ausente/ida = single-RR (legado). Ver format2.
    if (code === 'grupos_mata') {
        if (phase0 && phase0.turnos != null) {
            // A fase explícita vence o intent, mas volta só é válida em tabela
            // única. Uma fase legada residual não pode divergir do editor.
            cfg.turnos = phase0.turnos === 'ida_volta' && cfg.gruposCount === 1 ? 'ida_volta' : 'ida';
        } else if (t.fmt2) {
            if (!window.FORMAT2 || typeof window.FORMAT2.normalize !== 'function' || typeof window.FORMAT2.resolveTurnos !== 'function') {
                throw new Error('Configuração de turnos indisponível; sorteio não iniciado.');
            }
            var intent = window.FORMAT2.normalize(t.fmt2, t.sport);
            var resolved = window.FORMAT2.resolveTurnos(intent, Array.isArray(t.participants) ? t.participants.length : undefined);
            // Sem fase explícita, a mesma configuração que o editor mostra define
            // tanto grupos quanto turnos; um contador legado não divide a decisão.
            if (resolved.groups != null) cfg.gruposCount = resolved.groups;
            cfg.turnos = resolved.turnos;
        } else {
            cfg.turnos = (t.turnos === 'ida_volta' || parseInt((phase0 && phase0.ligaTurnos) != null ? phase0.ligaTurnos : t.ligaTurnos, 10) === 2) ? 'ida_volta' : 'ida';
        }
    }
    return cfg;
};

// O commit local do sorteio inicial não tinha chamadores; drawRound é a autoridade.

// ── CHAMADA DA CF drawRound — fetch() DIRETO, sem o SDK ──────────────────────────────
// POR QUE NÃO httpsCallable (custou um teste real na staging): o SDK compat monta o
// "contexto" da chamada ANTES de enviar — auth token, App Check e o token de
// Instance-ID/FCM. Com o usuário LOGADO o FCM já está inicializado, o SDK pede o token
// de messaging, isso estoura ("Messaging: A problem occurred while subscribing the user
// to FCM…") e a promise REJEITA sem a requisição sair: a CF nunca é tocada e o usuário vê
// um erro de push no lugar do sorteio. Deslogado o SDK pula esse passo — por isso o teste
// anônimo passava e o do organizador não.
// Este projeto JÁ foi mordido por isso: v1.0.40 filtrou o ruído "Messaging:" no login
// e a v1.3.86 trocou httpsCallable por fetch() direto pelo MESMO motivo. Filtrar não basta
// — a chamada nem sai. Aqui falamos o protocolo callable na mão: POST {data}, resposta
// {result} ou {error:{status,message}}.
// projectId vem do app, NUNCA hardcodado. O motivo original era o staging (2º projeto,
// deletado em 19/jul/2026) — mas a regra fica, e por um motivo que segue VIVO: ler de
// fb.app().options é também o teste de que o SDK inicializou. Hardcodar faz a chamada
// SAIR mesmo com o app morto — POST sem token pra uma CF que vai recusar, e o usuário
// vê "permissão negada" no lugar de "app não inicializado". O `if (!pid)` abaixo é o
// que transforma isso num erro honesto; ele só existe porque o pid é derivado.
window._callDrawRound = function (payload) {
    return window._callCF('drawRound', payload,
        { unauth: 'Entre na sua conta pra sortear.', falha: 'Falha no sorteio' });
};

// A configuração completa de uma abertura estruturada já é a ordem dos jogos.
// Um único efeito por sessão pede ao servidor para materializar os cards reais.
window._structuredOpeningPreparation = window._structuredOpeningPreparation || {};
window._prepareStructuredOpeningOnce = function (tId, explicit) {
    var t = window._findTournamentById && window._findTournamentById(tId);
    if (!t || !window._souOrganizador || !window._souOrganizador(t) ||
        !window._autoStructuredOpeningEligible || !window._autoStructuredOpeningEligible(t) ||
        !window._elencoCarregado || !window._elencoCarregado(t) ||
        [t.matches,t.rounds,t.groups].some(function(rows) { return Array.isArray(rows) && rows.length; })) return;
    var key='sp_structured_opening_attempt_'+String(tId);
    var state=window._structuredOpeningPreparation[String(tId)];
    if (state && state.pending) return;
    if (!explicit) {
        try { if (sessionStorage.getItem(key)) return; } catch (_) { if (state) return; }
    }
    var operationId=window.crypto && typeof window.crypto.randomUUID==='function' ? window.crypto.randomUUID() : null;
    if (!operationId) {
        window._structuredOpeningPreparation[String(tId)]={error:'Este dispositivo não conseguiu iniciar a preparação dos jogos.'};
        return;
    }
    try { sessionStorage.setItem(key,operationId); } catch (_) {}
    window._structuredOpeningPreparation[String(tId)]={pending:true};
    window._callDrawRound({tournamentId:String(tId),sandbox:!!(window.FirestoreDB && window.FirestoreDB._ehSandbox && window.FirestoreDB._ehSandbox(tId)),
        autoStructured:true,operationId:operationId}).then(function(response) {
        if (!response || !response.data || response.data.ok !== true) throw new Error('O servidor não confirmou os jogos.');
        window._structuredOpeningPreparation[String(tId)]={ready:true};
        if (typeof window._ensureTournamentLoaded==='function') {
            window._ensureTournamentLoaded(tId,function() {
                var container=document.getElementById('view-container');
                if (container && window.location.hash.split('?')[0]==='#tournaments/'+encodeURIComponent(String(tId))) {
                    var y=window.scrollY;
                    renderTournaments(container,tId);
                    window.scrollTo(0,y);
                }
            },true);
        }
    }).catch(function(error) {
        var message=String(error && error.message || 'Não foi possível preparar os jogos.');
        window._structuredOpeningPreparation[String(tId)]={error:message};
        if (typeof window.showNotification==='function') window.showNotification('Jogos não preparados',message,'error');
        var container=document.getElementById('view-container');
        if (container && window.location.hash.split('?')[0]==='#tournaments/'+encodeURIComponent(String(tId))) {
            var y=window.scrollY;
            renderTournaments(container,tId);
            window.scrollTo(0,y);
        }
    });
};

// Espelha _callDrawRound (mesmo transporte callable via fetch direto) pro FECHO de rodada Suíço
// na CF `closeRound`. Ver project_draw_canonization_cf_phase23_deferred.
window._callCloseRound = function (payload) {
    return window._callCF('closeRound', payload,
        { unauth: 'Entre na sua conta.', falha: 'Falha no fecho de rodada' });
};

// ── Chamador GENÉRICO de CF callable (v1.7) ──────────────────────────────────────────
// Mesmo transporte dos _callDrawRound/_callCloseRound acima (fetch direto no endpoint
// callable), com o nome da função como parâmetro. Nasceu porque a v1.7 precisava do
// TERCEIRO clone do mesmo bloco — o quarto seria indefensável.
// Os dois de cima NÃO foram migrados de propósito nesta leva: são o caminho quente do
// sorteio e do fecho de rodada, já batidos em produção, e trocar o transporte deles
// junto com a estreia do resultado misturaria dois riscos. Migração é faxina posterior.
/* ⛔⛔ ISTO É CASCA — A IMPLEMENTAÇÃO MORA EM `js/firebase-db.js`. (24/set/2026)
 *
 * 🔴 NÃO TRAGA A IMPLEMENTAÇÃO DE VOLTA PRA CÁ. Em 2.3.95 eu fiz o contrário — pus a casa
 * aqui e o `FirestoreDB._callFn` passou a depender deste arquivo. Resultado: TODA chamada de
 * servidor do FirestoreDB passou a depender de uma VIEW carregar, e a tela de INSCRITOS
 * quebrou (`getTournamentEnrollmentProfiles` é o que a abre). Neste projeto script chega
 * TRUNCADO — está medido no Sentry e documentado no `index.html` ("JS QUE CHEGOU PELA
 * METADE") —, então "o arquivo sempre estará lá" é falso.
 * ⇒ A casa é o arquivo que carrega PRIMEIRO e é INDISPENSÁVEL: `js/firebase-db.js`.
 *
 * ⚠️ CONTRATO: `_callFn` devolve o resultado CRU; esta casca ENVELOPA em `{data}`, porque é
 * assim que os 52 chamadores de `_callCF` leem. Não normalize os dois — quebra um dos lados.
 * `msgs` aceita STRING (a forma dos 52 chamadores: é a mensagem de "sem login") ou objeto
 * `{unauth, naoInicializado, falha}`; os defaults abaixo são os desta casca.
 *
 * A marca impede recursão com um firebase-db.js antigo. Nessa condição a casca
 * falha fechada e pede atualização; não existe segunda rota para a operação. */
window._callCF = function (fnName, payload, msgs) {
    msgs = (typeof msgs === 'string') ? { unauth: msgs } : (msgs || {});
    var _m = {
        unauth: msgs.unauth || 'Entre na sua conta.',
        naoInicializado: msgs.naoInicializado || 'App não inicializado.',
        falha: msgs.falha || ('Falha em ' + fnName),
    };
    var DB = window.FirestoreDB;
    /* ⛔ CACHE HÍBRIDO: uma aba velha pode ter este arquivo NOVO e o firebase-db VELHO (ou o
     * contrário). O marcador é o que prova que a casa existe mesmo — sem ele, a casca
     * chamaria a si própria e entraria em recursão. Ver tests/pontos-frageis.js. */
    if (DB && DB._callFnMarca === 'callfn-canonico-v1' && typeof DB._callFn === 'function') {
        return DB._callFn(fnName, payload, _m).then(function (r) { return { data: r }; });
    }
    return Promise.reject(Object.assign(new Error('Atualize o aplicativo para usar o torneio.'), { code: 'functions/failed-precondition', atualizacao: true }));
};

// v1.7: lançamento de placar pela CF `applyMatchResult` (authz server-side: resultEntry
// por fase, lado do jogador por uid, fase da negociação). NÃO é caminho exclusivo — o
// commitResultTx cai no caminho local se isto falhar por qualquer motivo.
window._callApplyMatchResult = function (payload) {
    return window._callCF('applyMatchResult', payload, 'Entre na sua conta pra lançar o placar.');
};

// v1.3.75: CF-only da INTEGRAÇÃO TARDIA — o cliente só DISPARA; a CF `integrateLateEntries`
// roda o motor (createExtraGames/rebuild/repFill/monarch) na transação e persiste. Espelha
// _callDrawRound/_callCloseRound (mesmo transporte callable via fetch). Retorna {changed,...}.
// Regra do dono: "nada de cálculo de chave no client-side". Ver [[feedback_draw_is_cf_only]].
window._callIntegrateLate = function (payload) {
    var fb = window.firebase;
    var user = fb && fb.auth && fb.auth().currentUser;
    if (!user) return Promise.reject(Object.assign(new Error('Entre na sua conta.'), { code: 'functions/unauthenticated' }));
    var pid = '';
    try { pid = fb.app().options.projectId; } catch (e) {}
    if (!pid) return Promise.reject(Object.assign(new Error('App não inicializado.'), { code: 'functions/internal' }));
    var url = 'https://us-central1-' + pid + '.cloudfunctions.net/integrateLateEntries';
    // v1.5.2: TIMEOUT. `fetch` sem timeout pode ficar pendurado pra sempre (celular na quadra, 4G
    // caindo, aba em segundo plano) — e o chamador marca "em voo" antes de disparar. Sem teto, a
    // trava nunca era liberada e TODA marcação de presença seguinte virava no-op silencioso.
    var _ctl = (typeof AbortController === 'function') ? new AbortController() : null;
    var _tmo = setTimeout(function () { try { _ctl && _ctl.abort(); } catch (e) {} }, 25000);
    var _clear = function (v) { clearTimeout(_tmo); return v; };
    return user.getIdToken().then(function (tok) {
        return fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
            body: JSON.stringify({ data: payload }),
            signal: _ctl ? _ctl.signal : undefined
        });
    }).then(_clear, function (e) { _clear(); throw e; }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
            if (j && j.error) {
                var st = String(j.error.status || '').toLowerCase().replace(/_/g, '-');
                throw Object.assign(new Error(j.error.message || 'Falha na integração'), { code: 'functions/' + (st || 'internal') });
            }
            if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { code: 'functions/internal' });
            return { data: (j && j.result) || {} };
        });
    });
};

// v1.3.75: DISPARO da integração tardia (CF-only). O cliente NÃO computa a chave — só chama a CF
// quando há algo na lista de espera, com guard anti-spam (in-flight + assinatura do estado). A CF
// integra na transação e persiste; o onSnapshot re-renderiza. Idempotente: changed=false não
// re-dispara o mesmo estado. Ver [[feedback_draw_is_cf_only]].
// Espelha o doc AUTORITATIVO que uma CF (integrateLateEntries/formLatePair/splitLatePair/...)
// devolve no AppStore local e re-renderiza AGORA — o cânone CF-only: a CF muta+persiste, o cliente
// só REFLETE (não espera onSnapshot). Sem isto a UI ficava stale até o reload. [[project_formed_pair_roster_orphan]]
window._applyCFTournament = function (tId, doc) {
    if (!doc || !window.AppStore || !Array.isArray(window.AppStore.tournaments)) return;
    try {
        doc.id = String(tId);
        // Reserva genérica vive fora de registrations, pois ainda não é inscrição.
        // Toda resposta da Function precisa, mesmo assim, expô-la no elenco de leitura
        // usado por contadores e pela Análise. Não depender do próximo onSnapshot evita
        // a tela antiga após clicar em "Adicionar vagas".
        var _seenReservations = {};
        var _roster = Array.isArray(doc.participants) ? doc.participants : [];
        _roster.forEach(function (entry) {
          var key = String(entry && entry.manualParticipantId || '').trim();
          if (key) _seenReservations[key] = true;
        });
        (Array.isArray(doc.placeholderReservations) ? doc.placeholderReservations : []).forEach(function (entry) {
          if (!entry || entry.isPlaceholder !== true) return;
          var manualId = String(entry.manualParticipantId || '').trim();
          var name = String(entry.displayName || entry.name || '').trim();
          if (!manualId || !name || _seenReservations[manualId]) return;
          _seenReservations[manualId] = true;
          _roster.push({ name: name, displayName: name, manualParticipantId: manualId, isPlaceholder: true,
            genericPlaceholderReservation: entry.genericPlaceholderReservation === true,
            ...(entry.categoryId ? { categoryId:entry.categoryId, category:entry.category,
              categories:Array.isArray(entry.categories) ? entry.categories : [entry.category].filter(Boolean) } : {}) });
        });
        doc.participants = _roster;
        var _list = window.AppStore.tournaments, _i = -1;
        for (var _k = 0; _k < _list.length; _k++) { if (String(_list[_k].id) === String(tId)) { _i = _k; break; } }
        // v1.3.145: guarda a presença LOCAL antes de trocar o objeto — o doc da CF pode ter sido
        // LIDO antes das últimas marcações e sobrescreveria (contador regredindo).
        var _prevT = (_i !== -1) ? _list[_i] : null;
        if (_prevT && typeof window._mergePresenceNoRegress === 'function') {
          try { window._mergePresenceNoRegress(_prevT, doc); } catch (e) {}
        }
        if (_i !== -1) _list[_i] = doc; else _list.push(doc);
        // v1.3.139 (dono: "Presentes chega em 24, cai e dá pulinhos"): trocar o torneio inteiro pelo
        // doc da CF JOGA FORA a presença otimista que o organizador acabou de marcar, quando a CF leu
        // o doc ANTES do write da presença landar (devolve checkedIn VELHO) → o contador REGRIDE e
        // volta quando o snapshot real chega = o "pulinho". O listener do Firestore já se defende
        // disso reaplicando as INTENÇÕES pendentes (_reapplyPendingPresence, v1.3.82); o caminho da CF
        // não passava por essa camada. Agora passa — MESMA defesa, caminho único. A intenção expira
        // (~15s) e é dropada assim que o doc já a reflete, então não gruda nem inventa presença de
        // terceiros. Ver [[project_concurrency_safe_saves]].
        if (typeof window._reapplyPendingPresence === 'function') { try { window._reapplyPendingPresence(_list); } catch (e) {} }
        if (typeof window._hydrateMonarchGroups === 'function') { try { window._hydrateMonarchGroups(doc); } catch (e) {} }
        // v1.5.13: CURA no MESMO tick em que o doc da CF chega. A cura de rótulo já existia,
        // mas rodava 1× por sessão AO ABRIR a chave — e o slot cru ("#10", entrada só-uid)
        // nasce DEPOIS, quando o organizador forma a dupla e a CF grava. Resultado medido no
        // torneio ao vivo: ele formava a dupla e continuava vendo "#10" até recarregar a
        // página. Aqui é síncrono (idempotente) + a busca de perfis que faltam em seguida.
        if (typeof window._stampMissingMatchUids === 'function') { try { window._stampMissingMatchUids(doc); } catch (e) {} }
    } catch (e) {}
    if (typeof window._healOrphanLabels === 'function') {
        try {
            window._healOrphanLabels(doc).then(function (n) {
                if (n > 0 && typeof window._rerenderBracket === 'function') window._rerenderBracket(tId);
            });
        } catch (e) {}
    }
    // A resposta de uma mutação não pode escolher uma tela diferente da rota atual.
    // Antes este caminho chamava `_rerenderBracket` sempre; ao adicionar placeholders
    // em #participants/<id>, a lista era substituída pela chave vazia e as vagas recém
    // criadas pareciam ter desaparecido. Cada rota repinta somente a sua própria visão.
    var _hashAfterCF = String((window.location && window.location.hash) || '');
    var _isParticipantsRoute = /^#participants\//.test(_hashAfterCF);
    var _isBracketRoute = /^#bracket\//.test(_hashAfterCF);
    var _isTournamentRoute = /^#tournaments\//.test(_hashAfterCF);
    if (_isParticipantsRoute && typeof window.renderParticipants === 'function') {
        try { window.renderParticipants(document.getElementById('view-container'), tId); } catch (e) {}
    } else if ((_isBracketRoute || (_isTournamentRoute && document.getElementById('inline-bracket-container'))) && typeof window._rerenderBracket === 'function') {
        try { window._rerenderBracket(tId); } catch (e) {}
    }
    if (typeof window._softRefreshView === 'function') { window._suppressSoftRefresh = false; try { window._softRefreshView(); } catch (e) {} }
};

window._lateIntegrateInflight = window._lateIntegrateInflight || {};
window._lateIntegrateLastSig = window._lateIntegrateLastSig || {};
window._lateIntegratePending = window._lateIntegratePending || {};
// v1.3.149 (dono: "presença continua pulando e regredindo depois de 24... instabilidade total"):
// DEBOUNCE. A integração era disparada 1× POR TOGGLE de presença de quem está na espera. Marcar 24
// pessoas = ~24 chamadas de CF, cada uma devolvendo o DOC INTEIRO que o cliente espelha
// (_applyCFTournament) e re-renderiza. Resultado: enxurrada de docs (alguns lidos ANTES das últimas
// marcações) + re-render em cima de re-render = cor mudando, presença sumindo e voltando.
// Agora as marcações em rajada COALESCEM numa única chamada depois que o organizador para de mexer.
// Quem precisa de resposta imediata (formar dupla, ligar "aceitar entradas") passa opts.immediate.
window._lateIntegrateDebounce = window._lateIntegrateDebounce || {};
window._LATE_INTEGRATE_DEBOUNCE_MS = 2500;
window._triggerLateIntegration = function (t, opts) {
    opts = opts || {};
    if (!t || !t.id) return;
    var tId = String(t.id);
    if (opts.debounce && !opts.immediate) {
        clearTimeout(window._lateIntegrateDebounce[tId]);
        window._lateIntegrateDebounce[tId] = setTimeout(function () {
            window._lateIntegrateDebounce[tId] = null;
            var _fresh = (typeof window._findTournamentById === 'function') ? window._findTournamentById(tId) : t;
            var _o = {}; for (var k in opts) if (opts.hasOwnProperty(k)) _o[k] = opts[k];
            _o.debounce = false;
            window._triggerLateIntegration(_fresh || t, _o);
        }, window._LATE_INTEGRATE_DEBOUNCE_MS);
        return;
    }
    clearTimeout(window._lateIntegrateDebounce[tId]);
    window._lateIntegrateDebounce[tId] = null;
    // v1.5.2 (dono, torneio AO VIVO 25/jul — "marquei presença do Max e da Cátia e não gerou jogo"):
    // o disparo NUNCA pode ser ENGOLIDO. Antes, com uma chamada em voo o gatilho simplesmente
    // RETORNAVA — e não havia NADA que tentasse de novo: a pessoa ficava presente, fora da chave,
    // pra sempre. No doc real a chave só faltava o `integrateLateEntries` rodar (o motor coloca a
    // dupla — verificado contra o doc de produção); o que faltou foi a CHAMADA. Agora o pedido é
    // ENFILEIRADO e re-disparado assim que a chamada em voo termina. Ver [[project_late_dupla_fills_awaiting_slot]].
    if (window._lateIntegrateInflight[tId]) {
        var _prev = window._lateIntegratePending[tId] || {};
        var _mrg = {}; for (var _pk in _prev) if (_prev.hasOwnProperty(_pk)) _mrg[_pk] = _prev[_pk];
        for (var _ok in opts) if (opts.hasOwnProperty(_ok)) _mrg[_ok] = opts[_ok];
        _mrg.debounce = false;
        window._lateIntegratePending[tId] = _mrg;
        return;
    }
    // só dispara quando há gente na espera (senão não há o que integrar) — EXCETO com force, que é o
    // caso da DUPLA FORMADA pós-sorteio: ela entra em participants (não na espera), então não há nada
    // na waitlist, mas a CF ainda precisa rodar pra detectar o órfão de roster e re-sortear.
    var wl = (typeof window._getWaitlist === 'function') ? window._getWaitlist(t)
        : (t.standbyParticipants || []).concat(t.waitlist || []);
    if ((!wl || !wl.length) && !opts.force) return;
    // assinatura do estado (espera + presença) → não re-dispara o MESMO estado (evita loop/spam)
    var _nm = function (p) { return (typeof p === 'string') ? p : (p && (p.displayName || p.name || p.uid)) || ''; };
    var sig = wl.map(_nm).sort().join('|') + '#' + Object.keys(window._presencaViva(t)).sort().join(',');
    if (!opts.force && window._lateIntegrateLastSig[tId] === sig) return;
    window._lateIntegrateInflight[tId] = true;
    // v1.5.2: LIBERA a trava e roda o pedido ENFILEIRADO (se houver). Chamado nos DOIS desfechos —
    // sucesso e erro — para que a trava jamais fique presa (era o que deixava todo toggle de
    // presença seguinte virar no-op silencioso).
    var _releaseLate = function () {
        window._lateIntegrateInflight[tId] = false;
        var _q = window._lateIntegratePending[tId];
        if (_q) {
            window._lateIntegratePending[tId] = null;
            var _ft = (typeof window._findTournamentById === 'function') ? window._findTournamentById(tId) : t;
            setTimeout(function () { window._triggerLateIntegration(_ft || t, _q); }, 0);
        }
    };
    window._callIntegrateLate({ tournamentId: tId }).then(function (res) {
        _releaseLate();
        window._lateIntegrateLastSig[tId] = sig;
        var d = (res && res.data) || {};
        if (window._dtrace) window._dtrace('integrateLate:done', { v: (window.SCOREPLACE_VERSION || '?'), changed: d.changed, extra: d.extra, duplas: d.duplas, monarch: d.monarch, repfill: d.repfill, placed: d.placed, wlClean: d.wlClean, reason: d.reason });
        // RAIZ da "gambiarra" (dono, console): a CF INTEGRA a dupla e PERSISTE (changed:true), mas o
        // AppStore LOCAL nunca era atualizado com o doc que a CF devolve → a UI ficava STALE até um
        // reload ("a dupla só entra na próxima versão"). E o Desfazer não achava a dupla porque a CF
        // já a moveu de standby/waitlist pra participants, mas o card local (stale) ainda a mostrava
        // na espera. Fix: ESPELHA o doc autoritativo da CF no AppStore AGORA e re-renderiza a view.
        if (d.changed && d.tournament) window._applyCFTournament(tId, d.tournament);
        var _novos = (d.extra || 0) + (d.duplas || 0) + (d.monarch || 0) + (d.repfill || 0) + (d.placed || 0);
        if (_novos > 0 && typeof showNotification !== 'undefined') {
            showNotification('⚡ Tardios na chave', 'A dupla entrou na chave.', 'info');
        }
        // CHAVE CHEIA — o tardio ficou de fora e o organizador PRECISA saber.
        // Regra do dono (25/jul): confronto já publicado é intocável. Numa chave em
        // potência de 2 exata não há vaga, e encaixar mais um só seria possível
        // redesenhando tudo — que é justamente o desastre do torneio de casais
        // ("era pra entrarem no jogo 7 sem mudar nenhum dos demais 6"). Então em vez
        // de entrar torto, ele espera — e a tela diz o que falta pra abrir jogo novo.
        // Sem este aviso o organizador vê "marquei presença e não aconteceu nada",
        // que é literalmente o bug que originou toda esta migração.
        var _rec = Array.isArray(d.recusas) ? d.recusas : [];
        if (_rec.length && typeof showNotification !== 'undefined') {
            // Uma mensagem por MOTIVO. O organizador precisa saber o que fazer, não o
            // código do erro — e qualquer recusa sem mensagem vira "marquei presença e
            // não aconteceu nada", que é o bug que originou toda esta migração.
            var _textos = {
                'falta-par': ['⏳ Falta 1 pra abrir o jogo',
                    'A chave está cheia. Com mais 1 inscrição os dois entram juntos num jogo novo, sem mexer em nenhum confronto já publicado.'],
                'confronto-publicado-mudaria': ['⏳ Chave cheia — entrada na espera',
                    'Incluir agora mudaria confrontos que já foram publicados, então ninguém entrou. Pra incluir mesmo assim, refaça o sorteio.'],
                'crescimento-dupla-nao-implementado': ['⏳ Chave cheia — entrada na espera',
                    'Nesta Dupla Eliminatória a chave está cheia e ainda não é possível abrir jogo novo sem re-sortear. A inscrição segue na espera.'],
                'chave-legada-sem-coordenada': ['⏳ Chave antiga — entrada na espera',
                    'Esta chave foi sorteada por uma versão anterior e não pode ser recalculada sem mudar os confrontos. A inscrição segue na espera.'],
                'chave-legada-sem-seeds': ['⏳ Chave antiga — entrada na espera',
                    'Esta chave não guarda a semeadura do sorteio, então não dá pra incluir sem mudar os confrontos. A inscrição segue na espera.'],
                'pagamento-tardio-indisponivel': ['⏳ Inscrição na espera',
                    'Esta vaga exigiria cobrança após o sorteio. A inscrição continua na espera até existir um fluxo de pagamento tardio.'],
                'categoria-tardia-ambigua': ['⏳ Categoria precisa de revisão',
                    'A mesma pessoa aguarda em mais de uma categoria. A inscrição continua na espera para evitar colocação na chave errada.'],
                'dupla-tardia-incompleta': ['⏳ Dupla na espera',
                    'Um integrante da dupla não pode entrar agora. Ambos continuam na espera até a situação ser resolvida.'],
                'sem-vaga-ou-janela': ['⏳ Inscrição na espera',
                    'A entrada não coube na chave ou na janela atual e continua na lista de espera. Confira presença, janela e novos confrontos.']
            };
            var _vistos = {};
            _rec.forEach(function (r) {
                var k = r && r.motivo;
                if (!k || _vistos[k]) return;
                _vistos[k] = 1;
                var msg = _textos[k] || ['⏳ Entrada na espera',
                    'A inscrição não pôde entrar na chave agora (' + k + ') e segue na lista de espera.'];
                showNotification(msg[0], msg[1], 'warning');
            });
        }
    }).catch(function (e) {
        _releaseLate();
        if (window._dtrace) window._dtrace('integrateLate:ERR', { code: e && e.code, msg: e && e.message });
    });
};

// v1.3.97 (dono, "não travado, alterável durante a fase"): liga/desliga a ENTRADA TARDIA da fase
// ATUAL AO VIVO, sem re-sortear. O default do torneio é 'closed' (o dono não escolheu isso de
// propósito) → a integração tardia ficava bloqueada e marcar presença na dupla da espera não criava
// confronto. Este setter é o controle do organizador que o dono pediu: pode alternar durante a fase.
// Grava a fase corrente (multi-fase) E o top-level (fonte que _effectiveLateEnrollment lê). Ao LIGAR
// ('expand'), dispara a integração pra quem JÁ está presente na espera (entra na hora por repescagem).
// Ver [[project_late_enrollment_per_phase]] / [[feedback_open_by_default_consistency]].
window._setPhaseLateEnrollment = function (tId, mode) {
    var t = window._findTournamentById(tId);
    if (!t) return;
    if (mode !== 'expand' && mode !== 'closed' && mode !== 'standby') return;
    // L7: a aba transmite apenas o modo. A Function relê a fase corrente,
    // autoriza a organização e mantém fase/top-level coerentes na transação.
    if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
    var _done = window.FirestoreDB._callFn('setPhaseLateEnrollment', { tournamentId: tId, mode: mode });
    var _announce = function () {
        if (typeof showNotification !== 'function') return;
        if (mode === 'expand') showNotification('➕ Entradas tardias ABERTAS', 'Marque presença de quem está na espera — entra por repescagem (vs a definir).', 'success');
        else if (mode === 'closed') showNotification('🚫 Entradas tardias fechadas', 'A lista de espera não gera novos confrontos nesta fase.', 'info');
        else showNotification('⏸️ Suplentes apenas', 'A espera só substitui ausentes (W.O.), sem novos confrontos.', 'info');
    };
    // ao ABRIR, integra quem já está presente na espera (o dono já marcou a dupla → entra agora)
    var _fire = function () {
        try {
            var _ft = window._findTournamentById(tId) || t;
            if (mode === 'expand' && typeof window._triggerLateIntegration === 'function') {
                window._triggerLateIntegration(_ft, { force: true });
            }
            // re-render o painel pra refletir o novo estado do toggle
            if (typeof window._softRefreshView === 'function') { window._suppressSoftRefresh = false; window._softRefreshView(); }
        } catch (_e) {}
    };
    if (_done && typeof _done.then === 'function') {
        _done.then(function () { _announce(); _fire(); }).catch(function (e) {
            if (typeof showNotification === 'function') showNotification('Não foi possível atualizar entradas tardias', (e && e.message) || 'Tente novamente.', 'error');
        });
    } else { _announce(); _fire(); }
};

/* ── Pré-sorteio de competição por times ─────────────────────────────────────
 * A descoberta dos times e confrontos é parte do próprio sorteio. A grade
 * vem das inscrições canônicas: nunca da fotografia legada `inscritos`.
 * A confirmação é efêmera: não grava nem times nem confrontos no torneio. */
window._teamDrawReviewApproved = window._teamDrawReviewApproved || {};
window._showTeamCompetitionDrawReview = function (tId, opts) {
    opts = opts || {};
    var t = window._findTournamentById && window._findTournamentById(tId);
    if (!t) return false;
    if (t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint && !opts._canonicalRosterLoaded) {
      var rosterDb = window.FirestoreDB;
      if (!rosterDb || typeof rosterDb.loadCanonicalTournamentRoster !== 'function') return false;
      // ⛔ Mesmo que o AppStore pareça completo, uma reclassificação na Análise
      // pode ter ocorrido depois do snapshot. O sorteio relê sempre a fonte
      // canônica fresca; falha de rede não autoriza voltar ao espelho antigo.
      rosterDb.loadCanonicalTournamentRoster(tId).then(function (raw) {
        var roster = raw && raw.data && Array.isArray(raw.data.participants) ? raw.data : raw;
        if (!roster || !Array.isArray(roster.participants) ||
            Number(roster.registrationCount) !== Number(t.canonicalRegistrationMigration.registrationCount)) {
          throw new Error('Recibo e inscrições canônicas divergentes.');
        }
        var labels = {};
        (roster.categoryDefinitions || []).forEach(function (definition) {
          if (definition && definition.id && definition.label) labels[String(definition.id)] = String(definition.label);
        });
        t.participants = roster.participants.map(function (entry) {
          var copy = Object.assign({}, entry), label = labels[String(copy.categoryId || '')];
          if (label) { copy.category = label; copy.categories = [label]; }
          copy.originCategoryLabel = labels[String(copy.originCategoryId || '')] || '';
          return copy;
        });
        window._showTeamCompetitionDrawReview(tId, Object.assign({}, opts, { _canonicalRosterLoaded:true }));
      }).catch(function (error) {
        if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
        if (window.showNotification) window.showNotification('Sorteio bloqueado', (error && error.message) || 'Não foi possível confirmar o elenco canônico.', 'error');
      });
      return true;
    }
    var core = window.ScoreplaceTeamCompetition;
    var rawCompetition = core && core.configurationForTournament
      ? core.configurationForTournament(t)
      : (t.teamCompetition || ((t.phases || [])[0] || {}).teamCompetition);
    var cfg = core && core.normalize ? core.normalize(rawCompetition) : null;
    // Antes do primeiro sorteio a agenda ainda não está habilitada: é esta tela
    // canônica que recebe as decisões de dias, ordem de categorias e quadras.
    if (!cfg || !cfg.enabled) return false;
    var entries = Array.isArray(t.participants) ? t.participants.filter(function (entry) { return entry && typeof entry === 'object'; }) : [];
    var isPair = function (entry) {
        return (Array.isArray(entry.participants) && entry.participants.length >= 2) ||
          !!((entry.p1Uid || entry.p1Name || entry.p1ManualId) && (entry.p2Uid || entry.p2Name || entry.p2ManualId));
    };
    var categories = (Array.isArray(t.combinedCategories) ? t.combinedCategories : (Array.isArray(t.categories) ? t.categories : []))
      .map(function (category) { return String(category || '').trim(); }).filter(Boolean);
    // Dias e sequência pertencem à configuração declarativa do torneio. A tela
    // pré-sorteio apenas a torna explícita antes de revelar times/confrontos.
    function dateKeys() {
      var start = String(t.startDate || '').slice(0, 10), end = String(t.endDate || start).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) end = start;
      if (!start) return [];
      // Chaves de dia são calendário, não instante: usar UTC evita que o fuso
      // do navegador transforme uma data em véspera ao avançar a lista.
      var out = [], d = new Date(start + 'T00:00:00Z'), limit = 0;
      while (limit++ < 8) { out.push(d.toISOString().slice(0, 10)); if (out[out.length - 1] === end) break; d.setUTCDate(d.getUTCDate() + 1); }
      return out;
    }
    var days = dateKeys(), storedSlots = (t.categorySchedule && Array.isArray(t.categorySchedule.slots)) ? t.categorySchedule.slots : [];
    // A duração do evento não pode ser inferida pelo calendário. Cada dia ganha
    // uma janela explícita e independente, preservada com o restante das decisões
    // do sorteio. Datas antigas continuam com um valor inicial editável.
    var storedWindows = t.scheduleWindow && Array.isArray(t.scheduleWindow.days) ? t.scheduleWindow.days : [];
    var windowByDay = {};
    storedWindows.forEach(function (item) {
      var day = String(item && item.day || '').slice(0, 10), start = String(item && item.startTime || ''), end = String(item && item.endTime || '');
      if (days.indexOf(day) >= 0 && /^\d{2}:\d{2}$/.test(start) && /^\d{2}:\d{2}$/.test(end)) windowByDay[day] = { start:start, end:end, categoryFlow:item && item.categoryFlow === 'rounds' ? 'rounds' : 'categories' };
    });
    var legacyStart = (String(t.startDate || '').match(/T(\d{2}:\d{2})/) || [])[1] || '09:00';
    var legacyEnd = (String(t.endDate || '').match(/T(\d{2}:\d{2})/) || [])[1] || '22:00';
    var legacyFlow = t.categorySchedule && t.categorySchedule.executionOrder === 'rounds' ? 'rounds' : 'categories';
    days.forEach(function (day) { if (!windowByDay[day]) windowByDay[day] = { start:legacyStart, end:legacyEnd, categoryFlow:legacyFlow }; });
    // Uma categoria pode ocupar mais de um dia. Isso não duplica partidas: o
    // motor reparte suas rodadas em blocos contínuos, da primeira à final.
    var byCategory = {};
    storedSlots.forEach(function (slot) {
      var name = String(slot && slot.category || '').trim(), day = String(slot && slot.day || '').slice(0, 10);
      if (!name || days.indexOf(day) < 0) return;
      var list = byCategory[name] || (byCategory[name] = []);
      if (!list.some(function (item) { return item.day === day; })) list.push({ day:day, order:Math.max(1, Number(slot.order) || (list.length + 1)) });
    });
    function defaultCategorySlot(category, index) {
      var stored = byCategory[category]; if (stored && stored.length) return stored[0];
      if (t.rulesContractVersion >= 2) return { day:days[0], order:index + 1 };
      // Um torneio com dois dias e categorias explicitamente Fem/Masc começa
      // com a divisão mais útil, mas continua inteiramente editável.
      var female = /(^|\s)(fem|femin)/i.test(category), male = /(^|\s)(masc|mascul)/i.test(category);
      var day = (days.length > 1 && male && !female) ? days[1] : days[0];
      var sameDayBefore = categories.slice(0, index).filter(function (name) {
        var f = /(^|\s)(fem|femin)/i.test(name), m = /(^|\s)(masc|mascul)/i.test(name);
        return day === ((days.length > 1 && m && !f) ? days[1] : days[0]);
      }).length;
      return { day:day, order:sameDayBefore + 1 };
    }
    function dayLabel(day) { return new Date(day + 'T12:00:00').toLocaleDateString('pt-BR', { weekday:'short', day:'2-digit', month:'short' }); }
    var courtNames = Array.isArray(t.courtNames) ? t.courtNames.filter(Boolean).map(String) : [];
    var courtCount = Math.max(1, Number(t.courtCount) || courtNames.length || 1);
    while (courtNames.length < courtCount) courtNames.push('Quadra ' + (courtNames.length + 1));
    courtNames = courtNames.slice(0, courtCount);
    var savedCourtOrder = Array.isArray(t.courtOrder) ? t.courtOrder.map(String) : [];
    var normalizedCourtOrder = savedCourtOrder.filter(function (court, index) { return courtNames.indexOf(court) >= 0 && savedCourtOrder.indexOf(court) === index; });
    courtNames.forEach(function (court) { if (normalizedCourtOrder.indexOf(court) < 0) normalizedCourtOrder.push(court); });
    var categoryLabelById = {};
    (Array.isArray(t.categoryDefinitions) ? t.categoryDefinitions : []).forEach(function (definition) {
      if (definition && definition.id && definition.label) categoryLabelById[String(definition.id)] = String(definition.label);
    });
    function pairCategory(entry) {
      var found = (typeof window._getParticipantCategories === 'function' ? window._getParticipantCategories(entry) : []) || [];
      return String(found[0] || entry.category || categoryLabelById[String(entry.categoryId || '')] || '').trim();
    }
    var countByCategory = {};
    entries.forEach(function (entry) {
        var category = pairCategory(entry);
        countByCategory[category] = (countByCategory[category] || 0) + 1;
    });
    var quotas = cfg.schedule && cfg.schedule.pairsPerTeamByCategory || {};
    // Compatibilidade exclusiva dos torneios anteriores ao contrato explícito.
    // A configuração nova lê as cotas e a política de dias declaradas pelo organizador.
    var neonQuota = !(t.rulesContractVersion >= 2) && categories.length === 6 && cfg.teamCount === 8 &&
      categories.some(function (category) { return /^Fem Light$/i.test(category) && countByCategory[category] === 24; });
    // ⛔ A capacidade declarada não troca silenciosamente a regra de outro
    // torneio. O Neon com 64 duplas exige o mapa 3/1, que será persistido no
    // mesmo plano confirmado; nenhum jogo pode nascer só por passar este gate.
    var required = function (category) { return neonQuota && /^Fem Light$/i.test(category) ? 3 : Math.max(1, Number(quotas[category]) || 1); };
    var expectedPairs = categories.reduce(function (sum, category) { return sum + cfg.teamCount * required(category); }, 0);
    var invalidCategories = categories.filter(function (category) { return countByCategory[category] !== cfg.teamCount * required(category); });
    var valid = entries.length === expectedPairs && entries.every(isPair) && categories.length > 0 && !invalidCategories.length;
    var lightCategory = categories.find(function (category) { return /^Fem Light$/i.test(category); });
    var lightPairs = neonQuota ? entries.filter(function (entry) { return pairCategory(entry) === lightCategory; }) : [];
    var savedOriginPolicy = String((cfg.schedule || {}).originDayPolicy || '');
    var pairIds = entries.map(function (entry) { return String(entry.fixedPairId || ''); });
    if (neonQuota && (pairIds.some(function (id) { return !id; }) || new Set(pairIds).size !== entries.length || days.length !== 2)) valid = false;
    var safe = window._safeHtml || function (value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); };
    var savedPairDays = new Map(((cfg.schedule || {}).pairDayAssignments || []).map(function (item) {
      return [String(item.fixedPairId || ''), String(item.day || '')];
    }));
    if ((neonQuota || savedOriginPolicy === 'organizer-pair-days') && (entries.some(function (entry) { return !entry.fixedPairId || !entry.categoryId; }) ||
        new Set(entries.map(function (entry) { return String(entry.fixedPairId); })).size !== entries.length)) valid = false;
    var old = document.getElementById('team-draw-review-panel'); if (old) old.remove();
    var overlay = document.createElement('div');
    overlay.id = 'team-draw-review-panel';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:100001;background:rgba(2,6,23,.94);backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:16px;';
    function categoryCard(category, removable) {
      return '<div draggable="true" data-team-category-card="' + safe(category) + '" style="display:flex;align-items:center;gap:6px;padding:7px 8px;border:1px solid rgba(74,222,128,.45);border-radius:8px;background:#132a27;color:var(--text-bright,#ebebf5);font-size:.78rem;font-weight:800;cursor:grab;user-select:none;">' +
        '<span aria-hidden="true" style="color:#86efac;">⠿</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;">' + safe(category) + '</span>' +
        (removable ? '<button type="button" class="cancel-x-btn" data-team-remove-category title="Remover deste dia" aria-label="Remover ' + safe(category) + ' deste dia" style="--cx-size:20px;">✕</button>' : '') + '</div>';
    }
    var categorySourceCards = categories.map(function (category) { return categoryCard(category, false); }).join('');
    var categoryDayLanes = days.map(function (day) {
      var cards = categories.filter(function (category, index) {
        var stored = byCategory[category];
        return (stored && stored.some(function (slot) { return slot.day === day; })) || (!stored && defaultCategorySlot(category, index).day === day) ||
          (!stored && neonQuota && category === lightCategory && day === days[1]);
      }).sort(function (a, b) {
        var aSlot = (byCategory[a] || []).filter(function (slot) { return slot.day === day; })[0] || defaultCategorySlot(a, categories.indexOf(a));
        var bSlot = (byCategory[b] || []).filter(function (slot) { return slot.day === day; })[0] || defaultCategorySlot(b, categories.indexOf(b));
        return aSlot.order - bSlot.order;
      }).map(function (category) { return categoryCard(category, true); }).join('');
      var win = windowByDay[day];
      return '<section data-team-day-lane data-day="' + safe(day) + '" style="min-width:0;border:1px dashed rgba(74,222,128,.5);border-radius:10px;padding:8px;background:rgba(6,78,59,.12);">' +
        /* ⛔ Horários nunca dividem a mesma largura: controles nativos de hora
         * têm largura mínima diferente por navegador e, lado a lado, chegavam a
         * se sobrepor. Empilhados, cada campo ocupa a linha inteira em qualquer
         * viewport — sem cortar o relógio ou a hora. */
        '<div style="margin-bottom:7px;"><b style="display:block;color:#86efac;font-size:.8rem;margin-bottom:5px;">' + safe(dayLabel(day)) + '</b><div style="display:grid;grid-template-columns:1fr;gap:5px;width:100%;min-width:0;color:#cbd5e1;font-size:.67rem;"><label style="display:grid;grid-template-columns:42px minmax(0,1fr);gap:5px;align-items:center;min-width:0;"><span>Início</span><input class="sp-team-draw-time" data-team-day-start data-day="' + safe(day) + '" type="time" value="' + safe(win.start) + '" aria-label="Início em ' + safe(dayLabel(day)) + '" style="width:100%;min-width:0;box-sizing:border-box;padding:4px 7px;font-size:.78rem;"></label><label style="display:grid;grid-template-columns:42px minmax(0,1fr);gap:5px;align-items:center;min-width:0;"><span>Fim</span><input class="sp-team-draw-time" data-team-day-end data-day="' + safe(day) + '" type="time" value="' + safe(win.end) + '" aria-label="Fim em ' + safe(dayLabel(day)) + '" style="width:100%;min-width:0;box-sizing:border-box;padding:4px 7px;font-size:.78rem;"></label></div></div><div data-team-day-flow data-day="' + safe(day) + '" style="display:flex;gap:4px;margin:0 0 7px;flex-wrap:wrap;"><button type="button" data-team-day-flow-option="categories" class="btn" style="flex:0 1 auto;min-width:0;font-size:.62rem;padding:4px 7px;">Concentradas</button><button type="button" data-team-day-flow-option="rounds" class="btn" style="flex:0 1 auto;min-width:0;font-size:.62rem;padding:4px 7px;">Alternadas</button></div><p data-team-day-flow-copy style="font-size:.68rem;line-height:1.25;color:#cbd5e1;margin:0 0 7px;"></p><div data-team-day-cards style="display:grid;gap:6px;min-height:42px;">' + cards + '</div></section>';
    }).join('');
    var courtPriorityCards = normalizedCourtOrder.map(function (court) {
      /* A ordem visual da lista já É a prioridade. Não reintroduzir "1ª", "2ª"
       * etc.: esses rótulos repetem a informação e fazem a quadra parecer parte
       * de um ranking, quando a organização só precisa arrastar a sequência. */
      return '<div draggable="true" data-team-court-card="' + safe(court) + '" style="display:flex;align-items:center;gap:7px;padding:8px;border:1px solid rgba(56,189,248,.48);border-radius:8px;background:#102838;color:var(--text-bright,#ebebf5);font-size:.8rem;font-weight:800;cursor:grab;user-select:none;"><span aria-hidden="true" style="color:#7dd3fc;">⠿</span><span>' + safe(court) + '</span></div>';
    }).join('');
    // A configuração e a confirmação precisam exibir o MESMO modo. No editor,
    // o botão Estruturado é selecionado pelo campo schedule.mode mesmo quando
    // modeChosen/modeConfirmed ainda não existem; iniciar esta tela em Livre
    // contradizia o que o organizador acabara de ver. Ordem de 19/out/2026:
    // a primeira abertura do sorteio deve refletir o modo configurado.
    // O editor pode ter o padrão Estruturado sem flags de confirmação; ele
    // também deve ser exibido aqui. Um cfg.schedule sem mode usa Livre.
    var selectedMode = cfg.schedule.mode === 'structured' ? 'structured' : 'free';
    var rounds = Math.min(cfg.schedule.gamesPerTeam, Math.max(1, cfg.teamCount - 1));
    var includePresenceChoice = opts.includePresenceChoice === true;
    var defaultScope = opts.defaultScope === 'present' ? 'present' : 'all';
    var presenceChoiceHtml = includePresenceChoice ? '<section data-team-toggle-group="presence" style="margin-bottom:12px;"><b style="font-size:.88rem;color:#c4b5fd;">Participantes</b><div style="display:flex;gap:8px;margin-top:7px;"><button type="button" data-team-toggle="all" class="btn" style="flex:1;">Todos</button><button type="button" data-team-toggle="present" class="btn" style="flex:1;">Só presentes</button></div><p data-team-toggle-copy style="margin:7px 0 0;color:#a5b4fc;font-size:.76rem;line-height:1.3;"></p></section>' : '';
    overlay.innerHTML = '<section role="dialog" aria-modal="true" aria-labelledby="team-draw-review-title" style="width:min(1180px,calc(100vw - 24px));max-height:94svh;display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;background:#101827;border:1px solid rgba(59,130,246,.45);border-radius:20px;box-shadow:0 28px 90px rgba(0,0,0,.65);">' +
      // O cabeçalho fica fora da área rolável: nenhum controle do conteúdo
      // pode atravessar sua borda, inclusive quando os botões quebram linha.
      '<div style="flex:none;position:relative;z-index:1;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;padding:18px;background:#101827;border-bottom:1px solid rgba(59,130,246,.25);"><div><h2 id="team-draw-review-title" style="margin:0;color:var(--text-bright);font-size:1.18rem;">🎲 Configurar sorteio</h2><span style="font-size:.75rem;color:#94a3b8;">' + entries.length * 2 + ' participantes · ' + entries.length + ' duplas · ' + categories.length + ' categorias · ' + cfg.teamCount + ' times</span></div><div style="display:flex;flex:1 1 auto;flex-wrap:wrap;gap:8px;align-items:center;"><button type="button" id="team-draw-cancel-top" class="btn" style="flex:none;white-space:nowrap;background:#182235!important;color:var(--text-bright)!important;border:1px solid #64748b!important;text-shadow:none!important;box-shadow:none!important;">← Voltar</button><button type="button" id="team-draw-confirm" class="btn btn-primary"' + (valid ? ' style="flex:none;margin-left:auto;white-space:nowrap;"' : ' disabled aria-disabled="true" style="flex:none;margin-left:auto;white-space:nowrap;opacity:.45;cursor:not-allowed;"') + '>🎲 Sortear times e confrontos</button></div></div>' +
      '<div data-team-draw-scroll style="flex:1;min-height:0;overflow:auto;padding:18px;box-sizing:border-box;">' +
      '<style>#team-draw-review-panel .sp-team-pair-days{margin:12px 0;border:1px solid #86efac;border-radius:12px;padding:14px;min-width:0;}#team-draw-review-panel .sp-team-pair-days p{margin:8px 0 12px;color:#cbd5e1;font-size:.82rem;line-height:1.4;}#team-draw-review-panel .sp-team-pair-days select{color:white;background:#182235;border:1px solid #64748b;border-radius:7px;}#team-draw-review-panel .sp-team-pair-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;min-width:0;}#team-draw-review-panel .sp-team-pair-card{display:grid;gap:8px;min-width:0;max-width:100%;padding:10px;border:1px solid #475569;border-radius:10px;background:#192132;box-sizing:border-box;}#team-draw-review-panel .sp-team-pair-members{display:grid;gap:5px;min-width:0;color:white;font-size:.88rem;line-height:1.3;}#team-draw-review-panel .sp-team-pair-members>span{min-width:0;overflow-wrap:anywhere;word-break:break-word;}#team-draw-review-panel .sp-team-pair-members>span+span:before{content:"+ ";color:#cbd5e1;}#team-draw-review-panel .sp-team-pair-card select{display:block;width:100%;min-width:0;max-width:100%;box-sizing:border-box;padding:8px;font-size:.82rem;}#team-draw-review-panel .sp-team-pair-days .sp-team-pair-days-rule{margin:12px 0 0;color:#fbbf24;}@media (max-width:780px){#team-draw-review-panel [data-team-draw-layout]{grid-template-columns:1fr!important;}#team-draw-review-panel [data-team-day-lane]{min-width:135px!important;}#team-draw-review-panel .sp-team-pair-grid{grid-template-columns:minmax(0,1fr);}}</style><div data-team-draw-layout style="display:grid;grid-template-columns:minmax(270px,.8fr) minmax(420px,1.35fr) minmax(190px,.62fr);gap:14px;align-items:start;">' +
        '<section style="border:1px solid rgba(167,139,250,.34);border-radius:12px;padding:13px;">' +
          presenceChoiceHtml +
          '<section data-team-toggle-group="mode"><b style="font-size:.88rem;color:#c4b5fd;">Confrontos</b><div style="display:flex;gap:8px;margin-top:7px;"><button type="button" data-team-toggle="structured" class="btn" style="flex:1;">Estruturado</button><button type="button" data-team-toggle="free" class="btn" style="flex:1;">Livre</button></div><p data-team-toggle-copy style="margin:7px 0 0;color:#c4b5fd;font-size:.76rem;line-height:1.35;"></p></section>' +
          '<div style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(148,163,184,.18);font-size:.74rem;color:#94a3b8;">São ' + rounds + ' rodadas por categoria. Em cada dia, escolha se as categorias ficam concentradas ou alternadas. Confira os dias nominais das duplas antes de sortear.</div>' +
        '</section>' +
        '<section style="border:1px solid rgba(34,197,94,.38);border-radius:12px;padding:13px;">' +
          '<h3 style="font-size:.94rem;margin:0 0 4px;color:#86efac;">📅 Dias e ordem das categorias</h3><p style="font-size:.75rem;color:#cbd5e1;margin:0 0 9px;line-height:1.3;">Arraste uma categoria para os dias em que ela joga e ordene dentro de cada dia. Em dois dias, as rodadas seguem em sequência; em um só, a categoria termina nele.</p>' +
          '<div style="display:grid;grid-template-columns:repeat(' + Math.max(1, days.length) + ',minmax(150px,1fr));gap:8px;">' + categoryDayLanes + '</div>' +
          '<div style="margin-top:9px;"><b style="font-size:.74rem;color:#94a3b8;">Categorias disponíveis — arraste para um dia</b><div data-team-category-source style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">' + categorySourceCards + '</div></div>' +
          '<div class="sp-team-pair-days" data-team-pair-day-section><div data-team-pair-day-editor></div></div>' +
        '</section>' +
        '<section style="border:1px solid rgba(56,189,248,.38);border-radius:12px;padding:13px;">' +
          '<h3 style="font-size:.94rem;margin:0 0 4px;color:#7dd3fc;">📍 Quadras</h3><p style="font-size:.75rem;color:#cbd5e1;margin:0 0 9px;line-height:1.3;">Arraste para definir a prioridade.</p><div data-team-court-list style="display:grid;gap:6px;">' + courtPriorityCards + '</div>' +
        '</section>' +
      '</div>' +
      (!valid ? '<p style="margin:0 0 14px;color:var(--sp-c-f87171,#f87171);font-weight:700;">' +
        'O sorteio está bloqueado: são necessárias ' + expectedPairs + ' duplas canônicas já formadas. Categorias divergentes: ' + safe(invalidCategories.join(', ') || 'total de inscritos/identidade das duplas') + '.</p>' : '') +
      '</div></section>';
    document.body.appendChild(overlay);
    var close = function () { overlay.remove(); };
    overlay.querySelector('#team-draw-cancel-top').onclick = function () { close(); if (typeof opts.onCancel === 'function') opts.onCancel(); };
    // Os dois pares de escolhas usam o mesmo padrão visual dos toggles do
    // torneio: uma escolha ativa e uma explicação curta, não dois parágrafos
    // concorrendo por atenção.
    var selectedScope = defaultScope, selectedDrawMode = selectedMode;
    function wireToggle(groupName, selected, copy) {
      var group = overlay.querySelector('[data-team-toggle-group="' + groupName + '"]');
      if (!group) return function () { return selected; };
      var buttons = group.querySelectorAll('[data-team-toggle]'), hint = group.querySelector('[data-team-toggle-copy]');
      function paint(value) {
        selected = value;
        Array.prototype.forEach.call(buttons, function (button) {
          var active = button.getAttribute('data-team-toggle') === value;
          button.style.background = active ? 'linear-gradient(135deg,#2563eb,#4f46e5)' : '#182235';
          button.style.borderColor = active ? '#60a5fa' : 'rgba(148,163,184,.35)';
          button.style.color = active ? '#fff' : '#cbd5e1';
          button.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        if (hint) hint.textContent = copy(value);
      }
      Array.prototype.forEach.call(buttons, function (button) { button.onclick = function () { paint(button.getAttribute('data-team-toggle')); }; });
      paint(selected);
      return function () { return selected; };
    }
    var getScope = includePresenceChoice ? wireToggle('presence', selectedScope, function (value) {
      return value === 'present' ? 'Só as duplas presentes entram; ausentes permanecem na lista de espera.' : 'Todos os inscritos participam; a presença não altera o sorteio.';
    }) : function () { return 'all'; };
    var getDrawMode = wireToggle('mode', selectedDrawMode, function (value) {
      return value === 'structured' ? 'Em cada rodada, os mesmos dois times se enfrentam em todas as categorias.' : 'Cada categoria sorteia adversários próprios, sem repetir oponente nas rodadas.';
    });
    // O plano de duplas por dia é automático no formato de times do Neon ou
    // quando a organização já optou explicitamente por ele. Outros torneios
    // conservam a agenda por rodadas ao reabrir o painel: não se convertem
    // implicitamente apenas porque uma categoria aparece em dois dias.
    var pairDaysEnabled = neonQuota || savedOriginPolicy === 'organizer-pair-days';
    // Só as escolhas explícitas ficam fixas. Duplas sem escolha são repartidas
    // automaticamente; a prévia permanece estável durante esta abertura.
    var fixedPairChoices = new Map();
    savedPairDays.forEach(function (day, id) {
      if (days.indexOf(day) >= 0) fixedPairChoices.set(id, day);
    });
    // A prévia livre precisa ser estável entre aberturas. Só o botão explícito
    // "Sortear dias livremente" embaralha de novo antes da confirmação.
    function stablePairRank(id) {
      var value = String(tId) + '|' + id, hash = 2166136261;
      for (var ci = 0; ci < value.length; ci++) hash = Math.imul(hash ^ value.charCodeAt(ci), 16777619);
      return hash >>> 0;
    }
    var previewOrder = entries.map(function (entry) { return String(entry.fixedPairId || ''); })
      .sort(function (a, b) { return stablePairRank(a) - stablePairRank(b) || a.localeCompare(b); });
    var previewRank = new Map(previewOrder.map(function (id, index) { return [id, index]; }));
    function laneDays(category) {
      return days.filter(function (day) {
        var lane = overlay.querySelector('[data-team-day-lane][data-day="' + day + '"]');
        return categoryExists(lane, category);
      });
    }
    function computePairDayPlan(slots) {
      var dayByPair = new Map(), tally = new Map(days.map(function (day) { return [day, 0]; }));
      var split = [];
      categories.forEach(function (category) {
        var available = Array.from(new Set(slots.filter(function (slot) { return slot.category === category; }).map(function (slot) { return slot.day; })));
        var categoryEntries = entries.filter(function (entry) { return pairCategory(entry) === category; });
        if (!available.length) return;
        if (available.length === 1) {
          categoryEntries.forEach(function (entry) { dayByPair.set(String(entry.fixedPairId), available[0]); });
          tally.set(available[0], tally.get(available[0]) + categoryEntries.length);
        } else split.push({ category:category, available:available, entries:categoryEntries });
      });
      for (var si = 0; si < split.length; si++) {
        var item = split[si], available = item.available;
        if (available.length !== 2 || item.entries.length % cfg.teamCount !== 0) return { error:'A divisão desta categoria precisa de dois dias e de uma quantidade inteira de duplas por time.' };
        var units = item.entries.length / cfg.teamCount, first = available[0], second = available[1];
        if (units < 2) return { error:'Esta categoria precisa de ao menos duas duplas por time para ter jogos nos dois dias. Coloque-a em um único dia.' };
        var fixedFirst = item.entries.filter(function (entry) { return fixedPairChoices.get(String(entry.fixedPairId)) === first; });
        var fixedSecond = item.entries.filter(function (entry) { return fixedPairChoices.get(String(entry.fixedPairId)) === second; });
        var bestUnits = -1, bestPenalty = Infinity;
        for (var firstUnits = 1; firstUnits < units; firstUnits++) {
          var firstTarget = firstUnits * cfg.teamCount, secondTarget = item.entries.length - firstTarget;
          if (fixedFirst.length > firstTarget || fixedSecond.length > secondTarget) continue;
          var penalty = Math.abs((tally.get(first) + firstTarget) - (tally.get(second) + secondTarget));
          if (penalty < bestPenalty) { bestPenalty = penalty; bestUnits = firstUnits; }
        }
        if (bestUnits < 0) return { error:fixedFirst.length || fixedSecond.length
          ? 'As duplas fixadas não cabem nos dois dias com a mesma quota por time. Solte algumas escolhas.'
          : 'Esta categoria não pode ser dividida igualmente entre os dois dias. Coloque-a em um único dia.' };
        var remaining = item.entries.filter(function (entry) { return available.indexOf(fixedPairChoices.get(String(entry.fixedPairId))) < 0; })
          .sort(function (a, b) { return previewRank.get(String(a.fixedPairId)) - previewRank.get(String(b.fixedPairId)); });
        fixedFirst.forEach(function (entry) { dayByPair.set(String(entry.fixedPairId), first); });
        fixedSecond.forEach(function (entry) { dayByPair.set(String(entry.fixedPairId), second); });
        remaining.forEach(function (entry, index) {
          dayByPair.set(String(entry.fixedPairId), index < bestUnits * cfg.teamCount - fixedFirst.length ? first : second);
        });
        tally.set(first, tally.get(first) + bestUnits * cfg.teamCount);
        tally.set(second, tally.get(second) + (units - bestUnits) * cfg.teamCount);
      }
      return { dayByPair:dayByPair, tally:tally };
    }
    function currentSlots() {
      var slots = [];
      Array.prototype.forEach.call(overlay.querySelectorAll('[data-team-day-lane]'), function (lane) {
        var day = lane.getAttribute('data-day');
        Array.prototype.forEach.call(lane.querySelectorAll('[data-team-category-card]'), function (card, index) {
          slots.push({ category:card.getAttribute('data-team-category-card'), day:day, order:index + 1 });
        });
      });
      return slots;
    }
    function refreshPairDays() {
      var holder = overlay.querySelector('[data-team-pair-day-editor]'); if (!holder) return;
      var slots = currentSlots(), plan = computePairDayPlan(slots);
      var splitCategories = categories.filter(function (category) {
        return new Set(slots.filter(function (slot) { return slot.category === category; }).map(function (slot) { return slot.day; })).size > 1;
      });
      pairDaysEnabled = (neonQuota || savedOriginPolicy === 'organizer-pair-days') && splitCategories.length > 0;
      var section = overlay.querySelector('[data-team-pair-day-section]');
      if (section) section.style.display = pairDaysEnabled ? '' : 'none';
      if (!pairDaysEnabled) { holder.innerHTML = ''; return; }
      var blocks = categories.map(function (category) {
        var available = laneDays(category), categoryEntries = entries.filter(function (entry) { return pairCategory(entry) === category; });
        if (available.length < 2) return '';
        var boxes = available.map(function (day) {
          var members = categoryEntries.filter(function (entry) {
            var id = String(entry.fixedPairId);
            return plan.dayByPair ? plan.dayByPair.get(id) === day : (fixedPairChoices.get(id) || available[0]) === day;
          });
          return '<div style="border:1px solid #475569;border-radius:10px;padding:9px;min-width:0;"><b>' + safe(dayLabel(day)) + ' · ' + members.length + ' duplas</b><div style="display:grid;gap:6px;margin-top:8px;">' + members.map(function (entry) {
            var id = String(entry.fixedPairId || '');
            var first = entry.p1Name || (entry.participants && entry.participants[0] && entry.participants[0].name) || 'Participante 1';
            var secondName = entry.p2Name || (entry.participants && entry.participants[1] && entry.participants[1].name) || 'Participante 2';
            var options = '<option value="">Sorteio livre</option>' + available.map(function (optionDay) { return '<option value="' + safe(optionDay) + '"' + (fixedPairChoices.get(id) === optionDay ? ' selected' : '') + '>Fixar em ' + safe(dayLabel(optionDay)) + '</option>'; }).join('');
            return '<label class="sp-team-pair-card"><span class="sp-team-pair-members"><span>' + safe(first) + '</span><span>' + safe(secondName) + '</span></span><select data-team-pair-day="' + safe(id) + '" aria-label="Dia da dupla ' + safe(first) + ' e ' + safe(secondName) + '">' + options + '</select></label>';
          }).join('') + '</div></div>';
        }).join('');
        return '<section data-team-pair-category="' + safe(category) + '" style="margin:12px 0;"><b style="color:#cbd5e1;">' + safe(category) + ' · ' + categoryEntries.length + ' duplas</b><p>Distribuição livre e equilibrada. Se necessário, fixe algumas duplas em um dia; as demais serão repartidas automaticamente.</p><button type="button" class="btn" data-team-free-pair-days="' + safe(category) + '">Sortear dias livremente</button><div class="sp-team-pair-grid" style="margin-top:8px;">' + boxes + '</div></section>';
      }).join('');
      holder.innerHTML = (plan.error ? '<p class="sp-team-pair-days-rule">' + safe(plan.error) + '</p>' : '') + blocks;
      Array.prototype.forEach.call(holder.querySelectorAll('[data-team-pair-day]'), function (select) {
        select.onchange = function () {
          var id = select.getAttribute('data-team-pair-day');
          if (select.value) fixedPairChoices.set(id, select.value); else fixedPairChoices.delete(id);
          refreshPairDays();
        };
      });
      Array.prototype.forEach.call(holder.querySelectorAll('[data-team-free-pair-days]'), function (button) {
        button.onclick = function () {
          var category = button.getAttribute('data-team-free-pair-days');
          entries.filter(function (entry) { return pairCategory(entry) === category; }).forEach(function (entry) { fixedPairChoices.delete(String(entry.fixedPairId)); });
          for (var index = previewOrder.length - 1; index > 0; index--) {
            var random = Math.floor(Math.random() * (index + 1));
            var moved = previewOrder[index]; previewOrder[index] = previewOrder[random]; previewOrder[random] = moved;
          }
          previewRank = new Map(previewOrder.map(function (id, index) { return [id, index]; }));
          refreshPairDays();
        };
      });
    }
    refreshPairDays();
    function bindDayFlows() {
      Array.prototype.forEach.call(overlay.querySelectorAll('[data-team-day-flow]'), function (group) {
        var day = group.getAttribute('data-day'), selected = (windowByDay[day] || {}).categoryFlow === 'rounds' ? 'rounds' : 'categories';
        var buttons = group.querySelectorAll('[data-team-day-flow-option]'), hint = group.parentNode.querySelector('[data-team-day-flow-copy]');
        function paint(value) {
          selected = value; windowByDay[day].categoryFlow = value;
          Array.prototype.forEach.call(buttons, function (button) { var active = button.getAttribute('data-team-day-flow-option') === value; button.style.background = active ? 'linear-gradient(135deg,#2563eb,#4f46e5)' : '#182235'; button.style.borderColor = active ? '#60a5fa' : 'rgba(148,163,184,.35)'; button.style.color = active ? '#fff' : '#cbd5e1'; button.setAttribute('aria-pressed', active ? 'true' : 'false'); });
          if (hint) hint.textContent = value === 'rounds' ? 'Alternadas: R1 de todas as categorias, depois R2.' : 'Concentradas: uma categoria termina antes da próxima.';
        }
        Array.prototype.forEach.call(buttons, function (button) { button.onclick = function () { paint(button.getAttribute('data-team-day-flow-option')); }; });
        paint(selected);
      });
    }
    bindDayFlows();
    // Drag & drop de categorias: a origem é uma paleta (cópia); cada faixa de
    // dia guarda uma ocorrência ordenável. Assim a mesma categoria pode começar
    // num dia e terminar no outro sem duplicar uma partida.
    var draggingCategory = null, draggingCategoryCard = null, draggingCourt = null;
    function dayCards(lane) { return lane && lane.querySelector('[data-team-day-cards]'); }
    function categoryExists(lane, category) {
      return !!(lane && Array.prototype.some.call(lane.querySelectorAll('[data-team-category-card]'), function (card) {
        return card.getAttribute('data-team-category-card') === String(category);
      }));
    }
    function bindCategoryCard(card) {
      card.ondragstart = function (event) { draggingCategory = card.getAttribute('data-team-category-card'); draggingCategoryCard = card.closest('[data-team-day-lane]') ? card : null; if (event.dataTransfer) event.dataTransfer.effectAllowed = draggingCategoryCard ? 'move' : 'copy'; };
      card.ondragend = function () { draggingCategory = null; draggingCategoryCard = null; };
      var remove = card.querySelector('[data-team-remove-category]');
      if (remove) remove.onclick = function () { card.remove(); refreshPairDays(); };
    }
    Array.prototype.forEach.call(overlay.querySelectorAll('[data-team-category-card]'), bindCategoryCard);
    Array.prototype.forEach.call(overlay.querySelectorAll('[data-team-day-lane]'), function (lane) {
      lane.ondragover = function (event) { if (draggingCategory) { event.preventDefault(); lane.style.borderColor = '#4ade80'; } };
      lane.ondragleave = function () { lane.style.borderColor = 'rgba(74,222,128,.5)'; };
      lane.ondrop = function (event) {
        event.preventDefault(); lane.style.borderColor = 'rgba(74,222,128,.5)'; if (!draggingCategory) return;
        var target = event.target.closest && event.target.closest('[data-team-category-card]'), holder = dayCards(lane);
        if (!holder) return;
        if (draggingCategoryCard && draggingCategoryCard.closest('[data-team-day-lane]') === lane) {
          if (target && target !== draggingCategoryCard) holder.insertBefore(draggingCategoryCard, target); return;
        }
        if (categoryExists(lane, draggingCategory)) return;
        var source = Array.prototype.filter.call(overlay.querySelectorAll('[data-team-category-card]'), function (card) {
          return card.getAttribute('data-team-category-card') === String(draggingCategory);
        })[0];
        if (!source) return;
        var copy = source.cloneNode(true); var remove = copy.querySelector('[data-team-remove-category]');
        if (!remove) { copy.insertAdjacentHTML('beforeend', '<button type="button" class="cancel-x-btn" data-team-remove-category title="Remover deste dia" aria-label="Remover deste dia" style="--cx-size:20px;">✕</button>'); }
        bindCategoryCard(copy); if (target) holder.insertBefore(copy, target); else holder.appendChild(copy); refreshPairDays();
      };
    });
    Array.prototype.forEach.call(overlay.querySelectorAll('[data-team-court-card]'), function (card) {
      card.ondragstart = function () { draggingCourt = card; };
      card.ondragover = function (event) { if (draggingCourt) event.preventDefault(); };
      card.ondrop = function (event) { event.preventDefault(); if (draggingCourt && draggingCourt !== card) card.parentNode.insertBefore(draggingCourt, card); };
      card.ondragend = function () { draggingCourt = null; };
    });
    var confirm = overlay.querySelector('#team-draw-confirm');
    if (valid && confirm) confirm.onclick = function () {
        var slots = [];
        Array.prototype.forEach.call(overlay.querySelectorAll('[data-team-day-lane]'), function (lane) {
          var day = lane.getAttribute('data-day');
          Array.prototype.forEach.call(lane.querySelectorAll('[data-team-category-card]'), function (card, index) { slots.push({ category:card.getAttribute('data-team-category-card'), day:day, order:index + 1 }); });
        });
        selectedDrawMode = getDrawMode(); selectedScope = getScope();
        var selectedCourtOrder = Array.prototype.map.call(overlay.querySelectorAll('[data-team-court-card]'), function (card) { return card.getAttribute('data-team-court-card'); });
        var scheduleWindowDays = days.map(function (day) {
          var start = (overlay.querySelector('[data-team-day-start][data-day="' + day + '"]') || {}).value || '';
          var end = (overlay.querySelector('[data-team-day-end][data-day="' + day + '"]') || {}).value || '';
          return { day:day, startTime:start, endTime:end, categoryFlow:(windowByDay[day] || {}).categoryFlow === 'rounds' ? 'rounds' : 'categories' };
        });
        var validWindow = scheduleWindowDays.every(function (item) { return /^\d{2}:\d{2}$/.test(item.startTime) && /^\d{2}:\d{2}$/.test(item.endTime) && item.endTime > item.startTime; });
        var validCourtOrder = selectedCourtOrder.length === courtNames.length && new Set(selectedCourtOrder).size === courtNames.length;
        var scheduledCategories = {}; slots.forEach(function (slot) { scheduledCategories[slot.category] = true; });
        var validSlots = slots.length >= categories.length && categories.every(function (category) { return scheduledCategories[category]; }) && slots.every(function (slot) { return days.indexOf(slot.day) >= 0; });
        var plannedPairDays = pairDaysEnabled ? computePairDayPlan(slots) : null;
        if (plannedPairDays && plannedPairDays.error) { if (window.showNotification) window.showNotification('Dias inviáveis', plannedPairDays.error, 'error'); return; }
        var selectedPairDays = pairDaysEnabled ? entries.map(function (entry) {
          return { fixedPairId:String(entry.fixedPairId || ''), day:plannedPairDays.dayByPair.get(String(entry.fixedPairId || '')) || '' };
        }) : [];
        var selectedDayById = new Map(selectedPairDays.map(function (item) { return [item.fixedPairId, item.day]; }));
        var validPairDays = categories.every(function (category) {
          var available = slots.filter(function (slot) { return slot.category === category; }).map(function (slot) { return slot.day; });
          return available.length > 0 && available.every(function (day) {
            var count = entries.filter(function (entry) { return pairCategory(entry) === category && selectedDayById.get(String(entry.fixedPairId)) === day; }).length;
            return count > 0 && count % cfg.teamCount === 0;
          }) && entries.filter(function (entry) { return pairCategory(entry) === category; }).every(function (entry) {
            return available.indexOf(selectedDayById.get(String(entry.fixedPairId))) >= 0;
          });
        });
        if (!validSlots) { if (window.showNotification) window.showNotification('Agenda incompleta', 'Arraste cada categoria para pelo menos um dia do torneio.', 'error'); return; }
        if (pairDaysEnabled && (entries.some(function (entry) { return !entry.fixedPairId || !entry.categoryId; }) ||
            new Set(entries.map(function (entry) { return String(entry.fixedPairId); })).size !== entries.length)) {
          if (window.showNotification) window.showNotification('Duplas sem identidade canônica', 'Corrija as inscrições antes de atribuir dias por dupla.', 'error'); return;
        }
        if (pairDaysEnabled && !validPairDays) { if (window.showNotification) window.showNotification('Dias das duplas incompletos', 'Cada dia de cada categoria precisa ter uma quantidade positiva e igual de duplas por time.', 'error'); return; }
        if (selectedDrawMode !== 'structured' && selectedDrawMode !== 'free') { if (window.showNotification) window.showNotification('Formato não escolhido', 'Escolha sorteio estruturado ou livre antes de continuar.', 'error'); return; }
        if (!validWindow) { if (window.showNotification) window.showNotification('Horário inválido', 'Em cada dia, o fim do evento deve ser posterior ao início.', 'error'); return; }
        if (!validCourtOrder) { if (window.showNotification) window.showNotification('Prioridade das quadras inválida', 'Cada quadra precisa ter uma posição diferente.', 'error'); return; }
        if (includePresenceChoice && selectedScope === 'present') {
          var presentCount = entries.filter(function (entry) { return typeof window._isParticipantPresent === 'function' && window._isParticipantPresent(t, entry); }).length;
          if (presentCount < 2) { if (window.showNotification) window.showNotification('Poucos presentes', 'Marque pelo menos duas duplas/pessoas presentes antes de sortear somente entre os presentes.', 'error'); return; }
        }
        confirm.disabled = true; confirm.textContent = 'Salvando agenda…';
        var db = window.FirestoreDB;
        if (!db || typeof db._callFn !== 'function') { confirm.disabled = false; confirm.textContent = '🎲 Sortear times e confrontos'; if (window.showNotification) window.showNotification('Agenda não salva', 'Conexão indisponível.', 'error'); return; }
        var nextCompetition = JSON.parse(JSON.stringify(cfg));
        nextCompetition.schedule = Object.assign({}, nextCompetition.schedule || {}, { enabled:true, mode:selectedDrawMode, modeConfirmed:true });
        if (pairDaysEnabled) {
          var rosterSnapshot = entries.map(function (entry) { return { fixedPairId:String(entry.fixedPairId), categoryId:String(entry.categoryId || '') }; }).sort(function (a, b) { return a.fixedPairId.localeCompare(b.fixedPairId); });
          nextCompetition.schedule.pairsPerTeamByCategory = categories.reduce(function (out, category) { out[category] = required(category); return out; }, {});
          nextCompetition.schedule.pairDayAssignments = selectedPairDays;
          nextCompetition.schedule.rosterSnapshot = rosterSnapshot;
          nextCompetition.schedule.originDayPolicy =
            savedOriginPolicy === 'female-light-organization-final' || savedOriginPolicy === 'female-light-five-plus-three'
              ? savedOriginPolicy : 'organizer-pair-days';
        }
        db._callFn('updateTournamentConfiguration', { tournamentId:String(tId), sandbox:typeof db._ehSandbox === 'function' && db._ehSandbox(tId), patch:{ categorySchedule:{ version:1, confirmed:true, slots:slots }, scheduleWindow:{ version:1, days:scheduleWindowDays }, courtOrder:selectedCourtOrder, teamCompetition:nextCompetition } }).then(function (result) {
          t.categorySchedule = { version:1, confirmed:true, slots:slots };
          t.scheduleWindow = (result && result.scheduleWindow) || { version:1, days:scheduleWindowDays, categoryWindows:(t.scheduleWindow && t.scheduleWindow.categoryWindows) || [] };
          t.courtOrder = selectedCourtOrder;
          t.teamCompetition = nextCompetition;
          window._teamDrawReviewApproved[String(tId)] = true;
          close();
          if (typeof opts.onReady === 'function') opts.onReady({ scope:selectedScope });
          else window.generateDrawFunction(tId);
        }).catch(function (error) {
          confirm.disabled = false; confirm.textContent = '🎲 Sortear times e confrontos';
          if (window.showNotification) window.showNotification('Agenda não salva', (error && error.message) || 'Não foi possível salvar os dias das categorias.', 'error');
        });
    };
    return true;
};

window.generateDrawFunction = function (tId) {
    const t = window._findTournamentById(tId);
    if (!t) {
        if (window._dtrace) window._dtrace('generateDraw:NO-TOURNAMENT', { tId: String(tId) });
        if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, 'Torneio indisponível. Atualize a página e tente novamente.');
        return;
    }

    // O render-harness carrega esta função isoladamente em alguns testes e a
    // extensão pode restaurar uma página antes do bloco global acima executar.
    // A aprovação é efêmera, então inicializar de forma idempotente é seguro.
    window._teamDrawReviewApproved = window._teamDrawReviewApproved || {};
    var _teamCfgForReview = window.ScoreplaceTeamCompetition && window.ScoreplaceTeamCompetition.configurationForTournament
      ? window.ScoreplaceTeamCompetition.configurationForTournament(t)
      : (t.teamCompetition || ((t.phases || [])[0] || {}).teamCompetition);
    if (!window._teamDrawReviewApproved[String(tId)] && _teamCfgForReview && _teamCfgForReview.enabled === true) {
        if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
        // Há atalhos para a chave vazia que podem ser abertos sem antes renderizar
        // a página do torneio. Eles também precisam abrir a mesma tela única —
        // inclusive a decisão todos/presentes —, jamais começar o sorteio direto.
        var _openedTeamReview = false;
        try {
            _openedTeamReview = window._showTeamCompetitionDrawReview(tId, {
                includePresenceChoice: true,
                onReady: function (choice) {
                    var scope = choice && choice.scope === 'present' ? 'present' : 'all';
                    if (typeof window._setDrawDecision === 'function') window._setDrawDecision(tId, { scope:scope });
                    if (scope === 'present' && typeof window._moveAbsentToWaitlistForPresentDraw === 'function') {
                        window._moveAbsentToWaitlistForPresentDraw(t);
                    }
                    window.generateDrawFunction(tId);
                }
            });
        } catch (_teamReviewError) {
            if (window._dtrace) window._dtrace('generateDraw:teamDrawReview:error', { message: String(_teamReviewError && _teamReviewError.message || _teamReviewError) });
        }
        if (_openedTeamReview) {
            if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId);
            return;
        }
        if (typeof window.showNotification === 'function') {
            window.showNotification('Configuração do sorteio indisponível', 'Não foi possível abrir a tela obrigatória de modo, categorias e quadras. Recarregue a página e tente novamente.', 'error');
        }
        if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, 'Não foi possível abrir a revisão do sorteio por equipes.');
        return;
    }

    /* ⛔⛔ NÃO SORTEAR COM MEIO ELENCO. ESTA É A CONSEQUÊNCIA MAIS CARA DA CLASSE.
     *
     * O elenco mora FORA do documento em 41 dos 61 torneios (`_semPesados`), e volta por uma
     * subcoleção. Entre o documento chegar e a subcoleção chegar, `t.participants` é uma
     * lista PARCIAL — e este arquivo tem CINCO `if (!Array.isArray(t.participants))
     * t.participants = []`, ou seja, ele não distingue "elenco vazio" de "elenco ainda não
     * chegou". Sem esta porta, o sorteio montava a chave com QUEM ESTAVA NA MÃO: gente de
     * fora da chave, e um evento inteiro para refazer.
     *
     * ⭐ A MÁQUINA QUE RESPONDE ISTO JÁ EXISTIA — `_elencoCarregado`, escrita para o
     * "estou inscrito?" — e o sorteio nunca perguntou. Varredura antes de escrever: ZERO
     * ocorrências de `_elencoCarregado`, `_parteFalta` ou `_faltamPesados` neste arquivo e no
     * `tournaments-draw-prep.js`. Rede que cobre a LEITURA e não cobre a AÇÃO.
     *
     * A leitura fresca deve concluir a mesma intenção de sorteio. Encerrar a ação
     * aqui obrigava o organizador a clicar de novo depois de cada atraso de rede.
     * [[project_dividir_exige_todo_escritor_ciente]] · [[feedback_a_defesa_vaza_pela_borda]] */
    if (typeof window._elencoCarregado === 'function' && !window._elencoCarregado(t)) {
        window._drawRosterLoading = window._drawRosterLoading || {};
        if (window._drawRosterLoading[String(tId)]) return;
        window._drawRosterLoading[String(tId)] = true;
        var _drawRoute = window.location && window.location.hash;
        var _finishRosterWait = function (message) {
            delete window._drawRosterLoading[String(tId)];
            if (typeof window._hideLoading === 'function') window._hideLoading();
            if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
            if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, message);
            if (message && typeof window.showNotification === 'function')
                window.showNotification('Sorteio não realizado', message, 'error');
        };
        if (typeof window._ensureTournamentLoaded !== 'function') {
            _finishRosterWait('Não foi possível carregar todos os inscritos. Atualize o torneio e tente novamente.');
            return;
        }
        if (typeof window.showNotification === 'function') {
            window.showNotification('Elenco ainda carregando',
                'Conferindo a lista completa de inscritos antes de montar as chaves.', 'info');
        }
        if (window._dtrace) window._dtrace('generateDraw:ELENCO-INCOMPLETO', { tId: String(tId), tenho: (t.participants || []).length, falta: (t._faltaOQue || []) });
        try {
            window._ensureTournamentLoaded(tId, function (fresh) {
                if (window.location && window.location.hash !== _drawRoute) {
                    _finishRosterWait();
                    return;
                }
                if (!fresh || !window._elencoCarregado(fresh)) {
                    _finishRosterWait('A leitura completa dos inscritos falhou. Confira a conexão e tente novamente.');
                    return;
                }
                delete window._drawRosterLoading[String(tId)];
                window.generateDrawFunction(tId);
            }, true);
        } catch (_rosterError) {
            _finishRosterWait('A leitura completa dos inscritos falhou. Confira a conexão e tente novamente.');
        }
        return;
    }
    if (window._dtrace) window._dtrace('generateDraw', { fmt: t.format, parts: (t.participants || []).length });
    // v1.3.40: PRÉ-CARREGA os perfis por uid ANTES do sorteio — gênero/skill/idade/nome
    // resolvem pelo PERFIL (users/{uid}), não pelo snapshot gravado no inscrito. Sem isto,
    // um roster que grava só-uid não balanceia duplas mistas (gênero vinha vazio). Carrega só
    // uids ainda NÃO cacheados; após a carga re-chama a si mesma (o cache fica quente → 2ª
    // passada não recarrega → sem recursão). _preloadUserProfiles cacheia até doc inexistente.
    if (typeof window._preloadUserProfiles === 'function' && window._userProfileCache &&
        window.FirestoreDB && window.FirestoreDB.db) {
        var _drawUids = [];
        (Array.isArray(t.participants) ? t.participants : []).forEach(function (p) {
            if (p && typeof p === 'object') [p.uid, p.p1Uid, p.p2Uid].forEach(function (u) {
                if (u && typeof u === 'string' && u.indexOf(' ') === -1 && !window._userProfileCache[u]) _drawUids.push(u);
            });
        });
        if (_drawUids.length) {
            window._preloadUserProfiles(_drawUids)
                .then(function () { window.generateDrawFunction(tId); })
                .catch(function () { window.generateDrawFunction(tId); });
            return;
        }
    }
    // v4.5.85 (ITEM 3 · Fase 4): rehidrata o nome das entradas (perfil vivo por uid) antes do
    // sorteio inicial — storage só-uid, motor lê nome. Transiente (o save re-sanitiza).
    if (typeof window._rehydrateEntryNames === 'function') window._rehydrateEntryNames(t);

    // v4.1.34 (decisão do dono): Liga (Pontos Corridos) e Rei/Rainha são formatos de
    // PARCEIROS ROTATIVOS — inscrição INDIVIDUAL. Com DUPLAS JÁ FORMADAS o rotativo juntaria
    // 2 duplas num "time de 4" (errado). "Duplas fixas jogando entre si é Fase de Grupos —
    // então não tem Rei/Rainha (nem Liga) com duplas formadas." Bloqueia direcionando pra
    // Fase de Grupos. (O Suíço de duplas NÃO cai aqui: é construtor com t.format=elim +
    // classifyFormat='swiss', pareamento dupla-vs-dupla FIXO — _isLigaFormat=false.)
    // Rei/Rainha (modo) é EXCEÇÃO ao bloqueio: o pool-prep DECOMPÕE entradas-time nos
    // membros individuais (parceiro rotativo — fix Confra, ver _isMon0 abaixo). O bloqueio
    // vale só pra Liga PADRÃO, onde dupla formada viraria "time de 4" no pareamento.
    // IMPORTANTE: ambas as perguntas são DA FASE ATUAL. O rótulo histórico do torneio
    // continua sendo Liga/Rei-Rainha depois da transição para eliminatória e não pode
    // impedir que as duplas classificadas sejam sorteadas na chave.
    var isCurrentDrawLeague = Array.isArray(t.phases)
      ? !!(window._faseCorrenteEhLiga && window._faseCorrenteEhLiga(t))
      : !!(window._isLigaFormat && window._isLigaFormat(t));
    var isCurrentDrawMonarch = Array.isArray(t.phases)
      ? (typeof window._sorteioDaFaseEhReiRainha === 'function' && window._sorteioDaFaseEhReiRainha(t))
      : (typeof window._isMonarchFormat === 'function' && window._isMonarchFormat(t));
    if (isCurrentDrawLeague && !isCurrentDrawMonarch) {
        var _hasFormedPair = (Array.isArray(t.participants) ? t.participants : []).some(function (p) {
            return p && typeof p === 'object' && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name);
        });
        if (_hasFormedPair) {
            if (typeof showAlertDialog === 'function') showAlertDialog(
                'Formato incompatível com duplas formadas',
                'Liga (Pontos Corridos) e Rei/Rainha usam parceiros ROTATIVOS — inscrição individual. Para DUPLAS FIXAS jogando entre si, use o formato "Fase de Grupos".',
                null, { type: 'warning' });
            if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
            if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, 'Há duplas formadas incompatíveis com esta fase.');
            return;
        }
    }

    // ── SORTEIO REALIZADO NÃO SE APAGA ──────────────────────────────
    // REGRA DO DONO (01/ago/2026), literal: "se já houve sorteio, não deve apagar o sorteio
    // havido para criar outro. especialmente no caso de fase eliminatória." A única situação
    // que ele abriu: "rodada extra em fase de rodadas sucessivas, caso o organizador queira
    // criar rodada extra além das programadas".
    //
    // O QUE MUDOU (v1.6.98): até aqui este gate era só um DIÁLOGO — confirmando, ele chamava
    // _clearTournamentDraw e re-sorteava do zero, MESMO com resultados lançados. Ou seja: o
    // organizador podia apagar uma chave com jogos já decididos. Agora ele RECUSA.
    //
    // E ISSO CONSERTA UM BUG LATENTE, não só fecha um buraco: em Liga MANUAL com sorteio
    // feito, o botão "🎲 Próxima Rodada" (tournaments.js) chama ESTA função — não havia
    // desvio antes deste ponto, então "próxima rodada" caía no diálogo de re-sorteio e,
    // confirmado, APAGAVA a temporada pra gerar a rodada 1 de novo. O caminho certo pra
    // "mais uma rodada" sempre foi _generateExtraRound, que ACRESCENTA sem destruir — é pra
    // lá que a fase de rodadas é roteada agora.
    //
    // Escape hatch de teste NÃO foi tocado: _resetTournamentToEnrollment segue disponível,
    // e só no SANDBOX (gate _isSandboxTournament + _isTestIdentity).
    var _hasExistingDraw = (Array.isArray(t.matches) && t.matches.length > 0) ||
        (Array.isArray(t.rounds) && t.rounds.length > 0) ||
        (Array.isArray(t.groups) && t.groups.length > 0);
    if (_hasExistingDraw) {
        if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
        if (t.superEight === true && t.superEightDrawMode === 'single') return;
        // Fase de CHAVE (eliminatória): não há "rodada extra" possível — a próxima rodada sai
        // dos vencedores, não de sorteio novo. Recusa seca. Leitura ÚNICA, compartilhada com o
        // botão "Rodada Extra" (tournaments-utils.js) pra os dois nunca divergirem.
        if (window._currentPhaseIsElimination(t)) {
            if (typeof showAlertDialog === 'function') showAlertDialog(
                'Esta chave não pode ser re-sorteada',
                'O sorteio desta fase <b>já foi realizado</b> e a chave eliminatória é uma árvore fechada — a próxima rodada sai dos vencedores, não de um sorteio novo.<br><br>' +
                'Apagar a chave descartaria os confrontos (e os resultados já lançados) de todo mundo. Se faltou alguém, use <b>entrada tardia</b>; se um jogo precisa de ajuste, corrija o <b>resultado</b> do jogo.',
                null, { type: 'warning' });
            if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, 'Esta fase já foi sorteada.');
            return;
        }
        // Fase de RODADAS SUCESSIVAS: a necessidade legítima é ACRESCENTAR uma rodada.
        if (typeof showConfirmDialog === 'function') {
            showConfirmDialog('➕ Gerar rodada extra?',
                'O sorteio desta fase já foi realizado, então ele <b>não é refeito</b>. O que dá pra fazer é gerar <b>mais uma rodada</b> além das programadas — as rodadas e os resultados que já existem ficam intactos.',
                function () { window._generateExtraRound(tId); },
                null,
                { type: 'warning', confirmText: 'Gerar rodada extra', cancelText: 'Cancelar' });
        } else {
            window._generateExtraRound(tId);
        }
        if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, 'Esta fase já foi sorteada.');
        return;
    }

    // Impede o sorteio antes de abrir painéis ou criar qualquer partida.
    if (window._isMulticategoria(t)) {
        var _noCat = window._uncategorizedDrawParticipants(t);
        if (_noCat.length) {
            var _names = _noCat.map(function(p) {
                return typeof p === 'string' ? p : (p && (p.displayName || p.name)) || '?';
            }).slice(0, 5).join(', ');
            var _extra = _noCat.length > 5 ? ' e mais ' + (_noCat.length - 5) + '...' : '';
            showAlertDialog(_t('draw.noCatTitle'),
                _t('draw.noCatMsg', { n: _noCat.length, names: _names, extra: _extra }),
                null, { type: 'warning' });
            if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, 'Há participantes sem categoria.');
            return;
        }
    }

    // Protege também atalhos que chegam diretamente aqui, sem showFinalReviewPanel.
    var _preDrawReview;
    if (window._requiresMonarchPreDrawReview(t)) {
        window._monarchDrawReviewApproved = window._monarchDrawReviewApproved || {};
        if (!window._monarchDrawReviewApproved[String(tId)]) {
            if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
            if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, 'Confirme a grade antes de sortear.');
            if (typeof window._openMonarchPreDrawReview === 'function') window._openMonarchPreDrawReview(tId);
            else if (typeof window.showAlertDialog === 'function') showAlertDialog('Revisão da grade indisponível',
                'Recarregue a página antes de sortear. É necessário conferir quadras e horários.', null, { type:'warning' });
            return;
        }
        var review = window._monarchDrawReviewApproved[String(tId)];
        _preDrawReview = typeof review === 'string' ? review : undefined;
        delete window._monarchDrawReviewApproved[String(tId)];
    }

    // v4.0.97: "Sorteando…" enquanto a chave é gerada (parte lenta: save + geração +
    // render). Some sozinho quando navega pro #bracket (hashchange) — ver _showLoading.
    // Só aqui (após os guards de re-sorteio) pra não piscar quando há diálogo/painel antes.
    if (typeof window._showLoading === 'function') window._showLoading('Sorteando…');
    // Store active tournament ID for views that need it
    window._lastActiveTournamentId = tId;

    // A deduplicação canônica corre dentro de drawRound no documento fresco. O navegador
    // só apresenta o total devolvido pelo servidor depois da confirmação do sorteio.

    // ── Times incompletos: tratados pelo painel unificado (_showRemainderPanel)
    //    chamado via showUnifiedResolutionPanel em _handleSortearClick. Aqui
    //    não precisamos mais interceptar — se chegou até generateDrawFunction,
    //    o organizador já decidiu o que fazer com o resto.

    // ── Verificação de número ímpar (formatos não-eliminatórios, exceto Grupos, Suíço e Liga) ──────
    // Fases novas decidem pelo contrato de domínio; o formato do topo só lê
    // torneios materializados antes de `phases[].kind`.
    const _drawPhase = (t.phases || [])[t.currentPhaseIndex || 0] || null;
    const _hasCanonicalKind = !!(_drawPhase && (_drawPhase.kind === 'classification' || _drawPhase.kind === 'elimination'));
    const isElim = _hasCanonicalKind
      ? _drawPhase.kind === 'elimination'
      : (t.format === 'Eliminatórias Simples' || t.format === 'Dupla Eliminatória');
    const isGruposFmt = _hasCanonicalKind
      ? (_drawPhase.kind === 'classification' && _drawPhase.classification && _drawPhase.classification.structure === 'groups')
      : (t.format === 'Fase de Grupos + Eliminatórias' || (t.format || '').indexOf('Grupo') !== -1);
    const isSuicoOrLiga = _hasCanonicalKind
      ? _drawPhase.kind === 'classification'
      : (t.format === 'Suíço Clássico' || t.classifyFormat === 'swiss' || t.currentStage === 'swiss' ||
        !!t.classificationTransition || (window._isLigaFormat && window._isLigaFormat(t)));
    if (!isElim && !isGruposFmt && !isSuicoOrLiga && !t.oddResolution && typeof window.checkOddEntries === 'function') {
        const oddInfo = window.checkOddEntries(t);
        if (oddInfo.isOdd) {
            if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, 'Resolva a entrada ímpar antes de sortear.');
            window.showUnifiedResolutionPanel(tId);
            return;
        }
    }

    // ── Verificação de potência de 2 para eliminatórias (não Grupos) ──────────────
    // `classificationTransition` é uma decisão pendente para materializar uma
    // fase classificatória seguida de eliminatória. Enquanto ela existe, não é
    // uma chave eliminatória inicial e portanto não pode cair no painel pow2.
    if (isElim && !isGruposFmt && !t.p2Resolution && !t.classificationTransition) {
        const info = window.checkPowerOf2(t);
        if (info.count < 2) {
            const _label = (info.teamSize > 1) ? 'times' : 'participantes';
            showAlertDialog(_t('draw.tooFewTitle'), _t('draw.tooFewDrawMsg', { label: _label }), null, { type: 'warning' });
            if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, 'São necessários ao menos dois participantes.');
            return;
        }
        // pow2/ímpar AUTO (elim): o programa decide sozinho (bye/play-in) — NÃO abre painel,
        // segue direto pro sorteio. Só formatos sem resolução automática abrem o painel.
        if (!info.isPowerOf2 && !(typeof window._autoResolvesPow2 === 'function' && window._autoResolvesPow2(t))) {
            if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, 'Resolva a quantidade de participantes antes de sortear.');
            window.showPowerOf2Panel(tId);
            return;
        }
    }

    // Divulgação sempre imediata a todos
    if (!t.drawVisibility) {
        t.drawVisibility = 'public';
    }

    // A preparação é uma prévia de interface. O documento que a Function sorteia é
    // sempre o fresco do servidor; snapshot algum restaura ou altera elenco pelo cliente.
    try { if (window._drawPrepSnapshots) delete window._drawPrepSnapshots[String(tId)]; } catch (_eSnapClr) {}

    // ── MOTOR CANÔNICO: a primeira fase (índice 0) é desenhada pelo MESMO generatePhase das
    // fases seguintes. A INSCRIÇÃO é a entrada da fase. SEM switch por t.format: o FORMATO
    // (Eliminatória/Grupos/Liga), o MODO (Rei/Rainha) e os eixos (categoria, VIP, dupla,
    // grupos-iguais, resolução de pot-2) são cfg que o generatePhase honra. Storage e render
    // ÚNICOS (storePhase tagueia t.matches por fase, ou t.rounds nativo pra Liga/Suíço;
    // _renderPhaseBracket via t._canonicalDraw; o avanço lê grupos/monarca de t.matches via
    // prevPhaseGroups). Só Play-in e Suíço-classificatório (escolhas de p2Resolution, NÃO
    // formatos) seguem nas suas resoluções abaixo.
    // (contrato project_unify_initial_phase_canonical — fim do caminho não-canônico da fase 0.)
    // CANONIZAÇÃO (Fase A): play-in agora roda pelo MOTOR (`_buildPhase0Cfg` passa
    // bracketResolution='playin' → generatePhase → genTierBracket resolution='playin',
    // com isPhaseRepR1 + _resolveRepFills no _advanceWinner).
    // v1.3.x: o Suíço-pow2 TAMBÉM vai pela CF (project_draw_canonization_cf_phase23_deferred) —
    // o guard `!== 'swiss'` e o ramo local saíram; o bloco abaixo roda pra TODO formato. A CF
    // (draw-core → _buildSwissClassifDraw, vendorado) monta a classificatória Suíço + gera a 1ª rodada.
    {
        // ── MOTOR NO SERVIDOR (Etapa 3 · fase B) ────────────────────────────────────────
        // O app PEDE, a CF `drawRound` SORTEIA e GRAVA. Assim todo mundo sorteia com a MESMA
        // versão do motor — app/binário de loja desatualizado não sorteia mais diferente
        // ("os cânones rodam em CF, disparados pelo app" — dono, jul/2026).
        // Os gates e painéis ACIMA ficam: são UI e já gravaram a decisão no doc
        // (p2Resolution/oddResolution/incompleteResolution); o servidor lê o que o organizador
        // decidiu e executa. SEM fallback local — o motor do cliente é justamente a versão
        // velha que se quer matar. Só 'swiss' (round-gen incremental, não canonizado) segue
        // no ramo local abaixo. Ver [[project_draw_canonization_cf]].
        var _redraw = !!t._redrawConfirmed; // o gate limpou só o LOCAL; o doc ainda tem a chave
        // ── PACOTE DE DECISÕES (v1.2.29) — a peça que faltava e derrubou a v1.2.28 ────────
        // Os painéis são UI e ESCOLHEM; quem APLICA ao elenco é a CF, com as MESMAS funções
        // (draw-decisions.js, vendorado). Antes, o elenco decidido (sem-dupla→espera, pow2→
        // espera/exclusão) só existia NA MEMÓRIA do cliente e ia pro banco de CARONA no delta
        // do _commitInitialDraw. Sem esse commit, o delta some e o servidor lê o elenco VELHO:
        // 35 inscritos → chave de 32 com 14 BYEs. Agora a escolha viaja explícita.
        //
        // O pacote leva SÓ o que NÃO chega ao doc por outro caminho. Ímpar/incompletos/chamada
        // JÁ gravam (sync/mutate) — a CF lê do doc; mandá-los seria re-aplicar sobre um doc já
        // resolvido (e "remover o último" não tem alvo: cortaria OUTRA pessoa). Os que vão
        // aqui são todos re-aplicáveis sem efeito: sem-dupla (não há mais avulso), pow2 e resto
        // (o alvo é a potência de 2, já atingida). Ver docs/sorteio-ciclo-decisoes.md.
        // v1.3.93: decisões vêm do MAPA POR TID (sobrevive à troca de objeto do onSnapshot) —
        // fallback pro campo legado t._drawDecisions se algum site antigo ainda escreveu nele.
        var _decisions = (typeof window._getDrawDecisions === 'function' ? window._getDrawDecisions(tId) : null) || t._drawDecisions || null;
        if (window._dtrace) window._dtrace('cf:send', { redraw: !!_redraw, decisions: _decisions });
        // v1.3.91 (dono): "Sorteando…" com a bola girando DURANTE o round-trip da CF. Os painéis
        // (sem-dupla/gênero/numérica) escondem o loader do _startDraw quando abrem — então aqui, no
        // último passo (a chamada da CF que pode DEMORAR), re-mostra a tela pra NÃO parecer travado.
        // Some sozinho no hashchange do #bracket (sucesso) ou no _hideLoading do catch (erro).
        if (typeof window._showLoading === 'function') window._showLoading('🎾 Sorteando…');
        var _drawCrypto = window.crypto;
        var _drawOperationId = _drawCrypto && typeof _drawCrypto.randomUUID === 'function'
          ? _drawCrypto.randomUUID() : null;
        if (!_drawOperationId && _drawCrypto && typeof _drawCrypto.getRandomValues === 'function') {
          var _drawBytes = new Uint8Array(16);
          _drawCrypto.getRandomValues(_drawBytes);
          _drawBytes[6] = (_drawBytes[6] & 15) | 64; _drawBytes[8] = (_drawBytes[8] & 63) | 128;
          var _drawHex = Array.prototype.map.call(_drawBytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
          _drawOperationId = _drawHex.slice(0, 8) + '-' + _drawHex.slice(8, 12) + '-' + _drawHex.slice(12, 16) + '-' +
            _drawHex.slice(16, 20) + '-' + _drawHex.slice(20);
        }
        if (t.rulesContractVersion >= 2 && !_drawOperationId) {
          if (typeof window._hideLoading === 'function') window._hideLoading();
          if (window.showNotification) window.showNotification('Sorteio não iniciado', 'Este dispositivo não conseguiu criar a semente do sorteio.', 'error');
          if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, 'Não foi possível gerar a semente do sorteio neste dispositivo.');
          return;
        }
        var _doDrawDispatch = function () {
        var drawRoute = window.location?.hash;
        window._callDrawRound({ tournamentId: String(tId), sandbox:!!(window.FirestoreDB && typeof window.FirestoreDB._ehSandbox === 'function' && window.FirestoreDB._ehSandbox(tId)), allowRedraw: _redraw, decisions: _decisions, operationId: _drawOperationId,
            ...(_preDrawReview ? {preDrawReview:_preDrawReview} : {}) }).then(function (_res) {
            if (window._dtrace) window._dtrace('cf:ok', { matchCount: (_res && _res.data && _res.data.matchCount) });
            var d = (_res && _res.data) || {};
            if (!d.ok || !d.tournament) throw new Error('resposta inválida do servidor');
            // Estado AUTORITATIVO do servidor no `t` local. Mutação in-place: preserva as
            // referências que outras views/closures já seguram. Vem FOLDADO (como o doc É no
            // Firestore) → hidrata igual ao ingest do listener.
            Object.keys(t).forEach(function (k) { delete t[k]; });
            Object.keys(d.tournament).forEach(function (k) { t[k] = d.tournament[k]; });
            // A revisão precisa sobreviver ao intervalo entre a resposta canônica e o
            // próximo snapshot do Firestore. Só o marcador público é mantido aqui;
            // times, confrontos e agenda continuam exclusivamente no cofre da Function.
            if (d.staged && d.tournament.pendingDraw && typeof window._rememberPendingDrawMarker === 'function') {
                window._rememberPendingDrawMarker(tId, d.tournament.pendingDraw);
            }
            if (typeof window._hydrateMonarchGroups === 'function') { try { window._hydrateMonarchGroups(t); } catch (_eH) {} }
            // A grade estimada já veio no recibo canônico de drawRound.
            try { window.AppStore._saveToCache(); } catch (_eC) {}
            // A resposta da Function confirma o fim do sorteio. Se a página já está
            // no detalhe, a hash não muda e o spinner antigo ficava preso no render.
            if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
            if (document.getElementById('final-review-panel')) { document.getElementById('final-review-panel').remove(); document.body.style.overflow = ''; }
            if (window._clearDrawDecisions) window._clearDrawDecisions(tId); // v1.3.93: sorteio efetivou → zera o pacote de decisões (próximo sorteio começa limpo)
            window._lastActiveTournamentId = tId;
            // Toast do equilíbrio: o motor é do servidor, mas quem AVISA é a UI.
            if (d.allMaleCount > 0 && typeof showNotification !== 'undefined') {
                showNotification('⚖️ Sorteio equilibrado', d.allMaleCount + ' dupla(s) ficaram 100% masculinas — não havia mulheres suficientes pra cobrir todas.', 'warning');
            }
            if (d.duplicatesRemoved > 0 && typeof showNotification !== 'undefined') {
                showNotification(_t('tdraw.dupsRemoved'), _t('tdraw.dupsRemovedMsg', { n: d.duplicatesRemoved }), 'info');
            }
            setTimeout(function () {
                if (window._sound) window._sound('sino');
                if (d.staged) {
                    showNotification('🔒 Sorteio em revisão', 'Times, confrontos e agenda estão prontos para conferência. Nada foi publicado nem notificado.', 'info');
                    // ⛔ NÃO NAVEGAR AO DETALHE ENTRE "Sorteando…" E O RESULTADO.
                    // Esse hash intermediário desmontava o loader e fazia a tela piscar
                    // no detalhe antes de abrir a grade. A transição válida é somente
                    // Sorteando… → Conferir resultado. A revisão encerra o
                    // loader depois de montar a própria interface.
                    window.__openingPendingInitialScheduleFromDraw = String(tId);
                    if (typeof window._openPendingDrawReview === 'function') {
                        window._openPendingDrawReview(tId);
                    } else {
                        window.__openingPendingInitialScheduleFromDraw = null;
                        if (typeof window._hideLoading === 'function') window._hideLoading();
                        window.location.hash = '#tournaments/' + encodeURIComponent(String(tId));
                    }
                } else {
                    // O recibo de um torneio dividido pode não trazer `matches` no
                    // documento raiz. A decisão de abrir o resultado vem do formato
                    // que acabou de ser sorteado, não da parte que o cliente recebeu.
                    var _mostrarResultado = !d.redraw && isCurrentDrawMonarch;
                    var _destinoSorteio = '#tournaments/' + encodeURIComponent(String(tId));
                    if (window.location.hash.split('?')[0] === _destinoSorteio) {
                        // Atribuir a MESMA hash não dispara hashchange. O router
                        // recarrega as partes e repinta esta página explicitamente.
                        if (typeof window._refreshDrawnTournamentHere === 'function') {
                            window._refreshDrawnTournamentHere(tId, _mostrarResultado);
                        } else {
                            if (typeof window._hideLoading === 'function') window._hideLoading();
                            if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
                            if (window.showNotification) window.showNotification('Sorteio salvo', 'Atualize o torneio para conferir os jogos.', 'warning');
                        }
                    } else {
                        // Navegação real: o router abre a grade depois de pintar o
                        // detalhe e carregar todas as partes do torneio.
                        if (_mostrarResultado) window.__drawResultAfterPublish = { id: String(tId), at: Date.now() };
                        window.location.hash = _destinoSorteio;
                    }
                    if (d.native) showNotification(_t('tdraw.started'), _t('tdraw.startedMsg', { n: d.matchCount }), 'success');
                    else showNotification(_t('draw.changesSaved'), _t('tdraw.drawDone'), 'success');
                    if (typeof window._notifyDrawPersonalized === 'function') window._notifyDrawPersonalized(t, tId);
                }
            }, 140);
        }).catch(function (err) {
            if (window._dtrace) window._dtrace('cf:ERR', { code: (err && err.code) || '', msg: String(err && err.message || err).slice(0, 120) });
            // O loader NÃO some sozinho aqui: ele só cai no hashchange do #bracket (que não
            // vai acontecer) ou no backstop de 15s. Sem esconder na mão, o toast de erro nasce
            // ATRÁS do overlay e o usuário fica 15s olhando "Sorteando…" sem conseguir ler o
            // motivo — foi exatamente o que aconteceu no 1º teste real na staging.
            if (typeof window._hideLoading === 'function') window._hideLoading();
            if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
            var gridKey=err?.details?.i18nKey;
            var cutReviewRequired=gridKey==='phaseGrid.categoryCutReviewRequired';
            var gridMessage=(cutReviewRequired || gridKey==='phaseGrid.groupAssignmentStale') && window._t
                ? window._t(gridKey) : '';
            if (typeof window._phaseGridDrawFinished === 'function')
                window._phaseGridDrawFinished(tId, gridMessage || (err && err.message) || 'O servidor não confirmou o sorteio.');
            var _code = (err && err.code) || '';
            var _msg = gridMessage || (err && err.message) || String(err);
            window._lastSaveError = { tournamentId: tId, code: _code, message: _msg, at: new Date().toISOString() };
            if (cutReviewRequired && window.location?.hash===drawRoute &&
                typeof window._ensureTournamentLoaded==='function' && typeof window._openMonarchPreDrawReview==='function') {
                window._ensureTournamentLoaded(tId, function (fresh) {
                    if (window.location?.hash!==drawRoute) return;
                    if (fresh && window._openMonarchPreDrawReview(tId)) return;
                    showNotification('⚠️ Sorteio não realizado', _msg.substring(0, 200), 'error');
                }, true);
                return;
            }
            if (/already-drawn/.test(_msg)) {
                showNotification('⚠️ Já sorteado', 'Outro organizador sorteou este torneio agora há pouco. Atualize a tela pra ver a chave.', 'warning');
            } else if (_code === 'functions/permission-denied') {
                showNotification('⚠️ Sem permissão', 'Só o organizador ou um co-organizador pode sortear.', 'error');
            } else if (/swiss-not-canonical/.test(_msg)) {
                showNotification('⚠️ Sorteio não realizado', 'Este formato ainda não é sorteado pelo servidor. Avise o desenvolvedor.', 'error');
            } else {
                showNotification('⚠️ Sorteio não realizado', _msg.substring(0, 200), 'error');
            }
        });
        }; // fecha _doDrawDispatch
        // O despacho não reescreve o elenco: decisões declarativas seguem no payload e
        // drawRound relê o torneio fresco, aplica o motor canônico e persiste uma vez.
        _doDrawDispatch();
        return;
    }
    // Suíço-pow2: removido o ramo local — a resolução 'swiss' flui pela CF drawRound (bloco
    // acima), igual a todo formato. O motor (draw-core → _buildSwissClassifDraw, vendorado)
    // monta a classificatória Suíço + gera a 1ª rodada; o toast do Suíço vem via a resposta
    // da CF (d.native/matchCount). Ver project_draw_canonization_cf_phase23_deferred.
};

// Build nextMatchId links for single elim bracket
// Gera TODAS as rodadas futuras (R2, R3, ..., Final) com participantes TBD
// Suporta categorias: cada categoria tem seu próprio chaveamento independente
window._buildNextMatchLinks = function (t) {
    if (!t.matches || !t.matches.length) return;
    // Repechage tournaments already have all rounds + links built — skip
    if (t.hasRepechage) return;

    // Agrupar matches R1 por categoria
    var _catSet = {};
    t.matches.filter(function(m) { return m.round === 1; }).forEach(function(m) {
        var cat = m.category || '';
        if (!_catSet[cat]) _catSet[cat] = true;
    });
    var _categories = Object.keys(_catSet);

    _categories.forEach(function(catName) {
        // Filtrar matches desta categoria
        var catMatches = t.matches.filter(function(m) {
            return (m.category || '') === catName;
        });

        var roundsMap = {};
        catMatches.forEach(function(m) {
            if (!roundsMap[m.round]) roundsMap[m.round] = [];
            roundsMap[m.round].push(m);
        });

        var r1Matches = (roundsMap[1] || []).length;
        if (r1Matches === 0) return;
        var totalRounds = Math.ceil(Math.log2(r1Matches * 2));
        var timestamp = Date.now();

        for (var r = 2; r <= totalRounds; r++) {
            var prevRound = roundsMap[r - 1] || [];
            var expectedNext = Math.ceil(prevRound.length / 2);
            if (!roundsMap[r]) roundsMap[r] = [];

            while (roundsMap[r].length < expectedNext) {
                var idx = roundsMap[r].length;
                var nm = {
                    id: 'match-r' + r + '-' + idx + '-' + (timestamp + r) + (catName ? '-' + catName.replace(/\s+/g, '_') : ''),
                    round: r,
                    p1: 'TBD', p2: 'TBD', winner: null
                };
                if (catName) nm.category = catName;
                roundsMap[r].push(nm);
                window._appendCanonicalColumn(t, { phase: 'elim', round: r, matches: [nm] });
            }

            prevRound.forEach(function(m, idx) {
                var nextMatchIdx = Math.floor(idx / 2);
                if (roundsMap[r][nextMatchIdx]) {
                    m.nextMatchId = roundsMap[r][nextMatchIdx].id;
                }
            });
        }

        // Processar BYE matches — avançar automaticamente
        (roundsMap[1] || []).forEach(function(m) {
            if (m.isBye && m.winner && m.nextMatchId) {
                var next = t.matches.find(function(nm) { return nm.id === m.nextMatchId; });
                if (next) {
                    if (!next.p1 || next.p1 === 'TBD') next.p1 = m.winner;
                    else if (!next.p2 || next.p2 === 'TBD') next.p2 = m.winner;
                }
            }
        });
    });
};

// ─── Build Double Elimination Bracket ───────────────────────────────
window._buildDoubleElimBracket = function (t, opts) {
    if (!t.matches || !t.matches.length) return;
    // Dupla Eliminatória pow2 LIMPA (sem play-in/bye): também é a estrutura nova — a entrada
    // tardia usa o preenchimento de BYE (e, sem bye, deixa o tardio na espera em vez de criar
    // repFill que double-booka). project_bye_rep_auto_resolution.
    t._duplaAutoStructure = true;
    const ts = (opts && opts.ts) || Date.now();   /* 2.2: determinístico quando a CF injeta o carimbo da operação; sem ele, Date.now() como sempre */;
    // v4.1.29: phase-aware. opts.phaseIndex → só olha a R1 do upper DAQUELA fase e tagueia
    // TODOS os jogos novos (upper R2+/lower/grand) com phaseIndex (senão o render da fase,
    // que filtra por phaseIndex, não os enxerga). Sem opts = fase única (comportamento antigo).
    const _pi = (opts && opts.phaseIndex != null) ? opts.phaseIndex : null;
    const _cat = opts && opts.category != null ? String(opts.category) : null;
    const _idSuffix = _cat == null ? '' : '-' + _cat.replace(/[^A-Za-z0-9_-]+/g, '_');
    const _append = (phase, bracket, round, m) => {
        if (_cat != null) m.category = _cat;
        window._appendCanonicalColumn(t, { phase, bracket, round, matches: [m] });
    };
    const _beforeIds = (_pi != null) ? {} : null;
    if (_pi != null) t.matches.forEach(function (m) { if (m && m.id) _beforeIds[m.id] = 1; });

    // --- UPPER BRACKET: build rounds like single elim ---
    const upperR1 = t.matches.filter(m => m.round === 1 && (_cat == null || m.category === _cat) &&
        (_pi == null || ((m.phaseIndex || 0) === _pi && (m.bracket === 'upper' || !m.bracket))));
    const totalUpperRounds = Math.ceil(Math.log2(upperR1.length * 2));

    // Create upper bracket shell rounds
    const upperRounds = { 1: upperR1 };
    for (let r = 2; r <= totalUpperRounds; r++) {
        const prevCount = (upperRounds[r - 1] || []).length;
        const nextCount = Math.ceil(prevCount / 2);
        upperRounds[r] = [];
        for (let i = 0; i < nextCount; i++) {
            const m = {
                id: `upper-r${r}-${i}-${ts}${_idSuffix}`,
                round: r,
                bracket: 'upper',
                label: `Upper R${r} • P${i + 1}`,
                p1: 'TBD', p2: 'TBD', winner: null
            };
            upperRounds[r].push(m);
            _append('elim', 'upper', r, m);
        }
    }

    // Link upper bracket: winner → next upper, loser → lower
    for (let r = 1; r < totalUpperRounds; r++) {
        const cur = upperRounds[r];
        const nxt = upperRounds[r + 1];
        cur.forEach((m, idx) => {
            const nextIdx = Math.floor(idx / 2);
            if (nxt[nextIdx]) m.nextMatchId = nxt[nextIdx].id;
        });
    }

    // --- LOWER BRACKET ---
    // v1.0.91-beta: Lower bracket has 2*totalUpperRounds - 2 rounds
    // (era 'totalUpperRounds-1)*2-1' que estava ERRADO — não criava a Lower
    // Final). Estrutura: rounds alternando "merge" (recebem upper losers) e
    // "battle" (LR winners enfrentam-se internamente). O ÚLTIMO merge round
    // é a LOWER FINAL: LR(n) winner + UR(final) loser jogam pra ir pra GF.
    // User: 'deveria haver uma lower final? acho que é isso e essa não
    // aparece no chaveamento.'
    const lowerRounds = {};
    let lowerRoundNum = 1;

    // For each upper round (1 to totalUpperRounds), losers drop to lower
    // v1.0.91-beta: <= em vez de < — pra incluir o upper final loser na
    // Lower Final. Antes (com <), o UR final loser ficava órfão e LR3
    // winner ia direto pra GF (Lower Final inexistente).
    for (let ur = 1; ur <= totalUpperRounds; ur++) {
        const upperLosersCount = upperRounds[ur].length;

        if (ur === 1) {
            // Lower R1: upper R1 losers play each other
            const matchCount = Math.ceil(upperLosersCount / 2);
            lowerRounds[lowerRoundNum] = [];
            for (let i = 0; i < matchCount; i++) {
                const m = {
                    id: `lower-r${lowerRoundNum}-${i}-${ts}${_idSuffix}`,
                    round: lowerRoundNum,
                    bracket: 'lower',
                    label: `Lower R${lowerRoundNum} • P${i + 1}`,
                    p1: 'TBD', p2: 'TBD', winner: null
                };
                lowerRounds[lowerRoundNum].push(m);
                _append('elim', 'lower', lowerRoundNum, m);
            }

            // Link upper R1 losers → lower R1
            upperRounds[1].forEach((um, idx) => {
                const lowerIdx = Math.floor(idx / 2);
                if (lowerRounds[lowerRoundNum][lowerIdx]) {
                    um.loserMatchId = lowerRounds[lowerRoundNum][lowerIdx].id;
                }
            });

            lowerRoundNum++;
        } else {
            // "Merge" round: lower winners vs upper losers dropping down
            const actualMergeCount = (lowerRounds[lowerRoundNum - 1] || []).length;

            lowerRounds[lowerRoundNum] = [];
            for (let i = 0; i < actualMergeCount; i++) {
                const m = {
                    id: `lower-r${lowerRoundNum}-${i}-${ts}${_idSuffix}`,
                    round: lowerRoundNum,
                    bracket: 'lower',
                    label: `Lower R${lowerRoundNum} • P${i + 1}`,
                    p1: 'TBD', p2: 'TBD', winner: null
                };
                lowerRounds[lowerRoundNum].push(m);
                _append('elim', 'lower', lowerRoundNum, m);
            }

            // Link previous lower round winners → this round
            (lowerRounds[lowerRoundNum - 1] || []).forEach((lm, idx) => {
                if (lowerRounds[lowerRoundNum][idx]) {
                    lm.nextMatchId = lowerRounds[lowerRoundNum][idx].id;
                }
            });

            // Link upper round losers → this merge round
            upperRounds[ur].forEach((um, idx) => {
                if (lowerRounds[lowerRoundNum][idx]) {
                    um.loserMatchId = lowerRounds[lowerRoundNum][idx].id;
                }
            });

            lowerRoundNum++;

            // "Battle" round: lower bracket internal (winners play each other)
            if (actualMergeCount > 1) {
                const battleCount = Math.ceil(actualMergeCount / 2);
                lowerRounds[lowerRoundNum] = [];
                for (let i = 0; i < battleCount; i++) {
                    const m = {
                        id: `lower-r${lowerRoundNum}-${i}-${ts}${_idSuffix}`,
                        round: lowerRoundNum,
                        bracket: 'lower',
                        label: `Lower R${lowerRoundNum} • P${i + 1}`,
                        p1: 'TBD', p2: 'TBD', winner: null
                    };
                    lowerRounds[lowerRoundNum].push(m);
                    _append('elim', 'lower', lowerRoundNum, m);
                }

                // Link merge round winners → battle round
                (lowerRounds[lowerRoundNum - 1] || []).forEach((lm, idx) => {
                    const nextIdx = Math.floor(idx / 2);
                    if (lowerRounds[lowerRoundNum][nextIdx]) {
                        lm.nextMatchId = lowerRounds[lowerRoundNum][nextIdx].id;
                    }
                });

                lowerRoundNum++;
            }
        }
    }

    // --- GRAND FINAL ---
    const grandFinal = {
        id: `grand-final-${ts}${_idSuffix}`,
        round: totalUpperRounds + 1,
        bracket: 'grand',
        label: 'Grande Final',
        p1: 'TBD', p2: 'TBD', winner: null
    };
    _append('grandfinal', 'grand', totalUpperRounds + 1, grandFinal);

    // Link upper bracket final winner → grand final
    const upperFinal = upperRounds[totalUpperRounds];
    if (upperFinal && upperFinal[0]) {
        upperFinal[0].nextMatchId = grandFinal.id;
    }

    // Link lower bracket final winner → grand final
    const lastLowerRound = lowerRounds[lowerRoundNum - 1];
    if (lastLowerRound && lastLowerRound[0]) {
        lastLowerRound[0].nextMatchId = grandFinal.id;
    }

    // v4.1.29: tagueia TODOS os jogos novos (upper R2+/lower/grand) com o phaseIndex da fase.
    if (_pi != null) {
        t.matches.forEach(function (m) { if (m && !_beforeIds[m.id] && m.phaseIndex == null) m.phaseIndex = _pi; });
    }

    // Auto-advance BYE winners in upper bracket
    t.matches.filter(m => m.isBye && m.winner && m.bracket === 'upper' &&
        (_cat == null || m.category === _cat) && (_pi == null || (m.phaseIndex || 0) === _pi)).forEach(m => {
        if (m.nextMatchId) {
            const next = t.matches.find(n => n.id === m.nextMatchId);
            if (next) {
                if (!next.p1 || next.p1 === 'TBD') next.p1 = m.winner;
                else if (!next.p2 || next.p2 === 'TBD') next.p2 = m.winner;
            }
        }
    });
};

// ── MOTOR ÚNICO da CHAVE INFERIOR + GRANDE FINAL (Dupla Eliminatória com repescagem) ──
// Recebe a PRÉ-RODADA (lower round 1) JÁ criada e alimentada, os arrays de rodadas do UPPER
// cujos perdedores caem (mergeUppers = [upper[1..W]] no playin), o satout (entra direto no 1º
// merge), o jogo-campeão do upper (→ grande final p1), e W (nº de rodadas do upper). Cria os
// merges (cada um absorve TODOS os sobreviventes da inferior + os perdedores da rodada superior
// correspondente) + battles finais + grande final, relinkando nextMatchId (sobreviventes da
// inferior) e loserMatchId (perdedores do upper). Contagem ÍMPAR num merge/battle → repFill
// (playin, melhor derrotado da inferior repesca) ou BYE (bye-mode). REUSADO por:
//   • _buildRepechageDoubleElim (sorteio inicial): wipe=false, pré-rodada recém-criada.
//   • _integrateLateDuplas Tier 2 (dupla tardia entra na R1 inferior com a R2 do upper já em
//     curso): wipe=true — remove lower round>=2 + grand antigos e reconstrói com a pré-rodada
//     ESTENDIDA (jogos existentes + jogo novo), preservando o upper inteiro e a R1 inferior.
// Ver project_dupla_elim_repechage / feedback_resolution_one_logic.
window._rebuildLowerBracket = function (t, opts) {
    opts = opts || {};
    if (!t || !Array.isArray(t.matches) || !Array.isArray(opts.preRound) || !Array.isArray(opts.mergeUppers)) return null;
    const _pi = (opts.phaseIndex != null) ? opts.phaseIndex : null;
    const cat = (opts.cat != null) ? opts.cat : null;
    const mode = opts.mode || 'playin';
    const W = opts.W;
    const satout = opts.satout || null;
    const upperChamp = opts.upperChamp || null;
    const ts = opts.ts || Date.now();
    const idp = (opts.idPrefix || ('rdeL-' + ts)) + '-L';   // salt '-L' → ids da inferior nunca colidem
    const BYE = 'BYE (Avança Direto)';
    let cnt = 0;

    // Tier 2 (wipe): remove lower round>=2 + grande final da MESMA categoria/fase antes de
    // reconstruir. A pré-rodada (round 1) e o upper inteiro (com resultados) são preservados.
    if (opts.wipe) {
        t.matches = t.matches.filter(function (m) {
            if (!m) return false;
            var sameCat = (cat == null) || (m.category === cat) || (m.category == null);
            var samePhase = (_pi == null) || ((m.phaseIndex || 0) === _pi);
            if (!sameCat || !samePhase) return true;                 // outra categoria/fase: intocado
            if (m.bracket === 'grand') return false;                 // grande final: reconstrói
            if (m.bracket === 'lower' && m.round >= 2) return false;  // merges/battles: reconstrói
            return true;                                             // upper + lower R1: preserva
        });
    }

    function M(bracket, round, extra) {
        const m = Object.assign({ id: idp + '-' + bracket + '-r' + round + '-' + (cnt++) + '-' + ts, bracket, round, p1: 'TBD', p2: 'TBD', winner: null }, extra || {});
        if (_pi != null) m.phaseIndex = _pi;
        if (cat != null) m.category = cat;
        if (typeof window._appendCanonicalColumn === 'function') {
            window._appendCanonicalColumn(t, { phase: (bracket === 'grand' ? 'grandfinal' : 'elim'), bracket, round, matches: [m] });
        } else { t.matches.push(m); }
        return m;
    }
    // lround continua da pré-rodada recebida (round máximo da inferior em opts.preRound = 1).
    let lround = 1;
    opts.preRound.forEach(m => { if (m && m.bracket === 'lower' && m.round > lround) lround = m.round; });
    function lowerRound(games) { lround++; const arr = []; for (let i = 0; i < games; i++) arr.push(M('lower', lround)); return arr; }
    function slotsOf(arr) { const s = []; arr.forEach(m => { s.push({ m, s: 'p1' }); s.push({ m, s: 'p2' }); }); return s; }
    function fillOdd(sl, srcRoundPrev) {
        // Repescagem no ímpar (3ª+ vida): ressuscita o MELHOR derrotado. Em modo REPESCAGEM
        // NUNCA vira bye — prioriza a PRÓPRIA rodada (que sempre tem jogos normais quando o par
        // existe); só cai pra rodada anterior num caso degenerado (rodada só com o jogo-ímpar).
        // Regra do dono: repescagem = sem bye em lugar nenhum. O jogo-ímpar é marcado
        // isPhaseRepGame p/ não ser fonte de si mesmo; tagRep → badge REP no revivido.
        if (mode === 'bye') { if (sl.s === 'p1') sl.m.p1 = BYE; else sl.m.p2 = BYE; return; }
        sl.m.isPhaseRepGame = true;
        const _has = function (r) { return t.matches.some(m => m && m.bracket === 'lower' && m.round === r && !m.isPhaseRepGame && (cat == null || m.category === cat)); };
        const src = _has(lround) ? lround : srcRoundPrev;
        if (!_has(src)) { if (sl.s === 'p1') sl.m.p1 = BYE; else sl.m.p2 = BYE; return; } // degenerado: sem fonte
        (sl.m.repFill = sl.m.repFill || []).push({ slot: sl.s, srcBracket: 'lower', srcRound: src, rank: 0, cat, tagRep: true });
    }

    let prevLower = opts.preRound.slice();
    let alive = prevLower.length;
    const K = opts.mergeUppers.length;
    for (let w = 0; w < K; w++) {
        const upLosers = opts.mergeUppers[w] || [];
        const directNames = (w === 0 && satout) ? [satout] : [];
        let entrants = alive + upLosers.length + directNames.length;
        const repNeed = entrants % 2;
        entrants += repNeed;
        const merge = lowerRound(entrants / 2);
        const s = slotsOf(merge); let si = 0;
        prevLower.forEach(pm => { const sl = s[si++]; pm.nextMatchId = sl.m.id; pm.nextSlot = sl.s; });
        upLosers.forEach(um => { const sl = s[si++]; um.loserMatchId = sl.m.id; um.loserSlot = sl.s; });
        directNames.forEach(d => {
            const sl = s[si++];
            if (d.loserFeed) {
                // wiring DINÂMICO: o perdedor do jogo-fonte (repGame da dupla ímpar) cai NESTE slot
                // quando o jogo é decidido (via _advanceWinner/loserMatchId). Não há nome no build.
                d.loserFeed.loserMatchId = sl.m.id; d.loserFeed.loserSlot = sl.s;
            } else if (sl.s === 'p1') { sl.m.p1 = d.name; if (d.obj) sl.m.team1Obj = d.obj; }
            else { sl.m.p2 = d.name; if (d.obj) sl.m.team2Obj = d.obj; }
        });
        if (repNeed) fillOdd(s[si++], lround - 1);
        prevLower = merge; alive = merge.length;
    }
    // battles finais (sem battle intercalada entre merges): reduz a 1 depois de consumir todo o
    // upper. Pra 14 duplas: pré 3, merge 4, merge 3, merge 2 (semi), battle 1 (final) = 3-4-3-2-1.
    while (alive > 1) {
        let bent = alive; const brep = bent % 2; bent += brep;
        const battle = lowerRound(bent / 2);
        const bs = slotsOf(battle); let bsi = 0;
        prevLower.forEach(pm => { const sl = bs[bsi++]; pm.nextMatchId = sl.m.id; pm.nextSlot = sl.s; });
        if (brep) fillOdd(bs[bsi++], lround - 1);
        prevLower = battle; alive = battle.length;
    }

    // ---- GRANDE FINAL ----
    const gf = M('grand', W + 1, { label: 'Grande Final' });
    if (upperChamp) { upperChamp.nextMatchId = gf.id; upperChamp.nextSlot = 'p1'; }
    if (prevLower && prevLower[0]) { prevLower[0].nextMatchId = gf.id; prevLower[0].nextSlot = 'p2'; }

    // resolve vagas repFill já decididas (BYEs inferiores auto-resolvem no _advanceWinner).
    if (typeof window._resolveRepFills === 'function') { try { window._resolveRepFills(t); } catch (e) {} }
    return gf;
};

// ── DUPLA ELIMINATÓRIA fora de potência de 2, com REPESCAGEM (não elimina na 1ª) ──
// Lê a repescagem R1 (round 0, isPhaseRepR1) que o _duplaR1FromPool criou e monta:
//   • CHAVE SUPERIOR de T: R1 (T/2 jogos) = g vencedores da repescagem + os `promote`
//     MELHORES derrotados que sobem (repFill); R2+ halving normal.
//   • CHAVE INFERIOR: pré-rodada com os `toLower` derrotados que sobraram (todos jogam de
//     novo — ninguém eliminado na 1ª) + rodadas de merge (absorve os perdedores do upper)
//     e battle, com REPESCAGEM sempre que a contagem der ímpar (o melhor derrotado da
//     rodada anterior entra em vez de dar BYE).
//   • GRANDE FINAL: campeão superior × campeão inferior.
// As vagas de repescagem são preenchidas por _resolveRepFills quando a rodada-fonte fecha.
// Ver project_dupla_elim_repechage. meta = { g,T,promote,toLower,hasSat,satName,satObj,idPrefix }.
window._buildRepechageDoubleElim = function (t, meta, opts) {
    if (!t || !meta || !Array.isArray(t.matches)) return;
    // MARCA a estrutura nova (resolução automática: play-in ou bye, pow2 limpo + byes, SEM
    // repescagem). A entrada tardia lê esta flag pra PREENCHER um BYE em vez de criar repFill
    // (que ressuscitaria um derrotado já vivo na inferior = double-book). project_bye_rep_auto_resolution.
    t._duplaAutoStructure = true;
    const _pi = (opts && opts.phaseIndex != null) ? opts.phaseIndex : null;
    const ts = (opts && opts.ts) || Date.now();   /* 2.2: determinístico quando a CF injeta o carimbo da operação; sem ele, Date.now() como sempre */;
    let cnt = 0;
    const idp = meta.idPrefix || ('rde-' + ts);
    const cat = (meta.category != null) ? meta.category : null;   // 1 chave por categoria
    const mode = meta.mode || 'playin';                          // 'playin' (repescagem) | 'bye'
    const BYE = 'BYE (Avança Direto)';

    function M(bracket, round, extra) {
        const m = Object.assign({ id: idp + '-' + bracket + '-r' + round + '-' + (cnt++) + '-' + ts, bracket, round, p1: 'TBD', p2: 'TBD', winner: null }, extra || {});
        if (_pi != null) m.phaseIndex = _pi;
        if (cat != null) m.category = cat;
        if (typeof window._appendCanonicalColumn === 'function') {
            window._appendCanonicalColumn(t, { phase: (bracket === 'grand' ? 'grandfinal' : 'elim'), bracket, round, matches: [m] });
        } else { t.matches.push(m); }
        return m;
    }
    let lround = 0;
    function lowerRound(games) { lround++; const arr = []; for (let i = 0; i < games; i++) arr.push(M('lower', lround)); return arr; }
    function slotsOf(arr) { const s = []; arr.forEach(m => { s.push({ m, s: 'p1' }); s.push({ m, s: 'p2' }); }); return s; }

    // ---- CHAVE SUPERIOR + preparação da PRÉ-rodada inferior (por modo) ----
    // Os DOIS modos convergem no MESMO motor de chave inferior (merge/battle + suavização
    // de ímpar por repFill). O que difere é só COMO a chave superior nasce e quem cai na
    // pré-rodada inferior. feedback_resolution_one_logic.
    const upper = {};
    let W, preGames, feedPre, mergeUppers, satout = null;

    if (mode === 'bye') {
        // ⚠️ WIP / ATUALMENTE INALCANÇÁVEL: BYE em dupla-elim fora de pow2 ainda NÃO é robusto
        // (fluxo assimétrico na chave inferior com muitos byes → vagas mortas p/ n grande).
        // _duplaR1FromPool NÃO emite mode:'bye' hoje → este ramo não roda. Mantido como base
        // p/ o fix futuro (com referência de algoritmo). Resolução canônica atual = playin.
        // Upper R1 já veio bye-preenchida (semeada, cabeças folgam) do _duplaR1FromPool.
        const hi = meta.hi;
        W = Math.round(Math.log(hi) / Math.log(2));
        upper[1] = t.matches.filter(m => m && m.round === 1 && m.bracket === 'upper' && (cat == null || m.category === cat) && (_pi == null || (m.phaseIndex || 0) === _pi))
            .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        for (let r = 2; r <= W; r++) {
            upper[r] = [];
            const pc = upper[r - 1].length / 2;
            for (let j = 0; j < pc; j++) upper[r].push(M('upper', r));
            upper[r - 1].forEach((pm, idx) => { const nm = upper[r][Math.floor(idx / 2)]; pm.nextMatchId = nm.id; pm.nextSlot = (idx % 2 === 0) ? 'p1' : 'p2'; });
        }
        // BYE da R1 auto-avança pra R2 já no sorteio (o jogo-BYE não dropa "perdedor").
        upper[1].forEach(m => {
            if (m.isBye && m.winner && m.nextMatchId) {
                const nx = upper[2] && upper[2].filter(x => x.id === m.nextMatchId)[0];
                if (nx) { if (m.nextSlot === 'p1') nx.p1 = m.winner; else if (m.nextSlot === 'p2') nx.p2 = m.winner; if (m.team1Obj) nx[m.nextSlot === 'p1' ? 'team1Obj' : 'team2Obj'] = m.team1Obj; }
            }
        });
        const realLosers = upper[1].filter(m => !m.isBye);   // só jogos reais dropam pra inferior
        preGames = Math.ceil(realLosers.length / 2);
        feedPre = function (pre) {
            const s = slotsOf(pre); let si = 0;
            realLosers.forEach(um => { const sl = s[si++]; um.loserMatchId = sl.m.id; um.loserSlot = sl.s; });
            for (; si < s.length; si++) { const sl = s[si]; if (sl.s === 'p1') sl.m.p1 = BYE; else sl.m.p2 = BYE; } // sobra ímpar → BYE inferior (auto-resolve)
        };
        mergeUppers = []; for (let r = 2; r <= W; r++) mergeUppers.push(upper[r]);
    } else {
        // ── PLAY-IN CLÁSSICO (planilha do dono, project_bye_rep_auto_resolution) ────────────
        // A chave SUPERIOR é uma pow2 LIMPA de P_lo (maior pow2 ≤ n): o _duplaR1FromPool já
        // emitiu o round 0 (play-in, `reps` jogos entre os piores) + round 1 (R1 sup, P_lo/2
        // jogos, com os diretos postos e os vencedores do play-in ligados via nextMatchId).
        // Aqui montamos o upper R2..W (halving) e alimentamos a pré-rodada INFERIOR com TODOS
        // os perdedores da R1 sup + TODOS os perdedores do play-in (2ª vida — ninguém eliminado
        // na 1ª). A superior é pow2 limpa ⇒ SEM rodada ímpar ⇒ SEM repFill/ressurreição ⇒ SEM
        // double-book. A inferior usa BYE no ímpar (a repescagem recursiva foi SUBSTITUÍDA por
        // esta resolução automática — o modo do _rebuildLowerBracket vai como 'bye'). Ver
        // [[project_bye_rep_auto_resolution]] e [[project_lower_bracket_recursive_repechage]].
        const P_lo = meta.P_lo;
        W = Math.round(Math.log(P_lo) / Math.log(2));
        upper[1] = t.matches.filter(m => m && m.round === 1 && m.bracket === 'upper' && (cat == null || m.category === cat) && (_pi == null || (m.phaseIndex || 0) === _pi))
            .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        const playin = t.matches.filter(m => m && m.round === 0 && m.isPlayIn && m.bracket === 'upper' && (cat == null || m.category === cat) && (_pi == null || (m.phaseIndex || 0) === _pi))
            .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        if (!upper[1].length) return;
        for (let r = 2; r <= W; r++) {
            upper[r] = [];
            const pc = upper[r - 1].length / 2;
            for (let j = 0; j < pc; j++) upper[r].push(M('upper', r));
            upper[r - 1].forEach((pm, idx) => { const nm = upper[r][Math.floor(idx / 2)]; pm.nextMatchId = nm.id; pm.nextSlot = (idx % 2 === 0) ? 'p1' : 'p2'; });
        }
        // PRÉ-RODADA INFERIOR = perdedores da R1 sup (todos reais, sem bye) + perdedores do
        // play-in. ⌈entrantes/2⌉ jogos; sobra ímpar → BYE (auto-resolve no _advanceWinner).
        const preEntrants = upper[1].length + playin.length;
        preGames = Math.ceil(preEntrants / 2);
        feedPre = function (pre) {
            const s = slotsOf(pre); let si = 0;
            upper[1].forEach(um => { const sl = s[si++]; um.loserMatchId = sl.m.id; um.loserSlot = sl.s; });
            playin.forEach(pg => { const sl = s[si++]; pg.loserMatchId = sl.m.id; pg.loserSlot = sl.s; });
            for (; si < s.length; si++) { const sl = s[si]; if (sl.s === 'p1') sl.m.p1 = BYE; else sl.m.p2 = BYE; }
        };
        mergeUppers = []; for (let r = 2; r <= W; r++) mergeUppers.push(upper[r]);
        satout = null;
    }

    // ---- CHAVE INFERIOR + GRANDE FINAL (motor ÚNICO — extraído p/ _rebuildLowerBracket) ----
    // A pré-rodada (lower round 1) nasce aqui (por modo, via feedPre); merges/battles/grande
    // final saem no motor reusável (o MESMO usado quando duplas tardias entram na R1 inferior —
    // _integrateLateDuplas Tier 2). Ver project_dupla_elim_repechage.
    let prevLower = lowerRound(preGames);
    feedPre(prevLower);
    // Chave inferior + grande final via motor único. O ÍMPAR sempre vira BYE (mode:'bye') — os
    // DOIS modos (bye/play-in) são pow2 limpos na superior; a repescagem recursiva antiga foi
    // substituída pela resolução automática. Ver project_bye_rep_auto_resolution.
    window._rebuildLowerBracket(t, {
        preRound: prevLower, mergeUppers: mergeUppers, satout: satout,
        upperChamp: (upper[W] && upper[W][0]) || null, W: W, mode: 'bye',
        cat: cat, phaseIndex: _pi, idPrefix: idp, ts: ts, wipe: false
    });
};

// RECOMPUTA a superior R2+ e a chave INFERIOR a partir da R1 sup REAL, MANTENDO os confrontos da
// R1 (nunca re-sorteia). Só em chave FRESCA (nenhum resultado real). A entrada tardia ADITIVA deixa
// a chave fora de proporção (ex.: 6 R1 → 4 R2 + 2 inf em vez de 3/3); isto refaz o downstream em
// ÁRVORE MÍNIMA (⌈E/2⌉ por rodada, BYE onde o ímpar precisa equilibrar). O motor único
// _rebuildLowerBracket conta perdedores por `mergeUppers[w].length` — então excluímos os BYE-games
// (folga do ímpar não solta perdedor), senão sobra vaga morta e a chave não fecha.
// Ver project_dupla_elim_minimal_tree_canon e project_dupla_downstream_bye_deadend.
window._rebuildDuplaDownstream = function (t, _mode) {
    if (!t || !Array.isArray(t.matches) || typeof window._rebuildLowerBracket !== 'function') return 0;
    if (typeof window._collectAllMatches !== 'function') return 0;
    var REP = (_mode !== 'bye');                               // PADRÃO = repescagem no ímpar (dupla-elim clássica, com vacância na inferior); 'bye' força folga
    var BYE = 'BYE (Avança Direto)';
    if (window._collectAllMatches(t).some(function (m) { return m && m.winner && !m.isBye; })) return 0; // em andamento
    var cats = window._isMulticategoria(t) ? t.combinedCategories.slice() : [null];
    var pi = (t.currentPhaseIndex || 0), did = 0;
    cats.forEach(function (cat) {
        var _c = function (m) { return cat == null || m.category === cat; };
        var r1 = window._collectAllMatches(t).filter(function (m) {
            return m && m.bracket === 'upper' && m.round === 1 && _c(m) && (pi == null || (m.phaseIndex || 0) === pi);
        }).sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
        if (r1.length < 2) return;
        // R1 precisa estar COMPLETA: nenhum slot "a definir"/TBD pendente (BYE conta como resolvido).
        // Se pendente, PULA esta categoria — a recompute wiparia um tardio ainda esperando parceiro.
        // Auto-guarda: seguro chamar em qualquer ponto. NÃO basear em awaitsLatePartner — o flag pode
        // ficar RESÍDUO num jogo já com os 2 lados reais (o parceiro chegou); checa o SLOT de verdade.
        var _slotPend = function (v) { return (!v || v === 'TBD' || /a definir/i.test(String(v))); }; // BYE NÃO conta
        if (r1.some(function (m) { return _slotPend(m.p1) || _slotPend(m.p2); })) return;
        r1.forEach(function (m) { if (m.awaitsLatePartner) delete m.awaitsLatePartner; }); // limpa flag resíduo (jogo completo)
        var minR = 1;
        var _wipe = function (m) { return m && _c(m) && (m.round > minR || m.bracket === 'lower' || m.bracket === 'grand'); };
        t.matches = t.matches.filter(function (m) { return !_wipe(m); });
        if (Array.isArray(t.rounds)) t.rounds.forEach(function (col) { if (col && Array.isArray(col.matches)) col.matches = col.matches.filter(function (m) { return !_wipe(m); }); });
        if (cat == null) t.thirdPlaceMatch = null;                 // dupla-elim NÃO tem 3º lugar (stray de t.thirdPlaceMatch)
        var ts = Date.now(), cnt = 0, idp = 'rdd-' + ts;
        function M(bracket, round, extra) {
            var m = Object.assign({ id: idp + '-' + bracket + '-r' + round + '-' + (cnt++) + '-' + ts, bracket: bracket, round: round, p1: 'TBD', p2: 'TBD', winner: null }, extra || {});
            if (pi != null) m.phaseIndex = pi;
            if (cat != null) m.category = cat;
            if (typeof window._appendCanonicalColumn === 'function') window._appendCanonicalColumn(t, { phase: 'elim', bracket: bracket, round: round, matches: [m] });
            else t.matches.push(m);
            return m;
        }
        function slotsOf(arr) { var s = []; arr.forEach(function (m) { s.push({ m: m, s: 'p1' }); s.push({ m: m, s: 'p2' }); }); return s; }
        // ---- SUPERIOR R2..W (⌈prev/2⌉ jogos; slot que sobra = BYE → jogo vira bye-game) ----
        var upper = { 1: r1 }, W = 1, prev = r1;
        while (prev.length > 1) {
            var r = W + 1, gc = Math.ceil(prev.length / 2), cur = [];
            for (var j = 0; j < gc; j++) cur.push(M('upper', r));
            var s = slotsOf(cur), si = 0;
            prev.forEach(function (pm) { var sl = s[si++]; pm.nextMatchId = sl.m.id; pm.nextSlot = sl.s; });
            for (; si < s.length; si++) {
                var sl = s[si];
                if (REP) {
                    // Repescagem no ímpar: o slot recebe o MELHOR perdedor da rodada superior anterior,
                    // que SOBE (e libera o slot dele na inferior via vacância em _resolveRepFills).
                    sl.m.isPhaseRepGame = true;
                    (sl.m.repFill = sl.m.repFill || []).push({ slot: sl.s, srcBracket: 'upper', srcRound: r - 1, rank: 0, cat: cat, tagRep: true });
                } else {
                    if (sl.s === 'p1') sl.m.p1 = BYE; else sl.m.p2 = BYE; sl.m.isByeGame = true;
                }
            }
            upper[r] = cur; W = r; prev = cur;
        }
        // ---- INFERIOR: pré-rodada = perdedores da R1 sup (SÓ jogos reais; bye da R1 não solta) ----
        var _isBye = function (m) { return m && (m.isByeGame || m.isBye || m.p1 === BYE || m.p2 === BYE); };
        var r1real = r1.filter(function (m) { return !_isBye(m); });
        var pre = [], preGames = Math.max(1, Math.ceil(r1real.length / 2));
        for (var k = 0; k < preGames; k++) pre.push(M('lower', 1));
        var ps = slotsOf(pre), psi = 0;
        r1real.forEach(function (um) { var sl = ps[psi++]; um.loserMatchId = sl.m.id; um.loserSlot = sl.s; });
        for (; psi < ps.length; psi++) { var sl = ps[psi]; if (sl.s === 'p1') sl.m.p1 = BYE; else sl.m.p2 = BYE; }
        // mergeUppers = R2..W SÓ jogos reais (bye-game não solta perdedor → excluído p/ não criar vaga morta)
        var mergeUppers = [];
        for (var rr = 2; rr <= W; rr++) mergeUppers.push((upper[rr] || []).filter(function (m) { return !m.isByeGame; }));
        window._rebuildLowerBracket(t, {
            preRound: pre, mergeUppers: mergeUppers, satout: null,
            upperChamp: (upper[W] && upper[W][0]) || null, W: W, mode: (REP ? 'playin' : 'bye'),
            cat: cat, phaseIndex: pi, idPrefix: idp, ts: ts, wipe: false
        });
        // RESOLVE byes (R1 + downstream): jogo com um lado real e o outro BYE auto-avança o real.
        // Loop porque avançar um bye preenche o slot seguinte, que pode virar OUTRO bye pronto.
        // (Mesmo princípio do _buildDoubleElimBracket, que resolve os byes da R1 no build.)
        var _empb = function (v) { return !v || v === 'TBD' || v === BYE || /a definir/i.test(String(v)); };
        var chg = true, guard = 0;
        while (chg && guard++ < 200) {
            chg = false;
            window._collectAllMatches(t).forEach(function (m) {
                if (!m || m.winner || !_c(m)) return;
                var b1 = (m.p1 === BYE), b2 = (m.p2 === BYE);
                if (b1 === b2) return;                                // 0 ou 2 byes → não resolve aqui
                var real = b1 ? m.p2 : m.p1;
                if (_empb(real)) return;                             // lado real ainda não chegou
                m.winner = real; m.isBye = true;
                if (typeof window._advanceWinner === 'function') { try { window._advanceWinner(t, m); } catch (e) {} }
                chg = true;
            });
        }
        did++;
    });
    return did;
};

// Conta o total de jogos de uma Dupla Eliminatória com repescagem (n fora de pow2).
// ESPELHA a cadência do _buildRepechageDoubleElim (aritmética pura, sem montar nada) —
// usado pelas estimativas dos painéis de resolução pra o número prometido == o sorteio real.
window._countRepechageDoubleElim = function (n) {
    if (!(n > 2) || (n & (n - 1)) === 0) return null;
    // v1.3.159 — ÁRVORE MÍNIMA (mesma aritmética do builder novo; a de potência de 2 saiu junto
    // com o modelo antigo). 1ª rodada = ⌈n/2⌉ jogos (o da ímpar incluso quando n é ímpar).
    var F = Math.ceil(n / 2);
    var total = F;
    // Superior: ⌈E/2⌉ por rodada até sobrar 1 (o repescado do ímpar OCUPA vaga, não cria jogo).
    var upRounds = [], cur = F;
    while (cur > 1) { var nx = Math.ceil(cur / 2); upRounds.push(nx); total += nx; cur = nx; }
    // Pré-rodada inferior: TODOS os derrotados da 1ª superior caem aqui (jeito clássico).
    var alive = Math.ceil(F / 2); total += alive;
    // Encontros: cada rodada da superior derruba os seus; ímpar vira 1 repescado (ocupa vaga).
    for (var w = 0; w < upRounds.length; w++) {
        var ent = alive + upRounds[w];
        ent += ent % 2;
        var merge = ent / 2; total += merge; alive = merge;
    }
    while (alive > 1) { var b = alive; b += b % 2; var battle = b / 2; total += battle; alive = battle; } // confronto(s) final(is)
    return total + 1;                                // grande final
};

// ========== Drag-and-drop handlers ==========
window.handleDragStart = function (e, idx, tId) {
    e.dataTransfer.setData('text/plain', JSON.stringify({ idx, tId }));
    e.dataTransfer.effectAllowed = 'move';
    setTimeout(() => e.target.style.opacity = '0.4', 0);
    // v2.7.89: guarda ONDE o card foi pego (pra centrar a seção compacta nesse ponto).
    window._spDragPickY = (typeof e.clientY === 'number' && e.clientY > 0) ? e.clientY : (window.innerHeight / 2);
    // v2.7.86/87: esconde o card arrastado da lista + compacta os outros (só-nome,
    // grade) — drop mais perto. setTimeout pra não corromper a imagem do drag.
    setTimeout(function () { if (window._markDragSource) window._markDragSource(e.target); if (window._setDragCompact) window._setDragCompact(true); }, 0);
    // Store participant data for potential use
    var t = (window.AppStore.tournaments || []).find(function(x) { return String(x.id) === String(tId); });
    if (t && Array.isArray(t.participants) && t.participants[idx]) {
      window._participantDragData = t.participants[idx];
    }
    // Show crown drop target while dragging
    var crownBtn = document.getElementById('crown-org-btn');
    if (crownBtn) crownBtn.style.display = 'flex';
    if (typeof window._setOrgDropActive === 'function') window._setOrgDropActive(true);
};

window.handleDragEnd = function (e) {
    e.target.style.opacity = '1';
    window._participantDragData = null;
    // Hide crown drop target
    var crownBtn = document.getElementById('crown-org-btn');
    if (crownBtn) crownBtn.style.display = 'none';
    if (typeof window._setOrgDropActive === 'function') window._setOrgDropActive(false);
    // Restore original styles on all cards that might have been highlighted
    document.querySelectorAll('.participant-card').forEach(c => {
        if (c.dataset.originalBg) {
            c.style.background = c.dataset.originalBg;
            c.style.border = c.dataset.originalBorder;
            delete c.dataset.originalBg;
            delete c.dataset.originalBorder;
        }
    });
};

window.handleDragOver = function (e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
};

window.handleDragEnter = function (e) {
    e.preventDefault();
    const card = e.currentTarget;
    if (!card.dataset.originalBg) {
        card.dataset.originalBg = card.style.background;
        card.dataset.originalBorder = card.style.border;
    }
    card.style.border = '2px dashed var(--primary-color)';
    card.style.background = 'rgba(255,255,255,0.05)';
};

window.handleDragLeave = function (e) {
    const card = e.currentTarget;
    if (card.dataset.originalBg) {
        card.style.background = card.dataset.originalBg;
        card.style.border = card.dataset.originalBorder;
    }
};

window.handleDropTeam = function (e, targetIdx) {
    e.preventDefault();

    try {
        const data = JSON.parse(e.dataTransfer.getData('text/plain'));
        const sourceIdx = data.idx;
        const tId = data.tId;

        if (sourceIdx === targetIdx) return;

        const t = window._findTournamentById(tId);
        if (!t) return;

        // v2.0.0: modo individual NÃO bloqueia mais o drop — a MESCLAGEM
        // (substituir um placeholder pela pessoa real) vale em qualquer modo.
        // A formação de equipe é que fica restrita a modo não-individual (e
        // pré-sorteio); isso é decidido no overlay via allowTeam.

        // Capturar referências AGORA (antes do dialog — evita índices stale)
        const arr0 = Array.isArray(t.participants) ? t.participants : Object.values(t.participants);
        const p1snap = arr0[sourceIdx];
        const p2snap = arr0[targetIdx];
        if (!p1snap || !p2snap) return;

        const name1 = typeof p1snap === 'string' ? p1snap : (window._pName ? window._pName(p1snap, '') : (p1snap.displayName || p1snap.name || ''));
        const name2 = typeof p2snap === 'string' ? p2snap : (window._pName ? window._pName(p2snap, '') : (p2snap.displayName || p2snap.name || ''));

        if (!name1 || !name2 || name1 === name2) return;
        if (window._entryTeamMembers(p1snap) || window._entryTeamMembers(p2snap)) { // v3.0.x: "já em dupla" por estrutura, não por '/' no nome
            showAlertDialog('Já em dupla', 'Um dos participantes já está em dupla. Desfaça a dupla existente antes.', null, { type: 'warning' });
            return;
        }

        const uid1 = typeof p1snap === 'object' ? (p1snap.uid || '') : '';
        const uid2 = typeof p2snap === 'object' ? (p2snap.uid || '') : '';
        const manualParticipantId1 = typeof p1snap === 'object' ? (p1snap.manualParticipantId || '') : '';
        const manualParticipantId2 = typeof p2snap === 'object' ? (p2snap.manualParticipantId || '') : '';
        const newName = name1 + ' / ' + name2;

        // v2.7.75: organizador SEMPRE recebe o overlay com 🔵 Formar equipe +
        // 🔴 Mesclar (vermelho). Mesclar só aparece quando EXATAMENTE um lado é
        // real (tem uid) e o outro é genérico — e passa por aceite do usuário
        // real. Formar equipe num torneio individual passa a permitir times pra
        // todos. Participante (não-org) só pareia A SI MESMO (nunca mescla).
        var _hasMatchesD = (Array.isArray(t.matches) && t.matches.length) ||
                           (Array.isArray(t.rounds) && t.rounds.length) ||
                           (Array.isArray(t.groups) && t.groups.length);
        var _drawDoneD = !!_hasMatchesD || t.status === 'started' || t.status === 'in_progress';
        var _isOrgDrag = window._souOrganizador(t);
        var _oneRealOneGeneric = (!!uid1) !== (!!uid2); // mescla só com 1 real + 1 genérico

        if (!_isOrgDrag) {
            // Participante: arrastar o PRÓPRIO card sobre outro = propor dupla (com aceite).
            window._participantSelfPair(tId, name1, uid1, name2, uid2);
            return;
        }
        window._showDropChoiceOverlay({
            tId: tId,
            sourceName: name1, sourceUid: uid1, sourceManualParticipantId: manualParticipantId1,
            targetName: name2, targetUid: uid2, targetManualParticipantId: manualParticipantId2,
            ruleAllowsTeam: (parseInt(t.teamSize || 1, 10) >= 2) ||
                (typeof window._isTeamEnrollMode === 'function' && window._isTeamEnrollMode(t.enrollmentMode || t.enrollment)),
            drawDone: _drawDoneD,
            canMerge: _oneRealOneGeneric
        });

    } catch (err) { window._error(err); }
};

// ── v2.7.75: overlay de escolha ao soltar um card sobre outro (organizador) ───
//  🔵 Formar equipe (azul) SEMPRE — se a regra é individual, avisa que vai
//     passar a permitir times pra todos.
//  🔴 Mesclar jogador (vermelho) só quando 1 lado é real (uid) e o outro é
//     genérico — e dispara aceite do usuário real (vale só no torneio).
window._showDropChoiceOverlay = function(opts) {
    var old = document.getElementById('drop-choice-overlay');
    if (old) old.remove();
    var esc = function(s) { return window._safeHtml ? window._safeHtml(s) : String(s == null ? '' : s); };
    var ov = document.createElement('div');
    ov.id = 'drop-choice-overlay';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.72);z-index:10045;display:flex;align-items:center;justify-content:center;padding:20px;';
    var btnTeam = '<button id="dc-team" style="flex:1;background:linear-gradient(135deg,#3b82f6,#6366f1);color:#fff;border:none;border-radius:10px;padding:12px 10px;font-weight:800;font-size:0.9rem;cursor:pointer;">🔵 Formar equipe</button>';
    var btnMerge = opts.canMerge
        ? '<button id="dc-merge" style="flex:1;background:linear-gradient(135deg,#dc2626,#b91c1c);color:#fff;border:none;border-radius:10px;padding:12px 10px;font-weight:800;font-size:0.9rem;cursor:pointer;">🔴 Mesclar jogador</button>'
        : '';
    // Notas explicativas — distinguir CLARAMENTE formar dupla de mesclar pessoas.
    var teamNote = opts.ruleAllowsTeam
        ? '<div style="font-size:0.72rem;color:var(--sp-c-93c5fd,#93c5fd);margin-top:2px;">🔵 <b>Formar equipe</b>: os dois viram uma dupla.</div>'
        : '<div style="font-size:0.72rem;color:var(--sp-c-fbbf24,#fbbf24);margin-top:2px;">🔵 <b>Formar equipe</b>: este torneio é individual — formar dupla vai <b>passar a permitir times pra todos</b>.</div>';
    var mergeNote = opts.canMerge
        ? '<div style="font-size:0.72rem;color:var(--sp-c-fca5a5,#fca5a5);margin-top:4px;">🔴 <b>Mesclar jogador</b>: vincula um participante genérico ao usuário real (com conta). O real assume os jogos do genérico <b>neste torneio</b>. Exige o <b>aceite</b> dele.</div>'
        : '';
    // v2.7.76: Cancelar logo ABAIXO dos 2 botões (agrupado com eles), com cara de
    // botão (fundo sólido + volume), e as notas explicativas vão pro rodapé.
    var btnCancel = '<button id="dc-cancel" style="width:100%;margin-top:10px;background:rgba(239,68,68,0.10);border:1px solid rgba(239,68,68,0.45);color:var(--sp-c-ef4444,#ef4444);border-radius:10px;padding:12px 10px;font-weight:800;font-size:0.9rem;cursor:pointer;box-shadow:inset 0 1px 0 rgba(255,255,255,0.08),0 2px 6px rgba(0,0,0,0.25);">Cancelar</button>';
    ov.innerHTML = '<div style="background:var(--bg-card);border:1px solid var(--border-color);border-radius:16px;padding:20px;max-width:400px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,0.4);">' +
        '<div style="font-weight:800;color:var(--text-bright);font-size:1rem;margin-bottom:4px;">' + esc(opts.sourceName) + ' &rarr; ' + esc(opts.targetName) + '</div>' +
        '<div style="font-size:0.8rem;color:var(--text-muted);margin-bottom:12px;">O que você quer fazer com esses dois?</div>' +
        '<div style="display:flex;gap:10px;">' + btnTeam + btnMerge + '</div>' +
        btnCancel +
        '<div style="margin-top:12px;">' + teamNote + mergeNote + '</div>' +
        '</div>';
    document.body.appendChild(ov);
    var close = function() { ov.remove(); };
    var cancelEl = document.getElementById('dc-cancel');
    if (cancelEl) cancelEl.onclick = close;
    ov.onclick = function(e) { if (e.target === ov) close(); };
    var teamEl = document.getElementById('dc-team');
    if (teamEl) teamEl.onclick = function() {
        close();
        // v2.7.81: o overlay já é a decisão → forma DIRETO (sem 2º confirm) quando a
        // regra já permite times; só confirma quando formar vai MUDAR a regra pra todos.
        window._formTeamConfirm(opts.tId, opts.sourceName, opts.sourceUid, opts.targetName, opts.targetUid, {
            changeRule: !opts.ruleAllowsTeam,
            skipConfirm: !!opts.ruleAllowsTeam,
            sourceManualParticipantId: opts.sourceManualParticipantId || '',
            targetManualParticipantId: opts.targetManualParticipantId || ''
        });
    };
    if (opts.canMerge) {
        var mergeEl = document.getElementById('dc-merge');
        if (mergeEl) mergeEl.onclick = function() {
            close();
            window._requestMergeAcceptance(opts);
        };
    }
};

// ── v2.0.0: formar equipe (lógica preservada) — v2.7.75: opts.changeRule muda a
//    regra do torneio pra permitir times (quando era individual) PRA TODOS. ────
window._formTeamConfirm = function(tId, name1, uid1, name2, uid2, opts) {
    var t = window._findTournamentById(tId);
    if (!t) return;
    if (window._initialMonarchIndividualEnrollment && window._initialMonarchIndividualEnrollment(t)) {
        if (typeof showNotification === 'function') showNotification(window._t('draw.monarchPairBlockedTitle'), window._t('draw.monarchPairBlockedBody'), 'warning');
        return;
    }
    var newName = name1 + ' / ' + name2;
    var _changeRule = !!(opts && opts.changeRule);
    // v2.7.81: lógica de formar a dupla extraída — o overlay chama isto DIRETO
    // (skipConfirm) porque já é a decisão; só o caso "muda a regra" passa por confirm.
    var _doForm = function() {
        // CF-ONLY (regra do dono): o cliente NÃO muta roster/regra — só dispara. A CF formPair
        // funde (computeFormPair) + aplica "muda a regra" (enrollmentMode→misto via changeRule) +
        // marca "Já formadas" + replica pro SB, atômico; e integrateLateEntries integra na chave.
        // Aqui só LÊ o uid de cada membro pra montar o payload. Zero splice/save local.
        var arr = Array.isArray(t.participants) ? t.participants : Object.values(t.participants);
        var findEntry = function(uid, manualParticipantId) {
            if (uid) { var e = arr.find(function(p) { return typeof p === 'object' && p && p.uid === uid; }); if (e) return e; }
            if (manualParticipantId) return arr.find(function(p) { return typeof p === 'object' && p && p.manualParticipantId === manualParticipantId; });
            return null;
        };
        var p1final = findEntry(uid1, opts && opts.sourceManualParticipantId), p2final = findEntry(uid2, opts && opts.targetManualParticipantId);
        if (!p1final || !p2final || p1final === p2final) return;
        var fuid1 = typeof p1final === 'object' ? (p1final.uid || '') : '';
        var fuid2 = typeof p2final === 'object' ? (p2final.uid || '') : '';
        var fmanual1 = typeof p1final === 'object' ? (p1final.manualParticipantId || '') : '';
        var fmanual2 = typeof p2final === 'object' ? (p2final.manualParticipantId || '') : '';
        var fcategory1 = typeof p1final === 'object' ? String(p1final.categoryId || '').trim() : '';
        var fcategory2 = typeof p2final === 'object' ? String(p2final.categoryId || '').trim() : '';
        var fcanonical = !!(t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint);
        // Reservas de placeholder vivem fora de `registrations` até virarem
        // pessoas reais. Em torneio de duplas, duas reservas sem categoria
        // continuam podendo formar uma dupla; a categoria será definida depois.
        var _placeholderPairNoCategory = !!(
            fcanonical && (!fcategory1 || fcategory1 === '__uncategorized__') && (!fcategory2 || fcategory2 === '__uncategorized__') &&
            parseInt(t.teamSize || 1, 10) >= 2 &&
            p1final && p2final &&
            (p1final.isPlaceholder === true || p1final.genericPlaceholderReservation === true) &&
            (p2final.isPlaceholder === true || p2final.genericPlaceholderReservation === true)
        );
        if (!(window.FirestoreDB && typeof window.FirestoreDB.formPair === 'function')) {
            if (typeof showNotification === 'function') showNotification('Sem conexão', 'Não foi possível formar a dupla agora — tente de novo.', 'warning');
            return;
        }
        var _hasBracketDF = !!((t.matches && t.matches.length) || (t.rounds && t.rounds.length) || (t.groups && t.groups.length));
        if ((!fuid1 && !fmanual1) || (!fuid2 && !fmanual2) ||
            (fcanonical && (!fcategory1 || fcategory1 !== fcategory2) && !_placeholderPairNoCategory)) {
            if (typeof showNotification === 'function') showNotification('Dupla sem identidade ou categoria válida', 'Atualize ou materialize o elenco antes de formar a dupla.', 'warning');
            return;
        }
        window.FirestoreDB.formPair(tId, { uid1: fuid1, manualId1: fmanual1, name1: name1, uid2: fuid2, manualId2: fmanual2, name2: name2, categoryId: fcanonical && !_placeholderPairNoCategory ? fcategory1 : '', changeRule: !!_changeRule })
            .then(function (result) {
                if (typeof showNotification === 'function') showNotification('👫 Dupla formada!', newName, 'success');
                if (_hasBracketDF && typeof window._triggerLateIntegration === 'function') { try { window._triggerLateIntegration(t, { force: true }); } catch (e) {} }
                var repaint = function (fresh) {
                    var A = window.AppStore;
                    if (fresh && A) {
                        [A.tournaments, A.publicDiscovery].forEach(function (arr) {
                            if (!Array.isArray(arr)) return;
                            for (var i = 0; i < arr.length; i++) {
                                if (arr[i] && String(arr[i].id) === String(tId)) arr[i] = fresh;
                            }
                        });
                    }
                    var container = document.getElementById('view-container');
                    if (container) renderTournaments(container, tId);
                };
                // A resposta da transação é a fotografia autoritativa do roster.
                // Não fazemos uma segunda leitura aqui: ela pode voltar do cache
                // enquanto o listener ainda está entregando o snapshot anterior.
                // Reservas que ainda não foram materializadas continuam na seção
                // “Sem dupla”; as duas reservas recém-pareadas já vêm no retorno
                // como uma entrada `p1*/p2*` e deixam de ser duplicadas.
                if (result && Array.isArray(result.participants)) {
                    var fresh = Object.assign({}, t);
                    var canonical = result.participants.slice();
                    var represented = {};
                    canonical.forEach(function (entry) {
                        if (!entry || typeof entry !== 'object') return;
                        [entry.manualParticipantId, entry.p1ManualId, entry.p2ManualId].forEach(function (id) {
                            id = String(id || '').trim();
                            if (id) represented[id] = true;
                        });
                    });
                    var reservations = Array.isArray(t.placeholderReservations) ? t.placeholderReservations : [];
                    reservations.forEach(function (entry) {
                        if (!entry || entry.isPlaceholder !== true) return;
                        var id = String(entry.manualParticipantId || '').trim();
                        var label = String(entry.displayName || entry.name || '').trim();
                        if (id && label && !represented[id]) {
                            canonical.push({ name: label, displayName: label, manualParticipantId: id,
                                isPlaceholder: true, genericPlaceholderReservation: entry.genericPlaceholderReservation === true,
                                ...(entry.categoryId ? { categoryId:entry.categoryId, category:entry.category,
                                    categories:Array.isArray(entry.categories) ? entry.categories : [entry.category].filter(Boolean) } : {}) });
                        }
                    });
                    fresh.participants = canonical;
                    repaint(fresh);
                } else {
                    repaint(null);
                }
            })
            .catch(function (e) { if (typeof showNotification === 'function') showNotification('Não foi possível formar a dupla', (e && e.message) || '', 'warning'); });
    };
    if (opts && opts.skipConfirm) { _doForm(); return; }
    var _eNew = window._safeHtml(newName), _e1 = window._safeHtml(name1), _e2 = window._safeHtml(name2); // v3.0.x: escapa nomes (showConfirmDialog renderiza message como HTML)
    var _msg = _changeRule
        ? ('Este torneio é individual. Formar a dupla "' + _eNew + '" vai <b>passar a permitir times pra todos</b> (a regra do torneio muda). Confirmar?')
        : (_e1 + ' e ' + _e2 + ' formarão a dupla "' + _eNew + '". Confirmar?');
    showConfirmDialog(
        _changeRule ? 'Formar dupla (muda a regra)' : 'Formar dupla',
        _msg,
        _doForm,
        null,
        { type: 'info', confirmText: 'Formar dupla', cancelText: _t('btn.keepSeparate') }
    );
};

// ── v2.0.0: substitui o nome de um participante em TODA a chave ──────────────
// (matches/grupos/rounds), inclusive dentro de strings de dupla "A / B",
// arrays team1/team2 e no campo winner. Mesmo padrão da substituição por W.O.
window._replaceParticipantNameInBracket = function(t, oldName, newName) {
    if (!t || !oldName || !newName || oldName === newName) return;
    var matches = (typeof window._collectAllMatches === 'function')
        ? window._collectAllMatches(t) : (t.matches || []);
    var swap = function(s) {
        if (typeof s !== 'string') return s;
        if (s === oldName) return newName;
        if (s.indexOf(' / ') !== -1) {
            return s.split(' / ').map(function(n) {
                return n.trim() === oldName ? newName : n.trim();
            }).join(' / ');
        }
        return s;
    };
    matches.forEach(function(m) {
        if (!m) return;
        m.p1 = swap(m.p1);
        m.p2 = swap(m.p2);
        if (m.winner) m.winner = swap(m.winner);
        if (Array.isArray(m.team1)) { var i1 = m.team1.indexOf(oldName); if (i1 !== -1) m.team1[i1] = newName; }
        if (Array.isArray(m.team2)) { var i2 = m.team2.indexOf(oldName); if (i2 !== -1) m.team2[i2] = newName; }
    });
};

// ── v2.0.0: MESCLAR — a pessoa (origem/arrastada) assume a vaga do placeholder
// (alvo). A entrada do placeholder mantém a POSIÇÃO no array, mas a IDENTIDADE
// vira a da pessoa; a entrada avulsa da pessoa é removida; o nome é substituído
// na chave (placeholder → pessoa). Guarda snapshot pra desfazer.
window._applyParticipantMergeFresh = function(t, personName, personUid, placeholderName, placeholderUid) {
    if (!t) return false;
    var arr = Array.isArray(t.participants) ? t.participants : Object.values(t.participants);
    var findIdx = function(uid, name) {
        if (uid) {
            var i = arr.findIndex(function(p) { return typeof p === 'object' && p && p.uid === uid; });
            if (i !== -1) return i;
        }
        return arr.findIndex(function(p) {
            var n = typeof p === 'string' ? p : (p.displayName || p.name || '');
            return n === name;
        });
    };
    var pIdx = findIdx(personUid, personName);          // pessoa (origem)
    var phIdx = findIdx(placeholderUid, placeholderName); // placeholder (alvo)
    if (pIdx === -1 || phIdx === -1 || pIdx === phIdx) return false;
    var personObj = typeof arr[pIdx] === 'object' ? arr[pIdx] : { displayName: arr[pIdx], name: arr[pIdx] };
    var placeholderObj = typeof arr[phIdx] === 'object' ? arr[phIdx] : { displayName: arr[phIdx], name: arr[phIdx] };
    var undo = {
        placeholder: JSON.parse(JSON.stringify(placeholderObj)),
        person: JSON.parse(JSON.stringify(personObj))
    };
    var newEntry = {
        displayName: personName, name: personName,
        uid: personObj.uid || '',
        email: personObj.email || '',
        photoURL: personObj.photoURL || '',
        _mergedFrom: undo
    };
    if (personObj.category) newEntry.category = personObj.category;
    if (personObj.gender) newEntry.gender = personObj.gender;
    arr[phIdx] = newEntry;       // placeholder vira a pessoa (mantém posição)
    arr.splice(pIdx, 1);         // remove a entrada avulsa da pessoa
    t.participants = arr;
    window._replaceParticipantNameInBracket(t, placeholderName, personName);
    return true;
};

window._mergeParticipantConfirm = function(tId, personName, personUid, placeholderName, placeholderUid, reqId) {
    if (typeof window._callCF !== 'function') return Promise.resolve(false);
    var t = window._findTournamentById(tId);
    var canonical = !!(t && Array.isArray(t.pendingCanonicalParticipantClaims) && t.pendingCanonicalParticipantClaims.some(function(r) { return r.id === reqId; }));
    var payload = { tournamentId: String(tId), action: 'accept' };
    var request = canonical
      ? window._callCF('resolveCanonicalParticipantClaim', Object.assign(payload, { claimId: String(reqId || '') }))
      : window._callCF('resolveParticipantMerge', Object.assign(payload, { requestId: String(reqId || '') }));
    return request.then(function(out) {
        var ok = !!(out && out.ok && out.changed);
        if (ok) {
            var container = document.getElementById('view-container');
            if (container) renderTournaments(container, tId);
            if (typeof showNotification === 'function') showNotification(
              canonical ? 'Vínculo concluído' : 'Mesclado',
              canonical ? 'Sua conta foi vinculada à vaga manual.' : personName + ' assumiu a vaga de ' + placeholderName + '.',
              'success'
            );
        }
        return ok;
    }).catch(function(err) {
        if (window._warn) window._warn('[merge] aceite recusado', err);
        return false;
    });
};

// ── v2.7.75: MESCLA COM ACEITE ───────────────────────────────────────────────
// Mesclar vincula um participante GENÉRICO (sem conta) ao usuário REAL (com uid).
// O real assume os jogos/resultados do genérico NESTE torneio. Como é uma
// identidade real sendo afetada, NÃO mescla na hora: registra uma pendência em
// t.pendingMerges[], notifica o uid real e só mescla quando ELE aceitar.
window._requestMergeAcceptance = function(opts) {
    var t = window.AppStore.tournaments.find(function(tour) { return tour.id.toString() === opts.tId.toString(); });
    if (!t) return;
    var realName, realUid, genericName, manualParticipantId;
    if (opts.sourceUid && !opts.targetUid) { realName = opts.sourceName; realUid = opts.sourceUid; genericName = opts.targetName; manualParticipantId = opts.targetManualParticipantId; }
    else if (!opts.sourceUid && opts.targetUid) { realName = opts.targetName; realUid = opts.targetUid; genericName = opts.sourceName; manualParticipantId = opts.sourceManualParticipantId; }
    else {
        if (typeof showNotification === 'function') showNotification('Não dá pra mesclar', 'A mescla só vincula UM participante genérico a UM usuário real (com conta).', 'warning');
        return;
    }
    if (!manualParticipantId) {
        if (typeof showNotification === 'function') showNotification('Vaga sem identificador', 'Atualize a inscrição manual antes de vinculá-la a uma conta.', 'warning');
        return;
    }
    showConfirmDialog('🔴 Mesclar jogador',
        '“' + window._safeHtml(realName) + '” (usuário real) vai assumir os jogos de “' + window._safeHtml(genericName) + '” <b>só neste torneio</b>. Vamos enviar um pedido de aceite pra <b>' + window._safeHtml(realName) + '</b> — a mescla só acontece se ele aceitar. Enviar o pedido?',
        function() {
            if (typeof window._callCF !== 'function') return;
            var canonical = !!(t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint);
            var payload = canonical
              ? { tournamentId: String(opts.tId), accountUid: String(realUid), manualParticipantId: String(manualParticipantId) }
              : { tournamentId: String(opts.tId), realUid: String(realUid), manualParticipantId: String(manualParticipantId) };
            var request = canonical
              ? window._callCF('requestCanonicalParticipantClaim', payload)
              : window._callCF('requestParticipantMerge', payload);
            request
              .then(function(out) {
                if (!out || !out.ok) return;
                if (typeof window._sendUserNotification === 'function') window._sendUserNotification(realUid, {
                    type: 'enrollment_new', title: '🔗 Pedido de vínculo',
                    message: 'A organização quer que você assuma a participação de “' + window._safeHtml(genericName) + '” no torneio ' + window._safeHtml(t.name || '') + '. Abra o torneio para aceitar ou recusar.',
                    tournamentId: String(t.id), tournamentName: t.name || '', level: 'fundamental'
                });
                if (typeof showNotification === 'function') showNotification('Pedido enviado', 'Aguardando ' + realName + ' aceitar o vínculo.', 'success');
                if (typeof window._softRefreshView === 'function') window._softRefreshView();
              }).catch(function(err) { if (typeof showNotification === 'function') showNotification('Não foi possível enviar o pedido', (err && err.message) || '', 'warning'); });
        }, null, { type: 'warning', confirmText: 'Enviar pedido', cancelText: 'Cancelar' });
};

// O usuário REAL aceita o vínculo → executa a mescla (assume a vaga do genérico).
window._acceptMergeRequest = function(tId, reqId) {
    var t = window._findTournamentById(tId);
    var canonical = t && Array.isArray(t.pendingCanonicalParticipantClaims) && t.pendingCanonicalParticipantClaims.filter(function(r) { return r.id === reqId; })[0];
    var req = canonical || (t && Array.isArray(t.pendingMerges) && t.pendingMerges.filter(function(r) { return r.id === reqId; })[0]);
    if (!req) return;
    var myUid = (window.AppStore.currentUser || {}).uid;
    if (!myUid || myUid !== (canonical ? req.accountUid : req.realUid)) { if (typeof showNotification === 'function') showNotification('Sem permissão', 'Só o usuário indicado pode aceitar este vínculo.', 'warning'); return; }
    if (window._mergePromptShown) delete window._mergePromptShown[reqId];
    window._mergeParticipantConfirm(tId, req.realName, req.realUid, req.genericName, '', reqId).then(function(ok) {
        if (!ok) return;
        var requesterUid = canonical ? req.requestedByUid : req.byUid;
        if (requesterUid && typeof window._sendUserNotification === 'function') window._sendUserNotification(requesterUid, { type: 'enrollment_new', title: '✅ Vínculo aceito', message: canonical ? 'A conta indicada aceitou o vínculo de uma vaga manual em ' + window._safeHtml(t.name || '') + '.' : window._safeHtml(req.realName) + ' aceitou assumir “' + window._safeHtml(req.genericName) + '” em ' + window._safeHtml(t.name || '') + '.', tournamentId: String(t.id), tournamentName: t.name || '', level: 'all' });
    });
};

// O usuário REAL recusa o vínculo → descarta a pendência e avisa o organizador.
window._rejectMergeRequest = function(tId, reqId) {
    var t = window._findTournamentById(tId);
    var canonical = t && Array.isArray(t.pendingCanonicalParticipantClaims) && t.pendingCanonicalParticipantClaims.filter(function(r) { return r.id === reqId; })[0];
    var req = canonical || (t && Array.isArray(t.pendingMerges) && t.pendingMerges.filter(function(r) { return r.id === reqId; })[0]);
    if (!req) return;
    var myUid = (window.AppStore.currentUser || {}).uid;
    if (!myUid || myUid !== (canonical ? req.accountUid : req.realUid)) return;
    if (window._mergePromptShown) delete window._mergePromptShown[reqId];
    if (typeof window._callCF !== 'function') return;
    var payload = { tournamentId: String(tId), action: 'reject' };
    var request = canonical
      ? window._callCF('resolveCanonicalParticipantClaim', Object.assign(payload, { claimId: String(reqId) }))
      : window._callCF('resolveParticipantMerge', Object.assign(payload, { requestId: String(reqId) }));
    request.then(function(out) {
        if (!out || !out.ok) return;
        var requesterUid = canonical ? req.requestedByUid : req.byUid;
        if (requesterUid && typeof window._sendUserNotification === 'function') window._sendUserNotification(requesterUid, { type: 'enrollment_new', title: '❌ Vínculo recusado', message: canonical ? 'A conta indicada recusou o vínculo de uma vaga manual em ' + window._safeHtml(t.name || '') + '.' : window._safeHtml(req.realName) + ' recusou assumir “' + window._safeHtml(req.genericName) + '” em ' + window._safeHtml(t.name || '') + '.', tournamentId: String(t.id), tournamentName: t.name || '', level: 'all' });
        if (typeof showNotification === 'function') showNotification('Pedido recusado', 'A organização foi avisada.', 'info');
        if (typeof window._softRefreshView === 'function') window._softRefreshView();
    }).catch(function(err) { if (typeof showNotification === 'function') showNotification('Não foi possível recusar', (err && err.message) || '', 'warning'); });
};

// Mostra ao usuário REAL (quando abre o torneio) o pedido de vínculo pendente.
// Uma vez por sessão por pedido (não fica re-disparando no soft-refresh).
window._checkPendingMerges = function(t) {
    if (!t) return;
    var myUid = (window.AppStore.currentUser || {}).uid;
    if (!myUid) return;
    var canonical = Array.isArray(t.pendingCanonicalParticipantClaims) && t.pendingCanonicalParticipantClaims.filter(function(r) { return r.accountUid === myUid; })[0];
    var req = canonical || (Array.isArray(t.pendingMerges) && t.pendingMerges.filter(function(r) { return r.realUid === myUid; })[0]);
    if (!req) return;
    if (!window._mergePromptShown) window._mergePromptShown = {};
    if (window._mergePromptShown[req.id]) return;
    window._mergePromptShown[req.id] = 1;
    showConfirmDialog(
        '🔗 Pedido de vínculo',
        canonical
          ? 'A organização quer vincular sua conta a uma vaga manual neste torneio. O vínculo só pode ocorrer antes do sorteio. Aceitar?'
          : '<b>' + window._safeHtml(req.byName) + '</b> quer que você assuma a participação de “' + window._safeHtml(req.genericName) + '” no torneio <b>' + window._safeHtml(t.name || '') + '</b>. Você herda os jogos e resultados desse participante <b>neste torneio</b>. Aceitar?',
        function() { window._acceptMergeRequest(String(t.id), req.id); },
        function() { window._rejectMergeRequest(String(t.id), req.id); },
        { type: 'info', confirmText: 'Aceitar', cancelText: 'Recusar' }
    );
};

// ── v2.7.75: PARTICIPANTE pareia A SI MESMO (arrastou o próprio card sobre outro)
//    Só com a regra permitindo times + manualPairing='open'. Nunca mescla. Vira
//    convite pendente que o parceiro aceita. Espelha o fluxo de _duplaDropOn.
window._participantSelfPair = function(tId, name1, uid1, name2, uid2) {
    var t = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tId); });
    if (!t) return;
    if (t.enrollmentMode === 'individual') {
        if (typeof showNotification === 'function') showNotification('Torneio individual', 'Este torneio não permite a formação de times.', 'info');
        return;
    }
    if (t.manualPairing !== 'open' && t.manualPairing !== 'athletes_only') {
        if (typeof showNotification === 'function') showNotification('Apenas o organizador', 'Neste torneio, só o organizador forma as duplas.', 'info');
        return;
    }
    var myUid = (window.AppStore.currentUser || {}).uid;
    if (!myUid || uid1 !== myUid) {
        if (typeof showNotification === 'function') showNotification('Arraste o seu card', 'Você só pode formar dupla arrastando o SEU próprio card sobre o de outra pessoa.', 'info');
        return;
    }
    if (!uid2) {
        if (typeof showNotification === 'function') showNotification('Sem conta', name2 + ' não tem conta para aceitar o convite. Peça ao organizador para formar a dupla.', 'info');
        return;
    }
    var _send = function() {
        if (!(window.FirestoreDB && typeof window.FirestoreDB._callFn === 'function')) return;
        window.FirestoreDB._callFn('requestTournamentPair', { tournamentId: String(tId), inviteeUid: String(uid2) }).then(function(result) {
            if (result && result.tournament && typeof window._applyCFTournament === 'function') window._applyCFTournament(tId, result.tournament);
            if (result && result.action === 'confirm' && typeof window._formDuplaByUids === 'function') {
                window._formDuplaByUids(tId, result.inviterName || name1, result.inviterUid, result.inviteeName || name2, result.inviteeUid, result.requestId || '');
                return;
            }
            var email = (window.FirestoreDB && typeof window.FirestoreDB.sendPairInviteEmail === 'function') ? window.FirestoreDB.sendPairInviteEmail(String(tId), uid2) : Promise.resolve({ enviado:false });
            return Promise.resolve(email).then(function(v) { if (typeof showNotification === 'function') showNotification(v && v.enviado ? 'Convite enviado' : 'Convite registrado', v && v.enviado ? 'Aguardando ' + name2 + ' aceitar a dupla.' : name2 + ' já pode ver o convite no app.', v && v.enviado ? 'success' : 'warning'); });
        }).catch(function(e) { if (typeof showNotification === 'function') showNotification('Não foi possível enviar', (e && e.message) || 'Tente novamente.', 'error'); });
    };
    if (typeof showConfirmDialog === 'function') showConfirmDialog('🤝 Convidar para dupla?', 'Enviar convite para "' + window._safeHtml(name2) + '" formar dupla com você?', _send, null, { type: 'info', confirmText: 'Enviar convite', cancelText: 'Cancelar' });
    else _send();
};

// ── v2.0.0: DESFAZER MESCLAGEM — restaura o placeholder na posição e devolve a
// pessoa como participante avulso; reverte o nome na chave (pessoa → placeholder).
window._applyUndoParticipantMergeFresh = function(t, personName, placeholderName) {
    if (!t) return false;
    var arr = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
    var idx = arr.findIndex(function(p) { return p && typeof p === 'object' && p._mergedFrom && (p.displayName || p.name) === personName; });
    if (idx === -1) return false;
    var undo = arr[idx]._mergedFrom;
    if (!undo || !undo.placeholder || !undo.person) return false;
    var freshPlaceholderName = undo.placeholder.displayName || undo.placeholder.name;
    if (placeholderName && freshPlaceholderName !== placeholderName) return false;
    arr[idx] = JSON.parse(JSON.stringify(undo.placeholder));
    arr.push(JSON.parse(JSON.stringify(undo.person)));
    t.participants = arr;
    window._replaceParticipantNameInBracket(t, personName, freshPlaceholderName);
    return true;
};

window._undoMergeParticipant = function(tId, ref) {
    var t = window._findTournamentById(tId);
    if (!t) return;
    var arr = Array.isArray(t.participants) ? t.participants : Object.values(t.participants);
    // v2.0.2: ref pode ser o NOME (string, robusto p/ múltiplas mesclagens) ou
    // um índice (number). Acha a entrada mesclada certa.
    var entry = null, idx = -1;
    if (typeof ref === 'string') {
        idx = arr.findIndex(function(p) { return p && typeof p === 'object' && p._mergedFrom && (p.displayName || p.name) === ref; });
        if (idx !== -1) entry = arr[idx];
    } else {
        idx = ref; entry = arr[idx];
    }
    if (!(entry && typeof entry === 'object' && entry._mergedFrom)) {
        var fi = arr.findIndex(function(p) { return p && typeof p === 'object' && p._mergedFrom; });
        if (fi === -1) return;
        idx = fi; entry = arr[idx];
    }
    var undo = entry._mergedFrom;
    if (!undo) return;
    var personName = entry.displayName || entry.name;
    var placeholderName = undo.placeholder.displayName || undo.placeholder.name;
    showConfirmDialog(
        'Desfazer mesclagem',
        '“' + window._safeHtml(personName) + '” voltará a ser avulso e a vaga “' + window._safeHtml(placeholderName) + '” será restaurada na chave. Confirmar?',
        function() {
            if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
            window.FirestoreDB._callFn('undoTournamentParticipantMerge', {
                tournamentId: String(tId), personName: String(personName || ''), placeholderName: String(placeholderName || '')
            }).then(function (r) {
                if (!r || r.changed === false) return;
                var container = document.getElementById('view-container');
                if (container) renderTournaments(container, tId);
                if (typeof showNotification === 'function') showNotification('Mescla desfeita', placeholderName + ' restaurado; ' + personName + ' voltou como avulso.', 'info');
            }).catch(function (e) {
                if (typeof showNotification === 'function') showNotification('Não foi possível desfazer', (e && e.message) || 'Tente novamente.', 'error');
            });
        },
        null,
        { type: 'warning', confirmText: 'Desfazer', cancelText: 'Cancelar' }
    );
};


/**
 * v1.8.1-beta: Personalized draw / new-round notifications.
 * Each participant gets their own notification showing their specific
 * match with real name + "(você)" in the email body.
 *
 * @param {object} t      - tournament object (already mutated with matches)
 * @param {string} tId    - tournament id
 * @param {object} [opts] - { type:'new_round', roundIndex: N } for Liga rounds 2+
 *                          Defaults: type='draw', roundIndex=last round for rounds-based,
 *                          or auto-detect from groups / matches.
 *
 * Supports: Eliminatórias / Dupla Elim (t.matches R1),
 *           Liga / Suíço (t.rounds[N].matches),
 *           Grupos + Elim / Rei-Rainha (t.groups[*].rounds[0].matches).
 */
window._notifyDrawPersonalized = async function(t, tId, opts) {
    if (typeof window._sendUserNotification !== 'function') return;
    if (!window.FirestoreDB || !window.FirestoreDB.db) return;

    opts = opts || {};
    var notifType = opts.type || 'draw';
    var _tId = String(tId || t.id || '');
    var tUrl = 'https://scoreplace.app/#tournaments/' + _tId;
    var venue = t.venue || '';
    var startDate = t.startDate || '';
    var tName = t.name || 'Torneio';

    // ── Collect matches to notify about ─────────────────────────────────
    // allMatches = [{p1, p2, groupName?}]
    var allMatches = [];
    // Construtor de fases: opts.phaseIndex => notifica as partidas da fase
    // recém-materializada (tagueadas phaseIndex em t.matches), não a Liga/grupos.
    var _phaseIdx = (opts.phaseIndex != null) ? (parseInt(opts.phaseIndex, 10) || 0) : null;
    var isGroupsStage = Array.isArray(t.groups) && t.groups.length > 0 && t.currentStage === 'groups';

    if (_phaseIdx != null) {
        // Só as partidas JOGÁVEIS de entrada da fase — as rodadas seguintes e a
        // convergência (grande final/3º) têm p1/p2 = 'TBD' até os jogos anteriores
        // fecharem; o tierLabel (Ouro/Prata) vira o "grupo" nas linhas do e-mail.
        (Array.isArray(t.matches) ? t.matches : []).forEach(function(m) {
            if ((m.phaseIndex || 0) !== _phaseIdx) return;
            if (m.isBye || m.isSitOut) return;
            if (!m.p1 || m.p1 === 'TBD' || !m.p2 || m.p2 === 'TBD') return;
            allMatches.push({ p1: m.p1 || '', p2: m.p2 || '', groupName: m.tierLabel || '', label: m.label || '' });
        });
    } else if (isGroupsStage) {
        t.groups.forEach(function(g) {
            var gName = g.name || '';
            var r0 = Array.isArray(g.rounds) && g.rounds[0];
            if (r0 && Array.isArray(r0.matches)) {
                r0.matches.forEach(function(m) {
                    if (!m.isSitOut) allMatches.push({ p1: m.p1 || '', p2: m.p2 || '', groupName: gName, label: m.label || '' });
                });
            }
        });
    } else if (Array.isArray(t.rounds) && t.rounds.length > 0) {
        // Liga / Suíço — use specified roundIndex or last round
        var _ri = (opts.roundIndex !== undefined) ? opts.roundIndex : (t.rounds.length - 1);
        var _rnd = t.rounds[_ri] || {};
        (_rnd.matches || []).forEach(function(m) {
            if (!m.isSitOut) allMatches.push({ p1: m.p1 || '', p2: m.p2 || '', label: m.label || '' });
        });
    } else if (Array.isArray(t.matches)) {
        // Eliminatórias / Dupla Elim — round 1 only, skip BYEs
        t.matches.forEach(function(m) {
            if (m.round === 1 && !m.isBye && !m.isSitOut && (m.p1 || m.p2)) {
                allMatches.push({ p1: m.p1 || '', p2: m.p2 || '', label: m.label || '' });
            }
        });
    }

    if (!allMatches.length) return;

    // ── v2.3.83: prazo p/ lançar resultados = PRÓXIMO SORTEIO (data + hora).
    // Antes o e-mail mostrava t.startDate (data de início do torneio) — errado.
    // Fase de chave não tem cadência de sorteio (sem "próximo sorteio") → sem prazo.
    var _nextDraw = (_phaseIdx == null && typeof window._calcNextDrawDate === 'function') ? window._calcNextDrawDate(t) : null;
    var deadlineLabel = '';
    if (_nextDraw && !isNaN(_nextDraw.getTime())) {
        deadlineLabel = _nextDraw.toLocaleDateString('pt-BR') + ' às ' +
            _nextDraw.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    }

    // ── Build matchLines for email (Jogo N: P1 vs P2) ───────────────────
    var matchLines = allMatches.map(function(m, i) {
        var prefix = m.groupName ? (m.groupName + ' · Jogo ' + (i + 1)) : ('Jogo ' + (i + 1));
        return prefix + ': ' + (m.p1 || '?') + ' vs ' + (m.p2 || '?');
    });

    // ── Check if playerName appears in a match side (handles "A / B" teams) ──
    // v2.4.80: casa tanto o nome do TIME inteiro ("A / B") quanto um membro
    // individual ("A"). O lado de uma partida de duplas é o displayName do time
    // ("A / B"); sem a checagem de igualdade direta, o nome do time nunca casava
    // (split daria ["A","B"], nenhum == "a / b") e a dupla ficava sem jogo.
    var _isInSide = function(playerName, side) {
        if (!playerName || !side) return false;
        var pn = playerName.trim().toLowerCase();
        if (side.trim().toLowerCase() === pn) return true;
        return side.split(' / ').some(function(s) { return s.trim().toLowerCase() === pn; });
    };

    // ── Format date for WhatsApp text ────────────────────────────────────
    var _fmtDate = function(d) {
        try { var dt = new Date(d); return isNaN(dt) ? d : dt.toLocaleDateString('pt-BR'); } catch(e) { return d; }
    };

    // ── Notification labels per type ────────────────────────────────────
    var _isNewRound = (notifType === 'new_round');
    var _isPhase = (notifType === 'new_phase');
    var _phaseName = _isPhase ? ((((t.phases || [])[_phaseIdx]) || {}).name || ('Fase ' + ((_phaseIdx || 0) + 1))) : '';
    var notifIcon = _isPhase ? '🏆' : (_isNewRound ? '🔄' : '🎲');
    var notifTitle = _isPhase
        ? ('🏆 ' + _phaseName + ': ' + tName)
        : ((_isNewRound ? '🔄 Nova Rodada: ' : '🎲 Chaveamento: ') + tName);
    var baseMsg = _isPhase
        ? ('O torneio ' + tName + ' avançou para a fase ' + _phaseName + '. Confira seu próximo jogo.')
        : (_isNewRound
            ? 'Uma nova rodada foi gerada no torneio ' + tName + '.'
            : 'O chaveamento do torneio ' + tName + ' foi gerado.');
    var ctaText = _isPhase ? 'Ver fase' : (_isNewRound ? 'Ver rodada' : 'Ver chaveamento');

    // ── Notify each participant individually ─────────────────────────────
    var parts = Array.isArray(t.participants)
        ? t.participants
        : (t.participants ? Object.values(t.participants) : []);

    // v2.4.80: helper canônico — TODOS os UIDs de um participante. Duplas
    // pré-formadas são UM objeto com p1Uid/p2Uid e SEM uid de time; ler só
    // `p.uid` pulava a dupla inteira (ninguém recebia a notificação de sorteio).
    // Agora cada pessoa da dupla é notificada individualmente, com o jogo do time.
    var _allUids = (typeof window._participantUids === 'function')
        ? window._participantUids
        : function(p) { return (p && p.uid) ? [p.uid] : []; };
    var _seenUids = {};

    for (var _pi = 0; _pi < parts.length; _pi++) {
        var p = parts[_pi];
        if (typeof p === 'string') continue;

        // Nome do TIME/participante = lado da partida ("A / B" para duplas).
        var pName = p.displayName || p.name || '';
        if (!pName) continue;

        var uids = _allUids(p);
        if (!uids.length) continue;

        // Mapa uid → nome individual (duplas: p1Uid→p1Name, p2Uid→p2Name; e os
        // sub-participantes em p.participants[]). Cada membro recebe seu próprio
        // nome na notificação personalizada, mas o jogo é o do time.
        var _uidName = {};
        if (p.uid) _uidName[p.uid] = pName;
        if (p.p1Uid) _uidName[p.p1Uid] = p.p1Name || pName;
        if (p.p2Uid) _uidName[p.p2Uid] = p.p2Name || pName;
        if (Array.isArray(p.participants)) {
            p.participants.forEach(function(s) {
                if (s && s.uid) _uidName[s.uid] = s.displayName || s.name || pName;
            });
        }

        // v2.3.83: TODOS os jogos deste participante na rodada (Rei/Rainha são 3).
        var playerMatches = [];
        for (var _mi = 0; _mi < allMatches.length; _mi++) {
            var am = allMatches[_mi];
            if (_isInSide(pName, am.p1) || _isInSide(pName, am.p2)) {
                playerMatches.push({
                    num: _mi + 1,
                    label: am.label || ('Jogo ' + (_mi + 1)),
                    p1: am.p1 || '',
                    p2: am.p2 || ''
                });
            }
        }
        // Compat: 1º jogo do jogador (campos antigos ainda usados como fallback).
        var playerMatch = playerMatches.length ? { p1: playerMatches[0].p1, p2: playerMatches[0].p2 } : null;
        var playerMatchNum = playerMatches.length ? playerMatches[0].num : 0;

        // Personalized plain-text (WhatsApp): lista os jogos com time numa linha
        // e adversário na outra, + prazo de lançamento (próximo sorteio).
        var msg = baseMsg;
        if (playerMatches.length) {
            var _gamesText = playerMatches.map(function(pm) {
                return pm.label + ':\n' + (pm.p1 || '?') + '\nvs\n' + (pm.p2 || '?');
            }).join('\n\n');
            msg = notifIcon + ' ' + (_isPhase ? ('Você avançou para a fase ' + _phaseName + ' no torneio') : (_isNewRound ? 'Nova rodada no torneio' : 'Chaveamento do torneio')) +
                ' ' + tName + '!' +
                '\n\n' + _gamesText +
                (venue ? '\n\n📍 ' + venue : '') +
                (deadlineLabel ? '\n⏰ Lance os resultados até ' + deadlineLabel : '');
        }

        // Notifica CADA UID individualmente (cada membro da dupla recebe a sua).
        for (var _ui = 0; _ui < uids.length; _ui++) {
            var uid = uids[_ui];
            if (!uid || _seenUids[uid]) continue;
            _seenUids[uid] = true;
            try {
                await window._sendUserNotification(uid, {
                    type: notifType,
                    level: 'fundamental',
                    title: notifTitle,
                    message: msg,
                    tournamentId: _tId,
                    tournamentName: tName,
                    ctaUrl: tUrl,
                    ctaText: ctaText,
                    matchLines: matchLines,
                    playerMatch: playerMatch || undefined,
                    playerMatchNum: playerMatchNum || 0,
                    playerMatches: playerMatches,
                    deadline: deadlineLabel,
                    playerName: _uidName[uid] || pName,
                    venue: venue,
                    startDate: startDate
                });
            } catch(e) {
                window._warn('[notifyDrawPersonalized] uid=' + uid, e);
            }
        }
    }
};

})();

// ═══════════════════════════════════════════════════════════════════════════════════════
// COLOCAÇÃO CANÔNICA DO TARDIO (v1.3.146) — REGRA DO DONO, vale pra TODA integração tardia:
//   1) Tem algum jogo com "a definir" em ABERTO? → o tardio entra ALI.
//   2) Não tem? → cria UM jogo novo com "a definir" em aberto (o próximo tardio preenche esse).
//   3) NUNCA re-sortear e NUNCA mexer nos jogos que já existem.
// Substitui o fallback de REDRAW (_clearTournamentDraw + drawInitial), que apagava a chave inteira
// e re-sorteava tudo — o desastre relatado: "era pra entrarem no jogo 7 sem mudar nenhum dos demais
// 6 jogos; mudou tudo, dupla virou individual, criou jogo 8".
//
// "a definir" em ABERTO = slot vazio/TBD que NÃO é alimentado por outro jogo (nextMatchId/loserMatchId
// apontando pra ele). Slot que espera o VENCEDOR de outro jogo NÃO conta — preencher ali seria
// sobrescrito depois. Slot com `repFill` (espera repescado) CONTA: é exatamente o "a definir" que o
// organizador vê. Guard anti-auto-confronto: nunca colocar onde a própria entrada já está do outro lado.
// Ver [[project_late_dupla_fills_awaiting_slot]] [[project_formed_pair_roster_orphan]].
// ── DEVOLVE O REPESCADO DESLOCADO À CHAVE INFERIOR (v1.3.163, ampliado v1.3.164) ─────────────
// Dono: "o repescado nao pode ser retirado para nao jogar. mas para ser promovido para a superior
// ... isso nao é perda dele, é promocao. entao nesse caso sobe."
// Ou seja: PROMOVER é permitido, TIRAR DE JOGAR não. Quando um tardio ocupa o lugar que um
// repescado ocupava na superior (porque, se o tardio estivesse inscrito, aquele repescado nunca
// teria sido chamado), o repescado NÃO desaparece — ele volta à chave inferior, onde continua
// jogando com a derrota que já tinha. v1.3.164: se não há vaga, a 1ª inferior CRESCE um jogo
// (é a chave de N novo: com o repescado de volta são ⌈derrotados/2⌉ jogos — mesma conta do
// _syncLowerBracket, que reconcilia sobra/rebuild em seguida). Devolve true só se reacomodou;
// quem chama NÃO desloca ninguém sem o _canReturnRepescadoToLower dizer que dá.
// [[project_lower_bracket_recursive_repechage]]
window._returnRepescadoToLower = function (t, nome, entrada, fromGame) {
  if (!t || !nome || !Array.isArray(t.matches)) return false;
  var _all = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : t.matches;
  var low = _all.filter(function (m) { return m && m.bracket === 'lower'; });
  if (!low.length) return false;
  var r = Math.min.apply(null, low.map(function (m) { return (typeof m.round === 'number') ? m.round : 1; }));
  // JÁ ESTÁ EMBAIXO? Então não há o que devolver — a descida original dele nunca foi cortada
  // (é o caso do repescado do jogo da ímpar do SORTEIO, cuja promoção não cancela a descida).
  // Colocar de novo criava DUPLICATA na 1ª inferior (medido no sweep ímpar, v1.3.164). Esta
  // guarda roda ANTES de qualquer escolha de vaga — inclusive a volta ao jogo original.
  var _uidsEnt = (entrada && typeof window._participantUids === 'function') ? (window._participantUids(entrada) || []) : [];
  var _keyEnt = _uidsEnt.length ? 'u:' + _uidsEnt.slice().sort().join('+') : 'n:' + String(nome).trim().toLowerCase();
  var _keyLado = function (m, sl) {
    var u = (sl === 'p1') ? m.team1Uids : m.team2Uids;
    if (Array.isArray(u) && u.length) return 'u:' + u.slice().sort().join('+');
    var rot = String((sl === 'p1' ? m.p1 : m.p2) || '').trim().toLowerCase();
    return (!rot || rot === 'tbd') ? '' : 'n:' + rot;
  };
  var _jaEmbaixo = low.some(function (m) {
    return ((typeof m.round === 'number') ? m.round : 1) === r &&
      ['p1', 'p2'].some(function (sl) { return _keyLado(m, sl) === _keyEnt; });
  });
  if (_jaEmbaixo) return 'slot';
  // 0ª escolha (v1.3.166, dono): volta pro JOGO ORIGINAL. Só quando fromGame é jogo TARDIO
  // (isExtra) — nesses, o loserMatchId aponta EXATAMENTE pro buraco que o repescado deixou ao
  // subir (o pull re-apontou). Devolvê-lo ali REÚNE o confronto original (ele × o adversário
  // que ficou com "a definir"). O fio do jogo do tardio é solto e a dona única re-aponta o
  // perdedor pra vaga que sobrar (jogo novo). No satout do SORTEIO (não-isExtra) o
  // loserMatchId é o fio NORMAL de derrota — nunca usar como buraco.
  if (fromGame && fromGame.isExtra && fromGame.loserMatchId && fromGame.loserSlot) {
    var tgt0 = null;
    low.forEach(function (m) {
      if (!tgt0 && m && m.id === fromGame.loserMatchId && ((typeof m.round === 'number') ? m.round : 1) === r) tgt0 = m;
    });
    var _vz0 = function (v) { return !v || v === 'TBD' || /a definir/i.test(String(v)); };
    if (tgt0 && !tgt0.winner && _vz0(tgt0[fromGame.loserSlot])) {
      var sl0 = fromGame.loserSlot;
      tgt0[sl0] = nome;
      if (entrada) {
        var uids0 = (typeof window._participantUids === 'function') ? window._participantUids(entrada) : [];
        if (sl0 === 'p1') { tgt0.team1Obj = entrada; tgt0.team1Uids = uids0; tgt0.p1Uid = (uids0.length === 1 ? uids0[0] : null); }
        else { tgt0.team2Obj = entrada; tgt0.team2Uids = uids0; tgt0.p2Uid = (uids0.length === 1 ? uids0[0] : null); }
      }
      delete fromGame.loserMatchId; delete fromGame.loserSlot;
      return 'slot';
    }
  }
  var low1 = low.filter(function (m) { return ((typeof m.round === 'number') ? m.round : 1) === r && !m.winner; });
  var _vaz = function (v) { return !v || v === 'TBD' || /a definir/i.test(String(v)); };
  var _fed = function (m, sl) {
    return t.matches.some(function (x) { return x && x !== m && ((x.nextMatchId === m.id && x.nextSlot === sl) || (x.loserMatchId === m.id && x.loserSlot === sl)); });
  };
  // 1ª escolha: vaga de repescagem pendente (é literalmente o lugar dele lá embaixo)
  var alvo = null;
  low1.forEach(function (m) {
    if (alvo) return;
    (m.repFill || []).forEach(function (rf) {
      if (alvo || !rf || !rf.slot || !_vaz(m[rf.slot])) return;
      alvo = { m: m, slot: rf.slot, rf: rf };
    });
  });
  // 2ª escolha: qualquer vaga vazia que ninguém alimenta
  if (!alvo) {
    low1.forEach(function (m) {
      if (alvo) return;
      ['p1', 'p2'].forEach(function (sl) { if (!alvo && _vaz(m[sl]) && !_fed(m, sl)) alvo = { m: m, slot: sl, rf: null }; });
    });
  }
  // 3ª escolha (v1.3.164): SEM vaga → a 1ª inferior cresce um jogo (só no motor mínimo e com o
  // resto da inferior intocado — mesma guarda do rebuild). O _syncLowerBracket fecha a conta
  // (sobra vira repescagem, rodadas seguintes refeitas) logo depois, no chamador.
  var _cresceu = false;
  if (!alvo && window._canReturnRepescadoToLower(t) === 'grow') {
    _cresceu = true;
    var ng2 = { id: 'ltR-' + t.id + '-' + Date.now(), round: r, bracket: 'lower', p1: 'TBD', p2: 'TBD', winner: null };
    var _tpl2 = low1[0] || low[0] || {};
    if (_tpl2.phaseIndex != null) ng2.phaseIndex = _tpl2.phaseIndex;
    if (_tpl2.category != null) ng2.category = _tpl2.category;
    if (typeof window._appendCanonicalColumn === 'function') {
      try { window._appendCanonicalColumn(t, { phase: 'elim', bracket: 'lower', round: r, matches: [ng2] }); }
      catch (e) { t.matches.push(ng2); }
    } else { t.matches.push(ng2); }
    alvo = { m: ng2, slot: 'p1', rf: null };
  }
  if (!alvo) return false;                    // sem lugar: NÃO desloca (ele não pode parar de jogar)
  alvo.m[alvo.slot] = nome;
  if (entrada) {
    var uids = (typeof window._participantUids === 'function') ? window._participantUids(entrada) : [];
    if (alvo.slot === 'p1') { alvo.m.team1Obj = entrada; alvo.m.team1Uids = uids; }
    else { alvo.m.team2Obj = entrada; alvo.m.team2Uids = uids; }
  }
  if (alvo.rf) {
    alvo.m.repFill = (alvo.m.repFill || []).filter(function (x) { return x !== alvo.rf; });
    if (!alvo.m.repFill.length) { delete alvo.m.repFill; delete alvo.m.isPhaseRepGame; delete alvo.m.isLowerImpar; }
  }
  return _cresceu ? 'grow' : 'slot';
};

// Precheck do deslocamento (v1.3.164): dá pra reacomodar o repescado embaixo? Devolve
// 'slot' (há vaga pronta), 'grow' (não há, mas a inferior pode crescer — motor mínimo com
// rodadas seguintes intocadas) ou false (não desloca ninguém). O chamador SÓ tira o
// repescado do jogo do tardio quando isto não é false — tirar de jogar é proibido.
window._canReturnRepescadoToLower = function (t, nome, entrada) {
  if (!t || !Array.isArray(t.matches)) return false;
  var _all = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : t.matches;
  var low = _all.filter(function (m) { return m && m.bracket === 'lower'; });
  if (!low.length) return false;
  var r = Math.min.apply(null, low.map(function (m) { return (typeof m.round === 'number') ? m.round : 1; }));
  // já materializado na 1ª inferior (descida original intacta) ⇒ nada a reacomodar
  if (nome) {
    var _uidsE = (entrada && typeof window._participantUids === 'function') ? (window._participantUids(entrada) || []) : [];
    var _kE = _uidsE.length ? 'u:' + _uidsE.slice().sort().join('+') : 'n:' + String(nome).trim().toLowerCase();
    var _kL = function (m, sl) {
      var u = (sl === 'p1') ? m.team1Uids : m.team2Uids;
      if (Array.isArray(u) && u.length) return 'u:' + u.slice().sort().join('+');
      var rot = String((sl === 'p1' ? m.p1 : m.p2) || '').trim().toLowerCase();
      return (!rot || rot === 'tbd') ? '' : 'n:' + rot;
    };
    var _ja = low.some(function (m) {
      return ((typeof m.round === 'number') ? m.round : 1) === r &&
        ['p1', 'p2'].some(function (sl) { return _kL(m, sl) === _kE; });
    });
    if (_ja) return 'slot';
  }
  var low1 = low.filter(function (m) { return ((typeof m.round === 'number') ? m.round : 1) === r && !m.winner; });
  var _vaz = function (v) { return !v || v === 'TBD' || /a definir/i.test(String(v)); };
  var _fed = function (m, sl) {
    return t.matches.some(function (x) { return x && x !== m && ((x.nextMatchId === m.id && x.nextSlot === sl) || (x.loserMatchId === m.id && x.loserSlot === sl)); });
  };
  var temVaga = low1.some(function (m) {
    return ['p1', 'p2'].some(function (sl) {
      if (!_vaz(m[sl])) return false;
      if ((m.repFill || []).some(function (rf) { return rf && rf.slot === sl; })) return true;
      return !_fed(m, sl);
    });
  });
  if (temVaga) return 'slot';
  // crescer exige: motor MÍNIMO (isPhaseRepR1 na 1ª sup) + nada jogado da 2ª inferior em diante
  var supAll = _all.filter(function (m) { return m && m.bracket !== 'lower' && m.bracket !== 'grand' && !m.isThirdPlace; });
  if (!supAll.length) return false;
  var supR = Math.min.apply(null, supAll.map(function (m) { return (typeof m.round === 'number') ? m.round : 1; }));
  var minimo = supAll.some(function (m) { return ((typeof m.round === 'number') ? m.round : 1) === supR && m.isPhaseRepR1; });
  if (!minimo) return false;
  var tailOk = low.every(function (m) { return ((typeof m.round === 'number') ? m.round : 1) === r || !m.winner; }) &&
    _all.filter(function (m) { return m && m.bracket === 'grand'; }).every(function (m) { return !m.winner; });
  return tailOk ? 'grow' : false;
};

// ── RE-PROPAGAÇÃO DE DECIDIDOS (v1.3.165) ────────────────────────────────────────────────────
// Depois de um rebuild (Tier 1, dedup, cura), os fios (nextMatchId/loserMatchId) apontam pra
// jogos NOVOS com slots TBD — mas os resultados já lançados não voltam sozinhos: o _advanceWinner
// só roda na hora do resultado. Esta função re-escreve vencedor/perdedor de todo jogo DECIDIDO no
// slot VAZIO que o fio aponta. Idempotente: nunca sobrescreve slot ocupado, nunca duplica (checa
// presença por uid no jogo-alvo), nunca re-desce promovido (o fio dele foi cortado no pull).
// Medido no doc real: 6 resultados da 1ª sup com a 2ª sup e a 1ª inf zeradas = torneio travado.
window._repropagateDecided = function (t) {
  if (!t || !Array.isArray(t.matches)) return 0;
  var all = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : t.matches;
  var _vz = function (v) { return !v || v === 'TBD' || /a definir/i.test(String(v)); };
  // v1.5.4 — HEAL de AUTO-CONFRONTO: jogo PENDENTE com o mesmo time nos dois lados. Devolve pra TBD
  // o slot que é alimentado por um fio explícito ainda sem vencedor (é ele que espera alguém).
  // Cura docs que já ficaram assim (corrida entre a re-propagação do cliente e a da CF).
  (function () {
    all.forEach(function (m) {
      if (!m || m.winner || _vz(m.p1) || _vz(m.p2) || String(m.p1) !== String(m.p2)) return;
      var _fedBy = function (sl) {
        return all.some(function (x) {
          return x && x !== m && !x.winner &&
            ((x.nextMatchId === m.id && x.nextSlot === sl) || (x.loserMatchId === m.id && x.loserSlot === sl));
        });
      };
      var sl = _fedBy('p2') ? 'p2' : (_fedBy('p1') ? 'p1' : null);
      if (!sl) return;                                   // ninguém pra repor: não apaga por chute
      m[sl] = 'TBD';
      if (sl === 'p1') { m.team1Obj = null; m.team1Uids = []; m.p1Uid = null; }
      else { m.team2Obj = null; m.team2Uids = []; m.p2Uid = null; }
    });
  })();
  var _key = function (m, sl) {
    var u = (sl === 'p1') ? m.team1Uids : m.team2Uids;
    if (Array.isArray(u) && u.length) return 'u:' + u.slice().sort().join('+');
    var rot = String((sl === 'p1' ? m.p1 : m.p2) || '').trim().toLowerCase();
    return (!rot || rot === 'tbd') ? '' : 'n:' + rot;
  };
  var byId = {}; all.forEach(function (m) { if (m && m.id != null) byId[m.id] = m; });
  var changed = 0;
  all.slice().sort(function (a, b) { return ((a && a.round) || 0) - ((b && b.round) || 0); }).forEach(function (m) {
    if (!m || !m.winner) return;
    var winSl = (window._matchWinnerSide(m) === 1) ? 'p1' : 'p2';
    var loseSl = (winSl === 'p1') ? 'p2' : 'p1';
    [[m.nextMatchId, m.nextSlot, winSl], [m.loserMatchId, m.loserSlot, loseSl]].forEach(function (trio) {
      var tid = trio[0], tslot = trio[1], srcSl = trio[2];
      if (!tid) return;
      var tgt = byId[tid];
      if (!tgt || tgt === m || tgt.winner) return;
      var nome = m[srcSl];
      if (!nome || _vz(nome)) return;
      var k = _key(m, srcSl);
      // já está no jogo-alvo (por uid ou rótulo)? nada a fazer
      if (['p1', 'p2'].some(function (s) { return tgt[s] === nome || (k && _key(tgt, s) === k); })) return;
      /* REGRESSÃO — chave reconstruída após entrada tardia (29/set/2026):
       * `_advanceWinner` preenche a primeira vaga TBD quando a aresta antiga não
       * tinha `nextSlot`; a repropagação usava somente slot explícito. Assim todos
       * os jogos podiam estar decididos e a Grande Final continuar `TBD`.
       * Replicar a convenção do caminho único de avanço, sem nunca sobrescrever
       * uma vaga ocupada, mantém a reconstrução equivalente ao lançamento ao vivo. */
      var s2 = (tslot && _vz(tgt[tslot])) ? tslot :
        ((!tgt.p1 || _vz(tgt.p1)) ? 'p1' : ((!tgt.p2 || _vz(tgt.p2)) ? 'p2' : null));
      if (!s2) return;                                   // sem slot explícito vazio: não chuta
      // v1.5.4: ANTI-AUTO-CONFRONTO — nunca escrever um time no slot quando o OUTRO lado já é ele
      // mesmo (visto AO VIVO: "Kelly/Rodrigo vs Kelly/Rodrigo" numa corrida de re-propagação com o
      // doc do cliente). O outro lado é sempre reescrito por quem tem o fio explícito.
      var _outro = (s2 === 'p1') ? 'p2' : 'p1';
      if (tgt[_outro] === nome || (k && _key(tgt, _outro) === k)) return;
      tgt[s2] = nome;
      var uids = ((srcSl === 'p1') ? m.team1Uids : m.team2Uids) || [];
      var obj = (srcSl === 'p1') ? m.team1Obj : m.team2Obj;
      if (s2 === 'p1') { tgt.team1Uids = uids.slice(); tgt.p1Uid = (uids.length === 1 ? uids[0] : null); if (obj) tgt.team1Obj = obj; }
      else { tgt.team2Uids = uids.slice(); tgt.p2Uid = (uids.length === 1 ? uids[0] : null); if (obj) tgt.team2Obj = obj; }
      changed++;
    });
  });
  return changed;
};

// ── IDENTIDADE NO JOGO + CONFRONTO REPETIDO POR UID (v1.3.162, bug do dono) ──────────────────
// Dono: "marcelo x luigi esta duplicado. se enfrentam no jogo 7 e 8".
// MEDIDO no doc real: o mesmo confronto existia duas vezes na 1ª superior — um jogo com os uids
// gravados e rótulo cru ("Jogador sem perfil (aL7U)…"), outro com o rótulo resolvido
// ("Marcello / Karla") e `team1Uids`/`team2Uids` = NULL. Sem identidade, NENHUMA checagem de
// "esse confronto já existe" funciona: por uid o lado sem uid cai no fallback de nome, e por nome
// os rótulos são diferentes. Aí o mesmo par entra por um segundo caminho e o jogo duplica.
// Ver [[project_uid_identity_canon_locked]] / [[project_match_slot_uid_identity]].

// (1) Repõe a identidade que faltou: casa o rótulo do slot com a entrada do elenco e copia os uids.
//     Idempotente; nunca sobrescreve uid já gravado.
window._stampMissingMatchUids = function (t) {
  if (!t || !Array.isArray(t.matches)) return 0;
  var _nm = function (p) { return window._pName ? window._pName(p, '') : ((p && (p.displayName || p.name)) || ''); };
  var _uids = function (p) { return (typeof window._participantUids === 'function') ? window._participantUids(p) : []; };
  var porNome = {};
  (Array.isArray(t.participants) ? t.participants : []).forEach(function (p) {
    var n = String(_nm(p) || '').trim(); if (!n) return;
    var u = _uids(p); if (u && u.length) porNome[n.toLowerCase()] = u;
  });
  // v1.3.165 — HEAL do rótulo CRU "Jogador sem perfil (xxxx)": o rótulo carrega o PREFIXO do uid
  // (4 chars). Medido no doc real tour_1784727218055_sb: rep6 gravado com esse rótulo e SEM
  // team1Uids → nenhuma checagem "já está na chave" enxergava a dupla → re-integração fantasma
  // (Luigi/Adriana nos jogos 7 E 8). Resolve cada prefixo contra os uids do elenco; só cura quando
  // TODOS os prefixos do rótulo resolvem de forma ÚNICA. Também conserta o rótulo pro nome real.
  var _byPrefix = function (pfx) {
    var hits = [];
    (Array.isArray(t.participants) ? t.participants : []).forEach(function (p) {
      [p.uid, p.p1Uid, p.p2Uid].forEach(function (u) {
        if (u && String(u).slice(0, 4) === pfx && hits.indexOf(u) < 0) hits.push(u);
      });
    });
    return (hits.length === 1) ? hits[0] : null;
  };
  var _healRaw = function (rot) {
    if (!/jogador sem perfil \(/i.test(rot)) return null;
    var pfxs = [], re = /jogador sem perfil \(([^)]{1,6})\)/ig, mm;
    while ((mm = re.exec(rot))) pfxs.push(mm[1]);
    if (!pfxs.length) return null;
    var uids = pfxs.map(_byPrefix);
    if (uids.some(function (u) { return !u; })) return null;       // algum prefixo não resolve único
    // acha a ENTRADA do elenco cujo conjunto de uids bate (dupla ou solo)
    var alvo = null;
    (Array.isArray(t.participants) ? t.participants : []).forEach(function (p) {
      if (alvo) return;
      var pu = _uids(p);
      if (pu.length === uids.length && uids.every(function (u) { return pu.indexOf(u) >= 0; })) alvo = p;
    });
    return { uids: uids, entry: alvo };
  };
  var n = 0;
  (typeof window._collectAllMatches === 'function' ? window._collectAllMatches(t) : t.matches).forEach(function (m) {
    if (!m) return;
    // v1.5.10 — HEAL do rótulo "#N" + identidade INCOMPLETA de dupla. Caso real
    // (tour_1785038880593_sb, 26/jul): a dupla que entrou tarde ficou na chave como "#10" e
    // com team2Uids de UM uid só (dupla tem dois). O slot guarda o `team*Obj` COMPLETO, então
    // dá pra reconstruir os dois pela fonte única — sem depender de resolver nome nenhum.
    // Cura o doc na próxima passada da CF/render, sem migração.
    [['p1', 'team1Uids', 'team1Obj'], ['p2', 'team2Uids', 'team2Obj']].forEach(function (par) {
      var slot = par[0], campo = par[1], obj = m[par[2]];
      if (!obj || typeof obj !== 'object') return;
      var esperados = _uids(obj);
      if (!esperados.length) return;
      var atual = Array.isArray(m[campo]) ? m[campo] : [];
      if (atual.length !== esperados.length || esperados.some(function (u) { return atual.indexOf(u) < 0; })) {
        if (typeof window._setSlot === 'function') window._setSlot(m, slot, esperados, obj);
        else m[campo] = esperados.slice();
        n++;
      }
      if (/^#\d+$/.test(String(m[slot] || '').trim())) {
        var nomeVivo = _nm(obj);
        if (nomeVivo && !/^#\d+$/.test(nomeVivo)) { m[slot] = nomeVivo; n++; }
      }
    });
    [['p1', 'team1Uids'], ['p2', 'team2Uids']].forEach(function (par) {
      var slot = par[0], campo = par[1];
      if (Array.isArray(m[campo]) && m[campo].length) {
        // Identidade OK mas o RÓTULO ficou cru ("Jogador sem perfil (…)") — caso real
        // tour_1784833628631_sb (23/jul): a integração tardia gravou o rótulo porque o
        // cache de perfis não tinha a dupla NAQUELE momento, e este early-return pulava
        // o conserto pra sempre. Com os uids no slot, resolve o nome por ELES.
        if (/jogador sem perfil \(/i.test(String(m[slot] || ''))) {
          var vivos = m[campo].map(function (u) { return (typeof window._nameForUid === 'function') ? window._nameForUid(u) : ''; });
          if (vivos.length && vivos.every(Boolean)) { m[slot] = vivos.join(' / '); n++; }
        }
        return;
      }
      var rot = String(m[slot] || '').trim(); if (!rot || rot === 'TBD') return;
      var u = porNome[rot.toLowerCase()];
      if (u && u.length) { m[campo] = u.slice(); n++; return; }
      var heal = _healRaw(rot.toLowerCase());
      if (heal) {
        m[campo] = heal.uids.slice(); n++;
        if (heal.entry) {
          var nomeReal = _nm(heal.entry);
          if (nomeReal) m[slot] = nomeReal;                        // rótulo cru vira o nome real
          if (slot === 'p1') m.team1Obj = m.team1Obj || heal.entry; else m.team2Obj = m.team2Obj || heal.entry;
        }
      }
    });
  });
  return n;
};

// (1b) CURA ASSÍNCRONA do rótulo cru (v1.4.29): quando o jogo tem os uids gravados mas o
// rótulo ficou "Jogador sem perfil (…)" (perfil não estava no cache na hora do sorteio/
// integração), busca os perfis QUE FALTAM no Firestore, reescreve os rótulos via
// _stampMissingMatchUids e persiste (só organizador). Chamada no render do bracket —
// o doc se auto-conserta na primeira abertura com os perfis vivos.
window._healOrphanLabels = function (t) {
  if (!t) return Promise.resolve(0);
  // v1.5.10: "#N" entra na cura junto com "Jogador sem perfil (…)" — é o MESMO defeito visto
  // de outro ângulo (slot com identidade, sem nome). A dupla tardia do doc real virou "#10"
  // na tela e o organizador leu como "não entrou". Os uids vêm do team*Uids OU do team*Obj
  // (no caso medido o team*Uids estava incompleto — é justamente o que o stamp conserta).
  var RE = /jogador sem perfil \(|^#\d+$/i;
  var ms = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : (t.matches || []);
  var uids = [];
  (ms || []).forEach(function (m) {
    if (!m) return;
    [['p1', 'team1Uids', 'team1Obj'], ['p2', 'team2Uids', 'team2Obj']].forEach(function (par) {
      if (!RE.test(String(m[par[0]] || '').trim())) return;
      var us = Array.isArray(m[par[1]]) ? m[par[1]].slice() : [];
      if (m[par[2]] && typeof window._participantUids === 'function') {
        window._participantUids(m[par[2]]).forEach(function (u) { if (us.indexOf(u) < 0) us.push(u); });
      }
      us.forEach(function (u) { if (u && uids.indexOf(u) < 0) uids.push(u); });
    });
  });
  if (!uids.length || !t.id) return Promise.resolve(0);
  // A tela só identifica a necessidade. A leitura de perfis, o reparo e a persistência
  // acontecem na CF, em transação, para que nenhum cliente grave uma chave parcial.
  if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return Promise.resolve(0);
  return window.FirestoreDB._callFn('healOrphanTournamentMatchLabels', { tournamentId: t.id })
    .then(function (r) { return Number(r && r.fixed) || 0; })
    .catch(function (e) { console.warn('[bracket] não foi possível curar rótulos órfãos', e); return 0; });
};

// (2) Confronto repetido é detectado POR UID (nunca por rótulo). Remove o duplicado SEM resultado;
//     jogo com placar NUNCA é apagado — se os dois já foram disputados, é decisão do organizador.
window._dedupMatchesByUid = function (t) {
  if (!t || !Array.isArray(t.matches)) return 0;
  var _chave = function (m, lado) {
    var u = (lado === 'p1') ? m.team1Uids : m.team2Uids;
    if (Array.isArray(u) && u.length) return 'u:' + u.slice().sort().join('+');
    var rot = String((lado === 'p1' ? m.p1 : m.p2) || '').trim().toLowerCase();
    return rot ? 'n:' + rot : '';
  };
  var grupos = {};
  t.matches.forEach(function (m) {
    if (!m) return;
    var a = _chave(m, 'p1'), b = _chave(m, 'p2');
    if (!a || !b || /^n:(tbd|)$/.test(a) || /^n:(tbd|)$/.test(b)) return;   // vaga aberta não é confronto
    var k = (m.bracket || '') + '|R' + m.round + '|' + [a, b].sort().join('   x   ');
    (grupos[k] = grupos[k] || []).push(m);
  });
  var apagar = {};
  Object.keys(grupos).forEach(function (k) {
    var l = grupos[k]; if (l.length < 2) return;
    var comPlacar = l.filter(function (m) { return m.winner; });
    if (comPlacar.length >= 2) return;                    // dois já disputados: não se apaga resultado
    var manter = comPlacar[0] || l[0];
    l.forEach(function (m) { if (m !== manter) apagar[m.id] = 1; });
  });
  // v1.3.165 — LADO repetido (não só confronto): a MESMA dupla em DOIS jogos da mesma rodada é
  // impossível (medido no doc real: re-integração fantasma pôs Luigi/Adriana nos jogos 7 E 8).
  // Remove o jogo FANTASMA: o `isExtra` SEM resultado cujo lado real já existe POR UID em outro
  // jogo da mesma rodada/chave, e cujo outro lado é vaga aberta ou repescado promovido (o
  // repescado não some: o fio de descida do jogo de origem dele segue intacto e o
  // _syncLowerBracket o re-materializa embaixo). Jogo com placar NUNCA é apagado.
  var porLado = {};
  t.matches.forEach(function (m) {
    if (!m || apagar[m.id]) return;
    ['p1', 'p2'].forEach(function (sl) {
      var c = _chave(m, sl);
      if (!c || /^n:(tbd|)$/.test(c)) return;
      var k2 = (m.bracket || '') + '|R' + m.round + '|' + c;
      (porLado[k2] = porLado[k2] || []).push({ m: m, sl: sl });
    });
  });
  Object.keys(porLado).forEach(function (k2) {
    var l2 = porLado[k2]; if (l2.length < 2) return;
    var vivos = l2.filter(function (x) { return !apagar[x.m.id]; });
    if (vivos.length < 2) return;
    vivos.forEach(function (x) {
      if (apagar[x.m.id]) return;
      var m = x.m;
      if (!m.isExtra || m.winner) return;                 // só o fantasma tardio sem resultado
      var outro = (x.sl === 'p1') ? 'p2' : 'p1';
      var vagaAberta = !m[outro] || m[outro] === 'TBD' || (m.repFill || []).some(function (rf) { return rf && rf.slot === outro; });
      var promovido = (outro === 'p1') ? m.p1FromRepechage : m.p2FromRepechage;
      if (!vagaAberta && !promovido) return;              // adversário real de verdade: não é fantasma
      // só apaga se o par sobrevive em OUTRO jogo não apagado
      var sobrevive = l2.some(function (y) { return y.m !== m && !apagar[y.m.id]; });
      if (sobrevive) apagar[m.id] = 1;
    });
  });
  var ids = Object.keys(apagar);
  if (!ids.length) return 0;
  // v1.3.165 — a vaga que o jogo removido ALIMENTAVA não pode virar slot morto: com um jogo a
  // menos a rodada seguinte fica ímpar, e ímpar se resolve por REPESCAGEM (melhor derrotado da
  // rodada-fonte — cânone do dono: "7V na sup, 1 repescado"). Guarda o destino antes de filtrar.
  var _orfaos = [];
  t.matches.forEach(function (m) {
    if (m && apagar[m.id] && m.nextMatchId && !apagar[m.nextMatchId]) {
      _orfaos.push({ tgtId: m.nextMatchId, slot: m.nextSlot || null, srcBracket: m.bracket, srcRound: (typeof m.round === 'number') ? m.round : 1, cat: (m.category != null ? m.category : null) });
    }
  });
  t.matches = t.matches.filter(function (m) { return !(m && apagar[m.id]); });
  // quem apontava pro jogo removido perde a ligação (senão fica destino fantasma)
  t.matches.forEach(function (m) {
    if (!m) return;
    if (m.nextMatchId && apagar[m.nextMatchId]) { delete m.nextMatchId; delete m.nextSlot; }
    if (m.loserMatchId && apagar[m.loserMatchId]) { delete m.loserMatchId; delete m.loserSlot; }
  });
  _orfaos.forEach(function (o) {
    var tgt = null;
    t.matches.forEach(function (m) { if (!tgt && m && m.id === o.tgtId) tgt = m; });
    if (!tgt || tgt.winner) return;
    var slot = o.slot;
    var _vz = function (v) { return !v || v === 'TBD'; };
    var _fed2 = function (s) {
      return t.matches.some(function (x) { return x && x !== tgt && ((x.nextMatchId === tgt.id && x.nextSlot === s) || (x.loserMatchId === tgt.id && x.loserSlot === s)); });
    };
    if (!slot || !_vz(tgt[slot]) || _fed2(slot)) {
      slot = null;
      ['p1', 'p2'].forEach(function (s) { if (!slot && _vz(tgt[s]) && !_fed2(s)) slot = s; });
    }
    if (!slot) return;
    if ((tgt.repFill || []).some(function (rf) { return rf && rf.slot === slot; })) return;
    var rank = 0;
    t.matches.forEach(function (m) {
      (m && m.repFill || []).forEach(function (rf) {
        if (rf && rf.tagRep && rf.srcBracket === o.srcBracket && rf.srcRound === o.srcRound) rank++;
      });
    });
    (tgt.repFill = tgt.repFill || []).push({ slot: slot, srcBracket: o.srcBracket, srcRound: o.srcRound, rank: rank, cat: o.cat, tagRep: true });
    tgt.isRepechageSlot = true;
  });
  return ids.length;
};

// ── O PERDEDOR DO JOGO NOVO TEM QUE TER PRA ONDE IR (v1.3.161, bug do dono) ──────────────────
// Dono: "nao foi recriado o jogo 7 com o entrante e um melhor repescado da r1 sup e reorganizada
// a r1 inf de acordo (com repescagem). o entrante foi para o limbo".
// Quando um tardio faz a 1ª SUPERIOR crescer (6→7 jogos), a 1ª INFERIOR tem que crescer junto:
// são 7 derrotados agora, e 7 não cabem em 3 jogos. Sem isto o perdedor do jogo novo evapora.
// Reorganização ADITIVA: cresce até ⌈derrotados/2⌉; o novo perdedor ocupa preferencialmente uma
// vaga de REPESCAGEM ainda PENDENTE (trocar uma vaga "a definir" por um competidor real é
// reorganizar, não desalojar ninguém — REP já resolvido em pessoa nunca é tocado); e se sobrar
// vaga, ela vira repescagem em vez de morrer. Ver [[project_dupla_elim_late_integration_cascade]].
// v1.3.164: virou casca fina da DONA ÚNICA da inferior. Marca o jogo novo como TARDIO
// (isExtra — é por essa marca que o _syncLowerBracket sabe que a promoção dele SUBTRAI da
// conta de quem desce) e delega tamanho/conteúdo/fiação da 1ª inferior ao sync. Antes esta
// função crescia a inferior por conta própria e se atropelava com o resolveRepFills — os
// 8 reverts da saga. [[project_dupla_elim_late_integration_cascade]]
// ── JOGO DA R1 INFERIOR PRA RECEBER OS PERDEDORES TARDIOS (v1.5.3, dono, torneio AO VIVO) ────
// "Com a adição da dupla tardia, também é necessário criar um jogo adicional na R1 Inf."
// Dupla Eliminatória: quem perde a 1ª superior CAI na 1ª inferior. Os jogos TARDIOS da 1ª superior
// (isExtra, criados por _growAdefinir) nasciam SEM `loserMatchId` na chave de potência de 2 — o
// perdedor deles evaporava (eliminado com UMA derrota, enquanto todo mundo tem direito a duas).
// Esta função garante o pouso: um jogo NOVO na 1ª inferior que recebe os perdedores dos jogos
// tardios da 1ª superior (2 tardios → 1 jogo; 1 tardio sozinho → o outro lado fica "a definir" e
// vira BYE no fim da rodada, via awaitsLatePartner no _resolveRepFills — nunca puxa repescado, que
// double-bookaria). Antes de criar, tenta uma vaga LIVRE (não alimentada por ninguém) num jogo
// existente da 1ª inferior. Idempotente: chamada de novo, não duplica nada.
// Ver [[project_dupla_elim_late_integration_cascade]] / [[project_inclusion_philosophy_canon]].
window._ensureLowerLandingForLate = function (t, pi) {
  if (!t || !Array.isArray(t.matches)) return 0;
  var all = function () { return (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : (t.matches || []); };
  var _r = function (m) { return (m && typeof m.round === 'number') ? m.round : 1; };
  var _emp = function (v) { return !v || v === 'TBD' || v === 'BYE (Avança Direto)' || /a definir/i.test(String(v)); };
  var low = all().filter(function (m) { return m && m.bracket === 'lower'; });
  if (!low.length) return 0;                                  // Eliminatória Simples: não há inferior
  var lowR = Math.min.apply(null, low.map(_r));
  // jogos TARDIOS da 1ª SUPERIOR ainda sem pouso (sem loserMatchId) e sem resultado
  var sup = all().filter(function (m) { return m && (m.bracket === 'upper' || m.bracket === 'main' || !m.bracket); });
  if (!sup.length) return 0;
  var supR = Math.min.apply(null, sup.map(_r));
  var orfaos = sup.filter(function (m) { return m && _r(m) === supR && m.isExtra && !m.loserMatchId && !m.winner; });
  if (!orfaos.length) return 0;
  var _fed = function (m, sl) {
    return all().some(function (x) {
      return x && x !== m && ((x.loserMatchId === m.id && x.loserSlot === sl) || (x.nextMatchId === m.id && x.nextSlot === sl));
    });
  };
  var _vagaLivre = function (m) {                             // slot vazio E não prometido a ninguém
    if (!m || m.winner) return null;
    var s = null;
    ['p1', 'p2'].forEach(function (sl) { if (!s && _emp(m[sl]) && !_fed(m, sl)) s = sl; });
    return s;
  };
  var criados = 0, mutou = 0, ts = Date.now();
  orfaos.forEach(function (g) {
    // (1) vaga livre num jogo da 1ª inferior (prioriza jogo TARDIO já aberto — os 2 perdedores
    //     tardios se enfrentam; depois qualquer jogo da 1ª inferior com vaga real).
    var alvos = all().filter(function (m) { return m && m.bracket === 'lower' && _r(m) === lowR; })
      .sort(function (a, b) { return (b.isExtra ? 1 : 0) - (a.isExtra ? 1 : 0); });
    var alvo = null, slot = null;
    for (var i = 0; i < alvos.length && !alvo; i++) { var s = _vagaLivre(alvos[i]); if (s) { alvo = alvos[i]; slot = s; } }
    if (!alvo) {
      // (2) cria o jogo NOVO da 1ª inferior (o "JOGO N" da inferior que o dono pediu).
      alvo = {
        id: 'ltlow-' + t.id + '-' + ts + '-' + criados, round: lowR, bracket: 'lower',
        phaseIndex: (pi != null ? pi : (t.currentPhaseIndex || 0)),
        p1: 'TBD', p2: 'TBD', winner: null, isExtra: true, awaitsLatePartner: true,
        createdAt: new Date().toISOString()
      };
      if (typeof window._appendCanonicalColumn === 'function') { try { window._appendCanonicalColumn(t, { phase: 'elim', bracket: 'lower', round: lowR, matches: [alvo] }); } catch (e) { t.matches.push(alvo); } }
      else { t.matches.push(alvo); }
      slot = 'p1'; criados++;
      // destino do vencedor: vaga livre no destino de um irmão da 1ª inferior; senão cresce um nó
      // (irmão × novo, herdando o destino do irmão). Só irmão PENDENTE (jogo disputado é intocável).
      try {
        var irmaos = all().filter(function (m) { return m && m !== alvo && m.bracket === 'lower' && _r(m) === lowR && m.nextMatchId; });
        var byId = function (id) { return all().filter(function (m) { return m && m.id === id; })[0]; };
        var destino = null, livre = null;
        irmaos.forEach(function (ir) {
          if (livre) return;
          var d0 = byId(ir.nextMatchId);
          if (!d0 || d0.winner) return;
          if (all().some(function (x) { return x && x.nextMatchId === d0.id && !x.nextSlot; })) return;  // convenção "1ª vaga livre": não reivindica
          var s2 = _vagaLivre(d0);
          if (s2) { destino = d0; livre = s2; }
        });
        if (livre) { alvo.nextMatchId = destino.id; alvo.nextSlot = livre; }
        else {
          var irmao = irmaos.filter(function (ir) { return !ir.winner; })[0];
          if (irmao) {
            var slotOrig = irmao.nextSlot;
            var novoR = {
              id: 'ltlow-' + t.id + '-' + ts + '-x' + criados, round: lowR + 1, bracket: 'lower',
              phaseIndex: (pi != null ? pi : (t.currentPhaseIndex || 0)),
              p1: 'TBD', p2: 'TBD', winner: null, nextMatchId: irmao.nextMatchId
            };
            // `nextSlot` undefined é a convenção "1ª vaga livre" da chave inferior — mas Firestore
            // REJEITA o valor undefined num campo. Só grava a chave quando existe de verdade.
            if (slotOrig) novoR.nextSlot = slotOrig;
            if (typeof window._appendCanonicalColumn === 'function') { try { window._appendCanonicalColumn(t, { phase: 'elim', bracket: 'lower', round: lowR + 1, matches: [novoR] }); } catch (e) { t.matches.push(novoR); } }
            else { t.matches.push(novoR); }
            irmao.nextMatchId = novoR.id; irmao.nextSlot = 'p1';
            alvo.nextMatchId = novoR.id; alvo.nextSlot = 'p2';
          }
        }
      } catch (_e) {}
    }
    g.loserMatchId = alvo.id; g.loserSlot = slot; mutou++;
    // os dois lados prometidos ⇒ o jogo não espera mais ninguém (sem BYE no fim da rodada)
    if (alvo.isExtra && _fed(alvo, 'p1') && _fed(alvo, 'p2')) delete alvo.awaitsLatePartner;
  });
  if (window.AppStore && typeof window.AppStore.logAction === 'function' && criados) {
    try { window.AppStore.logAction(t.id, criados + ' jogo(s) na 1ª chave inferior pra receber os perdedores dos jogos tardios'); } catch (e) {}
  }
  return mutou;   // nº de jogos tardios que ganharam pouso (criação OU vaga existente)
};

window._wireLateLoserToLower = function (t, ng, pi) {
  if (!t || !ng || !Array.isArray(t.matches)) return false;
  if (ng.bracket === 'lower') return false;             // porta-2 (tardio já entra na inferior): perder lá é eliminação
  var _all = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : t.matches;
  if (!_all.some(function (m) { return m && m.bracket === 'lower'; })) return false; // Eliminatória Simples
  ng.isExtra = true;                                    // marca canônica de jogo tardio
  try { window._syncLowerBracket(t); } catch (e) { if (window._error) window._error('[tardio] syncLower:', e); }
  return !!ng.loserMatchId;
};

// ═══════════════════════════════════════════════════════════════════════════════════════
// _syncLowerBracket — A DONA ÚNICA DA 1ª CHAVE INFERIOR (v1.3.164)
//
// Três mecanismos mexiam na 1ª inferior em momentos diferentes e se atropelavam:
// _wireLateLoserToLower (na criação do jogo do tardio), resolveRepFills (quando a repescagem
// resolvia) e a definição do repescado "na hora". Agora existe UM lugar que decide o tamanho
// e o conteúdo da 1ª inferior; os outros CHAMAM esta função. Regra do dono (canônica):
//   • A chave é sempre a chave de N — entrar tarde só muda o N.
//   • 1ª sup decidida + tardio ⇒ o repescado (melhor derrotado da 1ª sup, já escalado na 1ª
//     inferior) é definido NA HORA, SAI da inferior e sobe pro jogo do tardio; o PERDEDOR
//     desse jogo preenche o buraco que ele deixou. Por isso a inferior NÃO cresce nesse caso.
//   • Quem desce = 1 perdedor por jogo da 1ª sup, MENOS quem subiu por repescagem pra um jogo
//     de TARDIO (isExtra). Tamanho da 1ª inferior = ⌈descem/2⌉; ímpar → vaga de repescagem.
//   • Jogo já disputado é INTOCÁVEL (confronto e placar). Repescado só é puxado de jogo
//     PENDENTE; promover é ganho, tirar de jogar é proibido.
//   • Da 2ª inferior em diante: refeita com _rebuildLowerBracket (wipe) — SÓ quando nada dali
//     pra frente foi jogado.
// ⚠️ SÓ o motor MÍNIMO (isPhaseRepR1 na 1ª sup). Chave de potência de 2 é do
// _buildDoubleElimBracket, com outra convenção de fiação — mexer ali deixa slot morto
// (medido no sweep, N=4 e N=8). Cada motor cuida da sua chave.
// [[project_dupla_elim_minimal_tree_canon]] [[project_late_entry_door_upper_then_lower]]
// [[project_lower_bracket_recursive_repechage]] [[project_uid_identity_canon_locked]]
window._syncLowerBracket = function (t, opts) {
  opts = opts || {};
  if (!t || !Array.isArray(t.matches)) return false;
  // multi-categoria fora do escopo (mesma regra de toda a integração tardia)
  if (window._isMulticategoria(t)) return false;
  var _r = function (m) { return (m && typeof m.round === 'number') ? m.round : 1; };
  var _vazio = function (v) { return !v || v === 'TBD' || v === 'BYE (Avança Direto)' || /a definir/i.test(String(v)); };
  var all = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : t.matches;
  var low = all.filter(function (m) { return m && m.bracket === 'lower'; });
  if (!low.length) return false;                        // Eliminatória Simples: não há inferior
  var supAll = all.filter(function (m) { return m && m.bracket !== 'lower' && m.bracket !== 'grand' && !m.isThirdPlace; });
  if (!supAll.length) return false;
  var supR = Math.min.apply(null, supAll.map(_r));
  var sup = supAll.filter(function (m) { return _r(m) === supR; });
  if (!sup.some(function (m) { return m && m.isPhaseRepR1; })) return false;   // motor mínimo apenas
  var supBrk = (sup.filter(function (m) { return m.isPhaseRepR1 && m.bracket; })[0] || sup[0] || {}).bracket;
  var lowR = Math.min.apply(null, low.map(_r));
  var lowFirst = low.filter(function (m) { return _r(m) === lowR; });
  if (!lowFirst.length) return false;
  // categoria do DOMÍNIO INFERIOR vem dos jogos da inferior (rebuilds antigos criaram lower sem
  // category mesmo em torneio single-cat — descritor com cat da SUP nunca casava fonte nenhuma
  // e a vaga ficava pendurada pra sempre; medido no doc real). Fallback: sup, senão null.
  var cat = null;
  lowFirst.forEach(function (m) { if (cat == null && m && m.category != null) cat = m.category; });
  if (cat == null && sup[0] && sup[0].category != null) {
    // só herda da sup se a inferior NÃO tem jogos sem categoria (senão mismatch de fonte)
    if (lowFirst.every(function (m) { return m && m.category != null; })) cat = sup[0].category;
  }
  var pi = (sup[0] && sup[0].phaseIndex != null) ? sup[0].phaseIndex : (t.currentPhaseIndex || 0);

  // identidade POR UID (rótulo só de fallback) — [[project_uid_identity_canon_locked]]
  var _sideKey = function (m, sl) {
    var u = (sl === 'p1') ? m.team1Uids : m.team2Uids;
    if (Array.isArray(u) && u.length) return 'u:' + u.slice().sort().join('+');
    var rot = String((sl === 'p1' ? m.p1 : m.p2) || '').trim().toLowerCase();
    return (!rot || rot === 'tbd') ? '' : 'n:' + rot;
  };
  var _fedByAny = function (m, sl) {
    return all.some(function (x) {
      return x && x !== m && ((x.nextMatchId === m.id && x.nextSlot === sl) || (x.loserMatchId === m.id && x.loserSlot === sl));
    });
  };
  // fontes REAIS da 1ª superior (mesmo filtro do _resolveRepFills: repGame não é fonte)
  var reais = sup.filter(function (m) { return !m.isPhaseRepGame && m.p1 && !_vazio(m.p1) && m.p2 && !_vazio(m.p2); });
  var todasDecididas = reais.length > 0 && reais.every(function (m) { return !!m.winner; });
  var changed = false;

  // ── (1) A FONTE do repescado de jogo TARDIO é SEMPRE a 1ª superior (regra do dono:
  // "o repescado é sempre da rodada superior"). O caminho de steal herdava srcRound da
  // rodada de onde a vaga foi roubada (2ª sup) → "A definir" ficava pendente até a 2ª
  // fechar, mesmo com a 1ª já toda decidida — a reclamação literal do dono.
  sup.forEach(function (g) {
    if (!g || !g.isExtra || !Array.isArray(g.repFill)) return;
    g.repFill.forEach(function (rf) {
      if (!rf || !rf.tagRep) return;
      if (rf.srcRound !== supR) { rf.srcRound = supR; changed = true; }
      if (supBrk !== undefined && rf.srcBracket !== supBrk) { rf.srcBracket = supBrk; changed = true; }
    });
  });
  // SANIDADE DE CATEGORIA nos descritores pendentes (v1.3.165): se o cat do descritor não casa
  // NENHUM jogo-fonte mas ignorando cat as fontes existem, o cat está órfão (rebuild antigo criou
  // fontes sem category) → solta pra null, senão a vaga nunca resolve. Idempotente.
  sup.concat(lowFirst).forEach(function (m) {
    (m && m.repFill || []).forEach(function (rf) {
      if (!rf || rf.cat == null) return;
      var comCat = all.some(function (x) {
        return x && x.bracket === rf.srcBracket && x.round === rf.srcRound && !x.isPhaseRepGame && x.category === rf.cat;
      });
      var semCat = all.some(function (x) {
        return x && x.bracket === rf.srcBracket && x.round === rf.srcRound && !x.isPhaseRepGame;
      });
      if (!comCat && semCat) { rf.cat = null; changed = true; }
    });
  });

  // já promovidos (qualquer jogo da 1ª sup — satout inicial incluso): não repescar 2×
  var _promKeys = {};
  sup.forEach(function (g) {
    ['p1', 'p2'].forEach(function (sl) {
      if (g[sl + 'FromRepechage'] && !_vazio(g[sl])) { var k = _sideKey(g, sl); if (k) _promKeys[k] = 1; }
    });
  });

  // ── (2) DEFINIÇÃO IMEDIATA: 1ª sup decidida ⇒ o "a definir" do jogo do tardio resolve JÁ
  // (melhor derrotado: saldo desc, pontos desc, ORDEM DO JOGO asc — mesmo critério do
  // resolveRepFills; v1.3.167: o desempate final é o que a tela mostra, nunca o seed interno).
  if (todasDecididas) {
    var losers = reais.map(function (x, xi) {
      var s1 = parseFloat(x.scoreP1) || 0, s2 = parseFloat(x.scoreP2) || 0;
      var lp1 = (window._matchWinnerSide(x) !== 1);
      return {
        name: lp1 ? x.p1 : x.p2, obj: lp1 ? x.team1Obj : x.team2Obj,
        uids: (lp1 ? x.team1Uids : x.team2Uids) || [],
        key: _sideKey(x, lp1 ? 'p1' : 'p2'),
        saldo: lp1 ? (s1 - s2) : (s2 - s1), score: lp1 ? s1 : s2,
        ord: xi, seed: (lp1 ? x.p1Seed : x.p2Seed)
      };
    }).filter(function (l) { return l.name && !_vazio(l.name); });
    losers.forEach(function (l) { if (l.seed == null) l.seed = 9999; });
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
    sup.forEach(function (g) {
      if (!g || !g.isExtra || g.winner || !Array.isArray(g.repFill) || !g.repFill.length) return;
      var keep = [];
      g.repFill.forEach(function (rf) {
        if (!rf || !rf.tagRep || !rf.slot || !_vazio(g[rf.slot])) { keep.push(rf); return; }
        var pick = null;
        losers.forEach(function (l) {
          if (pick || !l.key || _promKeys[l.key]) return;
          // jogo já disputado é intocável: quem já JOGOU na 1ª inferior não é puxado
          var jogouEmbaixo = lowFirst.some(function (m) {
            return m.winner && (['p1', 'p2'].some(function (s) { return _sideKey(m, s) === l.key; }));
          });
          if (jogouEmbaixo) return;
          pick = l;
        });
        if (!pick) { keep.push(rf); return; }
        g[rf.slot] = pick.name;
        if (rf.slot === 'p1') {
          if (pick.obj) g.team1Obj = pick.obj;
          g.team1Uids = pick.uids.slice(); g.p1Uid = (pick.uids.length === 1 ? pick.uids[0] : null);
          g.p1FromRepechage = true;
        } else {
          if (pick.obj) g.team2Obj = pick.obj;
          g.team2Uids = pick.uids.slice(); g.p2Uid = (pick.uids.length === 1 ? pick.uids[0] : null);
          g.p2FromRepechage = true;
        }
        _promKeys[pick.key] = 1;
        changed = true;
      });
      if (keep.length) g.repFill = keep; else {
        delete g.repFill;
        // resolvido e completo ⇒ vira jogo REAL da 1ª rodada (mesma regra do fill v1.3.157):
        // perdedor dele pode repescar, e o rebuild do Tier 1 o PRESERVA (isPhaseRepR1).
        if (!_vazio(g.p1) && !_vazio(g.p2)) { delete g.isPhaseRepGame; g.isPhaseRepR1 = true; }
      }
    });
  }

  // ── (3) PULL: promoção resolvida em jogo TARDIO ⇒ o promovido SAI da 1ª inferior (só de
  // jogo pendente) e o PERDEDOR do jogo do tardio herda o buraco. O jogo de origem do
  // promovido deixa de mandar alguém pra baixo (o perdedor dele SUBIU). Jogo do tardio JÁ
  // decidido não puxa mais ninguém — se o repescado perdeu lá, a volta dele pra inferior é
  // a descida LEGÍTIMA do perdedor do jogo (nunca desfazer).
  sup.forEach(function (g) {
    if (!g || !g.isExtra || g.winner) return;
    ['p1', 'p2'].forEach(function (sl) {
      if (!g[sl + 'FromRepechage'] || _vazio(g[sl])) return;
      var key = _sideKey(g, sl);
      if (!key) return;
      var alvo = null;
      lowFirst.forEach(function (m) {
        if (alvo || !m || m.winner || m === g) return;
        ['p1', 'p2'].forEach(function (s) {
          if (alvo) return;
          if (_sideKey(m, s) === key) alvo = { m: m, slot: s };
        });
      });
      if (!alvo) return;                                 // não está embaixo (já puxado) ou já jogou
      alvo.m[alvo.slot] = 'TBD';
      if (alvo.slot === 'p1') { delete alvo.m.team1Obj; alvo.m.team1Uids = []; alvo.m.p1Uid = null; }
      else { delete alvo.m.team2Obj; alvo.m.team2Uids = []; alvo.m.p2Uid = null; }
      // quem alimentava esse buraco era o jogo de ORIGEM do promovido (decidido) — corta o fio
      sup.forEach(function (m) {
        if (m !== g && m.winner && m.loserMatchId === alvo.m.id && m.loserSlot === alvo.slot) {
          delete m.loserMatchId; delete m.loserSlot;
        }
      });
      g.loserMatchId = alvo.m.id; g.loserSlot = alvo.slot;
      changed = true;
    });
  });

  // ── (3a) RE-PROPAGAÇÃO GERAL (v1.3.165): resultados decididos voltam pelos fios depois de
  // qualquer rebuild (vencedores → rodada seguinte; perdedores → inferior). Sem isto o doc real
  // ficou com a 2ª sup e a 1ª inf zeradas apesar de 6 resultados lançados.
  if (typeof window._repropagateDecided === 'function') {
    try { if (window._repropagateDecided(t)) changed = true; } catch (e) {}
  }

  // ── (3b) RE-MATERIALIZAÇÃO (v1.3.165): jogo da 1ª sup JÁ DECIDIDO cujo fio aponta pra um
  // slot VAZIO da 1ª inferior ⇒ o perdedor dele volta pro slot. É a cura da "inferior apagada":
  // o rebuild do Tier 1 recriava a R1 inferior vazia e os derrotados já decididos se perdiam
  // (medido no doc real tour_1784727218055_sb — 6 resultados, inferior toda TBD). Idempotente;
  // nunca escreve sobre slot ocupado nem re-desce quem foi promovido (o fio desses foi cortado).
  sup.forEach(function (g) {
    if (!g || !g.winner || !g.loserMatchId) return;
    var tgt = lowFirst.filter(function (m) { return m.id === g.loserMatchId; })[0];
    if (!tgt || tgt.winner || !g.loserSlot || !_vazio(tgt[g.loserSlot])) return;
    var loserSl = (window._matchWinnerSide(g) === 1) ? 'p2' : 'p1';
    var nomeL = g[loserSl];
    if (!nomeL || _vazio(nomeL)) return;
    var keyL = _sideKey(g, loserSl);
    // já está em algum slot da 1ª inferior? então não duplica
    var jaLa = keyL && lowFirst.some(function (m) {
      return ['p1', 'p2'].some(function (s) { return _sideKey(m, s) === keyL; });
    });
    if (jaLa) return;
    tgt[g.loserSlot] = nomeL;
    var uidsL = ((loserSl === 'p1') ? g.team1Uids : g.team2Uids) || [];
    var objL = (loserSl === 'p1') ? g.team1Obj : g.team2Obj;
    if (g.loserSlot === 'p1') { tgt.team1Uids = uidsL.slice(); tgt.p1Uid = (uidsL.length === 1 ? uidsL[0] : null); if (objL) tgt.team1Obj = objL; }
    else { tgt.team2Uids = uidsL.slice(); tgt.p2Uid = (uidsL.length === 1 ? uidsL[0] : null); if (objL) tgt.team2Obj = objL; }
    changed = true;
  });

  // ── (4) TAMANHO: quem desce = 1 perdedor por jogo da 1ª sup — MENOS o jogo cujo perdedor
  // foi PROMOVIDO pra um jogo de TARDIO (isExtra): esse jogo não entrega ninguém embaixo (o
  // perdedor subiu; quem desce no lugar é o perdedor do jogo do tardio, contado pelo próprio
  // jogo do tardio). Promoção pendente ainda conta como descida (o repescado só sai quando é
  // definido e puxado). A promoção do satout INICIAL (não-isExtra) não subtrai — convenção
  // pré-existente da chave ímpar de sorteio.
  var descem = 0;
  sup.forEach(function (g) {
    if (!g) return;
    if (!g.winner) { descem++; return; }
    var loserSl = (window._matchWinnerSide(g) === 1) ? 'p2' : 'p1';
    var key = _sideKey(g, loserSl);
    var promovido = key && sup.some(function (x) {
      return x && x !== g && x.isExtra && ['p1', 'p2'].some(function (sl) {
        return x[sl + 'FromRepechage'] && _sideKey(x, sl) === key;
      });
    });
    if (!promovido) descem++;
  });
  var need = Math.max(1, Math.ceil(descem / 2));
  var tail = low.filter(function (m) { return _r(m) > lowR; });
  var grand = all.filter(function (m) { return m && m.bracket === 'grand'; });
  var rebuildSafe = tail.every(function (m) { return !m.winner; }) && grand.every(function (m) { return !m.winner; });
  var resized = false;
  var ts = Date.now(), add = 0;
  if (rebuildSafe) {
    while (lowFirst.length < need) {
      var nm2 = { id: 'ltL-' + t.id + '-' + ts + '-' + (add++), round: lowR, bracket: 'lower', p1: 'TBD', p2: 'TBD', winner: null };
      if (pi != null) nm2.phaseIndex = pi;
      if (cat != null) nm2.category = cat;
      if (typeof window._appendCanonicalColumn === 'function') {
        try { window._appendCanonicalColumn(t, { phase: 'elim', bracket: 'lower', round: lowR, matches: [nm2] }); }
        catch (e) { t.matches.push(nm2); }
      } else { t.matches.push(nm2); }
      lowFirst.push(nm2);
      resized = true;
    }
    // encolher: só jogo VAZIO (sem nome, sem resultado, sem ninguém apontando pra ele) sai.
    while (lowFirst.length > need) {
      var rmIdx = -1;
      for (var ri = lowFirst.length - 1; ri >= 0; ri--) {
        var cand = lowFirst[ri];
        if (!cand || cand.winner) continue;
        var ocupado = ['p1', 'p2'].some(function (s) { return !_vazio(cand[s]) || _fedByAny(cand, s); });
        if (!ocupado) { rmIdx = ri; break; }
      }
      if (rmIdx < 0) break;                              // nada removível: mantém (nunca apaga jogo vivo)
      var rm = lowFirst.splice(rmIdx, 1)[0];
      t.matches = t.matches.filter(function (x) { return x !== rm; });
      all = all.filter(function (x) { return x !== rm; });
      t.matches.forEach(function (x) {
        if (!x) return;
        if (x.loserMatchId === rm.id) { delete x.loserMatchId; delete x.loserSlot; }
        if (x.nextMatchId === rm.id) { delete x.nextMatchId; delete x.nextSlot; }
      });
      resized = true;
    }
  }

  // ── (5) FIAÇÃO: todo jogo PENDENTE da 1ª sup manda o perdedor pra um slot válido da 1ª
  // inferior; toda vaga da inferior ou é alimentada, ou é repescagem — nunca slot morto.
  var claimed = {};
  sup.forEach(function (g) {
    if (!g || g.winner) return;                          // decidido: o perdedor já desceu (ou subiu)
    var tgt = g.loserMatchId ? lowFirst.filter(function (m) { return m.id === g.loserMatchId; })[0] : null;
    var okWire = tgt && g.loserSlot && !tgt.winner && _vazio(tgt[g.loserSlot]) && !claimed[tgt.id + '|' + g.loserSlot];
    if (okWire) { claimed[tgt.id + '|' + g.loserSlot] = 1; return; }
    if (g.loserMatchId) { delete g.loserMatchId; delete g.loserSlot; changed = true; }
  });
  sup.forEach(function (g) {
    if (!g || g.winner || g.loserMatchId) return;
    var alvo = null;
    // 1ª escolha: vaga de repescagem PENDENTE (troca "a definir" por competidor real)
    lowFirst.forEach(function (m) {
      if (alvo || !m || m.winner) return;
      (m.repFill || []).forEach(function (rf) {
        if (alvo || !rf || !rf.slot || !_vazio(m[rf.slot]) || claimed[m.id + '|' + rf.slot]) return;
        alvo = { m: m, slot: rf.slot, rf: rf };
      });
    });
    // 2ª escolha: slot vazio que ninguém alimenta
    if (!alvo) {
      lowFirst.forEach(function (m) {
        if (alvo || !m || m.winner) return;
        ['p1', 'p2'].forEach(function (s) {
          if (alvo || !_vazio(m[s]) || claimed[m.id + '|' + s] || _fedByAny(m, s)) return;
          if ((m.repFill || []).some(function (x) { return x && x.slot === s; })) return;
          alvo = { m: m, slot: s, rf: null };
        });
      });
    }
    if (!alvo) return;                                   // sem vaga (inferior travada): perdedor fica sem destino, como antes
    g.loserMatchId = alvo.m.id; g.loserSlot = alvo.slot; claimed[alvo.m.id + '|' + alvo.slot] = 1;
    if (alvo.rf) {
      alvo.m.repFill = (alvo.m.repFill || []).filter(function (x) { return x !== alvo.rf; });
      if (!alvo.m.repFill.length) { delete alvo.m.repFill; delete alvo.m.isPhaseRepGame; delete alvo.m.isLowerImpar; }
    }
    changed = true;
  });
  // sobra sem dono? vira REPESCAGEM (a vaga do ímpar — 3ª vida do melhor derrotado da própria
  // 1ª inferior), nunca slot morto. Rank incremental por fonte (nunca 2 vagas no mesmo derrotado).
  var _rankLow = 0;
  lowFirst.forEach(function (m) {
    (m && m.repFill || []).forEach(function (rf) {
      if (rf && rf.srcBracket === 'lower' && rf.srcRound === lowR) _rankLow++;
    });
  });
  lowFirst.forEach(function (m) {
    if (!m || m.winner) return;
    ['p1', 'p2'].forEach(function (s) {
      if (!_vazio(m[s]) || claimed[m.id + '|' + s] || _fedByAny(m, s)) return;
      if ((m.repFill || []).some(function (x) { return x && x.slot === s; })) return;
      m.isPhaseRepGame = true; m.isLowerImpar = true;
      (m.repFill = m.repFill || []).push({ slot: s, srcBracket: 'lower', srcRound: lowR, rank: _rankLow++, cat: cat, tagRep: true });
      changed = true;
    });
  });

  // ── (6) O tamanho da 1ª inferior mudou ⇒ da 2ª em diante a conta não fecha mais. Refaz com
  // o MESMO motor que montou (_rebuildLowerBracket, wipe) — só quando nada dali pra frente
  // foi jogado (rebuildSafe, já garantido pra qualquer resize).
  if ((resized || opts.forceRebuild) && rebuildSafe && typeof window._rebuildLowerBracket === 'function') {
    var _porR = {};
    supAll.forEach(function (m) { var r2 = _r(m); (_porR[r2] = _porR[r2] || []).push(m); });
    var _rs = Object.keys(_porR).map(Number).sort(function (a, b) { return a - b; });
    var _ult = _rs[_rs.length - 1];
    try {
      window._rebuildLowerBracket(t, {
        preRound: lowFirst,
        mergeUppers: _rs.filter(function (r2) { return r2 > supR; }).map(function (r2) { return _porR[r2]; }),
        satout: null, upperChamp: (_porR[_ult] || [])[0] || null, W: _rs.length - 1, mode: 'playin',
        cat: cat, phaseIndex: pi, idPrefix: 'ltRL-' + t.id + '-' + ts, ts: ts, wipe: true
      });
    } catch (e) { if (window._error) window._error('[syncLower] rebuild inferior:', e); }
    changed = true;
  }
  return changed;
};

/**
 * COLETOR ÚNICO de entrada tardia. Responde uma pergunta só: **quem está de fora
 * da chave e tem direito de entrar agora?** Não coloca ninguém — só coleta.
 *
 * Existe como função própria porque tem DOIS consumidores e as regras aqui foram
 * pagas caras, uma a uma, em torneio ao vivo:
 *   • `_placeLateEntriesSurgically` — Grupos (encaixa no round-robin);
 *   • `draw-core.integrateLateEntries` — Eliminatória Simples/Dupla, que entrega a
 *     lista pro motor determinístico (`_chavesAdapter.integrarTardiosElim`).
 *
 * Quando a eliminatória migrou pro motor determinístico, o servidor ganhou um
 * coletor PRÓPRIO, mais fraco (lia só `standbyParticipants + waitlist`). O órfão
 * de roster voltou a ser invisível — exatamente o bug ao vivo de 25/jul que a
 * v1.5.2 já tinha corrigido AQUI. Dois coletores = a regra deriva num deles.
 * Por isso: um só. Ver [[feedback_unify_dual_entry_points]].
 *
 * @returns {Array<{e:Object, fromWait:boolean}>}
 */
window._collectLateCandidates = function (t, _theCat) {
  if (!t) return [];
  // GATE CANÔNICO, e o primeiro de todos: "Novos Confrontos" desligado ⇒ ninguém
  // entra, por nenhum caminho. É ORTOGONAL a "inscrições abertas" — o organizador
  // pode receber inscrição e ainda assim não querer que a chave cresça.
  // Mora aqui (e não em cada consumidor) justamente pra não valer só num deles.
  // Ver [[project_new_matchups_independent]].
  if (typeof window._allowsNewMatchups === 'function' && !window._allowsNewMatchups(t)) return [];
  // JANELA FECHADA: a 2ª rodada DISTINTA da fase já começou. Ninguém entra mais, porque a
  // R1 deixou de ser "a rodada que está acontecendo" — colocar alguém nela agora produziria
  // um jogo cujo vencedor precisaria avançar pra uma rodada já em andamento. É gate SEPARADO
  // de `_allowsNewMatchups` (que é a chave "Novos Confrontos" do organizador): um é vontade,
  // o outro é possibilidade. `_lateEnrollR2Started` é a regra canônica — "R2" é a 2ª rodada
  // distinta, não `round===2` literal, que quebra com play-in/repescagem.
  if (typeof window._lateEnrollR2Started === 'function' && window._lateEnrollR2Started(t)) return [];
  var _nm = function (p) { return window._pName ? window._pName(p, '') : (p && (p.displayName || p.name)) || ''; };
  var _pu = function (x) { return (typeof window._participantUids === 'function') ? window._participantUids(x) : []; };
  // dupla = ESTRUTURA (p1/p2), nunca includes('/') — [[project_dupla_entry_structural_not_slash]]
  var _isPairEntry = function (p) { return !!(p && typeof p === 'object' && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name)); };
  // Uma conta e um registro manual HISTÓRICO de mesmo rótulo são entradas diferentes.
  // Novas inscrições exigem conta; a chave global preserva apenas o legado sem misturá-lo.
  var _key = function (p) { return window._lateEntryKey(p); };
  // presença: mesmo-dia exige todos os membros presentes (cânone "só presentes")
  var _present = function (p) {
    if ((typeof window._tournamentIsSameDay === 'function') && !window._tournamentIsSameDay(t)) return true;
    var ci = window._presencaViva(t), ab = t.absent || {};
    var _has = function (map, k) { return !!k && (window._idMapHas(t, map, { uid: k }) || window._idMapHas(t, map, k)); };
    // Presença POR MEMBRO: uid quando tem, senão o NOME do membro (placeholder "Jogador 01" entra por
    // nome). NUNCA o nome COMBINADO da dupla — que não está em checkedIn. Foi o bug do dono: time
    // formado de placeholders (p1Uid/p2Uid vazios) caía no nome combinado → _present=false → não
    // coletava → não entrava (integrated:false). Ver project_late_dupla_fills_awaiting_slot.
    var keys;
    if (p && typeof p === 'object' && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name)) {
      keys = [p.p1Uid || p.p1Name, p.p2Uid || p.p2Name];
    } else {
      var uids = _pu(p); keys = (uids && uids.length) ? uids : [_nm(p)];
    }
    return keys.length > 0 && keys.every(function (k) { return _has(ci, k); }) && !keys.some(function (k) { return _has(ab, k); });
  };
  var _catOk = function (p) {
    if (!_theCat) return true;
    var c = p && (p.category || (Array.isArray(p.categories) && p.categories.length && p.categories[0]));
    return !c || String(c) === String(_theCat);
  };

  var _brkSetP = window._bracketUidKeySet(t);   // membership POR UID

  // pendentes = espera (_lateJoin) + ÓRFÃO DE ROSTER (dupla formada à mão), presentes, dedup
  // COMPETIDOR VÁLIDO (v1.3.156) — regressão que EU causei na 1.3.153: ao parar de exigir
  // `_lateJoin` (pra dupla PRÉ-FORMADA entrar), o coletor passou a pegar QUALQUER presente da
  // espera, inclusive SOLO SEM DUPLA — que foi arrastado pro slot que devia ser "a definir".
  // Num torneio de DUPLAS só uma DUPLA é competidor; solo espera parceiro (é o que a seção
  // "Sem dupla / Formar novas duplas" existe pra resolver). Ver [[project_count_people_not_entries]].
  var _teamsMode = (parseInt(t.teamSize) || 1) > 1 ||
    (typeof window._isTeamEnrollMode === 'function' && window._isTeamEnrollMode(t.enrollmentMode)) ||
    (Array.isArray(t.participants) && t.participants.some(_isPairEntry));
  var _isValidCompetitor = function (p) { return _teamsMode ? _isPairEntry(p) : true; };
  var seen = {}, pending = [];
  ['standbyParticipants', 'waitlist'].forEach(function (k) {
    if (!Array.isArray(t[k])) return;
    t[k].forEach(function (p) {
      var n = _nm(p), kk = _key(p);
      // v1.3.153: NÃO exigir `_lateJoin`. Essa flag só existe em dupla FORMADA TARDE; a dupla
      // PRÉ-FORMADA que o sorteio mandou pra espera (sorteio "só entre os presentes") não a tem —
      // e era ignorada aqui → ficava no LIMBO ao receber presença. A própria UI promete o contrário:
      // "Marque presença de quem está na espera — entra por repescagem (vs a definir)".
      // O gate correto é: está na ESPERA e está PRESENTE. Ver [[project_late_dupla_fills_awaiting_slot]].
      if (!n || seen[kk] || !p || !_present(p)) return;
      if (!_catOk(p)) return;
      if (!_isValidCompetitor(p)) return;   // duplas: SOLO sem parceiro NÃO entra na chave
      if (window._entryInBracket(t, p, _brkSetP)) return;
      if (window._lateAlreadyIntegrated(t, p)) return;
      seen[kk] = 1; pending.push({ e: p, fromWait: true });
    });
  });
  // ÓRFÃO DE ROSTER: está em `t.participants` mas FORA da chave.
  // v1.5.2 (dono, torneio AO VIVO 25/jul): antes só a dupla FORMADA à mão (teamOrigins==='formada')
  // era coletada aqui — quem foi marcado AUSENTE antes do sorteio e ficou em participants (sem ir
  // pra espera) não era visto por NENHUM coletor: marcar presença nele nunca gerava jogo. O critério
  // canônico é o mesmo da espera: PRESENTE + fora da chave + competidor válido. Restrito a torneio
  // de MESMO DIA — é onde a chamada/presença tem significado; multi-dia (`_present` sempre true)
  // arrastaria o elenco inteiro. Ver [[project_late_dupla_fills_awaiting_slot]].
  var _mesmoDia = (typeof window._tournamentIsSameDay !== 'function') || !!window._tournamentIsSameDay(t);
  if (Array.isArray(t.participants)) {
    t.participants.forEach(function (p) {
      var n = _nm(p), kk = _key(p);
      if (!n || seen[kk] || window._entryInBracket(t, p, _brkSetP)) return;
      var _formada = _teamOriginOf(t.teamOrigins, p) === 'formada';
      if (!_formada && !_mesmoDia) return;          // fora do mesmo dia só a dupla formada entra
      if (!_present(p)) return;
      if (!_catOk(p)) return;
      if (!_isValidCompetitor(p)) return;
      if (window._lateAlreadyIntegrated(t, p)) return;
      seen[kk] = 1; pending.push({ e: p, fromWait: false });
    });
  }
  return pending;
};

window._placeLateEntriesSurgically = function (t, _theCat) {
  if (!t || !window._allowsNewMatchups || !window._allowsNewMatchups(t)) return 0;
  if (!Array.isArray(t.matches) || !t.matches.length) return 0;
  // v1.4.45: ENTRADA TARDIA MULTI-CATEGORIA — antes desistia (`return 0`) se havia >1 categoria, então
  // o time formado NUNCA entrava (integrated:false — o bug do dono na "SB Casais"). Agora processa UMA
  // categoria por vez (recursão): o tardio entra na chave DA CATEGORIA DELE. `_theCat` escopa `_all()`
  // e o coletor. Ver project_late_dupla_fills_awaiting_slot.
  if (_theCat === undefined && window._isMulticategoria(t)) {
    var _totCat = 0;
    t.combinedCategories.forEach(function (c) { _totCat += window._placeLateEntriesSurgically(t, c); });
    return _totCat;
  }
  var _catOf = function (x) { var c = x && (x.category || (Array.isArray(x.categories) && x.categories.length && x.categories[0])); return c || null; };
  var _all = function () {
    var ms = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : (t.matches || []);
    return _theCat ? ms.filter(function (m) { return m && m.category === _theCat; }) : ms;
  };
  var _nm = function (p) { return window._pName ? window._pName(p, '') : (p && (p.displayName || p.name)) || ''; };
  var _pu = function (x) { return (typeof window._participantUids === 'function') ? window._participantUids(x) : []; };
  var _empty = function (v) { return !v || v === 'TBD' || v === 'BYE (Avança Direto)' || /a definir/i.test(String(v)); };
  // dupla = ESTRUTURA (p1/p2), nunca includes('/') — [[project_dupla_entry_structural_not_slash]]
  var _isPairEntry = function (p) { return !!(p && typeof p === 'object' && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name)); };
  var _key = function (p) {
    if (!p || typeof p !== 'object') return String(p || '');
    var a = String(p.p1Uid || p.p1Name || ''), b = String(p.p2Uid || p.p2Name || '');
    return (a && b) ? [a, b].sort().join('|') : (_nm(p) || '');
  };
  // presença: mesmo-dia exige todos os membros presentes (cânone "só presentes")
  var _present = function (p) {
    if ((typeof window._tournamentIsSameDay === 'function') && !window._tournamentIsSameDay(t)) return true;
    var ci = window._presencaViva(t), ab = t.absent || {};
    var _has = function (map, k) { return !!k && (window._idMapHas(t, map, { uid: k }) || window._idMapHas(t, map, k)); };
    // Presença POR MEMBRO: uid quando tem, senão o NOME do membro (placeholder "Jogador 01" entra por
    // nome). NUNCA o nome COMBINADO da dupla — que não está em checkedIn. Foi o bug do dono: time
    // formado de placeholders (p1Uid/p2Uid vazios) caía no nome combinado → _present=false → não
    // coletava → não entrava (integrated:false). Ver project_late_dupla_fills_awaiting_slot.
    var keys;
    if (p && typeof p === 'object' && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name)) {
      keys = [p.p1Uid || p.p1Name, p.p2Uid || p.p2Name];
    } else {
      var uids = _pu(p); keys = (uids && uids.length) ? uids : [_nm(p)];
    }
    return keys.length > 0 && keys.every(function (k) { return _has(ci, k); }) && !keys.some(function (k) { return _has(ab, k); });
  };

  // rótulos JÁ na chave → quem está lá não é tardio pendente
  var inBracket = {};
  _all().forEach(function (m) { if (m) { if (m.p1) inBracket[m.p1] = 1; if (m.p2) inBracket[m.p2] = 1; } });
  // COLETOR ÚNICO — as regras de "quem pode entrar agora" moram em
  // `_collectLateCandidates` porque o caminho da eliminatória (draw-core →
  // motor determinístico) consome a MESMA lista. Ver a função pra o porquê.
  var pending = window._collectLateCandidates(t, _theCat);
  if (!pending.length) return 0;

  // rodada base = MENOR round entre os jogos (onde o tardio entra)
  // v1.3.153: a rodada de ENTRADA é da chave PRINCIPAL (upper/main). Antes o mínimo era tirado de
  // TODOS os jogos — em Dupla Eliminatória isso inclui `lower` e `grand`, então o jogo novo podia
  // nascer na chave INFERIOR. O tardio entra na R1 da chave SUPERIOR (regra do dono).
  var _mainMs = _all().filter(function (m) { return m && (m.bracket === 'upper' || m.bracket === 'main' || !m.bracket); });
  if (!_mainMs.length) _mainMs = _all();
  var rounds = _mainMs.map(function (m) { return (m && typeof m.round === 'number') ? m.round : 1; });
  var baseRound = rounds.length ? Math.min.apply(null, rounds) : 1;
  // ── A PORTA DO TARDIO (v1.3.160, regra do dono) ──────────────────────────────────────────
  // "r2 sup/inf definida, se entrar um tardio entra na sup reorganizando repescagens. é o ULTIMO
  //  momento em que entra na r1 sup. lançado o PRIMEIRO resultado na r2 sup, qualquer tardio
  //  entrará na r1 inf."
  // Enquanto a 2ª rodada da SUPERIOR não tem NENHUM resultado, a 1ª superior ainda é elenco em
  // aberto: o tardio entra ali e as repescagens se reorganizam pelo número novo (aditivo — quem
  // já foi definido congela). Assim que sai o 1º resultado da 2ª superior, a 1ª superior está
  // ENCERRADA de fato: mexer nela reescreveria um confronto que já produziu vencedor. Daí em
  // diante a porta é a 1ª INFERIOR — que é exatamente onde ele estaria se tivesse jogado e
  // perdido a 1ª superior. Em Eliminatória Simples não há inferior: a porta simplesmente fecha.
  var _segundaSupJogada = _mainMs.some(function (m) {
    return m && ((typeof m.round === 'number') ? m.round : 1) === baseRound + 1 && m.winner;
  });
  if (_segundaSupJogada) {
    var _lowMs = _all().filter(function (m) { return m && m.bracket === 'lower'; });
    if (!_lowMs.length) return 0;                       // Simples: sem inferior, porta fechada
    _mainMs = _lowMs;
    baseRound = Math.min.apply(null, _lowMs.map(function (m) { return (typeof m.round === 'number') ? m.round : 1; }));
    // 1ª inferior também já resolvida? aí não há mais porta nenhuma.
    if (_lowMs.some(function (m) { return m && m.round === baseRound + 1 && m.winner; })) return 0;
  }
  var _tpl = _mainMs.filter(function (m) { return m && ((typeof m.round === 'number') ? m.round : 1) === baseRound; })[0] || {};
  var _brk = _tpl.bracket || 'main';
  var _pi = (_tpl.phaseIndex != null) ? _tpl.phaseIndex : (t.currentPhaseIndex || 0);

  var _setSide = function (m, slot, d) {
    var uids = _pu(d);
    m[slot] = _nm(d);
    if (slot === 'p1') { m.team1Obj = d; m.team1Uids = uids; m.p1Uid = (uids.length === 1 ? uids[0] : null); }
    else { m.team2Obj = d; m.team2Uids = uids; m.p2Uid = (uids.length === 1 ? uids[0] : null); }
  };
  var ts = Date.now(), placed = 0, usedNames = {};
  if (!Array.isArray(t.participants)) t.participants = [];
  if (!t.teamOrigins) t.teamOrigins = {};

  // ── ESTRUTURA NOVA (resolução automática: play-in/bye, pow2 limpo, SEM repescagem) ──────────
  // O tardio PREENCHE um BYE existente (bye→jogo real): o time que folgava passa a jogar o tardio.
  // NUNCA cria repFill (que ressuscitaria um derrotado JÁ VIVO na inferior = double-book — o bug
  // que a árvore-mínima dava). Sem bye fillável → o tardio fica na espera (suplente). Ver
  // project_bye_rep_auto_resolution (Fase 2) e project_late_dupla_fills_awaiting_slot.
  if (t._duplaAutoStructure) {
    var _byeish = function (v) { return /^\s*bye|a definir/i.test(String(v || '')); };
    var _placeAtBye = function (d) {
      var dn = _nm(d), dk = _key(d), cur = _all(), tgt = null;
      // DOOR-AWARE: quando a porta já virou a INFERIOR (2ª sup teve resultado ⇒ _brk==='lower'), o
      // tardio NÃO pode reabrir a superior — preenche SÓ bye da inferior; sem bye lá, fica na espera.
      // Enquanto a porta é a superior, preferimos ela mas caímos pra qualquer bye. Ver
      // project_late_entry_door_upper_then_lower.
      var _cand = (_brk === 'lower') ? cur.filter(function (m) { return m && m.bracket === 'lower'; }) : cur.slice();
      var _ord = _cand.sort(function (a, b) {
        return (a && a.bracket === _brk ? 0 : 1) - (b && b.bracket === _brk ? 0 : 1);
      });
      _ord.forEach(function (m) {
        if (tgt || !m) return;
        ['p1', 'p2'].forEach(function (slot) {
          if (tgt) return;
          var other = (slot === 'p1') ? 'p2' : 'p1';
          if (!_byeish(m[slot])) return;                        // este lado tem de ser o BYE
          if (_empty(m[other]) || _byeish(m[other])) return;    // o outro tem de ser um time real
          if (String(m[other]) === String(dn)) return;          // anti-auto-confronto
          var oObj = (other === 'p1') ? m.team1Obj : m.team2Obj;
          if (oObj && _key(oObj) === dk) return;
          if (m.winner) {                                       // auto-vencido (bye): só se dá p/ puxar de volta
            if (!m.nextMatchId) return;
            var nx0 = cur.filter(function (x) { return x && x.id === m.nextMatchId; })[0];
            if (nx0 && nx0.winner) return;                      // rodada seguinte já jogada → intocável
          }
          tgt = { m: m, slot: slot };
        });
      });
      if (!tgt) return false;                                   // sem bye → suplente
      if (tgt.m.winner) {                                       // desfaz o auto-avanço do lado que folgava
        var nx = _all().filter(function (x) { return x && x.id === tgt.m.nextMatchId; })[0];
        // v1.5.3: sem `nextSlot` explícito (convenção da chave INFERIOR do _buildDoubleElimBracket),
        // acha o slot que CONTÉM o auto-vencedor e limpa esse. Sem isto o nome ficava na rodada
        // seguinte enquanto o jogo voltava a ser pendente → o time vivo em DOIS jogos (double-book
        // medido em tests/sync-lower-bracket, N pow2 + 2 tardios).
        var _nxSl = tgt.m.nextSlot;
        if (nx && !_nxSl) {
          ['p1', 'p2'].forEach(function (s) { if (!_nxSl && String(nx[s] || '') === String(tgt.m.winner)) _nxSl = s; });
        }
        if (nx && _nxSl) {
          nx[_nxSl] = 'TBD';
          if (_nxSl === 'p1') { nx.team1Obj = null; nx.p1Uid = null; nx.team1Uids = []; }
          else { nx.team2Obj = null; nx.p2Uid = null; nx.team2Uids = []; }
        }
        tgt.m.winner = null; tgt.m.scoreP1 = null; tgt.m.scoreP2 = null; delete tgt.m.isBye;
      }
      _setSide(tgt.m, tgt.slot, d);
      return true;
    };
    // ── SEM BYE → ADICIONA UM JOGO (regra do dono, 2026-07-24) ──────────────────────────────────
    // "se houver slot livre eliminando bye/rep, ocupa pelo tardio; se não tiver, ADICIONA jogo." Sem
    // bye livre, o tardio CRIA "dupla vs a definir" (o Jogo N na R1 sup) via `_growAdefinir`. O 2º
    // tardio completa esse "a definir" (jogam entre si); um sozinho fica com "a definir" que vira BYE
    // no fim da rodada (`_resolveRepFills` + flag awaitsLatePartner), nunca puxando repescado (que
    // double-booka na inferior). Só na rodada de entrada FRESCA. Ver project_late_dupla_fills_awaiting_slot.
    // (1) preenche um "a definir" ABERTO já existente (jogo de integração anterior)
    var _fillOpenAdefinir = function (d) {
      var dn = _nm(d), dk = _key(d), cur = _all(), target = null;
      cur.filter(function (m) {
        if (!m) return false;
        // "a definir" de TARDIO (awaitsLatePartner) é preenchível em QUALQUER rodada/chave — NÃO fica
        // preso à "porta" (que vira a inferior depois que a 2ª sup joga). Foi o bug: o jogo 5 tinha
        // um slot aberto na superior, mas o _fillOpenAdefinir só olhava na inferior → o time formado
        // não entrava (formLatePair:integrated=false). project_late_dupla_fills_awaiting_slot.
        if (m.awaitsLatePartner) return true;
        return ((typeof m.round === 'number') ? m.round : 1) === baseRound && (m.bracket === _brk || (!m.bracket && _brk === 'main'));
      }).forEach(function (m) {
        if (target || !m || m.winner) return;
        ['p1', 'p2'].forEach(function (slot) {
          if (target || !_empty(m[slot])) return;
          var other = (slot === 'p1') ? 'p2' : 'p1';
          if (_empty(m[other]) || _byeish(m[other])) return;   // outro lado tem de ser TIME REAL (não vazio/bye)
          if (String(m[other]) === String(dn)) return;         // anti-auto-confronto
          var oObj = (other === 'p1') ? m.team1Obj : m.team2Obj;
          if (oObj && _key(oObj) === dk) return;
          var fed = cur.some(function (x) { return x && x !== m && ((x.nextMatchId === m.id && x.nextSlot === slot) || (x.loserMatchId === m.id && x.loserSlot === slot)); });
          if (fed) return;                                     // alimentado por vencedor de outro → não é vaga livre
          target = { m: m, slot: slot };
        });
      });
      if (!target) return false;
      _setSide(target.m, target.slot, d);
      // v1.5.3: o slot era do REPESCADO (repFill) — o tardio tem PRIORIDADE (regra 1 do dono),
      // então o descritor MORRE aqui (1 repescado a menos) e o jogo deixa de ser repGame: vira
      // confronto real e o perdedor dele volta a poder repescar. Sem isto o _resolveRepFills
      // sobrescreveria o tardio pelo melhor derrotado. Também limpa a flag `awaitsLatePartner`,
      // que ficava PENDURADA no jogo já completo (visto no doc real, lt-…-0 da SB Casais).
      if (Array.isArray(target.m.repFill)) {
        target.m.repFill = target.m.repFill.filter(function (rf) { return !(rf && rf.slot === target.slot); });
        if (!target.m.repFill.length) { delete target.m.repFill; delete target.m.isPhaseRepGame; }
      }
      delete target.m.awaitsLatePartner;
      delete target.m.awaitsBestLoser;
      return true;
    };
    // (2) cria o JOGO NOVO "dupla vs a definir" (o Jogo N na R1 sup que o dono quer). O "a definir"
    // é preenchido pelo PRÓXIMO tardio (jogam entre si, via _fillOpenAdefinir) OU, se ninguém mais
    // chegar, pelo MELHOR DERROTADO da rodada de entrada quando ela fecha — repescagem, via o
    // descritor `repFill` que este jogo já nasce carregando (regra 2 do dono, 25/jul, torneio AO
    // VIVO). Antes o slot virava BYE (o tardio avançava sem jogar) e o jogo só era criado se NENHUM
    // irmão tivesse resultado — então quem chegava com a R1 em andamento ficava preso na espera
    // pra sempre (Paulo/Elide, SB Casais). Agora o jogo nasce SEMPRE; o double-book do repescado
    // (que também caiu na inferior) é resolvido pela VACÂNCIA do _resolveRepFills (tagRep +
    // srcBracket:'upper' → libera o slot dele na inferior). NÃO marca isPhaseRepR1: essa flag
    // liga o motor de ÁRVORE MÍNIMA (_syncLowerBracket) sobre uma chave de potência de 2, com
    // outra convenção de fiação. Ver project_late_dupla_fills_awaiting_slot /
    // project_dupla_elim_minimal_tree_canon / project_inclusion_philosophy_canon.
    var _growAdefinir = function (d) {
      if (_brk === 'lower') return false;   // porta já é a INFERIOR (2ª sup jogada) → não cria Jogo novo aqui
      var cur = _all();
      var _sibs0 = cur.filter(function (m) { return m && ((typeof m.round === 'number') ? m.round : 1) === baseRound && (m.bracket === _brk || (!m.bracket && _brk === 'main')); });
      if (!_sibs0.length) return false;
      var u1 = _pu(d);
      var ng = {
        id: 'lt-' + t.id + '-' + ts + '-' + placed, round: baseRound, bracket: _brk, phaseIndex: _pi,
        p1: _nm(d), p2: 'TBD', winner: null, isExtra: true, awaitsLatePartner: true,
        // NÃO carimbar `isPhaseRepGame`: essa flag é do repGame da ÍMPAR no motor de árvore mínima e
        // liga três mecanismos que não são deste caso (Tier 1 do _integrateLateDuplas puxaria a dupla
        // pra fora e RE-SEMEARIA a R1; _fillRepFillWithLateDuplas trataria o slot como vaga de
        // repescado). O que ela garantiria aqui — "não ser FONTE de repescado" — já vem do
        // `awaitsLatePartner` (filtro no _resolveRepFills). Medido em tests/late-dupla-pow2-grow.
        repFill: [{ slot: 'p2', srcBracket: _brk, srcRound: baseRound, rank: 0, tagRep: true }],
        team1Obj: d, team1Uids: u1, p1Uid: (u1.length === 1 ? u1[0] : null),
        p2Uid: null, team2Uids: [], createdAt: new Date().toISOString()
      };
      if (typeof window._appendCanonicalColumn === 'function') { try { window._appendCanonicalColumn(t, { phase: 'elim', bracket: _brk, round: baseRound, matches: [ng] }); } catch (e) { t.matches.push(ng); } }
      else { t.matches.push(ng); }
      try { if (typeof window._wireLateLoserToLower === 'function') window._wireLateLoserToLower(t, ng, _pi); } catch (e) {}
      // v1.5.3 (dono): o jogo tardio da 1ª SUPERIOR precisa de POUSO na 1ª INFERIOR — senão o
      // perdedor dele é eliminado com uma derrota só. Cria/usa o jogo da R1 Inf que recebe os
      // perdedores tardios (2 tardios → 1 jogo; 1 sozinho → "a definir" que vira BYE).
      try { if (typeof window._ensureLowerLandingForLate === 'function') window._ensureLowerLandingForLate(t, _pi); } catch (e) {}
      // DESTINO do jogo novo: (a) vaga LIVRE no destino de um irmão; (b) senão a chave cresce UMA
      // rodada (irmão × novo, herdando o destino do irmão).
      // v1.5.3: não depende mais de "1ª rodada SEM resultado" — o jogo tem de ter destino mesmo
      // entrando com a R1 em andamento (senão o vencedor do tardio evapora). O que continua
      // PROIBIDO é mexer em jogo já JOGADO: por isso o irmão escolhido pra crescer a árvore é,
      // por ordem de preferência, (1) um SEM resultado; (2) um com resultado cujo destino ainda
      // NÃO foi jogado — e aí o vencedor dele é MOVIDO pro jogo novo (o slot antigo volta a TBD),
      // que é reagendar um confronto futuro, não reescrever um passado.
      try {
        var _sibs = _all().filter(function (m) { return m && m !== ng && ((typeof m.round === 'number') ? m.round : 1) === baseRound && (m.bracket === _brk || (!m.bracket && _brk === 'main')); });
        var _byId = function (id) { return _all().filter(function (m) { return m && m.id === id; })[0]; };
        var _slotLivreEm = function (_dest) {
          if (!_dest || _dest.winner) return null;
          // Se ALGUÉM aponta pro destino SEM slot explícito (convenção "1ª vaga livre"), não se sabe
          // quais vagas estão comprometidas → não reivindica nenhuma (a árvore cresce).
          if (_all().some(function (x) { return x && x.nextMatchId === _dest.id && !x.nextSlot; })) return null;
          var _l = null;
          ['p1', 'p2'].forEach(function (sl) {
            if (_l || !_empty(_dest[sl])) return;
            var _fed = _all().some(function (x) { return x && x !== ng && ((x.nextMatchId === _dest.id && x.nextSlot === sl) || (x.loserMatchId === _dest.id && x.loserSlot === sl)); });
            if (!_fed) _l = sl;
          });
          return _l;
        };
        // irmãos com destino, PENDENTES primeiro (mexer em quem já jogou é o último recurso)
        var _cands = _sibs.filter(function (m) { return m.nextMatchId; })
          .sort(function (a, b) { return (a.winner ? 1 : 0) - (b.winner ? 1 : 0); });
        if (!ng.nextMatchId && _cands.length) {
          // (a) vaga livre em QUALQUER destino de irmão
          var _dest = null, _livre = null;
          for (var _ci = 0; _ci < _cands.length && !_livre; _ci++) {
            var _d0 = _byId(_cands[_ci].nextMatchId);
            var _l0 = _slotLivreEm(_d0);
            if (_l0) { _dest = _d0; _livre = _l0; }
          }
          if (_livre) { ng.nextMatchId = _dest.id; ng.nextSlot = _livre; }
          else {
            // (b) cresce uma rodada. Irmão elegível: sem resultado, OU com resultado cujo destino
            // ainda não foi jogado E com slot de destino explícito (pra saber de onde tirar o time).
            var _comDestino = null;
            for (var _si = 0; _si < _cands.length && !_comDestino; _si++) {
              var _c = _cands[_si];
              if (!_c.winner) { _comDestino = _c; break; }
              var _dOld = _byId(_c.nextMatchId);
              if (_dOld && !_dOld.winner && _c.nextSlot) _comDestino = _c;
            }
            if (_comDestino) {
              var _comDestinoSlotOrig = _comDestino.nextSlot;
              var _destAntigo = _byId(_comDestino.nextMatchId);
              var _novoR = { id: 'lt-' + t.id + '-' + ts + '-x' + placed, round: baseRound + 1, bracket: _brk, phaseIndex: _pi, p1: 'TBD', p2: 'TBD', winner: null, nextMatchId: _comDestino.nextMatchId };
              if (_comDestinoSlotOrig) _novoR.nextSlot = _comDestinoSlotOrig;   // undefined = convenção "1ª vaga livre"; Firestore rejeita undefined
              if (typeof window._appendCanonicalColumn === 'function') { try { window._appendCanonicalColumn(t, { phase: 'elim', bracket: _brk, round: baseRound + 1, matches: [_novoR] }); } catch (e) { t.matches.push(_novoR); } }
              else { t.matches.push(_novoR); }
              // o irmão que JÁ jogou levou o vencedor pro destino antigo: traz esse time pro jogo novo
              if (_comDestino.winner && _destAntigo && !_destAntigo.winner && _comDestinoSlotOrig &&
                  String(_destAntigo[_comDestinoSlotOrig] || '') === String(_comDestino.winner)) {
                var _wSl = (window._matchWinnerSide(_comDestino) === 1) ? 'p1' : 'p2';
                _novoR.p1 = _comDestino.winner;
                _novoR.team1Obj = (_wSl === 'p1') ? _comDestino.team1Obj : _comDestino.team2Obj;
                _novoR.team1Uids = (((_wSl === 'p1') ? _comDestino.team1Uids : _comDestino.team2Uids) || []).slice();
                _novoR.p1Uid = (_novoR.team1Uids.length === 1 ? _novoR.team1Uids[0] : null);
                _destAntigo[_comDestinoSlotOrig] = 'TBD';
                if (_comDestinoSlotOrig === 'p1') { _destAntigo.team1Obj = null; _destAntigo.team1Uids = []; _destAntigo.p1Uid = null; }
                else { _destAntigo.team2Obj = null; _destAntigo.team2Uids = []; _destAntigo.p2Uid = null; }
              }
              _comDestino.nextMatchId = _novoR.id; _comDestino.nextSlot = 'p1';
              ng.nextMatchId = _novoR.id; ng.nextSlot = 'p2';
            }
          }
        }
      } catch (_eDest) {}
      return true;
    };
    var _commit = function (d) {
      var dn = _nm(d);
      var exists = t.participants.some(function (p) { return _nm(p) === dn; });
      if (!exists) { var clone = Object.assign({}, d); delete clone._lateJoin; t.participants.push(clone); }
      if (d && (d.p1Uid || d.p1Name) && (d.p2Uid || d.p2Name) && !_teamOriginOf(t.teamOrigins, d)) _setTeamOriginOf(t.teamOrigins, d, 'formada');
      window._markLateIntegrated(t, d);
      usedNames[dn] = 1; inBracket[dn] = 1; placed++;
    };
    // Cada tardio: completa "a definir" aberto → preenche um BYE livre → senão CRIA "dupla vs a definir"
    // (o Jogo N na R1 sup). Assim o 2º tardio preenche o jogo do 1º; um sozinho fica com "a definir"
    // que vira bye no fim da rodada (via _resolveRepFills). Nunca fica na lista de espera.
    pending.forEach(function (item) {
      var d = item.e;
      if (_fillOpenAdefinir(d)) { _commit(d); return; }        // 2º tardio completa o jogo aberto do 1º
      if (_placeAtBye(d)) { _commit(d); return; }              // bye livre → o que folgava passa a jogar
      if (_growAdefinir(d)) { _commit(d); return; }            // cria o Jogo novo "dupla vs a definir"
    });
    if (placed) {
      ['standbyParticipants', 'waitlist'].forEach(function (k) {
        if (Array.isArray(t[k])) t[k] = t[k].filter(function (p) { return !usedNames[_nm(p)]; });
      });
      if (typeof window._computeMemberUids === 'function') { try { window._computeMemberUids(t); } catch (e) {} }
      // v1.5.3: se a rodada de entrada JÁ está toda com placar, a vaga "a definir" do jogo novo
      // resolve NA HORA (melhor derrotado) — sem esperar o próximo resultado pra disparar o
      // _advanceWinner. Idempotente: rodada em andamento ⇒ o descritor fica pendente.
      if (typeof window._resolveRepFills === 'function') { try { window._resolveRepFills(t); } catch (e) {} }
    }
    return placed;
  }

  pending.forEach(function (item) {
    var d = item.e, dn = _nm(d), dk = _key(d);
    var cur = _all();
    // (1) procura um "a definir" ABERTO — slot vazio que NÃO é alimentado por outro jogo
    // ⚠️ SÓ a PRIMEIRA RODADA (v1.3.150). O tardio entra na rodada de entrada — NUNCA num slot de
    // rodada posterior. Slots de rodadas seguintes são alimentados por vencedores; pior, o
    // _rebuildIntegratedBracket preserva SÓ `round === firstRound` e RECONSTRÓI o resto — um tardio
    // colocado na R1 era VARRIDO na passada seguinte. Foi exatamente o "jogo 9 foi criado e depois
    // sumiu da chave" (o dono confirmou: jogo 9 estava na R1).
    var target = null;
    cur.filter(function (m) {
      return m && ((typeof m.round === 'number') ? m.round : 1) === baseRound &&
        (m.bracket === _brk || (!m.bracket && _brk === 'main'));
    }).forEach(function (m) {
      if (target || !m || m.winner) return;
      ['p1', 'p2'].forEach(function (slot) {
        if (target || !_empty(m[slot])) return;
        var other = (slot === 'p1') ? 'p2' : 'p1';
        if (_empty(m[other])) return;                     // jogo totalmente vazio: não é "entrar contra alguém"
        if (String(m[other]) === String(dn)) return;       // anti-auto-confronto
        var oObj = (other === 'p1') ? m.team1Obj : m.team2Obj;
        if (oObj && _key(oObj) === dk) return;
        var fed = cur.some(function (x) {
          return x && x !== m && ((x.nextMatchId === m.id && x.nextSlot === slot) || (x.loserMatchId === m.id && x.loserSlot === slot));
        });
        if (fed) return;                                   // espera o vencedor de outro jogo → NÃO é vaga livre
        target = { m: m, slot: slot };
      });
    });
    if (target) {
      _setSide(target.m, target.slot, d);
      if (Array.isArray(target.m.repFill)) {
        target.m.repFill = target.m.repFill.filter(function (x) { return !(x && x.slot === target.slot); });
        if (!target.m.repFill.length) { delete target.m.repFill; delete target.m.isPhaseRepGame; }
      }
      delete target.m.awaitsBestLoser;
    } else {
      // (2) sem vaga → jogo NOVO com "a definir" em aberto (o próximo tardio preenche)
      // O "a definir" do jogo novo NÃO pode ser slot morto: ele é alimentado por um REPESCADO
      // (melhor derrotado da 1ª rodada) — é o "REP recalculado pelo novo número de participantes"
      // (regra 2 do dono). Se um tardio seguinte chegar, ELE ocupa esse slot antes (regra 1) e o
      // repFill é descartado. REP/BYE já ATRIBUÍDO não é tocado: só ADICIONAMOS um novo.
      var ng = {
        id: 'lt-' + t.id + '-' + ts + '-' + placed, round: baseRound, bracket: _brk, phaseIndex: _pi,
        p1: dn, p2: 'TBD', winner: null, isExtra: true, isPhaseRepGame: true,
        repFill: [{ slot: 'p2', srcBracket: _brk, srcRound: baseRound, rank: 0, tagRep: true }],
        team1Obj: d, team1Uids: _pu(d), p1Uid: (_pu(d).length === 1 ? _pu(d)[0] : null),
        p2Uid: null, team2Uids: [], createdAt: new Date().toISOString()
      };
      if (typeof window._appendCanonicalColumn === 'function') {
        try { window._appendCanonicalColumn(t, { phase: 'elim', bracket: _brk, round: baseRound, matches: [ng] }); }
        catch (e) { t.matches.push(ng); }
      } else { t.matches.push(ng); }
      // v1.3.161: a 1ª superior cresceu ⇒ a 1ª INFERIOR cresce junto e o perdedor deste jogo
      // ganha destino (senão evapora). Reorganização ADITIVA — ver _wireLateLoserToLower.
      try { if (typeof window._wireLateLoserToLower === 'function') window._wireLateLoserToLower(t, ng, _pi); } catch (e) {}
      // ── DESTINO do jogo novo (v1.3.156) ──────────────────────────────────────────────────
      // Um jogo criado na 1ª rodada precisa de para ONDE mandar o vencedor; sem isso a chave
      // TRAVA (visto no sweep em N=2: "Tardia VS TBD" com next=- e a grande final esperando pra
      // sempre). Regra: se algum IRMÃO da mesma rodada/chave já tem destino D, o novo vai pro
      // MESMO D quando houver vaga livre lá; senão a chave CRESCE uma rodada — cria-se o
      // confronto (irmão × novo) que herda o destino D. Só quando a 1ª rodada AINDA NÃO tem
      // resultado (crescer a árvore com jogo já jogado atropelaria o que aconteceu).
      try {
        var _sibs = _all().filter(function (m) {
          return m && m !== ng && ((typeof m.round === 'number') ? m.round : 1) === baseRound &&
            (m.bracket === _brk || (!m.bracket && _brk === 'main'));
        });
        var _semResultado = _sibs.every(function (m) { return !m.winner; });
        var _comDestino = _sibs.filter(function (m) { return m.nextMatchId; })[0];
        if (!ng.nextMatchId && _comDestino && _semResultado) {
          var _dest = _all().filter(function (m) { return m && m.id === _comDestino.nextMatchId; })[0];
          var _livre = null;
          if (_dest) {
            // Se ALGUÉM aponta pro destino SEM slot explícito (convenção da Dupla Elim: o vencedor
            // ocupa a 1ª vaga livre), não dá pra saber quais vagas já estão comprometidas — então
            // NÃO reivindicamos vaga nenhuma e deixamos a árvore CRESCER. Sem isto o tardio
            // sequestrava a vaga da grande final (visto no sweep em N=2).
            var _ambiguo = _all().some(function (x) { return x && x.nextMatchId === _dest.id && !x.nextSlot; });
            if (!_ambiguo) {
              ['p1', 'p2'].forEach(function (sl) {
                if (_livre || !_empty(_dest[sl])) return;
                var _fed = _all().some(function (x) { return x && x.nextMatchId === _dest.id && x.nextSlot === sl; });
                if (!_fed) _livre = sl;
              });
            }
          }
          var _comDestinoSlotOrig = _comDestino.nextSlot;
          if (_livre) {
            ng.nextMatchId = _dest.id; ng.nextSlot = _livre;      // havia vaga no destino comum
          } else {
            // sem vaga → a chave cresce UMA rodada: irmão × novo, herdando o destino do irmão
            var _novoR = {
              id: 'lt-' + t.id + '-' + ts + '-x' + placed, round: baseRound + 1, bracket: _brk,
              phaseIndex: _pi, p1: 'TBD', p2: 'TBD', winner: null,
              nextMatchId: _comDestino.nextMatchId, nextSlot: _comDestino.nextSlot
            };
            if (typeof window._appendCanonicalColumn === 'function') {
              try { window._appendCanonicalColumn(t, { phase: 'elim', bracket: _brk, round: baseRound + 1, matches: [_novoR] }); }
              catch (e) { t.matches.push(_novoR); }
            } else { t.matches.push(_novoR); }
            _comDestino.nextMatchId = _novoR.id; _comDestino.nextSlot = 'p1';
            ng.nextMatchId = _novoR.id; ng.nextSlot = 'p2';
            // o confronto novo herda o destino ORIGINAL do irmão, com a mesma convenção de slot
            _novoR.nextSlot = _comDestinoSlotOrig;
          }
        }
      } catch (_eDest) {}
    }
    // vira inscrito (idempotente) e sai da espera
    var exists = t.participants.some(function (p) { return _nm(p) === dn; });
    if (!exists) { var clone = Object.assign({}, d); delete clone._lateJoin; t.participants.push(clone); }
    if (d && (d.p1Uid || d.p1Name) && (d.p2Uid || d.p2Name) && !(typeof window._teamOriginOf === 'function' && window._teamOriginOf(t.teamOrigins, d))) {
      if (typeof window._setTeamOriginOf === 'function') window._setTeamOriginOf(t.teamOrigins, d, 'formada');
    }
    window._markLateIntegrated(t, d);
    usedNames[dn] = 1; inBracket[dn] = 1; placed++;
  });
  if (placed) {
    ['standbyParticipants', 'waitlist'].forEach(function (k) {
      if (Array.isArray(t[k])) t[k] = t[k].filter(function (p) { return !usedNames[_nm(p)]; });
    });
    if (typeof window._computeMemberUids === 'function') { try { window._computeMemberUids(t); } catch (e) {} }
    // NORMALIZA a proporção da árvore dupla-elim FRESCA: a colocação aditiva deixa 6 R1 → 4 R2 + 2
    // inf em vez de 3/3. Recompõe o downstream em árvore-mínima com repescagem no ímpar, MANTENDO a
    // R1. Auto-guardado (fresca + R1 completa por categoria). project_dupla_downstream_bye_deadend.
    if (typeof window._drawIsDoubleElimination === 'function' && window._drawIsDoubleElimination(t) && typeof window._rebuildDuplaDownstream === 'function') {
      try { window._rebuildDuplaDownstream(t); } catch (e) {}
    }
  }
  return placed;
};
