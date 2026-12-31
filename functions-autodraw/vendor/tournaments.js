/* tabela de cor ausente (teste headless) => devolve a cor crua, como antes da 2.0.94 */
if (typeof window !== 'undefined' && !window._spCor) window._spCor = function (c) { return c; };
// Dynamically update stat-boxes after participant/waitlist changes
var _t = window._t || function(k) { return k; };

window._syncTournamentControlFullscreen = function () {
  var active = !!document.fullscreenElement;
  if (active && window._tvLiveControlFullscreenWatch) {
    window._tvLiveControlFullscreenWarned = false;
  }
  // The TV has its own document; a fullscreen exit here belongs to the control.
  if (!active && window._tvLiveControlFullscreenWatch && !window._tvLiveControlFullscreenWarned) {
    window._tvLiveControlFullscreenWarned = true;
    if (typeof window.showNotification === 'function')
      window.showNotification('Tela cheia do controle encerrada', 'Use o botão Tela cheia do controle para retomá-la. A TV continua aberta.', 'warning');
  }
  document.querySelectorAll('[data-tournament-control-fullscreen]').forEach(function (button) {
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', active ? 'Sair da tela cheia' : 'Abrir tela cheia');
    button.title = active ? 'Sair da tela cheia (Esc)' : 'Abrir tela cheia';
  });
};
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function')
  document.addEventListener('fullscreenchange', window._syncTournamentControlFullscreen);
window._toggleTournamentControlFullscreen = function () {
  var action = document.fullscreenElement
    ? document.exitFullscreen && document.exitFullscreen.bind(document)
    : document.documentElement.requestFullscreen && document.documentElement.requestFullscreen.bind(document.documentElement);
  if (!action) {
    if (typeof window.showNotification === 'function') window.showNotification('Tela cheia indisponível', 'Use F11 no navegador.', 'warning');
    return;
  }
  Promise.resolve(action()).catch(function () {
    if (typeof window.showNotification === 'function') window.showNotification('Não foi possível abrir a tela cheia', 'Use F11 no navegador.', 'warning');
  });
};

window._soloPartnerCandidates = function(participants, currentUid) {
  return (Array.isArray(participants) ? participants : [])
    .filter(function(p) {
      if (p == null) return false;
      if (currentUid && typeof p === 'object' && p.uid && p.uid === currentUid) return false;
      return !window._entryTeamMembers(p);
    })
    .map(function(p) {
      return typeof p === 'string'
        ? { name: p, uid: '', photo: '' }
        : { name: p.uid && window._displayNameForUid
            ? window._displayNameForUid(p.uid, p.displayName || p.name || '')
            : (p.displayName || p.name || ''), uid: p.uid || '', photo: '' };
    })
    .filter(function(p) { return p.name; });
};

window._teamTieDrawVisible = function (t) {
  if (!t || t.status === 'finished' || t.finishedAt || Number(t.currentPhaseIndex || 0) > 0 ||
      (t.classifFinalDaLinha && Object.keys(t.classifFinalDaLinha).length)) return false;
  var cfg = t.teamCompetition || {};
  if (cfg.enabled !== true || cfg.classificationUnit === 'pair' ||
      !Array.isArray(cfg.tiebreakers) || cfg.tiebreakers.indexOf('sorteio') < 0 ||
      !Array.isArray(t.competitionTeams) || t.competitionTeams.length < 2) return false;
  var rounds = (t.rounds || []).concat(t.phaseRounds || []);
  (t.phases || []).forEach(function (phase) { rounds = rounds.concat((phase && phase.rounds) || []); });
  return !rounds.some(function (round) {
    return ((round && round.groups) || []).concat((round && round.monarchGroups) || [])
      .some(function (group) { return group && (Array.isArray(group.classifCongelada) || group.classifCongeladaAt); });
  });
};

window._openTeamTieDrawOrder = function (tId) {
  var t = window._findTournamentById && window._findTournamentById(tId);
  if (!window._teamTieDrawVisible(t) || typeof window.showConfirmDialog !== 'function') return;
  var teams = t.competitionTeams.slice();
  var canonicalIds = teams.map(function (team) { return String(team.id || '').trim(); });
  if (canonicalIds.some(function (id) { return !id; }) || new Set(canonicalIds).size !== canonicalIds.length) return;
  var saved = t.teamCompetition.tieDrawOrder;
  var ordered = Array.isArray(saved) && saved.length === canonicalIds.length &&
    saved.every(function (id) { return canonicalIds.indexOf(id) >= 0; }) && new Set(saved).size === saved.length
    ? saved.slice() : canonicalIds.slice();
  var safe = window._safeHtml || function (value) { return String(value).replace(/[&<>"']/g, function (c) {
    return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c];
  }); };
  function drawList() {
    return ordered.map(function (id, index) {
      var team = teams.find(function (item) { return item.id === id; }) || {};
      return '<li style="display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--border-color);">' +
        '<strong style="width:2em;">' + (index + 1) + 'º</strong><span style="flex:1;color:var(--text-main);">' + safe(team.name || id) + '</span>' +
        '<button type="button" class="btn btn-secondary btn-sm" aria-label="Subir ' + safe(team.name || id) + '" onclick="window._moveTeamTieDrawOrder(' + index + ',-1)">↑</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" aria-label="Descer ' + safe(team.name || id) + '" onclick="window._moveTeamTieDrawOrder(' + index + ',1)">↓</button></li>';
    }).join('');
  }
  window._moveTeamTieDrawOrder = function (index, step) {
    var next = index + step;
    if (next < 0 || next >= ordered.length) return;
    var temp = ordered[index]; ordered[index] = ordered[next]; ordered[next] = temp;
    var list = document.getElementById('team-tie-draw-order-list');
    if (list) list.innerHTML = drawList();
  };
  var body = '<p style="margin:0 0 8px;color:var(--text-main);">Registre abaixo a ordem do sorteio realizado pela organização. O app não realiza o sorteio.</p>' +
    '<ol id="team-tie-draw-order-list" style="list-style:none;padding:0;margin:0;">' + drawList() + '</ol>';
  window.showConfirmDialog('🎲 Sorteio de desempate dos times', body, function () {
    window.FirestoreDB._callFn('setTeamTieDrawOrder', { tournamentId: String(tId), sandbox: String(tId).startsWith('sb_'), orderedTeamIds: ordered.slice() })
      .then(function (res) {
        if (!(res && (res.ok || (res.data && res.data.ok)))) throw new Error('draw-order-save-failed');
        if (typeof window.showNotification === 'function') window.showNotification('Ordem registrada', 'A ordem do sorteio de desempate foi salva.', 'success');
        if (typeof window._softRefreshView === 'function') window._softRefreshView();
      }).catch(function (err) {
        if (window._warn) window._warn('[setTeamTieDrawOrder]', err);
        if (typeof window.showNotification === 'function') window.showNotification('Não foi possível salvar', 'Atualize a página e confira os times e a fase.', 'error');
      });
  }, null, { confirmText:'Registrar ordem', cancelText:'Cancelar', type:'info', maxWidth:'520px' });
};

// ─── SEÇÃO CANÔNICA DE DUPLAS (single source of truth) ───────────────────────
// v4.5.74: a MESMA seção "Sem dupla" (topo) + "Duplas formadas" (embaixo) usada na
// PÁGINA DE DETALHE do torneio (renderTournaments) E na CHAMADA (#participants).
// Antes a chamada tinha um grid próprio ("Equipe Formada" / "Inscrição Individual")
// que o dono mandou EXTIRPAR. Presença (Presente/Ausente + toggle + W.O.) é injetada
// pela chamada via ctx.cardPresence(p) → { skip, styleExtra, rowHtml }. O detalhe
// passa sem presença → comportamento idêntico ao de antes.
// ctx = { isOrg, drawDone, orgUids, peopleCount, hasTournCats,
//         chrome (inclui h3 + barra de filtro + gerenciador de categorias),
//         cardPresence(p) -> {skip,styleExtra,rowHtml} }
// retorna { isDoubles, html } — isDoubles=false quando NÃO é duplas-pré-sorteio
// (o chamador cai no modo normal).
// v1.3.37: CARD DE DUPLA — FONTE ÚNICA window._duplaCard (chamável pelas 3 telas:
// #participants, detalhe, painel de pareamento tardio). Deps de closure viram locais de ctx;
// corpo idêntico. Desfazer parametrizado (ctx.splitDupla) p/ o tardio usar _splitLateDupla.
// v1.3.101 (dono, CANON — "padrão em TODOS os torneios, SEMPRE, e não pode regredir"): a seção de
// inscritos de DUPLAS ("Sem dupla" + "Duplas formadas") usa GRID RESPONSIVO — várias colunas em tela
// larga, 1 no mobile — pra APROVEITAR A ÁREA, nunca coluna única. `min(100%, Npx)` evita overflow no
// mobile; `sp-fit-name` (word-break + auto-shrink) garante que os nomes NÃO truncam ao encolher a
// coluna. Fonte ÚNICA (usada nos dois hosts); travada por tests/inscritos-grid-canon.test.js.
// Ver [[feedback_maximize_screen_area_all_devices]] / [[project_web_area_scaling_canon]].
// align-items:STRETCH (não start) = todos os cards da MESMA LINHA têm a MESMA ALTURA (o card mais
// curto estica até o mais alto da linha). Dono (recorrente): "os cards devem ter SEMPRE a mesma
// altura, não pode um mais alto que o outro". Travado no teste junto com o grid.
window._INSCRITO_GRID_SOLO = 'display:grid;grid-template-columns:repeat(auto-fill, minmax(min(100%, 260px), 1fr));gap:1rem;align-items:stretch;';
window._INSCRITO_GRID_DUPLA = 'display:grid;grid-template-columns:repeat(auto-fill, minmax(min(100%, 340px), 1fr));gap:8px;align-items:stretch;';

// A sequência gravada só pode virar número visível quando TODO o elenco confirmado
// possui números individuais contínuos. Em dados legados/esparsos, mantém o rank
// denso já usado pelo Scoreplace; não mistura as duas regras no mesmo card.
window._canonicalDenseRegistrationSeq = function (t) {
  if (!t || !t.canonicalRegistrationMigration || !t.canonicalRegistrationMigration.fingerprint ||
      t._faltamPesados === true ||
      (Array.isArray(t.waitlist) && t.waitlist.length) ||
      (Array.isArray(t.standbyParticipants) && t.standbyParticipants.length) ||
      (t.monarchWaitlist && Object.keys(t.monarchWaitlist).length)) return false;
  var parts = t.participants;
  if (!Array.isArray(parts) || !parts.length) return false;
  var seen = new Set(), max = 0, count = 0;
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    if (!p || typeof p !== 'object') return false;
    var isPair = (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name);
    var nums = isPair ? [p.p1Seq, p.p2Seq] : [p.enrollSeq];
    for (var j = 0; j < nums.length; j++) {
      var n = Number(nums[j]);
      if (!Number.isSafeInteger(n) || n <= 0 || seen.has(n)) return false;
      seen.add(n); count++;
      if (n > max) max = n;
    }
  }
  return max === count;
};

// v1.3.84: chave ESTÁVEL da entrada (dupla ou solo) pra achar o card no DOM no update in-place.
window._duplaEntryKey = function (p) {
  if (!p) return '';
  /* A chave do card participa de atualização in-place, arraste e seleção. Ela
   * não pode colidir quando duas contas ou duas vagas manuais têm o mesmo
   * nome. Documento histórico sem ID fica legível, mas não é arrastável nem
   * deduplicável até receber manualParticipantId na migração. */
  if (typeof window._participantEntryKey === 'function') {
    var canonical = window._participantEntryKey(p);
    if (canonical) return canonical;
  }
  if (typeof p === 'string') return '';
  var p1 = p.p1Uid ? ('uid:' + p.p1Uid) : (p.p1ManualId ? ('manual:' + p.p1ManualId) : '');
  var p2 = p.p2Uid ? ('uid:' + p.p2Uid) : (p.p2ManualId ? ('manual:' + p.p2ManualId) : '');
  if (p1 && p2) return 'team:' + [p1, p2].sort().join('|');
  if (p.uid) return 'uid:' + p.uid;
  if (p.manualParticipantId) return 'manual:' + p.manualParticipantId;
  return '';
};
window._duplaCard = function (t, p, draggable, ctx) {
  if (p == null) return '';
  ctx = ctx || {};
  var isOrg = !!ctx.isOrg, drawDone = !!ctx.drawDone;
  var _orgUidsShared = ctx.orgUids || {};
  var _cardPres = (typeof ctx.cardPresence === 'function') ? ctx.cardPresence : null;
  var _enrollOrderMapD = ctx.enrollOrderMap || (typeof window._buildEnrollOrderMap === 'function' ? window._buildEnrollOrderMap(t) : {});
  var _canonicalDenseSeq = (typeof ctx.canonicalDenseSeq === 'boolean') ? ctx.canonicalDenseSeq : window._canonicalDenseRegistrationSeq(t);
  function _safeAttr(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }
  var tIdStr = String((t && t.id) || '');
    // Presença (só na chamada): estilo verde/vermelho + linha do toggle; pode PULAR
    // o card (filtro presente/ausente/aguardando).
    var _prs = _cardPres ? _cardPres(p) : null;
    if (_prs && _prs.skip) return '';

    var nm = typeof p === 'string' ? p : (p.displayName || p.name || '');
    var uid = typeof p === 'object' ? (p.uid || '') : '';
    var _removeIdentity = typeof p === 'object' ? (p.uid || p.manualParticipantId || '') : '';
    var _isOrgP = !!(uid && _orgUidsShared[uid]);
    var _crown = _isOrgP ? ' <svg width="14" height="14" viewBox="0 0 24 24" fill="rgba(251,191,36,0.9)" style="flex-shrink:0;margin-left:2px;"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>' : '';
    // v4.5.86: dupla = uid OU nome (ESPELHA _isPairEntry). A migração ITEM 3/Fase 4 apaga
    // p1Name/p2Name de quem tem uid → exigir NOME aqui fazia a dupla renderizar como solo.
    // _displayName(uid,'') resolve o nome VIVO pelo uid (+ data-uid-name hidrata assíncrono).
    var _pairMembers = (typeof p === 'object' && p && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name))
      ? [{ uid: (p.p1Uid || ''), manualParticipantId: (p.p1ManualId || ''), guest: String(p.p1Name || '').trim(), seq: p.p1Seq }, { uid: (p.p2Uid || ''), manualParticipantId: (p.p2ManualId || ''), guest: String(p.p2Name || '').trim(), seq: p.p2Seq }]
      : (nm.includes('/') ? nm.split('/').map(function (s) { return { uid: '', guest: s.trim() }; }).filter(function (x) { return x.guest; }) : null);
    /* A pair's storage order is mutation data (p1/p2) and must not be changed.
     * Its visual order, however, is the registration order: Jogador 01 / Jogador 02,
     * never the reverse merely because a drag or a legacy sort wrote p1 first. */
    var _pairDisplayMembers = _pairMembers ? _pairMembers.slice().sort(function (a, b) {
      function n(m) {
        if (_canonicalDenseSeq && Number.isSafeInteger(Number(m.seq)) && Number(m.seq) > 0) return Number(m.seq);
        var resolved = (window._displayName && m.uid) ? window._displayName(m.uid, m.guest) : m.guest;
        var label = String(resolved || m.guest || '').trim().match(/^Jogador\s*0*(\d+)$/i);
        if (label) return parseInt(label[1], 10);
        if (window._enrollNumber) return parseInt(window._enrollNumber(_enrollOrderMapD, { uid: m.uid, manualParticipantId: m.manualParticipantId, displayName: resolved || m.guest, name: resolved || m.guest }), 10) || Number.MAX_SAFE_INTEGER;
        return Number.MAX_SAFE_INTEGER;
      }
      return n(a) - n(b);
    }) : null;
    var members = _pairDisplayMembers ? _pairDisplayMembers.map(function (m) { return window._displayName(m.uid, m.guest) || m.guest; }) : null;
    /* A categoria da DUPLA é uma decisão do torneio, não uma inferência do perfil de
     * cada pessoa. Em inscrições em lote (como o Neon), os placeholders não têm perfil:
     * tentar montar os badges por membro produzia dois "sem cat" mesmo quando o registro
     * canônico do par já dizia, por exemplo, "Fem Power". Só aceitamos um valor que faça
     * parte das categorias deste torneio; assim um dado legado não vira um rótulo inventado
     * na tela nem contamina a categoria customizada escolhida pelo organizador. */
    var _pairTournamentCategory = '';
    if (members && p && typeof p === 'object') {
      var _pairCats = (typeof window._getTournamentCategories === 'function')
        ? (window._getTournamentCategories(t) || []) : ((t && t.combinedCategories) || []);
      var _pairCategoryRaw = String(p.categoryId || p.category || ((p.categories || [])[0]) || '').trim();
      var _pairCategoryDisplay = (typeof window._displayTournamentCategory === 'function')
        ? window._displayTournamentCategory(t, _pairCategoryRaw) : _pairCategoryRaw;
      var _pairCategoryKey = _pairCategoryDisplay.toLocaleLowerCase();
      for (var _pci = 0; _pci < _pairCats.length; _pci++) {
        if (String(_pairCats[_pci] || '').trim().toLocaleLowerCase() === _pairCategoryKey) {
          _pairTournamentCategory = String(_pairCats[_pci]).trim();
          break;
        }
      }
    }
    // O rótulo vem de configuração do organizador e entra em HTML. Escapa no próprio
    // limite de renderização para o card permanecer seguro mesmo se for reutilizado antes
    // da carga dos helpers globais.
    var _pairCategorySafe = String(_pairTournamentCategory).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[ch];
    });
    var _pairCategoryBadge = members && (!window._showTournamentCategoryLabels || window._showTournamentCategoryLabels(t))
      ? (_pairTournamentCategory
        ? '<div title="Categoria definida para esta dupla neste torneio" style="align-self:center;font-size:0.68rem;font-weight:800;color:var(--sp-c-c7d2fe,#c7d2fe);background:rgba(99,102,241,0.2);border:1px solid rgba(129,140,248,0.58);border-radius:7px;padding:3px 8px;line-height:1.25;white-space:nowrap;">🏷️ ' + _pairCategorySafe + '</div>'
        : '<div title="O organizador precisa atribuir uma categoria customizada do torneio a esta dupla" style="align-self:center;font-size:0.66rem;font-weight:800;color:var(--sp-c-fbbf24,#fbbf24);background:rgba(245,158,11,0.13);border:1px dashed rgba(245,158,11,0.6);border-radius:7px;padding:3px 8px;line-height:1.25;">⚠️ Categoria do torneio pendente</div>')
      : '';
    var nameHtml;
    if (members) {
      // ⭐ O UID DO MEMBRO CHEGA AQUI. `members` era só a lista de NOMES resolvidos, mas
      // `_pairMembers` (logo acima) tem `{uid, guest}` de cada lado da dupla — o uid
      // existia e se perdia no `.map`. Com o índice ele volta, e o ícone passa a hidratar
      // em vez de nascer mudo quando o perfil ainda não resolveu.
      nameHtml = members.map(function (n, _mi) {
        var _mUid = (_pairDisplayMembers && _pairDisplayMembers[_mi] && _pairDisplayMembers[_mi].uid) || '';
        var _mContact = (typeof window._contactPersonIconHtml === 'function')
          ? window._contactPersonIconHtml(t, _mUid, n, { sameGroup: true }) : '';
        var _labelHtml = window._personNameHtml(_mUid, n, 'font-weight:700;font-size:' + (window._INSCRITO_NAME_FONT_PX || 17) + 'px;color:var(--text-bright);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;');
        if (typeof window._camisManualNameLinkHtml === 'function' && !_mUid)
          _labelHtml = window._camisManualNameLinkHtml(t, n, _labelHtml,
            _pairDisplayMembers && _pairDisplayMembers[_mi] && _pairDisplayMembers[_mi].manualParticipantId);
        return '<div style="display:flex;align-items:center;gap:6px;overflow:hidden;margin-bottom:2px;">' +
          window._personAvatarHtml(_mUid, n, 'width:24px;height:24px;border-radius:50%;object-fit:cover;flex-shrink:0;') +
          _labelHtml +
          _mContact +
          '</div>';
      }).join('');
    } else {
      var _soloDisp = window._displayName(uid, nm);
      var _soloUidAttr = uid ? (' data-uid-name="' + window._safeHtml(uid) + '"') : '';
      // ⭐ PONTO ÚNICO: o `uid` está em escopo (linha do topo desta função) e o nome já
      // hidratava pelo span (_soloUidAttr) — faltava o ÍCONE, que nascia mudo sem perfil.
      var _soloContact = (typeof window._contactPersonIconHtml === 'function')
        ? window._contactPersonIconHtml(t, uid, _soloDisp, { sameGroup: true }) : '';
      var _soloNameHtml = '<span' + _soloUidAttr + ' style="font-weight:700;font-size:' + (window._INSCRITO_NAME_FONT_PX || 17) + 'px;color:var(--text-bright);text-overflow:ellipsis;white-space:nowrap;overflow:hidden;">' + window._safeHtml(_soloDisp) + '</span>';
      if (typeof window._camisManualNameLinkHtml === 'function' && !uid)
        _soloNameHtml = window._camisManualNameLinkHtml(t, _soloDisp, _soloNameHtml,
          p && typeof p === 'object' && p.manualParticipantId);
      nameHtml = '<div style="display:flex;align-items:center;gap:8px;overflow:hidden;">' +
        window._personAvatarHtml(uid, nm, 'width:28px;height:28px;border-radius:50%;object-fit:cover;flex-shrink:0;') + _soloNameHtml + _soloContact + _crown + '</div>';
    }
    var bgStyle = draggable
      ? 'background:linear-gradient(135deg,rgba(67,56,202,0.6),rgba(99,102,241,0.6));border:1px solid rgba(99,102,241,0.5);'
      : 'background:linear-gradient(135deg,rgba(15,118,110,0.6),rgba(20,184,166,0.6));border:1px solid rgba(20,184,166,0.5);';
    var _canPairDrag = (isOrg && t && t.manualPairing !== 'athletes_only') || (t && (t.manualPairing === 'open' || t.manualPairing === 'athletes_only'));
    // Formar dupla é mutação: nome é rótulo de leitura, jamais a chave da pessoa.
    // Um slot legado ainda sem UID/manualParticipantId continua visível, mas precisa ser
    // materializado antes de qualquer arraste. Isso impede escolher o homônimo errado.
    var _dragIdentity = uid || (typeof p === 'object' && p.manualParticipantId) || '';
    var dragAttrs = (draggable && _canPairDrag && _dragIdentity)
      ? 'draggable="true" ondragstart="window._duplaDragStart(event,\'' + _safeAttr(_dragIdentity) + '\',\'' + _safeAttr(tIdStr) + '\')" ondragover="event.preventDefault();this.style.outline=\'3px solid #f59e0b\'" ondragleave="this.style.outline=\'\'" ondrop="event.preventDefault();this.style.outline=\'\';window._duplaDropOn(event,\'' + _safeAttr(_dragIdentity) + '\',\'' + _safeAttr(tIdStr) + '\')"'
      : '';
    var labelHtml = !draggable
      ? '<div style="font-size:0.65rem;color:var(--sp-c-34d399,#34d399);margin-top:3px;">✅ Dupla formada</div>'
      : (_canPairDrag && _dragIdentity
        ? '<div style="font-size:0.65rem;color:rgba(255,255,255,0.45);margin-top:3px;">Arraste para formar dupla</div>'
        : (_canPairDrag
          ? '<div style="font-size:0.65rem;color:rgba(255,255,255,0.4);margin-top:3px;">Identificação pendente para formar dupla</div>'
          : '<div style="font-size:0.65rem;color:rgba(255,255,255,0.4);margin-top:3px;">Sem dupla</div>'));
    // Cada membro só atravessa uma mutação pela identidade estrutural. Um par legado sem IDs
    // permanece legível, mas não pode ser desfeito por p1Name/p2Name: isso é ambíguo para
    // homônimos e deve passar pela materialização canônica primeiro.
    var _m1Id = (p && (p.p1Uid || p.p1ManualId)) || '';
    var _m2Id = (p && (p.p2Uid || p.p2ManualId)) || '';
    // Nome só p/ o botão Remover do SOLO — e RESOLVIDO ao vivo (_pName), nunca o `nm` cru: num
    // roster só-uid o `nm` é STRING VAZIA (a entrada não guarda nome), e o ✕ chamava a remoção
    // com nome vazio → não achava nada e saía calado ("o excluir não faz nada", dono 22/jul).
    // A identidade que MANDA é o uid (3º argumento); isto aqui é só o fallback do fictício.
    var _entryName = (members && members.length) ? members.join(' / ')
      : (((typeof window._pName === 'function') ? window._pName(p) : '') || nm);
    var _splitCall = (ctx && typeof ctx.splitDupla === 'function')
      ? ctx.splitDupla(_safeAttr(tIdStr), _safeAttr(_m1Id), _safeAttr(_m2Id), _safeAttr(_entryName))
      : ('window._splitDupla(\'' + _safeAttr(tIdStr) + '\',\'' + _safeAttr(_m1Id) + '\',\'' + _safeAttr(_m2Id) + '\',this)');
    var desfazerBtn = (!draggable && isOrg && _m1Id && _m2Id)
      ? '<button type="button" class="cancel-x-btn" onclick="event.stopPropagation();' + _splitCall + '" title="Desfazer dupla" style="--cx-size:24px;">✕</button>'
      : '';
    var _delBtnDupla = (isOrg && !drawDone && draggable)
      ? '<button type="button" class="cancel-x-btn" title="Remover inscrito" onclick="event.stopPropagation();window.removeParticipantFunction(\'' + _safeAttr(tIdStr) + '\',\'' + _safeAttr(_entryName) + '\',\'' + _safeAttr(_removeIdentity) + '\')" style="--cx-size:24px;">✕</button>'
      : '';
    var _s1 = (_canonicalDenseSeq && _pairDisplayMembers && Number.isSafeInteger(Number(_pairDisplayMembers[0].seq)) && Number(_pairDisplayMembers[0].seq) > 0) ? Number(_pairDisplayMembers[0].seq) : ((members && window._enrollNumber) ? window._enrollNumber(_enrollOrderMapD, { uid: (_pairDisplayMembers[0] && _pairDisplayMembers[0].uid) || '', manualParticipantId: (_pairDisplayMembers[0] && _pairDisplayMembers[0].manualParticipantId) || '', displayName: members[0], name: members[0] }) : '');
    var _s2 = (_canonicalDenseSeq && _pairDisplayMembers && _pairDisplayMembers[1] && Number.isSafeInteger(Number(_pairDisplayMembers[1].seq)) && Number(_pairDisplayMembers[1].seq) > 0) ? Number(_pairDisplayMembers[1].seq) : ((members && members[1] && window._enrollNumber) ? window._enrollNumber(_enrollOrderMapD, { uid: (_pairDisplayMembers[1] && _pairDisplayMembers[1].uid) || '', manualParticipantId: (_pairDisplayMembers[1] && _pairDisplayMembers[1].manualParticipantId) || '', displayName: members[1], name: members[1] }) : '');
    var _body;
    if (members) {
      var _memBlock = function (idxM, right) {
        var _mm = _pairDisplayMembers[idxM] || { uid: '', guest: '' };
        var _disp = window._displayName(_mm.uid, _mm.guest);
        var _metaName = _disp || _mm.guest;
        // ⭐ o uid do membro está em `_mm` — o ícone hidrata em vez de nascer mudo
        var _img = window._personAvatarHtml(_mm.uid || '', _metaName,
          'width:28px;height:28px;border-radius:50%;object-fit:cover;flex-shrink:0;');
        var _nmFs = (window._INSCRITO_NAME_FONT_PX || 17);
        // O mesmo card atende detalhe e Inscritos: só o UID estrutural abre a
        // ficha. O helper canônico mantém hidratação, teclado e texto comum
        // (sem sublinhado) para a vaga manual ainda sem conta.
        var _profileUid = (_mm.uid && String(_mm.uid).indexOf('jog_') !== 0) ? _mm.uid : '';
        var _nmSpan = window._personNameHtml(_profileUid, _disp,
          'font-weight:700;font-size:' + _nmFs + 'px;color:var(--text-bright);line-height:1.18;max-height:44px;overflow:hidden;word-break:break-word;min-width:0;',
          'sp-fit-name', ' title="' + window._safeHtml(_disp) + '" data-fit-h="44" data-fit-max="' + _nmFs + '"');
        if (typeof window._camisManualNameLinkHtml === 'function' && !_profileUid)
          _nmSpan = window._camisManualNameLinkHtml(t, _disp, _nmSpan, _mm.manualParticipantId);
        var _av = right
          ? '<div style="display:flex;align-items:center;gap:7px;max-width:100%;min-width:0;justify-content:flex-end;">' + _nmSpan + _img + '</div>'
          : '<div style="display:flex;align-items:center;gap:7px;max-width:100%;min-width:0;">' + _img + _nmSpan + '</div>';
        /* ⛔ O MEMBRO LEVA A DECISÃO DO ORGANIZADOR consigo (23/set/2026). Aqui a dupla é desenhada
         * membro a membro, e o objeto montado só tinha uid e nome: o badge caía no perfil e
         * contradizia o que o torneio decidiu para aquele lado. */
        var _mLado = (_mm && _mm._lado) || (right ? 'p2' : 'p1');
        var _mObj = { uid: _mm.uid, displayName: _metaName, name: _metaName };
        if (p && typeof p === 'object' && window._generoDecididoPeloOrganizador
          && window._generoDecididoPeloOrganizador(p, _mLado + 'Gender', _mLado + 'GenderSource')) {
          _mObj.gender = p[_mLado + 'Gender'];
          _mObj.genderSource = 'organizador';
        }
        // Em uma dupla a categoria é do PAR. Não desenhe "sem cat" por membro quando
        // a categoria customizada já foi atribuída à dupla no torneio.
        var _meta = (!_pairTournamentCategory && typeof window._profileMetaSlots === 'function') ? window._profileMetaSlots(_mObj, _metaName, false, t, isOrg) : '';
        // v4.5.75: presença POR MEMBRO na dupla — o toggle Presente do jogador fica
        // DENTRO do bloco dele (esquerda p/ o da esquerda, direita p/ o da direita).
        var _mPres = (typeof ctx.memberPresence === 'function') ? ctx.memberPresence(_mm, right) : null;
        var _mPresHtml = (_mPres && _mPres.html) ? _mPres.html : '';
        var _column = right ? '2' : '1';
        return {
          header: '<div data-dupla-member-header="' + _column + '" style="grid-column:' + _column + ';grid-row:1;min-width:0;' + (right ? 'justify-self:end;text-align:right;' : '') + '">' + _av + _meta + '</div>',
          actions: _mPresHtml ? '<div data-dupla-member-actions="' + _column + '" style="grid-column:' + _column + ';grid-row:2;min-width:0;' + (right ? 'justify-self:end;text-align:right;' : '') + '">' + _mPresHtml + '</div>' : ''
        };
      };
      var _leftMember = _memBlock(0, false);
      var _rightMember = _pairDisplayMembers[1] ? _memBlock(1, true) : null;
      /* Os dois cabeçalhos compartilham a linha 1 da grade; presença e W.O. compartilham
       * a linha 2. Nunca volte a empilhar nome + ação separadamente em cada coluna:
       * um nome de duas linhas desloca só os controles daquele jogador. Esta é a
       * fonte canônica dos cards de dupla em Inscritos, detalhe e chaves. */
      _body = '<div data-dupla-member-grid="1" style="display:grid;grid-template-columns:' + (_rightMember ? 'minmax(0,1fr) minmax(0,1fr)' : 'minmax(0,1fr)') + ';column-gap:12px;row-gap:4px;align-items:start;">' +
        _leftMember.header + (_rightMember ? _rightMember.header : '') +
        _leftMember.actions + (_rightMember ? _rightMember.actions : '') +
        '</div>' + _pairCategoryBadge;
    } else {
      _body = nameHtml + ((typeof window._profileMetaSlots === 'function') ? window._profileMetaSlots(p, nm, false, t, isOrg) : '');
    }
    function _wmNum(seq, side) { return (window._enrollNumberBadge) ? window._enrollNumberBadge(seq, side) : ''; }
    var _enrollBadge = (!members && window._enrollNumberBadge && window._enrollNumber)
      ? window._enrollNumberBadge(window._enrollNumber(_enrollOrderMapD, p))
      : '';
    var _wmL = members ? _wmNum(_s1, 'left') : '';
    var _wmR = (members && members[1]) ? _wmNum(_s2, 'right') : '';
    var _dpMulti = members ? '1' : '0';
    // v?.?.?: nome RESOLVIDO (via uid) pro compacto e pro filtro. `nm` cru fica VAZIO
    // pras contas cujo displayName foi apagado no strip do ITEM 3 (dupla/uid) — e o
    // modo compacto do arraste mostra só `data-participant-name` (::before), então o
    // card encolhido ficava SEM NOME. _pName resolve ao vivo (solo → nome; dupla → "A / B").
    var _resolvedCardName = (typeof window._pName === 'function') ? (window._pName(p) || nm) : (members ? members.join(' / ') : nm);
    var _dpNameAttr = (members ? members.join(' ') : (_resolvedCardName || nm)).toLowerCase().replace(/"/g, '&quot;');
    var _dpGender = members ? 'none' : ((typeof window._canonGender === 'function') ? window._canonGender(window._pGender ? window._pGender(p) : (typeof p === 'object' && p ? p.gender : '')) : 'none');
    var _dpSkill = 'none';
    if (!members) {
      var _dpCats = t.skillCategories || [];
      var _dpCatStr = (typeof p === 'object' && p) ? (p.category || '') : '';
      for (var _dpi = 0; _dpi < _dpCats.length; _dpi++) { if (_dpCatStr === _dpCats[_dpi] || _dpCatStr.endsWith(' ' + _dpCats[_dpi])) { _dpSkill = _dpCats[_dpi]; break; } }
    }
    // O filtro usa este inteiro para reordenar os cards depois do render. Em
    // torneio com blocos explícitos, o índice visual pode seguir a categoria.
    // registrationDisplayOrder='enrollSeq' deixa a sequência global prevalecer;
    // o número individual continua sendo p1Seq/p2Seq.
    var _dpOrder = ctx.displayOrderMap && ctx.displayOrderMap.has(p)
      ? ctx.displayOrderMap.get(p)
      : (members ? (parseInt(_s1 || '0', 10) || 0)
        : (window._enrollNumber ? (parseInt(window._enrollNumber(_enrollOrderMapD, p), 10) || 0) : 0));
    // O organizador pode deliberadamente manter pessoas acima da lotação para
    // comparar cenários. Elas não somem nem são movidas por código: a própria
    // lista as marca com a mesma faixa zebrada da agenda fora da janela.
    var _capacity = parseInt(t && t.maxParticipants, 10);
    var _lastMemberOrder = members ? (parseInt(_s2 || '0', 10) || 0) : 0;
    var _overCapacity = !!((_capacity > 0 && Math.max(_dpOrder, _lastMemberOrder) > _capacity) ||
      (ctx.overCapacityEntries && ctx.overCapacityEntries.has(p)));
    var _overCapacityStyle = _overCapacity
      ? 'background:repeating-linear-gradient(45deg,rgba(239,68,68,.56) 0 10px,rgba(148,163,184,.44) 10px 20px),rgba(15,23,42,.86)!important;border:1px solid rgba(248,113,113,.92)!important;'
      : '';
    var _overCapacityNotice = _overCapacity
      ? '<div style="margin-top:4px;font-size:.62rem;font-weight:900;color:#fff;background:rgba(127,29,29,.9);border-radius:4px;padding:3px 4px;">⚠ EXCEDE AS VAGAS CONFIGURADAS</div>'
      : '';
    var _dpInactive = (t.allowSelfDeactivation !== false && typeof p === 'object' && p && p.ligaActive === false) ? '1' : '0';
    var _presStyle = (_prs && _prs.styleExtra) ? _prs.styleExtra : '';
    // rowHtml: SOLO → toggle único; DUPLA escopo TIME → um W.O. do time. DUPLA escopo
    // INDIVIDUAL → vazio (cada membro tem seu toggle+W.O. no bloco dele, via memberPresence).
    // v1.3.20 (dono): "Ausente/W.O." vai na MESMA linha das ações (à direita do ✕ excluir),
    // não numa linha nova — economiza 1 linha por card. Canônico (_duplaCard serve as 2 telas).
    var _presInline = (_prs && _prs.rowHtml) ? _prs.rowHtml : '';
    return '<div class="participant-card" data-part-card="1" data-dupla-card="1" data-card-key="' + window._safeHtml(window._duplaEntryKey(p)) + '" data-part-multi="' + _dpMulti + '" data-part-org="0" data-part-vip="0" data-part-standby="0" data-part-name="' + _dpNameAttr + '" data-part-inactive="' + _dpInactive + '" data-part-gender="' + (_dpGender || 'none') + '" data-part-skill="' + String(_dpSkill).replace(/"/g, '&quot;') + '" data-part-order="' + _dpOrder + '" data-participant-name="' + window._safeHtml(_resolvedCardName || nm) + '" ' + dragAttrs +
      ' style="' + bgStyle + _overCapacityStyle + 'border-radius:12px;padding:12px;position:relative;overflow:hidden;box-shadow:0 4px 10px rgba(0,0,0,0.1);transition:all 0.2s;' + (draggable && _canPairDrag ? 'cursor:grab;' : '') + _presStyle + '" onmouseover="this.style.transform=\'translateY(-2px)\'" onmouseout="this.style.transform=\'none\'">' +
      _enrollBadge + _wmL + _wmR + _overCapacityNotice +
      (function () {
        // Ações à DIREITA, na MESMA linha. ORDEM CANÔNICA (v1.3.142, dono): ↩️ Desfazer ·
        // palavra(Presente/Ausente) · toggle · W.O. · ✕ EXCLUIR — o **excluir é sempre o ÚLTIMO,
        // mais à direita**. Isto realinha o _duplaCard ao cânone de [[project_inscrito_card_canonical]]
        // ("o 🗑️ vem em delBtnHtml, sempre por último/direita"), do qual ele estava fora: até a
        // v1.3.141 o ✕ vinha ANTES da presença (`_delBtnDupla + _presInline`).
        // v1.3.141: `margin-left:auto` mantém o grupo COLADO NA DIREITA mesmo quando ele QUEBRA pra
        // linha de baixo — sem isso o `justify-content:space-between` do _labelRow o alinhava à
        // ESQUERDA quando as ações eram o único item da linha nova (caso do card COM W.O.).
        var _actions = (desfazerBtn || _delBtnDupla || _presInline)
          ? '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;margin-left:auto;" onclick="event.stopPropagation();">' + desfazerBtn + _presInline + _delBtnDupla + '</div>'
          : '';
        var _labelRow = _actions
          ? '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' + (labelHtml || '<span></span>') + _actions + '</div>'
          : labelHtml;
        var _inner = _body + _labelRow;
        return '<div style="position:relative;z-index:1;display:flex;flex-direction:column;gap:6px;">' + _inner + '</div>';
      })() +
      '</div>';
};

window._buildDoublesInscritosSection = function (t, ctx) {
  ctx = ctx || {};
  var isOrg = !!ctx.isOrg;
  var drawDone = !!ctx.drawDone;
  var _orgUidsShared = ctx.orgUids || {};
  var individualCountParts = (ctx.peopleCount != null) ? ctx.peopleCount : '';
  var _hasTournCats = !!ctx.hasTournCats;
  var _chrome = !!ctx.chrome;
  // v1.3.23: barra de contagem (Todos/Presentes/Confirmados/Ausentes) entra LOGO ABAIXO
  // da barra de filtro/busca (mesma ordem do branch individual) — filtro no topo, contagem
  // travada embaixo dela. Antes vinha prefixada ANTES da seção (ordem invertida).
  var _countBar = ctx.countBarHtml || '';
  var _cardPres = (typeof ctx.cardPresence === 'function') ? ctx.cardPresence : null;

  // v4.5.51: detecção ROBUSTA de torneio de duplas (verdade ESTRUTURAL).
  var _isDoublesTournament = parseInt(t.teamSize || 2) === 2 && (
    window._isTeamEnrollMode(t.enrollmentMode) ||
    (Array.isArray(t.participants) && t.participants.some(function (_pp) {
      return _pp && typeof _pp === 'object' && (_pp.p1Uid || _pp.p1Name) && (_pp.p2Uid || _pp.p2Name);
    }))
  );
  if (!(_isDoublesTournament && !drawDone)) return { isDoubles: false, html: '' };

  var _allParts = Array.isArray(t.participants) ? t.participants : [];
  function _isPairEntry(p) {
    if (typeof p !== 'object' || !p) return false;
    if ((p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name)) return true;
    var n = p.displayName || p.name || '';
    return n.indexOf('/') !== -1;
  }
  var _pairedParticipants = _allParts.filter(_isPairEntry);
  var _canonicalDenseSeq = window._canonicalDenseRegistrationSeq(t);
  var _enrollOrderMapD = window._buildEnrollOrderMap(t);
  // Só elenco migrado COMPLETO com categorias declaradas usa blocos. Não
  // alterar o array persistido: _pairedParticipants é cópia feita por filter.
  var _declaredCategoryNames = typeof window._getTournamentCategories === 'function'
    ? window._getTournamentCategories(t) : (Array.isArray(t.combinedCategories) ? t.combinedCategories : []);
  var _categoryBlockRank = new Map();
  if (_canonicalDenseSeq && t.registrationDisplayOrder !== 'enrollSeq' && _declaredCategoryNames.length > 1) {
    _declaredCategoryNames.forEach(function (label, index) {
      var key = String(label || '').trim().toLocaleLowerCase();
      if (key && !_categoryBlockRank.has(key)) _categoryBlockRank.set(key, index);
    });
  }
  function _entryCategoryRank(entry) {
    if (!_categoryBlockRank.size || !entry || typeof entry !== 'object') return Number.MAX_SAFE_INTEGER;
    var raw = String(entry.categoryId || entry.category || ((entry.categories || [])[0]) || '').trim();
    var label = typeof window._displayTournamentCategory === 'function'
      ? window._displayTournamentCategory(t, raw) : raw;
    var key = String(label || '').trim().toLocaleLowerCase();
    if (_categoryBlockRank.has(key)) return _categoryBlockRank.get(key);
    var definition = (t.categoryDefinitions || []).find(function (d) { return d && String(d.id) === raw; });
    key = String(definition && definition.label || '').trim().toLocaleLowerCase();
    return _categoryBlockRank.has(key) ? _categoryBlockRank.get(key) : Number.MAX_SAFE_INTEGER;
  }
  var _pairedMemberKeys = {};
  _pairedParticipants.forEach(function (pp) {
    if (pp.p1Uid) _pairedMemberKeys['u:' + pp.p1Uid] = 1;
    else if (pp.p1Name) _pairedMemberKeys['n:' + String(pp.p1Name).trim().toLowerCase()] = 1;
    if (pp.p2Uid) _pairedMemberKeys['u:' + pp.p2Uid] = 1;
    else if (pp.p2Name) _pairedMemberKeys['n:' + String(pp.p2Name).trim().toLowerCase()] = 1;
  });
  var _soloParticipants = _allParts.filter(function (p) {
    if (p == null) return false;
    if (_isPairEntry(p)) return false;
    var u = typeof p === 'object' ? (p.uid || '') : '';
    if (u) return !_pairedMemberKeys['u:' + u];
    var n = (typeof p === 'string' ? p : (p.displayName || p.name || '')).trim().toLowerCase();
    return !(n && _pairedMemberKeys['n:' + n]);
  });

  // A ordem visual não pode depender da ordem em que uma dupla foi regravada após
  // um arraste. O número denso é o primeiro critério; para placeholders com rótulo
  // "Jogador N", o N é um fallback explícito e mantém 01, 02, 03... estáveis mesmo
  // quando dados legados carregam sequências antigas. Nunca altera o array persistido.
  function _entryOrderNumber(entry) {
    // A projeção canônica carrega o número original de cada inscrito. Quando a
    // organização define a sequência global, ela prevalece sobre blocos por categoria.
    if (_canonicalDenseSeq && entry && typeof entry === 'object') {
      if (_isPairEntry(entry)) return Math.min(Number(entry.p1Seq), Number(entry.p2Seq));
      return Number(entry.enrollSeq);
    }
    if (entry && typeof entry === 'object' && entry.manualParticipantId && window._enrollNumber) {
      var manualRank = Number(window._enrollNumber(_enrollOrderMapD, entry));
      if (manualRank > 0) return manualRank;
    }
    var names = [];
    if (entry && typeof entry === 'object' && (entry.p1Name || entry.p2Name || entry.p1Uid || entry.p2Uid)) {
      names = [entry.p1Name, entry.p2Name].filter(Boolean);
    } else {
      names = [typeof entry === 'string' ? entry : (entry && (entry.displayName || entry.name))];
    }
    var generic = names.map(function (name) {
      var m = String(name || '').match(/^Jogador\s*0*(\d+)$/i);
      return m ? parseInt(m[1], 10) : 0;
    }).filter(function (n) { return n > 0; });
    if (generic.length) return Math.min.apply(Math, generic);
    var mapped = [];
    if (entry && typeof entry === 'object' && (entry.p1Uid || entry.p2Uid || entry.p1ManualId || entry.p2ManualId)) {
      [{ uid: entry.p1Uid, manualParticipantId: entry.p1ManualId, displayName: entry.p1Name },
       { uid: entry.p2Uid, manualParticipantId: entry.p2ManualId, displayName: entry.p2Name }].forEach(function (person) {
        if (window._enrollNumber) mapped.push(parseInt(window._enrollNumber(_enrollOrderMapD, person), 10) || 0);
      });
    }
    names.forEach(function (name) {
      if (window._enrollNumber) mapped.push(parseInt(window._enrollNumber(_enrollOrderMapD, { displayName: name, name: name }), 10) || 0);
    });
    mapped = mapped.filter(function (n) { return n > 0; });
    return mapped.length ? Math.min.apply(Math, mapped) : Number.MAX_SAFE_INTEGER;
  }
  function _entryOrderLabel(entry) {
    if (entry && typeof entry === 'object' && (entry.p1Name || entry.p2Name)) return [entry.p1Name, entry.p2Name].filter(Boolean).join(' / ').toLocaleLowerCase();
    return String(typeof entry === 'string' ? entry : (entry && (entry.displayName || entry.name)) || '').toLocaleLowerCase();
  }
  function _compareEntries(a, b) {
    if (_canonicalDenseSeq && _categoryBlockRank.size) {
      var ca = _entryCategoryRank(a), cb = _entryCategoryRank(b);
      if (ca !== cb) return ca - cb;
    }
    var na = _entryOrderNumber(a), nb = _entryOrderNumber(b);
    if (na !== nb) return na - nb;
    return _entryOrderLabel(a).localeCompare(_entryOrderLabel(b), 'pt-BR');
  }
  _pairedParticipants.sort(_compareEntries);
  _soloParticipants.sort(_compareEntries);
  var _displayOrderMap = new Map();
  if (_canonicalDenseSeq && _categoryBlockRank.size) {
    _pairedParticipants.forEach(function (entry, index) { _displayOrderMap.set(entry, index + 1); });
  }

  function _safeAttr(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }

  // O limite por categoria também é de PESSOAS. Marcar as entradas pelo número
  // acumulado em ordem de inscrição torna o excesso visível mesmo quando o total
  // geral ainda não foi atingido; não move nem exclui ninguém.
  var _overCapacityEntries = new Set();
  var _categoryPeople = Object.create(null);
  var _categoryLimits = t.maxParticipantsByCategory || {};
  _pairedParticipants.concat(_soloParticipants).sort(_compareEntries).forEach(function (entry) {
    if (!entry || typeof entry !== 'object') return;
    var raw = String(entry.categoryId || ((entry.categoryIds || [])[0]) || entry.category || ((entry.categories || [])[0]) || '').trim();
    var label = (typeof window._displayTournamentCategory === 'function')
      ? String(window._displayTournamentCategory(t, raw) || '').trim() : raw;
    if (!label) return;
    var limit = Object.prototype.hasOwnProperty.call(_categoryLimits, label)
      ? Number(_categoryLimits[label]) : Number(t.maxParticipantsPerCategory);
    if (!Number.isSafeInteger(limit) || limit <= 0) return;
    var slots = _isPairEntry(entry) ? 2 : 1;
    _categoryPeople[label] = (_categoryPeople[label] || 0) + slots;
    if (_categoryPeople[label] > limit) _overCapacityEntries.add(entry);
  });
  // v1.3.37: card de dupla via FONTE ÚNICA window._duplaCard (extraído). ctx com as deps.
  var _dctx = { isOrg: isOrg, drawDone: drawDone, orgUids: _orgUidsShared, cardPresence: _cardPres, memberPresence: ctx.memberPresence, enrollOrderMap: _enrollOrderMapD, canonicalDenseSeq: _canonicalDenseSeq, displayOrderMap: _displayOrderMap, overCapacityEntries: _overCapacityEntries };

  // Convites pendentes → card de dupla PENDENTE (âmbar) na seção "Sem dupla".
  var _cuUid = (window.AppStore && window.AppStore.currentUser && window.AppStore.currentUser.uid) || '';
  var _reqs = Array.isArray(t.pairRequests) ? t.pairRequests : [];
  var _pendUids = {};
  _reqs.forEach(function (r) { if (r && r.inviterUid) _pendUids[r.inviterUid] = 1; if (r && r.inviteeUid) _pendUids[r.inviteeUid] = 1; });
  var _soloAvailable = _soloParticipants.filter(function (p) { var u = typeof p === 'object' ? (p.uid || '') : ''; return !(u && _pendUids[u]); });
  // ⭐ O UID DO CONVITE CHEGA AQUI. `r.inviterUid`/`r.inviteeUid` já eram lidos logo acima
  // (pra montar `_pendUids`) e se perdiam na hora de desenhar — o ícone nascia mudo e o
  // nome congelava quando o perfil ainda não tinha resolvido.
  var _pendMemBlock = function (n, right, uid) {
    var _img = window._personAvatarHtml(uid || '', n,
      'width:28px;height:28px;border-radius:50%;object-fit:cover;flex-shrink:0;');
    var _nmSpan = '<span class="sp-fit-name" title="' + window._safeHtml(n) + '" data-fit-h="44" data-fit-max="17" style="font-weight:700;font-size:17px;color:var(--text-bright);line-height:1.18;max-height:44px;overflow:hidden;word-break:break-word;min-width:0;">' + window._safeHtml(n) + '</span>';
    var _av = right
      ? '<div style="display:flex;align-items:center;gap:7px;max-width:100%;min-width:0;justify-content:flex-end;">' + _nmSpan + _img + '</div>'
      : '<div style="display:flex;align-items:center;gap:7px;max-width:100%;min-width:0;">' + _img + _nmSpan + '</div>';
    var _meta = (typeof window._profileMetaSlots === 'function') ? window._profileMetaSlots({ displayName: n, name: n }, n, false, t, isOrg) : '';
    return '<div style="min-width:0;display:flex;flex-direction:column;gap:2px;flex:1 1 40%;' + (right ? 'align-items:flex-end;text-align:right;' : 'align-items:flex-start;') + '">' + _av + _meta + '</div>';
  };
  var _pendingCard = function (r) {
    var amInvitee = _cuUid && r.inviteeUid === _cuUid;
    var amInviter = _cuUid && r.inviterUid === _cuUid;
    var tIdA = _safeAttr(String(t.id)), rIdA = _safeAttr(r.id);
    var _bConfirm = '<button type="button" class="btn btn-success btn-micro" style="min-height:0;height:28px;line-height:1;padding:0 11px;font-size:0.72rem;font-weight:800;" onclick="event.stopPropagation();window._acceptPairRequest(\'' + tIdA + '\',\'' + rIdA + '\')">✅ Confirmar</button>';
    var _bCancel = function (label) { return '<button type="button" class="btn btn-danger btn-micro" style="min-height:0;height:28px;line-height:1;padding:0 11px;font-size:0.72rem;font-weight:800;" onclick="event.stopPropagation();window._cancelPairRequest(\'' + tIdA + '\',\'' + rIdA + '\')">' + label + '</button>'; };
    var _btns = '';
    if (amInvitee) _btns = _bCancel('❌ Cancelar') + _bConfirm;
    else if (amInviter) _btns = _bCancel('Cancelar convite');
    else if (isOrg) _btns = _bCancel('Cancelar');
    var _status = amInvitee ? ('⏳ ' + window._safeHtml(r.inviterName || 'Alguém') + ' te convidou — aceite ou recuse')
      : amInviter ? ('⏳ Você convidou ' + window._safeHtml(r.inviteeName || '') + ' — aguardando aceite')
        : '⏳ Dupla pendente — aguardando aceite';
    var _body = '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">' + _pendMemBlock(r.inviterName || '', false, r.inviterUid || '') + _pendMemBlock(r.inviteeName || '', true, r.inviteeUid || '') + '</div>';
    var _ps1 = window._enrollNumber ? window._enrollNumber(_enrollOrderMapD, { uid: r.inviterUid || '', displayName: r.inviterName || '', name: r.inviterName || '' }) : '';
    var _ps2 = window._enrollNumber ? window._enrollNumber(_enrollOrderMapD, { uid: r.inviteeUid || '', displayName: r.inviteeName || '', name: r.inviteeName || '' }) : '';
    var _pwmL = (window._enrollNumberBadge && _ps1) ? window._enrollNumberBadge(_ps1, 'left') : '';
    var _pwmR = (window._enrollNumberBadge && _ps2) ? window._enrollNumberBadge(_ps2, 'right') : '';
    return '<div style="background:linear-gradient(135deg,rgba(180,130,20,0.32),rgba(251,191,36,0.16));border:1px solid rgba(251,191,36,0.55);border-radius:12px;padding:10px 12px;box-shadow:0 4px 10px rgba(0,0,0,0.1);position:relative;overflow:hidden;">' +
      _pwmL + _pwmR +
      '<div style="position:relative;z-index:1;display:flex;flex-direction:column;gap:8px;">' +
      _body +
      '<div style="font-size:0.72rem;color:var(--sp-c-fbbf24,#fbbf24);font-weight:600;">' + _status + '</div>' +
      (_btns ? '<div style="display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap;">' + _btns + '</div>' : '') +
      '</div></div>';
  };
  var _pendingCardsHtml = _reqs.length ? ('<div style="display:flex;flex-direction:column;gap:6px;' + (_soloAvailable.length ? 'margin-top:6px;' : '') + '">' + _reqs.map(_pendingCard).join('') + '</div>') : '';
  var _semDuplaTotal = _soloAvailable.length + _reqs.length;
  var _doublesFilterBar = (_chrome && typeof window._inscritosBar === 'function')
    ? window._inscritosBar(t, (_soloAvailable.length + _pairedParticipants.length) > 1)
    : '';
  var _headerHtml = _chrome
    ? ('<h3 style="margin-bottom:1.2rem;font-size:1.1rem;color:var(--text-bright);border-bottom:1px solid var(--border-color);padding-bottom:0.5rem;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
        '👥 Inscritos <span style="font-size:0.8rem;background:var(--sp-g-255-255-255-01,rgba(255,255,255,0.1));padding:3px 10px;border-radius:12px;font-weight:600;margin-left:5px;color:var(--text-muted);">' + individualCountParts + '</span>' +
      '</h3>' + _doublesFilterBar + _countBar)
    : '';
  var _capacityLimit = parseInt(t.maxParticipants, 10);
  var _capacityOver = (_capacityLimit > 0 && typeof individualCountParts === 'number')
    ? Math.max(0, individualCountParts - _capacityLimit) : 0;
  var _capacityNotice = _capacityOver && isOrg
    ? '<div role="status" style="margin:0 0 14px;padding:10px 12px;border-radius:8px;border:1px solid rgba(248,113,113,.7);background:repeating-linear-gradient(45deg,rgba(239,68,68,.24) 0 10px,rgba(148,163,184,.18) 10px 20px);color:var(--text-bright);font-size:.8rem;">⚠ ' + _capacityOver + ' inscrito(s) acima das ' + _capacityLimit + ' vagas configuradas. O organizador decide se amplia vagas, remove inscritos ou realiza o sorteio; nenhuma opção é aplicada automaticamente.</div>'
    : '';
  var _catMgrHtml = (_chrome && _hasTournCats && isOrg) ? ('<div id="inline-cat-mgr-' + t.id + '"></div>') : '';

  var html =
    '<div id="sp-inscritos-pairing" class="mt-5 mb-4">' +
      _headerHtml +
      _capacityNotice +
      ((_soloAvailable.length > 0 || _reqs.length > 0)
        ? ('<div style="margin-bottom:1.2rem;">' +
            '<div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;flex-wrap:wrap;">' +
              '<span style="font-size:0.75rem;font-weight:700;color:var(--sp-c-fbbf24,#fbbf24);text-transform:uppercase;letter-spacing:0.6px;">🙋 Sem dupla (' + _semDuplaTotal + ')</span>' +
              '<span style="font-size:0.65rem;color:var(--text-muted);">' + (((isOrg && t.manualPairing !== 'athletes_only') || t.manualPairing === 'open' || t.manualPairing === 'athletes_only') ? '— Arraste seu card sobre outro para formar a dupla' : '— As duplas são formadas pelo organizador') + '</span>' +
            '</div>' +
            (_soloAvailable.length > 0 ? ('<div class="sp-dnd-host" style="' + window._INSCRITO_GRID_SOLO + '">' + _soloAvailable.map(function (p) { return window._duplaCard(t, p, true, _dctx); }).join('') + '</div>') : '') +
            _pendingCardsHtml +
          '</div>')
        : '<div style="margin-bottom:1rem;padding:10px 14px;border-radius:10px;background:rgba(16,185,129,0.05);border:1px solid rgba(16,185,129,0.15);font-size:0.82rem;color:var(--sp-c-34d399,#34d399);text-align:center;">✅ Todos com dupla formada</div>') +
      (_pairedParticipants.length > 0
        ? ('<div>' +
            '<div style="font-size:0.75rem;font-weight:700;color:var(--sp-c-34d399,#34d399);text-transform:uppercase;letter-spacing:0.6px;margin-bottom:8px;">👫 Duplas formadas (' + _pairedParticipants.length + ')</div>' +
            '<div class="sp-dnd-host" style="' + window._INSCRITO_GRID_DUPLA + '">' +
              _pairedParticipants.map(function (p) { return window._duplaCard(t, p, false, _dctx); }).join('') +
            '</div>' +
          '</div>')
        : '') +
      _catMgrHtml +
    '</div>';

  // v1.3.84: stash pra atualizar SÓ um card de dupla no lugar no toggle de presença (sem full
  // re-render → sem pulinho, sem foto→bola bege). entries guarda o draggable de cada card.
  try {
    var _dcEntries = [];
    _soloAvailable.forEach(function (p) { _dcEntries.push({ p: p, draggable: true }); });
    _pairedParticipants.forEach(function (p) { _dcEntries.push({ p: p, draggable: false }); });
    window._lastDuplaCardCtx = { tId: t.id, tRef: t, dctx: _dctx, entries: _dcEntries, filter: (window._checkInFilter || 'all') };
  } catch (_eDc) {}

  return { isDoubles: true, html: html };
};

// v1.3.84: atualiza no LUGAR o card de DUPLA (renderer _duplaCard, usado na CHAMADA pré-sorteio de
// torneio de duplas — o caso do SB Casais). Reconstrói SÓ o card cuja entrada contém o jogador
// tocado — preserva a foto (o build lê _playerPhotoCache) e não faz full re-render (fim do pulinho +
// bola bege). Reconstrói o cardPresence contra o `t` ATUAL (o stashado fecha sobre o t do render).
// Guard de staleness: objeto trocado por snapshot (tRef !== t) ou filtro mudou → false (re-render).
window._updateDuplaCardInPlace = function (tId, uid, playerName) {
  try {
    var stash = window._lastDuplaCardCtx;
    if (!stash || String(stash.tId) !== String(tId) || !Array.isArray(stash.entries)) return false;
    var t = window._findTournamentById(tId); if (!t) return false;
    // v1.3.98 (dono, "continua pulando"): o onSnapshot TROCA o objeto do torneio a CADA write. O
    // stash guarda o objeto do último RENDER; com o fix de sig (1.3.96) o eco NÃO re-renderiza →
    // o stash.tRef fica no objeto antigo → o 2º+ toggle batia em `stash.tRef !== t` e FALHAVA o
    // in-place → caía no re-render (o PULO que sobrava). NÃO falhar por isso: o card é achado por
    // data-card-key no DOM ATUAL e a presença é re-resolvida contra o `t` fresco (abaixo). Roster
    // mudou de verdade → o gate de _tournamentDetailSig re-renderiza. Só re-referencia e segue.
    if (stash.tRef && stash.tRef !== t) stash.tRef = t;
    if ((window._checkInFilter || 'all') !== stash.filter) return false;
    // v1.5.8: acha TODAS as entradas que contêm o jogador tocado — não a PRIMEIRA. Quando a
    // mesma pessoa aparece em mais de uma entrada (roster corrompido por dupla duplicada), o
    // "primeira que achar" repintava o card ERRADO: o dono marcava a Patrícia no card do Nei
    // e quem acendia era o card da Lucia — parecia que a presença TROCAVA gente de dupla.
    // Repintar todos é correto também no caso são: aí só existe uma.
    var matches = [];
    for (var i = 0; i < stash.entries.length; i++) {
      var e = stash.entries[i]; if (!e || !e.p) continue;
      var whos = (typeof window._expandParticipantWho === 'function') ? window._expandParticipantWho(e.p) : [];
      var hit = false;
      for (var j = 0; j < whos.length; j++) {
        var w = whos[j] || {};
        if (uid && String(w.uid || '') === String(uid)) { hit = true; break; }
        if (!uid && playerName && String(w.name || '') === String(playerName)) { hit = true; break; }
      }
      if (hit) matches.push(e);
    }
    if (!matches.length) return false;
    // reconstrói a presença contra o t ATUAL (o dctx stashado fecha sobre o t do render)
    var dctx = stash.dctx || {};
    if (typeof window._rollCallPresenceCtx === 'function' && window._lastRcOpts) {
      try { var rc = window._rollCallPresenceCtx(t, window._lastRcOpts); dctx = Object.assign({}, dctx, { cardPresence: rc.cardPresence, memberPresence: rc.memberPresence }); } catch (_eRc) {}
    }
    // Repinta CADA card da pessoa. Se QUALQUER um dos cards esperados não estiver no DOM
    // (filtro/roster mudou), devolve false → re-render completo, que é sempre correto.
    var painted = 0;
    for (var k = 0; k < matches.length; k++) {
      var match = matches[k];
      var html = window._duplaCard(t, match.p, match.draggable, dctx);
      if (!html || !String(html).trim()) return false;   // filtro escondeu → re-render
      var keyStr = window._duplaEntryKey(match.p);
      var _kEsc = (window.CSS && CSS.escape) ? CSS.escape(keyStr) : keyStr.replace(/["\\]/g, '\\$&');
      var card = document.querySelector('.participant-card[data-dupla-card="1"][data-card-key="' + _kEsc + '"]');
      if (!card) return false;
      var tmp = document.createElement('div'); tmp.innerHTML = String(html).trim();
      var fresh = tmp.firstElementChild; if (!fresh) return false;
      card.replaceWith(fresh);
      painted++;
      if (typeof window._refreshPersonPhotos === 'function') window._refreshPersonPhotos(fresh);
      if (typeof window._hydrateUidNames === 'function') { try { window._hydrateUidNames(fresh); } catch (_e) {} }
    }
    return painted > 0;
  } catch (_e) { return false; }
};

// v4.0.90 — CORE de placeholders no TOP-LEVEL (carrega sempre, não no lazy-init de
// renderTournaments) pra a page-route #participantes/<tId> funcionar inclusive em
// deep-link/cold-load. Recebe a quantidade direto (sem prompt). Fonte ÚNICA usada pelo
// botão legado (addPlaceholdersFunction) E pela página consolidada. onDone opcional.
window._addPlaceholdersCore = function (id, qtd, onDone, opts) {
    opts = opts || {};
    qtd = parseInt(qtd, 10);
    if (isNaN(qtd) || qtd <= 0) { if (!opts.silent) showNotification('Número inválido', 'Informe um número maior que zero.', 'warning'); return false; }
    if (qtd > 200) qtd = 200;
    if (opts.server && (!Array.isArray(opts.manualIdNonces) || opts.manualIdNonces.length !== qtd ||
        opts.manualIdNonces.some(function (nonce) { return !/^[a-f0-9]{32}$/.test(String(nonce)); }) ||
        new Set(opts.manualIdNonces).size !== qtd)) {
        throw new Error('identidades das vagas indisponíveis');
    }
    // Placeholder é uma RESERVA genérica de vaga, não uma inscrição. Por isso ele
    // não recebe categoria neste momento — a categoria só é obrigatória quando uma
    // pessoa real for efetivamente inscrita. A Function persiste as reservas
    // canônicas em `placeholderReservations` e as reidrata no elenco de leitura.
    // O navegador só envia a intenção. A CF relê o documento fresco e usa este
    // mesmo núcleo com `server:true`, devolvendo o torneio canônico à tela.
    if (!opts.server && !opts.tournament) {
        var _finishRequest = function () {
            if (typeof onDone === 'function') { onDone(); return; }
            var container = document.getElementById('view-container');
            if (container) { var param = window.location.hash.split('/')[1] || null; renderTournaments(container, param); }
        };
        if (!(window.FirestoreDB && typeof window.FirestoreDB._callFn === 'function')) {
            if (!opts.silent) showNotification('Erro', 'Não foi possível salvar.', 'error');
            _finishRequest();
            return false;
        }
        window.FirestoreDB._callFn('addTournamentPlaceholders', { tournamentId: String(id), quantity: qtd })
            .then(function (result) {
                // `_callFn` devolve o envelope callable ({ data }), enquanto alguns
                // adapters internos devolvem o payload direto. Ler os dois formatos é
                // essencial: ignorar o envelope fazia a Function gravar, mas a análise
                // continuar vendo a fotografia anterior até uma recarga externa.
                var data = (result && result.data) ? result.data : (result || {});
                if (data.tournament && typeof window._applyCFTournament === 'function') window._applyCFTournament(id, data.tournament);
                if (!opts.silent) showNotification('Placeholders adicionados', String(data.added || qtd) + ' placeholder(s) em ' + (data.destination || 'inscritos') + '.', 'success');
                _finishRequest();
            }).catch(function (err) {
                if (window._error) window._error('Erro ao salvar placeholders:', err);
                if (!opts.silent) showNotification('Erro', 'Não foi possível salvar.', 'error');
                _finishRequest();
            });
        return true;
    }
    var t = opts.tournament || window.AppStore.tournaments.find(function (tour) { return tour.id.toString() === id.toString(); });
    if (!t) return false;
    if (!Array.isArray(t.participants)) t.participants = t.participants ? Object.values(t.participants) : [];
    var hasDraw = (Array.isArray(t.matches) && t.matches.length > 0) || (Array.isArray(t.rounds) && t.rounds.length > 0) || (Array.isArray(t.groups) && t.groups.length > 0);
    // v4.5.92: antes de numerar os novos, DEDUP + cura os placeholders existentes (números
    // repetidos de lotes antigos cujo nome foi apagado pelo strip do ITEM 3). Só age pré-sorteio.
    if (typeof window._normalizePlaceholderNumbers === 'function') window._normalizePlaceholderNumbers(t);
    // coleta TODOS os nomes individuais já usados (inclusive embutidos em duplas e jogos)
    // e numera a partir do MAIOR número existente — evita recriar "Jogador 19" duplicado.
    var existingNames = {};
    var maxNum = 0;
    var _bump = function (v) { if (v != null && !isNaN(v) && v > maxNum) maxNum = v; };
    var _addName = function (n) {
        if (!n) return;
        String(n).split(' / ').forEach(function (part) {
            var pn = part.trim(); if (!pn) return; existingNames[pn] = true;
            var mt = pn.match(/^(?:Jogador|Placeholder)\s+(\d+)$/i); if (mt) _bump(parseInt(mt[1], 10));
        });
    };
    (t.participants || []).concat(t.standbyParticipants || [], t.waitlist || [], t.placeholderReservations || []).forEach(function (p) {
        _addName(typeof p === 'string' ? p : (p && (p.displayName || p.name)));
        // v4.5.92: número do placeholder também vem do uid 'jog_NN' / email fake (o strip do
        // ITEM 3 pode ter apagado o nome) — senão um 2º lote recomeçaria do 01 e duplicaria.
        if (p && typeof p === 'object') {
            var mm;
            if (p.uid && (mm = String(p.uid).match(/^jog_0*(\d+)/))) { _bump(parseInt(mm[1], 10)); existingNames['Jogador ' + String(parseInt(mm[1], 10)).padStart(2, '0')] = true; }
        }
    });
    var _allM = (typeof window._collectAllMatches === 'function') ? window._collectAllMatches(t) : (Array.isArray(t.matches) ? t.matches : []);
    (_allM || []).forEach(function (m) { if (m) { _addName(m.p1); _addName(m.p2); } });
    var made = [];
    var k = Math.max(maxNum, (typeof window._enrollQueue === 'function' ? window._enrollQueue(t).length : t.participants.length));
    for (var i = 0; i < qtd; i++) {
        var numStr, nm;
        do { k++; numStr = String(k).padStart(2, '0'); nm = 'Jogador ' + numStr; } while (existingNames[nm]);
        existingNames[nm] = true;
        // Vaga sem conta também é uma pessoa identificável: nunca usar o nome como
        // chave. O ID manual atravessa análise, dupla, categoria, split e importação.
        var manualId = opts.server
            ? 'manual-' + String(id) + '-uuid-' + opts.manualIdNonces[i]
            : 'manual-' + String(id) + '-' + numStr;
        made.push({ name: nm, displayName: nm, manualParticipantId: manualId, isPlaceholder: true });
    }
    var dest;
    if (hasDraw) {
        if (!Array.isArray(t.standbyParticipants)) t.standbyParticipants = [];
        t.standbyParticipants = t.standbyParticipants.concat(made);
        dest = 'lista de espera';
    } else {
        t.participants = t.participants.concat(made);
        dest = 'inscritos';
    }
    /* ⛔⛔ VAGA CRIADA DEPOIS DO SORTEIO TAMBÉM ENTRA NA FILA (24/set/2026).
     * Depois do sorteio o placeholder nasce direto na lista de espera — e nascia SEM
     * número de inscrição, então o card dele caía na posição dentro do painel. A fila de
     * inscrição é uma só (elenco + espera): quem entra recebe o próximo número.
     * ⛔ Pelo domínio, nunca por conta própria: este núcleo roda TAMBÉM NO SERVIDOR, na
     * callable `addTournamentPlaceholders` do autoDraw, pelo vendor. Duas contas
     * diferentes seriam cliente e servidor numerando diferente.
     * [[project_numero_de_inscricao_conta_a_espera]] */
    try {
        var _dom = (typeof window !== 'undefined') && window.ScoreplaceWaitlist;
        if (_dom && typeof _dom.allocateEnrollSeqs === 'function') {
            _dom.allocateEnrollSeqs(t, {
                participantUids: function (e) { return (typeof window._participantUids === 'function') ? window._participantUids(e) : (e && e.uid ? [e.uid] : []); },
                displayName: function (e) { return (typeof window._pName === 'function') ? window._pName(e, '') : String((e && (e.displayName || e.name)) || e || ''); }
            });
        }
    } catch (_eSeq) {}
    if (!opts.silent && window.AppStore && typeof window.AppStore.logAction === 'function') window.AppStore.logAction(id, qtd + ' placeholder(s) adicionado(s) em ' + dest);
    return { changed: made.length > 0, added: made.length, destination: dest, placeholders: made };
};

// v2.7.32: handlers de ação do inscrito (remover/split) definidos no NÍVEL DO MÓDULO
// — antes só eram criados dentro de renderTournaments, então abrir a página de
// Inscritos DIRETO (reload / rota direta, sem passar pelo detalhe) deixava
// window.removeParticipantFunction undefined → clicar na lixeira não fazia NADA (nem
// abria a confirmação). Definir aqui garante que existam assim que tournaments.js
// carrega. setupDone=true faz os blocos inline (em renderTournaments) virarem no-op.
// Converte a dupla `entry` no INSCRITO SOLO do lado que FICA (n = 1 ou 2). Espelha o solo que a
// CF splitPair devolve (functions/pair-core.computeSplitPair): identidade = uid, nome só se
// existia gravado (fictício), e herda nº de inscrição, contato e categoria. Documento legado sem
// identidade manual ainda volta como string; a vaga manual moderna precisa voltar como objeto.
window._pairPartnerSolo = function (entry, n) {
    if (!entry || typeof entry !== 'object') return entry;
    var g = function (suf) { return entry['p' + n + suf]; };
    var uid = g('Uid') || '';
    var manualId = g('ManualId') || '';
    var nome = String(g('Name') || '').trim();
    // REGRESSÃO: converter o convidado manual em string apagava manualParticipantId ao
    // desinscrever o parceiro. Nome só é identidade nos registros legados sem ID estável.
    if (!uid && !manualId) return nome || null;
    var o = { ligaActive: true };
    if (uid) o.uid = uid;
    if (!uid && manualId) o.manualParticipantId = manualId;
    if (nome) { o.displayName = nome; o.name = nome; }
    if (g('Seq') != null) o.enrollSeq = g('Seq');
    // Campo de perfil NÃO acompanha quem tem uid (email/photoURL/gender/birthDate).
    // O strip do save (identity-core._stripUidEntryNames) já limpava isso, mas só
    // quando o uid resolve no cache — e não faz sentido escrever pra depois apagar.
    // Espelha functions/enroll-core.pairPartnerSolo e pair-core.solo().
    if (entry.category) o.category = entry.category;
    if (Array.isArray(entry.categories)) o.categories = entry.categories.slice();
    if (entry.categorySource) o.categorySource = entry.categorySource;
    return o;
};
// Tira o uid (e o nome, pra doc legado) de TODO mapa por-pessoa — senão o excluído fica
// pendurado como presente/ausente/VIP e reaparece nos contadores. [[project_id_maps_uid_keyed]]
window._purgePersonFromMaps = function (t, uid, name) {
    var nm = String(name || '').trim().toLowerCase();
    ['checkedIn', 'absent', 'checkedInConfirmed', 'vips'].forEach(function (k) {
        var m = t && t[k];
        if (!m || typeof m !== 'object') return;
        if (uid) delete m[uid];
        if (nm) Object.keys(m).forEach(function (key) { if (String(key).trim().toLowerCase() === nm) delete m[key]; });
    });
};
// Applies the organizer's confirmed removal to any tournament object. The caller
// runs it once for the screen and once for the fresh transaction document.
window._applyOrganizerParticipantRemoval = function(t, participantName, memberUid) {
    if (!t) return false;
    var target = String(participantName || '').trim().toLowerCase();
    var removedP = null;
    var arr = Array.isArray(t.participants) ? t.participants : (t.participants ? Object.values(t.participants) : []);
    var idx = -1;
    if (memberUid) {
        // `memberUid` é o nome histórico do campo da callable; ele carrega a CHAVE
        // estável da pessoa: UID de conta ou manualParticipantId. Não cair no rótulo
        // para a vaga manual, senão um renomeio/homônimo remove a pessoa errada.
        var si = arr.findIndex(function (p) { return p && typeof p === 'object' &&
            (p.uid === memberUid || p.manualParticipantId === memberUid) &&
            !p.p1Uid && !p.p2Uid && !p.p1Name && !p.p2Name; });
        if (si !== -1) { removedP = arr[si]; arr.splice(si, 1); t.participants = arr; idx = si; }
    }
    if (idx === -1 && memberUid) {
        var pi = arr.findIndex(function (p) { return p && typeof p === 'object' &&
            (p.p1Uid === memberUid || p.p2Uid === memberUid || p.p1ManualId === memberUid || p.p2ManualId === memberUid); });
        if (pi !== -1) {
            var entry = arr[pi];
            var isFirst = entry.p1Uid === memberUid || entry.p1ManualId === memberUid;
            var keep = window._pairPartnerSolo(entry, isFirst ? 2 : 1);
            removedP = String(memberUid).indexOf('manual-') === 0 ? { manualParticipantId: memberUid } : { uid: memberUid };
            if (keep) arr.splice(pi, 1, keep); else arr.splice(pi, 1);
            t.participants = arr;
            idx = pi;
        }
    }
    // Não existe fallback pelo rótulo. Se o ID não localiza a vaga, a cópia da tela
    // está velha ou o dado ainda é legado sem identidade materializada; escolher pelo
    // nome poderia remover um homônimo.
    var removalKey = memberUid || (removedP && (removedP.uid || removedP.manualParticipantId)) || participantName;
    var removedFromWait = (typeof window._removeFromWaitlistByKey === 'function')
        ? window._removeFromWaitlistByKey(t, removalKey)
        : false;
    if (idx === -1 && !removedFromWait) return false;
    // Mapas modernos são indexados por identidade. Não limpar a chave textual evita
    // apagar o estado de outro homônimo em documentos legados.
    if (typeof window._purgePersonFromMaps === 'function') window._purgePersonFromMaps(t, removalKey, '');
    return { participant: removedP, removedFromWait: removedFromWait };
};

// memberUid = a IDENTIDADE de quem o card representa. O card individual manda o uid; o nome é
// só fallback (fictício sem conta / doc legado). Sem o uid, excluir alguém que está EM DUPLA era
// no-op silencioso — o nome da entrada é "A / B", nunca "A" — e o dono via o ✕ "não fazer nada".
// A exclusão deve atualizar a tela onde foi pedida, sem navegar ou perder a
// posição. Ambas as callables de remoção terminam nesta porta.
function _renderAfterParticipantRemoval(tId, viewBeforeRemoval) {
    var route = window.location.hash || '';
    if (viewBeforeRemoval && route !== viewBeforeRemoval.route) return;
    if (route.split('/')[1] !== String(tId)) return;
    if (route.indexOf('#participants/') === 0) {
        if (typeof window._reRenderParticipantsStable === 'function') window._reRenderParticipantsStable();
        return;
    }
    if (route.indexOf('#tournaments/') !== 0 || typeof renderTournaments !== 'function') return;
    var container = document.getElementById('view-container');
    if (!container) return;
    if (typeof window._participantRemovalViewportCleanup === 'function') window._participantRemovalViewportCleanup();
    var y = viewBeforeRemoval ? viewBeforeRemoval.y : (window.scrollY || window.pageYOffset || 0);
    var token = {};
    var oldMin = container.style.minHeight;
    var oldAnchor = document.documentElement.style.overflowAnchor;
    var userMoved = false;
    var events = ['wheel', 'touchmove', 'pointermove', 'keydown'];
    var active = true;
    var onIntent = function (ev) {
        if (ev.type === 'keydown' && !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(ev.key)) return;
        if (ev.type === 'pointermove' && !ev.buttons) return;
        userMoved = true;
        cleanup();
    };
    function restore() {
        if (!active || userMoved || window.location.hash !== route ||
            window._travaAlturaDona !== token) return;
        window.scrollTo(0, y);
    }
    function cleanup() {
        if (!active) return;
        active = false;
        events.forEach(function (name) { window.removeEventListener(name, onIntent); });
        window.removeEventListener('hashchange', cleanup);
        if (window._participantRemovalViewportCleanup === cleanup) window._participantRemovalViewportCleanup = null;
        var anotherOwner = window._travaAlturaDona && window._travaAlturaDona !== token;
        if (window._travaAlturaDona === token) {
            window._travaAlturaDona = null;
            window._travaAlturaExterna = false;
        }
        if (!anotherOwner && container.isConnected) container.style.minHeight = oldMin;
        if (!anotherOwner) document.documentElement.style.overflowAnchor = oldAnchor;
    }
    if (container.offsetHeight > 0) container.style.minHeight = Math.max(container.offsetHeight, parseFloat(oldMin) || 0) + 'px';
    window._travaAlturaDona = token;
    window._travaAlturaExterna = true;
    window._participantRemovalViewportCleanup = cleanup;
    document.documentElement.style.overflowAnchor = 'none';
    events.forEach(function (name) { window.addEventListener(name, onIntent, { passive: true }); });
    window.addEventListener('hashchange', cleanup);
    try { renderTournaments(container, tId); }
    catch (e) { cleanup(); throw e; }
    var t = window._findTournamentById && window._findTournamentById(tId);
    if (t && typeof window._stampTournamentDetailSig === 'function') window._stampTournamentDetailSig(t);
    restore();
    requestAnimationFrame(function () { restore(); requestAnimationFrame(restore); });
    setTimeout(restore, 120);
    setTimeout(restore, 350);
    // Depois da pintura, libera o dono da trava para os próximos refreshes. Se a
    // página encurtou no fim, mantém o piso de altura até a próxima rolagem manual.
    setTimeout(function () {
        restore();
        if (!active || window._travaAlturaDona !== token) return;
        window._travaAlturaDona = null;
        window._travaAlturaExterna = false;
        document.documentElement.style.overflowAnchor = oldAnchor;
    }, 850);
}

window.removeParticipantFunction = function (tId, participantName, memberUid) {
    var _viewBeforeRemoval = { route: window.location.hash || '', y: window.scrollY || window.pageYOffset || 0 };
    // Remoção é mutação: nome pode ser mostrado, mas não escolhe um homônimo.
    if (!memberUid) {
        if (typeof showNotification === 'function') showNotification('Identidade necessária', 'Atualize ou materialize este inscrito antes de removê-lo.', 'warning');
        return;
    }
    var _tPre = window._findTournamentById(tId);
    // Quem está em dupla: excluir 1 pessoa DESFAZ a dupla e o parceiro fica como inscrito solo.
    // O diálogo diz isso — o organizador não pode descobrir depois.
    var _pairMsg = '';
    if (_tPre && memberUid) {
        var _arrPre = Array.isArray(_tPre.participants) ? _tPre.participants : [];
        for (var _i = 0; _i < _arrPre.length; _i++) {
            var _e = _arrPre[_i];
            if (!_e || typeof _e !== 'object') continue;
            var _side = (_e.p1Uid === memberUid) ? 1 : (_e.p2Uid === memberUid ? 2 : 0);
            if (!_side) continue;
            var _keep = window._pairPartnerSolo(_e, _side === 1 ? 2 : 1);
            var _keepNm = (typeof _keep === 'string') ? _keep : (window._pName ? window._pName(_keep) : '');
            _pairMsg = ' Ele(a) está em dupla: a dupla será desfeita e ' + (_keepNm || 'o parceiro') + ' fica como inscrito individual.';
            break;
        }
    }
    showConfirmDialog(
        _t('tourn.removeParticipantTitle'),
        _t('tourn.removeParticipantMsg') + _pairMsg,
        () => {
            if (window.FirestoreDB && typeof window.FirestoreDB._callFn === 'function') {
                // O registro canônico não aceita nome como chave. A ação do
                // organizador reutiliza a transação de desinscrição por UID ou
                // manualParticipantId — a mesma que dissolve uma dupla sem
                // deixar o parceiro com vínculo órfão.
                var _canonical = _tPre && _tPre.canonicalRegistrationMigration && _tPre.canonicalRegistrationMigration.fingerprint;
                if (_canonical) {
                    var _manualId = '';
                    var _findManualId = function (entry) {
                        if (!entry || typeof entry !== 'object') return false;
                        if (String(entry.manualParticipantId || '') === String(memberUid || '')) { _manualId = String(memberUid); return true; }
                        if (String(entry.p1ManualId || '') === String(memberUid || '')) { _manualId = String(memberUid); return true; }
                        if (String(entry.p2ManualId || '') === String(memberUid || '')) { _manualId = String(memberUid); return true; }
                        return false;
                    };
                    var _inParticipants = (Array.isArray(_tPre.participants) ? _tPre.participants : []).some(_findManualId);
                    if (!_inParticipants) (Array.isArray(_tPre.placeholderReservations) ? _tPre.placeholderReservations : []).some(_findManualId);
                    if (!memberUid) {
                        if (typeof showNotification === 'function') showNotification('Identidade necessária', 'Reabra a lista: este participante não tem uma identidade canônica disponível.', 'warning');
                        return;
                    }
                    var _removePayload = { tournamentId: String(tId) };
                    _removePayload.sandbox = window.FirestoreDB._ehSandbox(tId);
                    if (_manualId) _removePayload.manualParticipantId = _manualId;
                    else _removePayload.userUid = String(memberUid);
                    window.FirestoreDB._callFn('deenrollParticipant', _removePayload).then(function(result) {
                        if (!result || typeof result.notFound !== 'boolean' || !Array.isArray(result.participants)) {
                            if (typeof showNotification === 'function') showNotification('Erro', 'Não foi possível confirmar a remoção. Atualize a lista.', 'error');
                            return;
                        }
                        _tPre.participants = result.participants;
                        if (Array.isArray(result.placeholderReservations)) _tPre.placeholderReservations = result.placeholderReservations;
                        if (result.notFound && typeof showNotification === 'function') showNotification('Inscrição não encontrada', 'Este participante já não constava no elenco.', 'info');
                        _renderAfterParticipantRemoval(tId, _viewBeforeRemoval);
                    }).catch(function(err) { if (typeof showNotification === 'function') showNotification('Erro', (err && err.message) || 'Não foi possível remover o participante.', 'error'); });
                    return;
                }
                window.FirestoreDB._callFn('removeTournamentParticipant', { tournamentId: String(tId), participantName: String(participantName || ''), memberUid: String(memberUid || '') }).then(function(result) {
                    if (!result || !result.tournament || typeof window._applyCFTournament !== 'function') {
                        if (typeof showNotification === 'function') showNotification('Erro', 'Não foi possível confirmar a remoção. Atualize a lista.', 'error');
                        return;
                    }
                    window._applyCFTournament(tId, result.tournament);
                    _renderAfterParticipantRemoval(tId, _viewBeforeRemoval);
                }).catch(function(err) { if (typeof showNotification === 'function') showNotification('Erro', (err && err.message) || 'Não foi possível remover o participante.', 'error'); });
            } else if (typeof showNotification === 'function') showNotification('Erro', 'Não foi possível remover o participante.', 'error');
        },
        null,
        { type: 'danger', confirmText: _t('btn.remove'), cancelText: _t('btn.cancel') }
    );
};
window._applySplitParticipantFresh = function () {
    // Contrato histórico: recebia somente participantName. Mantemos o símbolo para
    // clientes já carregados, mas recusamos a operação: splitPair exige os dois IDs.
    return false;
};

window.splitParticipantFunction = function (tId, participantName) {
    // Compatibilidade para clientes já abertos: a rota histórica só recebia o
    // rótulo da dupla. Recusar é preferível a atingir um par homônimo.
    if (typeof showNotification === 'function') showNotification('Atualize a lista', 'Este atalho antigo não pode desfazer dupla por nome. Reabra a lista e use a ação com as identidades do par.', 'warning');
};

// Self-healing: when enrollments are open (status not 'closed' AND no draw yet),
// the waitlist/standby lists should always be empty. Anyone sitting there from a
// previous closed state gets promoted back to the main roster. Dedupe only by
// structural registration identity (UID or manualParticipantId). Registros
// legados sem identificador não são fundidos pelo nome: podem ser homônimos.
// Call with { save: true } to persist to Firestore when any promotion happens.
window._drainWaitlistsIfOpen = function(t, opts) {
    if (!t) return 0;
    var hasDraw = (Array.isArray(t.matches) && t.matches.length > 0)
        || (Array.isArray(t.rounds) && t.rounds.length > 0)
        || (Array.isArray(t.groups) && t.groups.length > 0);
    var isReallyOpen = t.status !== 'closed' && t.status !== 'finished' && !hasDraw;
    if (!isReallyOpen) return 0;
    var hasStandby = Array.isArray(t.standbyParticipants) && t.standbyParticipants.length > 0;
    var hasWaitlist = Array.isArray(t.waitlist) && t.waitlist.length > 0;
    if (!hasStandby && !hasWaitlist) return 0;
    if (!Array.isArray(t.participants)) t.participants = t.participants ? Object.values(t.participants) : [];
    var promoted = 0;
    function structuralKey(entry) {
        if (!entry || typeof entry !== 'object' || typeof window._participantEntryKey !== 'function') return '';
        return window._participantEntryKey(entry) || '';
    }
    function promote(list) {
        if (!Array.isArray(list) || list.length === 0) return;
        list.forEach(function(sp) {
            var spKey = structuralKey(sp);
            var already = spKey && t.participants.some(function(p) { return structuralKey(p) === spKey; });
            if (!already) { t.participants.push(sp); promoted++; }
        });
    }
    // CANÔNICO: promove quem está na espera dos TRÊS storages e zera os 3.
    var _wlAll = (typeof window._clearAllWaitlists === 'function')
      ? window._clearAllWaitlists(t)
      : (function () { var p = (t.standbyParticipants || []).concat(t.waitlist || []); t.standbyParticipants = []; t.waitlist = []; t.monarchWaitlist = {}; return p; })();
    promote(_wlAll);
    if (promoted > 0 && !(opts && opts.server) && window.AppStore && typeof window.AppStore.logAction === 'function') {
        window.AppStore.logAction(t.id, promoted + ' participante(s) promovido(s) da lista de espera (inscrições abertas)');
    }
    return promoted;
};
// v3.0.x: contagem CANÔNICA de inscritos/equipes — pessoas e equipes DISTINTAS,
// deduplicadas entre participantes + lista de espera (um suplente que esteja nas
// duas listas conta 1x; uma equipe na espera conta como equipe, não como "1
// pessoa"). Mantém INSCRITOS/EQUIPES estáveis antes E depois do sorteio.
window._countCompetitors = function(t) {
    var seenPpl = {}, seenTeam = {}, people = 0, teams = 0, vagaSeq = 0, vagaTeamSeq = 0;
    // A reserva pode aparecer em duas fotografias do mesmo roster: como membro de
    // uma dupla materializada e como registro legado individual.  O rótulo
    // "Jogador N" é a única ponte disponível nesses registros antigos; só o
    // usamos quando há uma identidade estrutural legada explícita (jog_N/legacy-N),
    // nunca para duas reservas anônimas com o mesmo texto.
    var placeholderNumber = function(nm) {
        var m = String(nm == null ? '' : nm).trim().match(/^(?:Jogador|Placeholder)\s*0*(\d+)$/i);
        return m ? String(Number(m[1])) : '';
    };
    var legacyUid = function(uid) { return /^(?:jog|legacy)[_-]?\d+$/i.test(String(uid || '').trim()); };
    var aliasLabels = Object.create(null);
    var scanAliases = function(arr) {
        (Array.isArray(arr) ? arr : (arr ? Object.values(arr) : [])).forEach(function(p) {
            if (!p || typeof p !== 'object') return;
            var slots = (p.p1Name || p.p1Uid || p.p1ManualId || p.p2Name || p.p2Uid || p.p2ManualId)
              ? [{ uid: p.p1Uid, manual: p.p1ManualId, name: p.p1Name, marked: p.p1Placeholder || p.isPlaceholder },
                 { uid: p.p2Uid, manual: p.p2ManualId, name: p.p2Name, marked: p.p2Placeholder || p.isPlaceholder }]
              : [{ uid: p.uid, manual: p.manualParticipantId, name: p.displayName || p.name, marked: p.isPlaceholder }];
            slots.forEach(function(s) {
                var num = placeholderNumber(s.name);
                if (num && (legacyUid(s.uid) || s.uid || s.manual)) aliasLabels[num] = 1;
            });
        });
    };
    // Reservas genéricas são inscrições do torneio para fins de capacidade e
    // contagem. Elas ficam fora de `participants` até serem materializadas, mas
    // precisam aparecer no mesmo total do card/análise (uma vaga não é uma
    // segunda classe de inscrito). A chave manualParticipantId faz a deduplicação
    // quando a reserva já também foi materializada no roster.
    var sourceArrays = [t && t.participants, t && t.waitlist, t && t.standbyParticipants, t && t.placeholderReservations];
    sourceArrays.forEach(scanAliases);
    // VAGA (placeholder) É SEMPRE ÚNICA — nunca deduplica (v1.5.26).
    //
    // BUG MEDIDO (dono, 27/jul, Confra): os placeholders não entravam nos INSCRITOS. A
    // dedup deste contador é por UID/manualParticipantId OU, no legado, pelo NOME — e vaga não
    // tem identidade:
    //   • sem nome (o cânone só-uid strippa o nome no save) → a chave virava 'n:', que
    //     é justamente o valor descartado logo abaixo → a vaga SUMIA da conta;
    //   • com nome repetido ("Jogador 1" duas vezes, que é o que
    //     `_normalizePlaceholderNumbers` existe pra curar) → as duas viravam a MESMA
    //     chave e contavam como UMA.
    // Duas vagas são duas vagas: cada uma ocupa um lugar na chave e é uma pessoa a
    // convidar. Aqui elas recebem uma chave própria por ocorrência.
    // Fonte ÚNICA do padrão de nome: `window._isPlaceholderName` (tournaments-org-tools).
    // Fallback com o MESMO regex só pra ordem de carga — nunca uma segunda regra.
    var _phName = (typeof window._isPlaceholderName === 'function')
        ? window._isPlaceholderName
        : function (n) { return /^(?:Jogador|Placeholder)\s+\d+$/i.test(String(n == null ? '' : n).trim()); };
    var ehVaga = function(o, nm) {
        // Placeholder com manualParticipantId tem identidade estável e deve
        // deduplicar entre a reserva e sua dupla materializada.
        if (o && typeof o === 'object' && o.isPlaceholder && o.manualParticipantId) return false;
        if (o && typeof o === 'object' && o.isPlaceholder) return true;
        // uid 'jog_NN' é vaga LEGADA (identity-core normaliza por aí também)
        if (o && typeof o === 'object' && o.uid && legacyUid(o.uid)) return true;
        if (o && typeof o === 'object' && (o.uid || o.manualParticipantId)) return false; // tem identidade estrutural
        var s = String(nm == null ? '' : nm).trim();
        return !s || _phName(s);
    };
    var pKey = function(o, nm) {
        var num = placeholderNumber(nm);
        if (num && aliasLabels[num] && ((o && o.isPlaceholder) || (o && legacyUid(o.uid)))) return 'placeholder-label:' + num;
        if (o && typeof o === 'object' && o.uid) return 'uid:' + String(o.uid);
        if (o && typeof o === 'object' && o.manualParticipantId) return 'manual:' + String(o.manualParticipantId);
        return 'n:' + String(nm == null ? '' : nm).trim().toLowerCase();
    };
    var addP = function(o, nm) {
        var num = placeholderNumber(nm);
        if (num && aliasLabels[num]) {
            var aliasKey = 'placeholder-label:' + num;
            if (!seenPpl[aliasKey]) { seenPpl[aliasKey] = 1; people++; }
            return;
        }
        if (ehVaga(o, nm)) { seenPpl['vaga:' + (++vagaSeq)] = 1; people++; return; }
        var k = pKey(o, nm); if (k !== 'n:' && !seenPpl[k]) { seenPpl[k] = 1; people++; }
    };
    var addTeam = function(label) { var k = String(label == null ? '' : label).trim().toLowerCase(); if (k && !seenTeam[k]) { seenTeam[k] = 1; teams++; return true; } return false; };
    var tally = function(arr) {
        (Array.isArray(arr) ? arr : (arr ? Object.values(arr) : [])).forEach(function(p) {
            // v1.2.60: chave do TIME por uids — o nome é stripado no save de entrada com uid
            // ([[project_uid_identity_canon_locked]]), então `displayName`/`p1Name` vinham VAZIOS
            // e `addTeam('')` PULAVA a dupla → contava só as duplas com nome (bug real 8/4 vs 26/13).
            var _tKey = (typeof window._participantEntryKey === 'function') ? window._participantEntryKey(p) : null;
            if (p && typeof p === 'object' && Array.isArray(p.participants) && p.participants.length) {
                if (addTeam(_tKey || p.displayName || p.name)) p.participants.forEach(function(s) { addP(s, s && (s.displayName || s.name)); });
            } else if (p && typeof p === 'object' && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name)) {
                // ESTRUTURAL (uid OU nome) — [[project_dupla_entry_structural_not_slash]]. Antes exigia p1Name&&p2Name.
                var _slot1 = { uid: p.p1Uid, manualParticipantId: p.p1ManualId };
                var _slot2 = { uid: p.p2Uid, manualParticipantId: p.p2ManualId };
                // Duas vagas formam um time distinto mesmo se o legado repetiu seus rótulos.
                // Não se pode deduplicar a chave de duas vagas pelo texto "Jogador NN".
                var _bothVacancies = ehVaga(_slot1, p.p1Name) && ehVaga(_slot2, p.p2Name);
                var _teamIdentity = _bothVacancies ? ('vaga-team:' + (++vagaTeamSeq)) : (_tKey || p.displayName || ((p.p1Name || '') + ' / ' + (p.p2Name || '')));
                if (addTeam(_teamIdentity)) { addP(_slot1, p.p1Name); addP(_slot2, p.p2Name); }
            } else {
                var s = window._pName ? window._pName(p) : (typeof p === 'string' ? p : (p && (p.displayName || p.name)) || '');
                if (s && s.indexOf('/') !== -1) {
                    if (addTeam(s)) s.split('/').map(function(n) { return n.trim(); }).filter(Boolean).forEach(function(nm) { addP(null, nm); });
                } else {
                    addP(p, s);
                }
            }
        });
    };
    var activeArr = (typeof window._getCompetitors === 'function') ? window._getCompetitors(t) : (t && (Array.isArray(t.participants) ? t.participants : (t && t.participants ? Object.values(t.participants) : [])));
    tally(activeArr);
    tally(t && t.waitlist);
    tally(t && t.standbyParticipants);
    tally(t && t.placeholderReservations);
    return { people: people, teams: teams };
};

// v3.0.x: ESPERA conta PESSOAS distintas na lista de espera (waitlist + standby),
// expandindo duplas — uma dupla na espera = 2 pessoas. Antes contava ENTRADAS
// (a dupla valia 1). "As pessoas na espera devem ser consideradas individualmente."
window._waitlistPeopleCount = function(t) {
    if (!t) return 0;
    var seen = {}, n = 0;
    var pKey = function(o, nm) {
        if (o && typeof o === 'object' && o.uid) return 'uid:' + String(o.uid);
        if (o && typeof o === 'object' && o.manualParticipantId) return 'manual:' + String(o.manualParticipantId);
        return 'n:' + String(nm == null ? '' : nm).trim().toLowerCase();
    };
    var addP = function(o, nm) { var k = pKey(o, nm); if (k !== 'n:' && !seen[k]) { seen[k] = 1; n++; } };
    var tally = function(arr) {
        (Array.isArray(arr) ? arr : []).forEach(function(p) {
            if (p && typeof p === 'object' && Array.isArray(p.participants) && p.participants.length) {
                p.participants.forEach(function(s) { addP(s, s && (s.displayName || s.name)); });
            } else if (p && typeof p === 'object' && p.p1Name && p.p2Name) {
                addP({ uid: p.p1Uid, manualParticipantId: p.p1ManualId }, p.p1Name); addP({ uid: p.p2Uid, manualParticipantId: p.p2ManualId }, p.p2Name);
            } else {
                var s = window._pName ? window._pName(p) : (typeof p === 'string' ? p : (p && (p.displayName || p.name)) || '');
                if (s && s.indexOf('/') !== -1) s.split('/').map(function(x){ return x.trim(); }).filter(Boolean).forEach(function(nm){ addP(null, nm); });
                else addP(p, s);
            }
        });
    };
    // CANÔNICO: conta pelo mesmo merge que o painel usa (_getWaitlist = waitlist +
    // standbyParticipants + monarchWaitlist). Antes contava só 2 das 3 fontes → o
    // painel mostrava 5 e a stat 3 (monarchWaitlist resíduo de Rei/Rainha de fora).
    if (typeof window._getWaitlist === 'function') tally(window._getWaitlist(t));
    else { tally(t.waitlist); tally(t.standbyParticipants); }
    return n;
};

// v1.8.78: FONTE ÚNICA da caixa "Lista de Espera".
// ⚠️ Ela existia DUAS VEZES — uma no template do card (que aplica a tarja de leitura
// quando há foto do local) e outra montada à mão em `_updateStatBoxes`, que NÃO aplicava
// nada. Como a caixa nasce/some conforme a fila enche e esvazia, quem a via na prática era
// quase sempre a versão SEM tarja: fundo `rgba(251,191,36,0.12)` — quase transparente —
// com número âmbar por cima da foto. Foi exatamente o relato do dono ("essa lista de
// espera não está dando leitura, especialmente quando há foto no torneio").
// Sobre foto o âmbar também clareia (#fcd34d) e ganha sombra: #fbbf24 é calibrado pra
// fundo escuro e some numa foto clara. [[feedback_unify_dual_entry_points]]
window._waitlistStatBoxHtml = function(count, photo) {
    var _p = photo || null;
    var _amb = _p ? '#fcd34d' : '#fbbf24';
    var _sh = _p ? 'text-shadow:0 1px 3px rgba(0,0,0,0.85);' : '';
    return '<span style="font-size:1.1rem;margin-right:4px;' + _sh + '">⏳</span>' +
        '<span class="stat-value" style="font-size:1.4rem;font-weight:800;line-height:1;color:' + window._spCor(_amb, 'color') + ';' + _sh + '">' + count + '</span>' +
        '<span style="font-size:0.65rem;text-transform:uppercase;letter-spacing:1px;margin-left:8px;color:' + window._spCor(_amb, 'color') + ';opacity:0.9;' + _sh + '">Lista de Espera</span>';
};
window._waitlistStatBoxStyle = function(photo) {
    return photo
        ? 'background:' + window._spCor(photo.bg, 'background') + ';border:1px solid rgba(252,211,77,0.55);'
        : 'background:rgba(251,191,36,0.12);border:1px solid rgba(251,191,36,0.5);';
};
// A tarja fica gravada na própria linha das caixas, então o caminho dinâmico não precisa
// de variável global nem de recalcular tema — lê do DOM o que o render já decidiu.
window._statRowPhoto = function(row) {
    if (!row || !row.getAttribute('data-photo-bg')) return null;
    return { bg: row.getAttribute('data-photo-bg'), fg: row.getAttribute('data-photo-fg'), border: row.getAttribute('data-photo-bd') };
};

window._updateStatBoxes = function(t) {
    var row = document.getElementById('stat-boxes-row');
    if (!row || !t) return;
    var _photo = window._statRowPhoto(row);

    // v3.0.x: usa a contagem canônica (deduplicada, equipe-aware) — antes contava
    // equipe da espera como "1 pessoa" e somava waitlist.length duas vezes.
    var _cc = window._countCompetitors(t);
    var indivCount = _cc.people;
    var teamCount = _cc.teams;

    // Update inscritos count
    var inscBox = row.querySelector('[data-stat="inscritos"] .stat-value');
    if (inscBox) inscBox.textContent = indivCount;

    // Update equipes count (se o box existir)
    var eqBox = row.querySelector('[data-stat="equipes"] .stat-value');
    if (eqBox) eqBox.textContent = teamCount;

    // Waitlist count
    var wlCount = (typeof window._waitlistPeopleCount === 'function')
        ? window._waitlistPeopleCount(t)
        : ((Array.isArray(t.standbyParticipants) ? t.standbyParticipants.length : 0) + (Array.isArray(t.waitlist) ? t.waitlist.length : 0));

    var wlBox = row.querySelector('[data-stat="waitlist"]');
    if (wlCount > 0 && !wlBox) {
        // Insert waitlist stat-box
        var div = document.createElement('div');
        div.className = 'stat-box';
        div.setAttribute('data-stat', 'waitlist');
        div.style.cssText = window._waitlistStatBoxStyle(_photo);
        div.innerHTML = window._waitlistStatBoxHtml(wlCount, _photo);
        row.appendChild(div);
    } else if (wlCount > 0 && wlBox) {
        var wlVal = wlBox.querySelector('.stat-value');
        if (wlVal) wlVal.textContent = wlCount;
    } else if (wlCount === 0 && wlBox) {
        wlBox.remove();
    }
};

// v3.0.1: ajusta a fonte de cada nome do pódio pra PREENCHER seu retângulo —
// começa no tamanho máximo e encolhe só o necessário pra caber (largura+altura
// do box). Nomes do mesmo comprimento, em boxes iguais → mesma fonte. Nomes
// curtos ficam grandes; nomes longos (Rodrigo) encolhem e quebram em 2 linhas.
window._fitPodiumNames = function(retry) {
  try {
    var els = document.querySelectorAll('.sp-podium-name:not([data-fitted])');
    var pending = false;
    els.forEach(function(el) {
      var box = el.parentElement;
      if (!box) return;
      var bw = box.clientWidth, bh = box.clientHeight;
      if (!bw || !bh) { pending = true; return; }
      var maxFs = parseFloat(el.getAttribute('data-maxfs')) || 18;
      var minFs = parseFloat(el.getAttribute('data-minfs')) || 9;
      var fs = maxFs;
      el.style.fontSize = fs + 'px';
      var guard = 0;
      while (guard++ < 80 && (el.scrollWidth > bw + 1 || el.scrollHeight > bh + 1) && fs > minFs) {
        fs -= 0.5;
        el.style.fontSize = fs + 'px';
      }
      el.setAttribute('data-fitted', '1');
    });
    if (pending && (retry || 0) < 12) {
      setTimeout(function(){ window._fitPodiumNames((retry || 0) + 1); }, 60);
    }
  } catch (e) {}
};

// v2.1.16: Pódio do torneio encerrado — 1º lugar em cima (mais alto), 2º e 3º
// dividindo a linha de baixo ao meio (quase um pódio). Usado no topo do card.
window._buildPodiumHtml = function(p1, p2, p3, sub1, sub2, sub3, opts) {
  var _sh = window._safeHtml || function(s){ return String(s == null ? '' : s); };
  if (!p1) return '';
  opts = opts || {};
  var podiumUids = Array.isArray(opts.uids) ? opts.uids : [];
  var title = opts.title || '🏆 Torneio Encerrado';
  sub1 = sub1 || 'Campeão';
  sub2 = sub2 || '2º Lugar';
  sub3 = sub3 || '3º Lugar';
  function _livePodiumName(stored, place) {
    var names = String(stored == null ? '' : stored).split(' / ').map(function(s) { return s.trim(); });
    var ids = podiumUids[place];
    if (!Array.isArray(ids) || ids.length !== names.length || typeof window._displayNameForUid !== 'function') return stored;
    return names.map(function(n, i) { return ids[i] ? window._displayNameForUid(ids[i], n) : n; }).join(' / ');
  }
  p1 = _livePodiumName(p1, 0);
  p2 = _livePodiumName(p2, 1);
  p3 = _livePodiumName(p3, 2);
  // v3.0.0: barra de fotos numa linha própria, centralizada (alinhada com a
  // medalha). Nomes da dupla divididos em duas metades — cada integrante quebra
  // linha na sua metade; nome grande (ex.: Rodrigo) reduz a fonte pra caber.
  function _av(name, size, place) {
    var ms = String(name == null ? '' : name).split(' / ').map(function(s){ return s.trim(); }).filter(Boolean);
    if (!ms.length) return '';
    var ids = Array.isArray(podiumUids[place]) && podiumUids[place].length === ms.length ? podiumUids[place] : [];
    var imgs = ms.map(function(n, i) {
      var uid = ids[i] || '';
      var cached = uid && window._profilePhotoForUid ? window._profilePhotoForUid(uid) : '';
      var src = cached || (typeof window._profileAvatarUrl === 'function' ? window._profileAvatarUrl(n, '', size) : ('https://api.dicebear.com/9.x/initials/svg?seed=' + encodeURIComponent(n) + '&backgroundColor=c0aede,d1d4f9,b6e3f4,ffd5dc,ffdfbf'));
      return '<img src="' + _sh(src) + '" title="' + _sh(n) + '"' + (uid ? ' data-uid-photo="' + _sh(uid) + '"' : '') + ' style="width:' + size + 'px;height:' + size + 'px;border-radius:50%;object-fit:cover;border:2px solid var(--sp-b-255-255-255-025,rgba(255,255,255,0.25));margin-left:-5px;box-sizing:border-box;flex-shrink:0;">';
    }).join('');
    return '<div style="display:flex;align-items:center;justify-content:center;padding-left:5px;margin-top:4px;">' + imgs + '</div>';
  }
  // Cada nome num retângulo de tamanho fixo; sem "/" separando. A fonte é
  // ajustada por _fitPodiumNames pra preencher o box ao máximo.
  // v3.0.2: empilha o nome (1º nome em cima, sobrenome embaixo) pra os dois
  // integrantes da dupla quebrarem do MESMO jeito — não fica um em 1 linha e o
  // outro em 2.
  function _stack(n) {
    n = String(n == null ? '' : n).trim();
    var i = n.indexOf(' ');
    if (i < 0) return _sh(n);
    return _sh(n.slice(0, i)) + '<br>' + _sh(n.slice(i + 1));
  }
  function _half(name, color, fw, maxFs, minFs, boxH) {
    return '<div class="sp-podium-box" style="flex:1;min-width:0;height:' + boxH + 'px;display:flex;align-items:center;justify-content:center;overflow:hidden;">' +
      '<div class="sp-podium-name" data-maxfs="' + maxFs + '" data-minfs="' + minFs + '" style="font-weight:' + fw + ';color:' + window._spCor(color, 'color') + ';font-size:' + maxFs + 'px;line-height:1.15;text-align:center;overflow-wrap:anywhere;">' + _stack(name) + '</div>' +
    '</div>';
  }
  function _names(name, color, fw, maxFs, minFs, boxH) {
    var ms = String(name == null ? '' : name).split(' / ').map(function(s){ return s.trim(); }).filter(Boolean);
    if (ms.length <= 1) {
      var only = ms[0] || String(name == null ? '' : name);
      return '<div style="display:flex;justify-content:center;margin-top:3px;">' + _half(only, color, fw, maxFs, minFs, boxH) + '</div>';
    }
    var left = ms[0], right = ms.slice(1).join(' / ');
    return '<div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-top:3px;">' +
      _half(left, color, fw, maxFs, minFs, boxH) +
      _half(right, color, fw, maxFs, minFs, boxH) +
    '</div>';
  }
  function _block(name, color, fw, avSize, maxFs, minFs, boxH, place) {
    return _av(name, avSize, place) + _names(name, color, fw, maxFs, minFs, boxH);
  }
  var second = p2 ? (
    '<div style="flex:1;text-align:center;min-width:0;margin-top:-4px;">' +
      '<div style="font-size:2rem;line-height:1;">🥈</div>' +
      _block(p2, '#cbd5e1', '700', 24, 17, 9, 52, 1) +
      '<div style="font-size:0.72rem;color:rgba(255,255,255,0.6);margin-top:3px;">' + _sh(sub2) + '</div>' +
    '</div>'
  ) : '';
  var third = p3 ? (
    '<div style="flex:1;text-align:center;min-width:0;margin-top:18px;">' +
      '<div style="font-size:1.7rem;line-height:1;">🥉</div>' +
      _block(p3, '#cd7f32', '700', 24, 16, 9, 50, 2) +
      '<div style="font-size:0.72rem;color:rgba(255,255,255,0.6);margin-top:3px;">' + _sh(sub3) + '</div>' +
    '</div>'
  ) : '';
  var bottomRow = (second || third)
    ? ('<div style="display:flex;gap:1rem;justify-content:center;align-items:flex-start;">' + second + third + '</div>')
    : '';
  var html = '<div style="text-align:center;margin:0 0 1.25rem 0;padding:1.5rem 1.25rem;background:linear-gradient(135deg,rgba(15,23,42,0.9),rgba(30,41,59,0.86));border:1px solid rgba(251,191,36,0.45);border-radius:16px;box-shadow:0 8px 28px rgba(0,0,0,0.35);">' +
    '<div style="font-size:1.35rem;font-weight:700;margin-bottom:1.1rem;color:' + window._spCor((opts.titleColor || '#fff'), 'color') + ';">' + _sh(title) + '</div>' +
    '<div style="text-align:center;margin-bottom:1.1rem;">' +
      '<div style="font-size:3rem;line-height:1;">🥇</div>' +
      _block(p1, '#fbbf24', '800', 32, 23, 11, 64, 0) +
      '<div style="font-size:0.8rem;color:var(--sp-c-fbbf24,#fbbf24);font-weight:600;margin-top:3px;">' + _sh(sub1) + '</div>' +
    '</div>' +
    bottomRow +
  '</div>';
  setTimeout(function(){ window._fitPodiumNames(); }, 0);
  return html;
};

// v1.9.97: "Ver Chaves" NÃO navega mais pra tela restrita (#bracket/:id) —
// rola pra seção do chaveamento que JÁ está renderizada na página de detalhes
// (#inline-bracket-container). Posicionamento inteligente:
//   - Organizador → próximo jogo a ser realizado (o primeiro jogável na ordem
//     da chave).
//   - Participante → próximo jogo DELE (primeiro jogável em que ele está).
// Jogável = sem vencedor, não é BYE, e ambos os lados preenchidos (não TBD).
// Fallback seguro: se o bracket inline não existir (sem sorteio, ou chamado de
// um contexto sem a seção), navega pra #bracket/:id como antes — nada quebra.
// v2.0.8: aceita matchId opcional (rola direto pra esse jogo). A página de
// chaveamento standalone foi removida — o fallback agora navega pro DETALHE
// (#tournaments/:id) com uma flag de scroll, nunca mais pra #bracket/:id.
window._setTournamentMatchTarget = function(tId, matchId, tab, options) {
  try {
    sessionStorage.setItem('sp_bracketScroll', JSON.stringify({
      tId: String(tId),
      matchId: matchId ? String(matchId) : null,
      // A dashboard não deve transformar o jogo que por acaso estava no
      // resumo em destino definitivo. Esta intenção manda o detalhe consultar
      // a chave completa e escolher novamente o próximo jogo DA PESSOA que
      // abriu a tela.
      resolveForCurrentUser: !!(options && options.resolveForCurrentUser),
      // A dashboard sabe qual categoria/rodada o card representa. Carregar a
      // chave na aba padrão e só então procurar o card o deixa oculto pela aba.
      tab: tab && tab.category ? {
        category: String(tab.category),
        gender: String(tab.gender || ''),
        round: tab.round == null ? '' : String(tab.round)
      } : null
    }));
  } catch(e) {}
};

window._goToTournamentMatch = function(tId, matchId, tab) {
  window._setTournamentMatchTarget(tId, matchId, tab);
  window.location.hash = '#tournaments/' + tId;
};

// Atalho da dashboard: o cartão é só a porta de entrada. O destino é sempre
// recalculado no detalhe, com o usuário autenticado e a chave completa.
window._goToMyNextTournamentMatch = function(tId, matchId, tab) {
  // O card de jogo é uma escolha EXPLÍCITA: seu botão leva ao próprio jogo,
  // inclusive quando a outra vaga ainda espera vencedor. Chamadores antigos
  // sem matchId continuam resolvendo o próximo jogo no detalhe.
  window._setTournamentMatchTarget(tId, matchId || null, tab || null,
    { resolveForCurrentUser: !matchId });
  window.location.hash = '#tournaments/' + tId;
};

// Navegação da vaga "Vencedor/Perdedor do jogo X": o destino é o ID da
// partida-fonte, não o card pai. No detalhe, a aba deve existir ANTES do foco;
// fora dele, a intenção de entrada já usada pela dashboard faz essa seleção.
// [[regression_pending_source_match_navigation]]
window._goToBracketSourceMatch = function(tId, sourceId) {
  tId = String(tId == null ? '' : tId);
  sourceId = String(sourceId == null ? '' : sourceId);
  if (!tId || !sourceId) return;
  var t = (window._currentBracketTournament && String(window._currentBracketTournament.id) === tId)
    ? window._currentBracketTournament
    : (typeof window._findTournamentById === 'function' ? window._findTournamentById(tId) : null);
  var matches = t && typeof window._collectAllMatches === 'function' ? window._collectAllMatches(t) : [];
  var source = matches.find(function(m) { return m && String(m.id) === sourceId; });
  if (!source) return;
  var category = String(source.category || source.tierLabel || source.bracket || '').trim();
  var label = category.toLowerCase();
  var gender = /(^|\s)(fem|femin|female)/.test(label) ? 'fem'
    : (/(^|\s)(masc|mascul|male)/.test(label) ? 'masc'
      : (/(^|\s)(mist|mixed)/.test(label) ? 'misto' : 'linhas'));
  var tab = category ? { category: category, gender: gender,
    round: source.round == null ? '' : String(source.round) } : null;
  // Um link de origem é uma navegação explícita, não um refinamento da visão
  // atual. Desligar ambos os atalhos antes de reaplicar a busca impede que o
  // jogo-fonte continue oculto por "Só meus jogos" ou "Jogos pendentes".
  window._showOnlyMyMatches = false;
  window._showOnlyPendingMatches = false;
  if (typeof window._bracketSyncHeaderFilterButtons === 'function') {
    window._bracketSyncHeaderFilterButtons();
  }
  var bracketState = window._filterBarState && window._filterBarState.chaves;
  if (bracketState) {
    bracketState.gender = 'all';
    bracketState.skill = 'all';
  }
  var bracketGender = document.getElementById('bracket-gender');
  var bracketSkill = document.getElementById('bracket-skill');
  if (bracketGender) bracketGender.value = 'all';
  if (bracketSkill) bracketSkill.value = 'all';
  // O jogo de origem pode não conter o nome buscado no card de destino.
  // Limpar só a busca da chave (DOM e estado persistido no re-render) antes
  // de selecionar a aba/focar o card; não toca na busca dos inscritos.
  var bracketSearch = document.getElementById('bracket-search');
  if (bracketSearch) bracketSearch.value = '';
  if (typeof window._fbAction === 'function') {
    window._fbAction('chaves', 'search', '', true);
  } else {
    if (bracketState) bracketState.search = '';
    if (bracketSearch && typeof window._bracketApplyFilter === 'function') window._bracketApplyFilter();
  }
  var clearSearch = document.getElementById('bracket-search-clear');
  if (clearSearch) clearSearch.style.display = 'none';
  // Se houver botões de gênero/habilidade nessa instância da barra, refletir
  // também o reset visual; só mudar o estado deixaria um filtro "aceso" falso.
  var bracketWrap = document.getElementById('fbwrap-chaves');
  if (bracketWrap && typeof window._fbInner === 'function') {
    bracketWrap.innerHTML = window._fbInner('chaves');
  }
  if (typeof window._bracketApplyFilter === 'function') window._bracketApplyFilter();
  if (window.location.hash.split('?')[0] !== '#tournaments/' + tId) {
    window._goToTournamentMatch(tId, sourceId, tab);
    return;
  }
  var startedHash = window.location.hash;
  var attempts = 0;
  var focusSource = function() {
    if (window.location.hash !== startedHash || window._travaRolagemDaChave) return;
    if (tab && typeof window._bracketSelectCategoryTab === 'function') {
      window._bracketSelectCategoryTab(tId, tab.gender, tab.category, tab.round);
    }
    if (typeof window._chaveMontaTudo === 'function') {
      try { window._chaveMontaTudo(document); } catch (eMount) {}
    }
    var card = document.getElementById('card-' + sourceId);
    if (card && !card.closest('[hidden], details:not([open])') && card.getClientRects().length) {
      window._focusTournamentMatchWhenReady(tId, sourceId, { behavior: 'smooth' });
      return;
    }
    if (++attempts < 60) { setTimeout(focusSource, 100); return; }
    try { if (sessionStorage.getItem('sp_scrollToMatch') === sourceId) sessionStorage.removeItem('sp_scrollToMatch'); } catch (eStore) {}
  };
  focusSource();
};

// Captura antes do onclick inline do card da dashboard: bubbling no document
// chegaria tarde e abriria o jogo DESTINO em vez do jogo de origem.
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !window.__spSourceLinkBound) {
  window.__spSourceLinkBound = true;
  var _spActivateSourceLink = function(event) {
    if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
    var link = event.target && event.target.closest && event.target.closest('[data-source-match-id][data-source-tournament-id]');
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    window._goToBracketSourceMatch(link.dataset.sourceTournamentId, link.dataset.sourceMatchId);
  };
  document.addEventListener('click', _spActivateSourceLink, true);
  document.addEventListener('keydown', _spActivateSourceLink, true);
}

// Um destino de chave não pode depender de qual tela originou a navegação.
// Dashboard, card do torneio e URL direta abrem o MESMO detalhe: quando há
// partida pendente da pessoa, todos precisam cair na categoria e no jogo dela.
// Esta é a fonte única do alvo; a dashboard só pode sobrescrevê-la quando o
// usuário clicou conscientemente em outro jogo específico.
function _tournamentAsMs(value) {
  if (value == null || value === '') return 0;
  if (typeof value === 'object' && typeof value.toMillis === 'function') return Number(value.toMillis()) || 0;
  if (typeof value === 'object' && value.seconds != null) return (Number(value.seconds) || 0) * 1000;
  if (typeof value === 'number') return value > 100000000000 ? value : value * 1000;
  var parsed = Date.parse(String(value));
  return isNaN(parsed) ? 0 : parsed;
}

window._nextParticipantTournamentMatchTarget = function(t) {
  var cu = window.AppStore && window.AppStore.currentUser;
  if (!t || !cu || typeof window._collectAllMatches !== 'function' ||
      typeof window._userTeamInMatch !== 'function') return null;

  var matches = window._collectAllMatches(t).filter(function(m) {
    /* O próximo jogo da pessoa não deixa de ser dela só porque o ADVERSÁRIO
     * ainda vem de outro confronto. Em eliminatória, é normal uma vaga já ter
     * a dupla conhecida e a outra dizer "Vencedor do jogo X". Exigir os dois
     * lados preenchidos aqui fazia a abertura cair no topo exatamente nos
     * torneios em que a chave mais precisa orientar a pessoa. A única exigência
     * é a pessoa já ocupar um dos slots; classificação sem dono continua fora. */
    return !!(m && !m.winner && !m.isBye &&
      window._userTeamInMatch(t, m, cu) > 0);
  });
  // Mesma régua da dashboard para "Seu próximo jogo": nesta chave, a rodada
  // anterior vem primeiro; data e prontidão decidem dentro da rodada.
  // O fallback mantém a navegação funcional se a dashboard não carregou.
  matches.sort(function(a, b) {
    if (typeof window._dashboardWithinTournamentCompare === 'function') {
      return window._dashboardWithinTournamentCompare({ item: { m: a, tId: t.id } }, { item: { m: b, tId: t.id } });
    }
    var ar = Number(a.round || 0), br = Number(b.round || 0);
    if (ar !== br) return ar - br;
    var an = Number(a._gameNum || 0), bn = Number(b._gameNum || 0);
    if (an !== bn) return an - bn;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
  var m = matches[0];
  if (!m) {
    if (typeof window._assignGlobalGameNumbers === 'function') window._assignGlobalGameNumbers(t);
    var completed = window._collectAllMatches(t).filter(function(item) {
      return !!(item && item.id != null && item.winner && !item.isBye && !item.isSitOut &&
        !(typeof window._isByeMatch === 'function' && window._isByeMatch(item)) &&
        window._userTeamInMatch(t, item, cu) > 0);
    });
    var finalTime = function(item) {
      return _tournamentAsMs(item.completedAt) || _tournamentAsMs(item.resultAt);
    };
    var gameNumber = function(item) {
      var label = String(item.label || '').match(/Jogo\s*(\d+)/i);
      var number = Number(item._gameNum || item.scheduledGameNumber || (label && label[1]) || 0);
      return Number.isInteger(number) && number > 0 ? number : 0;
    };
    var allFinalTime = completed.length > 0 && completed.every(function(item) { return finalTime(item) > 0; });
    var allGameNumber = completed.length > 0 && completed.every(function(item) { return gameNumber(item) > 0; });
    var allScheduled = completed.length > 0 && completed.every(function(item) { return _tournamentAsMs(item.scheduledAt) > 0; });
    completed.sort(function(a, b) {
      var difference;
      if (allFinalTime) {
        difference = finalTime(b) - finalTime(a);
        if (difference) return difference;
        difference = gameNumber(b) - gameNumber(a);
        if (difference) return difference;
      } else if (allGameNumber) {
        difference = gameNumber(b) - gameNumber(a);
        if (difference) return difference;
      } else if (allScheduled) {
        difference = _tournamentAsMs(b.scheduledAt) - _tournamentAsMs(a.scheduledAt);
        if (difference) return difference;
      } else {
        var aKeys = [finalTime(a) > 0 ? 1 : 0, finalTime(a), gameNumber(a) > 0 ? 1 : 0,
          gameNumber(a), _tournamentAsMs(a.scheduledAt) > 0 ? 1 : 0, _tournamentAsMs(a.scheduledAt), Number(a.round || 0)];
        var bKeys = [finalTime(b) > 0 ? 1 : 0, finalTime(b), gameNumber(b) > 0 ? 1 : 0,
          gameNumber(b), _tournamentAsMs(b.scheduledAt) > 0 ? 1 : 0, _tournamentAsMs(b.scheduledAt), Number(b.round || 0)];
        for (var key = 0; key < aKeys.length; key++) {
          difference = bKeys[key] - aKeys[key];
          if (difference) return difference;
        }
      }
      return String(a.id).localeCompare(String(b.id));
    });
    m = completed[0];
  }
  if (!m || m.id == null) return null;
  var category = String(m.category || m.tierLabel || m.bracket || '').trim();
  var label = category.toLowerCase();
  var gender = /(^|\s)(fem|femin|female)/.test(label) ? 'fem'
    : (/(^|\s)(masc|mascul|male)/.test(label) ? 'masc'
      : (/(^|\s)(mist|mixed)/.test(label) ? 'misto' : 'linhas'));
  return {
    matchId: String(m.id),
    tab: category ? { category: category, gender: gender, round: m.round == null ? '' : String(m.round) } : null
  };
};

// Entrada genérica da dashboard: o cartão do torneio não aponta para uma
// partida específica, mas o detalhe precisa nascer na agenda, já ancorado no
// primeiro jogo ainda sem resultado. Não deixe esse cálculo para depois do
// render: nessa altura a classificação já pode ter restaurado a aba anterior.
// [[regression_dashboard_tournament_card_opens_upcoming_match]]
window._nextScheduledTournamentMatchTarget = function(t) {
  if (!t || typeof window._collectAllMatches !== 'function') return null;
  var asMs = _tournamentAsMs;
  var matchTab = function(m) {
    var category = String(m.category || m.tierLabel || m.bracket || '').trim();
    var label = category.toLowerCase();
    var gender = /(^|\s)(fem|femin|female)/.test(label) ? 'fem'
      : (/(^|\s)(masc|mascul|male)/.test(label) ? 'masc'
        : (/(^|\s)(mist|mixed)/.test(label) ? 'misto' : 'linhas'));
    return { category: '__upcoming', gender: gender, round: '' };
  };
  var matches = window._collectAllMatches(t).filter(function(m) {
    // Não basta olhar `winner`: importações antigas e W.O. podem ter
    // `completedAt`/`wo` sem vencedor materializado. Para o organizador,
    // qualquer resultado concluído sai da fila de chamada.
    var hasResult = !!(m && (m.winner || m.resultAt || m.completedAt || m.wo));
    return !!(m && m.id != null && !hasResult && !m.isBye &&
      asMs(m.scheduledAt) > 0);
  });
  matches.sort(function(a, b) {
    var at = asMs(a.scheduledAt), bt = asMs(b.scheduledAt);
    if (at !== bt) return at - bt;
    var court = String(a.court || '').localeCompare(String(b.court || ''), 'pt-BR', { numeric: true });
    if (court) return court;
    var an = Number(a._gameNum || 0), bn = Number(b._gameNum || 0);
    if (an !== bn) return an - bn;
    return String(a.id).localeCompare(String(b.id));
  });
  if (!matches.length) return null;
  return { matchId: String(matches[0].id), tab: matchTab(matches[0]) };
};

// A montagem da agenda é assíncrona: o detalhe pode já estar visível e a aba
// “Próximos jogos” selecionada enquanto o card do jogo ainda não foi inserido.
// Este é o único foco que espera o card solicitado nascer. Não usa a
// classificação como fallback — se o card ainda não existe, continua tentando
// até ele existir ou até o tempo limite.
window._focusTournamentMatchWhenReady = function(tId, matchId, options) {
  if (!matchId) return;
  var attempts = 0;
  var maxAttempts = 60;
  var behavior = options && options.behavior ? options.behavior : 'auto';
  var startedHash = window.location.hash;
  var cancelled = false;
  var reaffirm = !!(options && options.reaffirm);
  var cleanup = function() {
    window.removeEventListener('wheel', cancel);
    window.removeEventListener('touchstart', cancel);
    window.removeEventListener('pointerdown', cancel);
  };
  var cancel = function() { cancelled = true; cleanup(); };
  try {
    window.addEventListener('wheel', cancel, { passive: true, once: true });
    window.addEventListener('touchstart', cancel, { passive: true, once: true });
    window.addEventListener('pointerdown', cancel, { passive: true, once: true });
  } catch (eInput) {}
  var focus = function() {
    // Não roubar a rolagem de quem já interagiu ou mudou de rota/aba.
    if (cancelled || window.location.hash !== startedHash) { cleanup(); return; }
    if (window._travaRolagemDaChave) {
      if (reaffirm && ++attempts < maxAttempts) { setTimeout(focus, 100); return; }
      cleanup(); return;
    }
    var target = document.getElementById('card-' + String(matchId));
    if (target && getComputedStyle(target).display !== 'none') {
      if (!(target.closest && target.closest('[hidden], details:not([open])'))) {
        try { if (typeof window._reflowChrome === 'function') window._reflowChrome(); } catch (eChrome) {}
        var root = typeof window._bracketOperationalRootForCard === 'function'
          ? window._bracketOperationalRootForCard(target, tId) : null;
        if (root && typeof window._bracketFocusOperationalCard === 'function') {
          window._bracketFocusOperationalCard(root, target, behavior);
        } else if (reaffirm) {
          // A entrada da dashboard pode terminar a pintura da chave depois da
          // primeira rolagem. Alinha a PÁGINA pelo card exato e confere sua
          // posição até assentar; o usuário e a edição de placar cancelam antes
          // de qualquer nova correção. [[regression_dashboard_match_whole_card]]
          var margin = Math.max(0, parseFloat(getComputedStyle(target).scrollMarginTop) || 0);
          var gap = Math.abs(target.getBoundingClientRect().top - margin);
          if (gap > 3) {
            if (typeof window._bracketEntryHorizontalGap === 'function') window._bracketEntryHorizontalGap(target, true);
            var top = Math.max(0, (window.scrollY || window.pageYOffset || 0) + target.getBoundingClientRect().top - margin);
            window.scrollTo({ top: top, behavior: 'instant' });
          }
          attempts += 1;
          if (attempts < maxAttempts) { setTimeout(focus, 100); return; }
        } else {
          try { target.scrollIntoView({ behavior: behavior, block: 'start', inline: 'nearest' }); }
          catch (eScroll) { try { target.scrollIntoView(); } catch (eFallback) {} }
        }
        cleanup();
        return;
      }
    }
    attempts += 1;
    if (attempts < maxAttempts) setTimeout(focus, 100);
    else cleanup();
  };
  focus();
};

// A entrada genérica da dashboard só pode escolher o destino depois que a
// agenda efetiva foi montada. Resultado e presença chegam ao card do DOM antes
// de estarem necessariamente consistentes no resumo do torneio. Prioridade:
// pronto para chamar, depois presença parcial; se ainda não houver nenhum dos
// dois, mostra o topo útil de Próximos jogos, nunca o hero/classificação.
function _tournamentOperationalEntryAllowed(t) {
  return !!(t && typeof window._isUserAuthority === 'function' &&
    window._isUserAuthority(t, window.AppStore && window.AppStore.currentUser) &&
    typeof window._isConcentratedTournament === 'function' && window._isConcentratedTournament(t));
}

function _tournamentOperationalStripForEntry(tId) {
  var root = Array.prototype.find.call(document.querySelectorAll('[data-bracket-tabs-root]'), function(node) {
    return node.getAttribute('data-tournament-id') === String(tId);
  });
  if (!root) return null;
  var strip = root._bracketOperationsStrip;
  if (!strip || !strip.isConnected) {
    strip = Array.prototype.find.call(document.querySelectorAll('[data-bracket-operations-strip]'), function(node) {
      return node.getAttribute('data-operations-tournament-id') === String(tId) && node.parentNode === root.parentNode;
    });
  }
  return strip && strip.isConnected && strip.querySelector('.sp-operations-track') ? { root: root, strip: strip } : null;
}

window._focusTournamentUpcomingWhenReady = function(tId, options) {
  var attempts = 0;
  var maxAttempts = 60;
  var behavior = options && options.behavior ? options.behavior : 'auto';
  // A agenda é remontada em lotes depois de a rota pintar (presença, os dois
  // últimos resultados e a grade por rodada). Uma única rolagem pode acertar a
  // posição antiga e, quando o lote termina, deixar a classificação na tela.
  // Este token pertence apenas à ENTRADA pelo atalho: ele reafirma a âncora até
  // a agenda assentar e é cancelado imediatamente por uma interação do usuário.
  var entryToken = String(tId) + ':' + Date.now() + ':' + Math.random();
  var startedHash = window.location.hash;
  window._tournamentUpcomingEntryToken = entryToken;
  var userInterrupted = false;
  var cancelEntryFocus = function() { userInterrupted = true; };
  try {
    window.addEventListener('wheel', cancelEntryFocus, { passive: true, once: true });
    window.addEventListener('touchstart', cancelEntryFocus, { passive: true, once: true });
    window.addEventListener('pointerdown', cancelEntryFocus, { passive: true, once: true });
  } catch (eInput) {}
  var compareScheduled = function(a, b) {
    var atA = Number(a.getAttribute('data-bracket-scheduled-at'));
    var atB = Number(b.getAttribute('data-bracket-scheduled-at'));
    if (atA !== atB) return atA - atB;
    var court = String(a.getAttribute('data-bracket-court') || '').localeCompare(
      String(b.getAttribute('data-bracket-court') || ''), 'pt-BR', { numeric: true }
    );
    if (court) return court;
    return Number(a.getAttribute('data-match-num')) - Number(b.getAttribute('data-match-num'));
  };
  var focus = function() {
    if (window._travaRolagemDaChave || userInterrupted || window._tournamentUpcomingEntryToken !== entryToken ||
        window.location.hash !== startedHash) return;
    var tournament = typeof window._findTournamentById === 'function' ? window._findTournamentById(tId) :
      window.AppStore && Array.isArray(window.AppStore.tournaments) && window.AppStore.tournaments.find(function(t) { return String(t.id) === String(tId); });
    if (_tournamentOperationalEntryAllowed(tournament)) {
      var operational = _tournamentOperationalStripForEntry(tId);
      if (operational) {
        var placeStrip = function() {
          if (window._travaRolagemDaChave || userInterrupted || window._tournamentUpcomingEntryToken !== entryToken ||
              window.location.hash !== startedHash) return;
          var live = _tournamentOperationalStripForEntry(tId);
          if (!live) return;
          if (typeof window._bracketFocusOperationsStrip === 'function') {
            window._bracketFocusOperationsStrip(tId, behavior);
          }
        };
        placeStrip();
        [140, 520, 1000, 1600, 2400, 3400].forEach(function(delay) { setTimeout(placeStrip, delay); });
        return;
      }
      attempts += 1;
      if (attempts < maxAttempts) { setTimeout(focus, 100); return; }
    }
    var pageScope = document.getElementById('view-container') || document;
    var seen = {};
    var pending = Array.prototype.slice.call(pageScope.querySelectorAll('[id^="card-"][data-bracket-scheduled-at]')).filter(function(card) {
      var id = String(card.id || '');
      var at = Number(card.getAttribute('data-bracket-scheduled-at'));
      var resultAt = Number(card.getAttribute('data-bracket-result-at'));
      if (!id || seen[id] || !isFinite(at) || at <= 0 || (isFinite(resultAt) && resultAt > 0)) return false;
      seen[id] = true;
      return true;
    }).sort(compareScheduled);
    if (!pending.length) {
      attempts += 1;
      if (attempts < maxAttempts) setTimeout(focus, 100);
      return;
    }
    var ready = pending.filter(function(card) {
      return card.getAttribute('data-bracket-upcoming') === '1';
    });
    var partial = pending.filter(function(card) {
      return card.getAttribute('data-bracket-presence') === 'partial';
    });
    var target = ready[0] || partial[0] || null;
    var reference = target || pending[0];
    var gender = String(reference.getAttribute('data-bracket-tab-gender') || '');
    try {
      if (gender && typeof window._bracketSelectCategoryTab === 'function') {
        window._bracketSelectCategoryTab(String(tId), gender, '__upcoming', '');
      }
    } catch (eTab) {}
    var targetId = target && target.id;
    // Há callbacks legados que terminam a montagem do detalhe depois de a
    // chave renderizar e podem sobrescrever uma primeira rolagem. Reafirmamos
    // a âncora na mesma entrada curta, sempre com posição absoluta no viewport
    // da página (não no scroll horizontal da rodada).
    var placeOperationalAnchor = function(reasserting) {
      if (window._travaRolagemDaChave || userInterrupted || window._tournamentUpcomingEntryToken !== entryToken ||
          window.location.hash !== startedHash) return;
      var liveTarget = targetId && document.getElementById(targetId);
      var destination = liveTarget && getComputedStyle(liveTarget).display !== 'none' ? liveTarget : null;
      var root = (destination && typeof window._bracketOperationalRootForCard === 'function'
        ? window._bracketOperationalRootForCard(destination, tId) : null) || Array.prototype.find.call(document.querySelectorAll('[data-bracket-tabs-root]'), function(node) {
        return node.getAttribute('data-tournament-id') === String(tId);
      }) || null;
      if (!destination) destination = root && root._bracketGeneralView;
      if (!destination) {
        attempts += 1;
        if (attempts < maxAttempts) setTimeout(focus, 100);
        return;
      }
      try { if (typeof window._reflowChrome === 'function') window._reflowChrome(); } catch (eChrome) {}
      // A rodada é promovida para uma camada fixa após cruzar as abas. Esta
      // entrada antes repetia uma conta que não sabia dessa camada e, 140ms ou
      // mais tarde, escondia o cabeçalho do jogo já corretamente focado.
      var operationalCard = !!(root && destination.hasAttribute('data-bracket-tab-category') &&
        ((root._bracketGeneralView && root._bracketGeneralView.contains(destination)) ||
         (root._bracketTabsScope && root._bracketTabsScope.contains(destination))));
      if (operationalCard && typeof window._bracketFocusOperationalCard === 'function') {
        window._bracketFocusOperationalCard(root, destination, reasserting ? 'auto' : behavior);
        return;
      }
      var rect = destination.getBoundingClientRect();
      var stickyBottom = root ? root.getBoundingClientRect().bottom : 0;
      var currentTop = window.scrollY || window.pageYOffset || 0;
      var top = Math.max(0, currentTop + rect.top - Math.max(12, stickyBottom + 12));
      try { window.scrollTo({ top: top, behavior: behavior }); }
      catch (eScroll) { try { window.scrollTo(0, top); } catch (eFallback) {} }
    };
    // O snapshot remoto e a montagem tardia podem mover a agenda por alguns
    // quadros. Não encerrar em 520ms: essa era exatamente a janela em que a
    // tela acabava parando na classificação. A âncora é restrita à entrada e
    // cede assim que a pessoa toca/rola a página.
    placeOperationalAnchor(false);
    setTimeout(function() { placeOperationalAnchor(true); }, 140);
    setTimeout(function() { placeOperationalAnchor(true); }, 520);
    setTimeout(function() { placeOperationalAnchor(true); }, 1000);
    setTimeout(function() { placeOperationalAnchor(true); }, 1600);
    setTimeout(function() { placeOperationalAnchor(true); }, 2400);
    setTimeout(function() { placeOperationalAnchor(true); }, 3400);
  };
  focus();
};

window._scrollToBracketSection = function(tId, matchId) {
  var t = window.AppStore && window.AppStore.tournaments &&
          window.AppStore.tournaments.find(function(x){ return String(x.id) === String(tId); });
  var container = document.getElementById('inline-bracket-container');
  if (!t || !container) {
    // Detalhe ainda não está na tela → navega pra lá e deixa a flag pro render rolar.
    window._goToTournamentMatch(tId, matchId);
    return;
  }
  // Jogo específico pedido (ex.: "Ir para Torneio" de um card de resultado).
  if (matchId) {
    var _specific = document.getElementById('card-' + matchId);
    if (_specific) {
      window._focusTournamentMatchWhenReady(tId, matchId, { behavior: 'smooth' });
      return;
    }
    // A chave pode estar sendo montada em lotes. Um alvo explícito que ainda
    // não nasceu não autoriza cair no fallback genérico (que leva ao topo do
    // detalhe); ele precisa sobreviver até `_applyMyMatchesFilter` encontrar o
    // card e executar a rolagem canônica.
    try { sessionStorage.setItem('sp_scrollToMatch', String(matchId)); } catch (eStore) {}
    window._bracketPendingScroll = String(tId);
    // O leitor da chave também recebe a intenção, mas pode já ter rodado antes
    // deste lote terminar. A retentativa independente é o que impede a entrada
    // pela dashboard de parar no topo do detalhe.
    window._focusTournamentMatchWhenReady(tId, matchId);
    return;
  }
  // Entrada genérica da dashboard: use os cards já montados, pois eles têm o
  // estado de resultado/presença que determina o que aparece na agenda.
  if (!matchId) {
    window._focusTournamentUpcomingWhenReady(tId, { behavior: 'smooth' });
    return;
  }
  var cu = window.AppStore && window.AppStore.currentUser;
  var isOrg = window._souOrganizador(t);
  var matches = (typeof window._collectAllMatches === 'function')
    ? window._collectAllMatches(t) : (t.matches || []);
  var playable = {}, mine = {};
  matches.forEach(function(m){
    if (!m || m.winner || m.isBye) return;
    if (!m.p1 || m.p1 === 'TBD' || !m.p2 || m.p2 === 'TBD') return;
    playable[String(m.id)] = true;
    if (cu && typeof window._userTeamInMatch === 'function' && window._userTeamInMatch(t, m, cu) > 0) {
      mine[String(m.id)] = true;
    }
  });
  // Encontra o card alvo na ORDEM do DOM (= ordem da chave: rodadas da esquerda
  // pra direita, de cima pra baixo). Participante: 1º jogo jogável dele.
  var cards = container.querySelectorAll('[id^="card-"]');
  var target = null, i, id;
  if (!isOrg) {
    for (i = 0; i < cards.length; i++) { id = cards[i].id.slice(5); if (mine[id]) { target = cards[i]; break; } }
  }
  if (!target) {
    for (i = 0; i < cards.length; i++) { id = cards[i].id.slice(5); if (playable[id]) { target = cards[i]; break; } }
  }
  var dest = target || container;
  try {
    dest.scrollIntoView({ behavior: 'smooth', block: target ? 'center' : 'start', inline: 'center' });
  } catch (e) {
    dest.scrollIntoView();
  }
};

// v2.7.85: funções de DUPLA em escopo de módulo (disponíveis no load — dashboard + drag).
// Forma a dupla de fato (caminho canônico, reusado por organizador e por aceite de convite).
window._formDuplaByUids = function(tId, name1, uid1, name2, uid2, pairRequestId) {
    var t = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tId); });
    if (!t) return;
    // CF-ONLY (regra do dono "tudo na CF, cliente só dispara"): a Function é quem
    // forma a dupla. A resposta traz o roster canônico e PRECISA hidratar a tela
    // imediatamente: aguardar só o snapshot deixa o toast dizer "Dupla formada" com
    // ambos ainda em "Sem dupla". [[regression_pair_result_rehydrates_participants]]
    var arr2 = Array.isArray(t.participants) ? t.participants : [];
    var _p1 = arr2.find(function(p) { return uid1 ? (typeof p === 'object' && p.uid === uid1) : ((typeof p === 'string' ? p : (p.displayName||p.name||'')) === name1); });
    var _p2 = arr2.find(function(p) { return uid2 ? (typeof p === 'object' && p.uid === uid2) : ((typeof p === 'string' ? p : (p.displayName||p.name||'')) === name2); });
    var _u1 = uid1 || (_p1 && typeof _p1==='object' ? (_p1.uid||'') : '');
    var _u2 = uid2 || (_p2 && typeof _p2==='object' ? (_p2.uid||'') : '');
    var _manual1 = _p1 && typeof _p1 === 'object' ? (_p1.manualParticipantId || '') : '';
    var _manual2 = _p2 && typeof _p2 === 'object' ? (_p2.manualParticipantId || '') : '';
    var _category1 = _p1 && typeof _p1 === 'object' ? String(_p1.categoryId || '').trim() : '';
    var _category2 = _p2 && typeof _p2 === 'object' ? String(_p2.categoryId || '').trim() : '';
    var _canonicalRoster = !!(t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint);
    var newName = name1 + ' / ' + name2;
    if (!(window.FirestoreDB && typeof window.FirestoreDB.formPair === 'function')) {
        if (typeof showNotification !== 'undefined') showNotification('Sem conexão', 'Não foi possível formar a dupla agora — tente de novo.', 'warning');
        return;
    }
    var _hasBracket = !!((t.matches && t.matches.length) || (t.rounds && t.rounds.length) || (t.groups && t.groups.length));
    if (_canonicalRoster && ((!_u1 && !_manual1) || (!_u2 && !_manual2) || !_category1 || _category1 !== _category2)) {
        if (typeof showNotification !== 'undefined') showNotification('Dupla sem identidade ou categoria válida', 'Atualize o elenco: a formação canônica exige os dois IDs de participante e uma categoria tipada em comum.', 'warning');
        return;
    }
    return window.FirestoreDB.formPair(tId, { uid1: _u1, manualId1: _manual1, name1: name1, uid2: _u2, manualId2: _manual2, name2: name2, categoryId: _canonicalRoster ? _category1 : '', pairRequestId: pairRequestId || '' })
        .then(function (res) {
            // MESMA regra do desfazer: só comemora se a CF gravou de verdade (notFound = não achou).
            var _r = (res && res.data) ? res.data : res;
            // v1.5.8: a CF passou a RECUSAR formar dupla com quem já está em outra (era o
            // caminho que duplicava a pessoa no roster e sumia com o parceiro dela).
            if (_r && _r.alreadyPaired) {
                if (typeof showNotification !== 'undefined') showNotification('Já está em dupla', (_r.who ? (_r.who + ' já') : 'Essa pessoa já') + ' faz parte de outra dupla. Desfaça a dupla atual antes de formar uma nova.', 'warning');
                return false;
            }
            if (_r && _r.notFound) {
                if (typeof showNotification !== 'undefined') showNotification('Não foi possível formar a dupla', 'O servidor não encontrou os dois inscritos. Recarregue e tente de novo.', 'warning');
                return false;
            }
            if (_r && _r.invalidPairing) {
                var _pairRuleMsg = {
                    categoryRequired: 'Atribua a categoria dos dois participantes antes de formar a dupla.',
                    categoryMismatch: 'Neste torneio, a dupla precisa ser formada por pessoas da mesma categoria.',
                    mixedPairRequiresOneOfEachGender: 'Na categoria mista, a dupla precisa ter uma mulher e um homem.'
                };
                if (typeof showNotification !== 'undefined') showNotification('Dupla incompatível', _pairRuleMsg[_r.invalidPairing] || 'Os participantes não atendem à regra de formação deste torneio.', 'warning');
                return false;
            }
            if (!_r || _r.outcome !== 'paired' || !Array.isArray(_r.participants)) {
                if (typeof showNotification !== 'undefined') showNotification('Não foi possível confirmar a dupla', 'O servidor não confirmou a formação. Atualize a tela e tente novamente.', 'warning');
                return false;
            }
            // Não reconstruir a dupla no cliente e nem inferir por nomes. O único
            // estado válido é `participants` retornado pela transação UID-only da CF.
            if (_r && Array.isArray(_r.participants)) {
                t.participants = _r.participants;
                var _pool = (window.AppStore && window.AppStore.tournaments) || [];
                var _stored = _pool.find(function (x) { return x && String(x.id) === String(tId); });
                if (_stored && _stored !== t) _stored.participants = _r.participants;
                // A assinatura da tela de Inscritos é usada para evitar repaint em
                // snapshots irrelevantes. Invalidá-la aqui faz a reidratação canônica
                // vencer o gate, sem depender de refresh manual.
                window._pdetailSig = null;
            }
            if (Array.isArray(_r.pairRequests)) t.pairRequests = _r.pairRequests;
            // chave já sorteada → integra na CF (integrateLateEntries detecta o órfão e re-sorteia)
            if (_hasBracket && typeof window._triggerLateIntegration === 'function') { try { window._triggerLateIntegration(t, { force: true }); } catch (e) {} }
            if (typeof showNotification !== 'undefined') showNotification('👫 Dupla formada!', newName, 'success');
            if (_u2 && _u2 !== _u1 && typeof window._sendUserNotification === 'function') {
                try {
                    var cu = window.AppStore.currentUser;
                    window._sendUserNotification(_u2, { type: 'enrollment_new', title: '🤝 Dupla formada!', message: (cu && cu.displayName ? cu.displayName : 'O organizador') + ' formou dupla com você em ' + window._safeHtml(t.name || '') + ': ' + window._safeHtml(newName), tournamentId: String(t.id), tournamentName: t.name || '', level: 'fundamental' });
                } catch (notifyError) { if (window._warn) window._warn('[formPair] aviso pós-commit falhou', notifyError); }
            }
            if (typeof window._softRefreshView === 'function') {
                try { window._softRefreshView(); } catch (refreshError) { if (window._warn) window._warn('[formPair] refresh pós-commit falhou', refreshError); }
            }
            return true;
        })
        .catch(function (e) { if (typeof showNotification !== 'undefined') showNotification('Não foi possível formar a dupla', (e && e.message) || '', 'warning'); return false; });
};
// Desfazer dupla → 2 inscritos solo. ESCOPO DE MÓDULO (v1.3.x): estava dentro de
// renderTournaments — mesmo bug que moveu _formDuplaByUids pro load (o botão "Desfazer" no
// dashboard/participants quebrava antes de abrir o torneio). Casa a dupla pela IDENTIDADE de cada
// membro (uid; manualParticipantId para vaga manual; nome só no legado). id1/id2 =
// (p1Uid||p1ManualId||p1Name) e (p2Uid||p2ManualId||p2Name);
// chamada antiga só com o nome inteiro (id2 vazio) cai no match por nome. CF-ONLY: só dispara.
window._splitDupla = function(tId, id1, id2, btnEl) {
    // v1.5.8 (dono): desfazer NÃO é instantâneo (vai e volta da CF) e o ✕ não dava sinal
    // nenhum — o organizador clicava de novo achando que travou. Cinza + spinner no próprio
    // ✕ até a CF responder; solto por EVENTO em TODA saída. [[project_busy_button_canonical]]
    var _btn = (btnEl && btnEl.nodeType === 1) ? btnEl : null;
    var _busyDone = function () { if (_btn && window._spinButtonDone) window._spinButtonDone(_btn); };
    if (_btn && typeof window._spinButton === 'function') window._spinButton(_btn, '');
    var t = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tId); });
    if (!t) { _busyDone(); return; }
    var arr = Array.isArray(t.participants) ? t.participants : [];
    var idx;
    if (id2 != null && String(id2) !== '') {
        var _want = [String(id1 || ''), String(id2 || '')].filter(Boolean).sort();
        idx = arr.findIndex(function(p) {
            if (!p || typeof p !== 'object') return false;
            if (!((p.p1Uid || p.p1ManualId || p.p1Name) && (p.p2Uid || p.p2ManualId || p.p2Name))) return false; // só dupla
            var _got = [String(p.p1Uid || p.p1ManualId || p.p1Name || ''), String(p.p2Uid || p.p2ManualId || p.p2Name || '')].filter(Boolean).sort();
            return _got.length === _want.length && _got.every(function(v, i){ return v === _want[i]; });
        });
    } else {
        var teamName = id1;
        idx = arr.findIndex(function(p) {
            if (typeof p === 'string') return p === teamName;
            if (!p || typeof p !== 'object') return false;
            var _resolved = (typeof window._pName === 'function') ? window._pName(p) : '';
            return (p.displayName || p.name || '') === teamName || _resolved === teamName;
        });
    }
    // v1.5.14 (dono: "desfazer dupla não está mais funcionando"): a dupla pode não estar no
    // ROSTER — a que o organizador desfaz durante a fase vive na LISTA DE ESPERA (standby/
    // waitlist), e o painel de espera renderiza o ✕ SEM ctx de split, caindo aqui. O `return`
    // mudo daqui era a falha: clique sem toast, sem chamada de CF, sem nada (confirmado nos
    // logs da CF — zero invocações). Agora ROTEIA: espera → _splitLateDupla; em lugar nenhum
    // → avisa. Entrada ÚNICA que decide o caminho. [[feedback_unify_dual_entry_points]]
    if (idx === -1) {
        var _naEspera = (typeof window._getWaitlist === 'function') ? window._getWaitlist(t) : []
            .concat(Array.isArray(t.standbyParticipants) ? t.standbyParticipants : [])
            .concat(Array.isArray(t.waitlist) ? t.waitlist : []);
        var _wantW = [String(id1 || ''), String(id2 || '')].filter(Boolean).sort();
        var _achouEspera = _naEspera.some(function (p) {
            if (!p || typeof p !== 'object') return false;
            if (!((p.p1Uid || p.p1ManualId || p.p1Name) && (p.p2Uid || p.p2ManualId || p.p2Name))) return false;
            var g = [String(p.p1Uid || p.p1ManualId || p.p1Name || ''), String(p.p2Uid || p.p2ManualId || p.p2Name || '')].filter(Boolean).sort();
            if (_wantW.length === 2) return g.length === 2 && g[0] === _wantW[0] && g[1] === _wantW[1];
            var _res = (typeof window._pName === 'function') ? window._pName(p, '') : '';
            return (p.displayName || p.name || '') === id1 || _res === id1;
        });
        if (_achouEspera && typeof window._splitLateDupla === 'function') {
            window._splitLateDupla(tId, id1, id2, _btn);   // ele cuida do próprio spinner
            return;
        }
        _busyDone();
        if (typeof showNotification !== 'undefined') {
            showNotification('Não encontrei essa dupla', 'Ela pode já ter entrado na chave. Atualize a tela e tente de novo.', 'warning');
        }
        return;
    }
    var entry = arr[idx];
    // CF-ONLY: o cliente NÃO desfaz nem grava — só LÊ nomes/uids (pra notificar) e dispara a CF
    // splitPair (computeSplitPair: 2 solos + enrollSeq + memberUids, atômico + replica pro SB).
    var nm = typeof entry === 'string' ? entry : (entry.displayName || entry.name || '');
    var parts = nm.indexOf(' / ') !== -1 ? nm.split(' / ') : [];
    var p1Name = ((entry.p1Uid && window._displayNameForUid) ? window._displayNameForUid(entry.p1Uid, entry.p1Name || parts[0]) : (entry.p1Name || parts[0] || '')).trim();
    var p2Name = ((entry.p2Uid && window._displayNameForUid) ? window._displayNameForUid(entry.p2Uid, entry.p2Name || parts[1]) : (entry.p2Name || parts[1] || '')).trim();
    var p1Uid  = entry.p1Uid || '';
    var p2Uid  = entry.p2Uid || '';
    var p1ManualId = entry.p1ManualId || '';
    var p2ManualId = entry.p2ManualId || '';
    var _splitCategoryId = String(entry.categoryId || '').trim();
    var _canonicalSplit = !!(t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint);
    // IDENTIDADE = uid (o nome só identifica o fictício). O storage é só-uid, então exigir os
    // dois NOMES aqui abortava o desfazer sempre que o perfil ainda não tinha resolvido.
    if (_canonicalSplit && ((!p1Uid && !p1ManualId) || (!p2Uid && !p2ManualId) || !_splitCategoryId)) {
        _busyDone();
        if (typeof showNotification !== 'undefined') showNotification('Dupla canônica incompleta', 'Atualize o elenco antes de desfazer a dupla.', 'warning');
        return;
    }
    if (!_canonicalSplit && (!(p1Uid || p1Name) || !(p2Uid || p2Name))) { _busyDone(); return; }
    if (!(window.FirestoreDB && typeof window.FirestoreDB.splitPair === 'function')) {
        if (typeof showNotification !== 'undefined') showNotification('Sem conexão', 'Não foi possível desfazer a dupla agora — tente de novo.', 'warning');
        _busyDone();
        return;
    }
    var _hasBracketSplit = !!((t.matches && t.matches.length) || (t.rounds && t.rounds.length) || (t.groups && t.groups.length));
    window.FirestoreDB.splitPair(tId, {
        id1: id1, id2: id2, uid1: p1Uid, manualId1: p1ManualId,
        uid2: p2Uid, manualId2: p2ManualId, categoryId: _canonicalSplit ? _splitCategoryId : ''
    }).then(function (res) {
        // A CF devolve notFound quando NÃO achou/NÃO gravou. Comemorar assim mesmo (como era)
        // dava o pior sintoma possível: toast "Dupla desfeita" e a dupla intacta, pra sempre.
        var _r = (res && res.data) ? res.data : res;
        _busyDone();
        if (!_r || _r.outcome !== 'split' || _r.notFound) {
            if (typeof showNotification !== 'undefined') showNotification('Não foi possível desfazer a dupla', 'O servidor não encontrou esta dupla no torneio. Recarregue e tente de novo.', 'warning');
            return;
        }
        try {
            var _actorUid = (window.AppStore && window.AppStore.currentUser && window.AppStore.currentUser.uid) || '';
            var _msg = 'O organizador desfez a dupla "' + p1Name + ' / ' + p2Name + '" em ' + (t.name || '') + '. Você voltou para Sem Dupla.';
            [p1Uid, p2Uid].forEach(function(uid){
                if (uid && uid !== _actorUid && typeof window._sendUserNotification === 'function')
                    window._sendUserNotification(uid, { type: 'enrollment_cancelled', title: '↩️ Dupla desfeita', message: _msg, tournamentId: String(t.id), tournamentName: t.name || '', level: 'important' });
            });
        } catch(e){}
        if (_hasBracketSplit && typeof window._triggerLateIntegration === 'function') { try { window._triggerLateIntegration(t, { force: true }); } catch (e) {} }
        if (typeof showNotification !== 'undefined') showNotification('↩️ Dupla desfeita', p1Name + ' e ' + p2Name + ' voltaram para Sem Dupla.', 'info');
        if (typeof window._softRefreshView === 'function') window._softRefreshView();
    }).catch(function (e) {
        _busyDone();
        if (typeof showNotification !== 'undefined') showNotification('Não foi possível desfazer a dupla', (e && e.message) || '', 'warning');
    });
};

// Mensagens PT pros códigos de erro da máquina de pendência.
window._pairErrorMsg = function(code) {
    var m = {
        'participante-sem-permissao': 'Neste torneio, só o organizador forma as duplas.',
        'voce-ja-em-dupla': 'Você já está em uma dupla.',
        'alvo-ja-em-dupla': 'Essa pessoa já está em uma dupla.',
        'iniciante-ja-em-dupla': 'Quem te convidou já entrou em outra dupla.',
        'ja-tem-convite-pendente': 'Você já tem um convite pendente. Cancele-o antes de enviar outro.',
        'convite-ja-enviado': 'Convite já enviado para essa pessoa.',
        'nao-e-o-convidado': 'Só quem recebeu o convite pode aceitar.',
        'convite-nao-encontrado': 'Convite não encontrado (talvez já tenha sido respondido).',
        'sem-permissao': 'Você não pode cancelar este convite.',
        'mesma-pessoa': 'Selecione duas pessoas diferentes.',
        'nao-duplas': 'Este torneio não é de duplas.',
        'inscrito-nao-encontrado': 'Inscrito não encontrado.'
    };
    return m[code] || code;
};
// Aceitar um convite de dupla pendente (alvo) → forma via caminho canônico + comunicados.
window._acceptPairRequest = function(tId, reqId) {
    var t = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tId); });
    if (!t || !window._teamFormation) return Promise.resolve(false);
    var myUid = (window.AppStore.currentUser || {}).uid;
    if (!myUid) return Promise.resolve(false);
    var check = Object.assign({}, t, { pairRequests: Array.isArray(t.pairRequests) ? t.pairRequests.slice() : [] });
    var res = window._teamFormation.acceptPair(check, reqId, myUid);
    if (!res.ok) {
        if (typeof showNotification !== 'undefined') showNotification('Não foi possível', window._pairErrorMsg(res.error), 'warning');
        if (typeof window._softRefreshView === 'function') window._softRefreshView();
        return Promise.resolve(false);
    }
    var pending = window._formDuplaByUids(tId, res.inviterName, res.inviterUid, res.inviteeName, res.inviteeUid, String(reqId));
    return Promise.resolve(pending).then(function (formed) {
        if (formed !== true) return false;
        var _t2 = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tId); });
        var _newTeam = (res.inviterName || '') + ' / ' + (res.inviteeName || '');
        if (res.inviterUid && typeof window._sendUserNotification === 'function') {
            try { window._sendUserNotification(res.inviterUid, { type: 'enrollment_new', title: '✅ Dupla aceita!', message: window._safeHtml(res.inviteeName || '') + ' aceitou formar dupla com você em ' + window._safeHtml((_t2 && _t2.name) || '') + ': ' + window._safeHtml(_newTeam), tournamentId: String(tId), tournamentName: (_t2 && _t2.name) || '', level: 'fundamental' }); }
            catch (notifyError) { if (window._warn) window._warn('[acceptPair] aviso pós-commit falhou', notifyError); }
        }
        if (_t2 && typeof window._notifyTournamentParticipants === 'function') {
            try { window._notifyTournamentParticipants(_t2, { type: 'enrollment_new', title: '👫 Nova dupla formada', message: 'A dupla ' + window._safeHtml(_newTeam) + ' foi formada em ' + window._safeHtml(_t2.name || '') + '.', tournamentId: String(tId), tournamentName: _t2.name || '', level: 'all' }); }
            catch (notifyError) { if (window._warn) window._warn('[acceptPair] aviso geral pós-commit falhou', notifyError); }
        }
        return true;
    });
};
// Cancelar/recusar um convite de dupla pendente (iniciante ou alvo).
window._cancelPairRequest = function(tId, reqId) {
    var t = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tId); });
    if (!t || !(window.FirestoreDB && typeof window.FirestoreDB._callFn === 'function')) return;
    window.FirestoreDB._callFn('cancelTournamentPairRequest', { tournamentId: String(tId), requestId: String(reqId) }).then(function(result) {
      if (result && result.tournament && typeof window._applyCFTournament === 'function') window._applyCFTournament(tId, result.tournament);
      if (typeof showNotification !== 'undefined') showNotification('Convite cancelado', '', 'info');
      if (typeof window._softRefreshView === 'function') window._softRefreshView();
    }).catch(function(err) {
      if (typeof showNotification !== 'undefined') showNotification('Não foi possível', window._pairErrorMsg((err && err.message) || ''), 'warning');
    });
};

// v2.8.90: busca dinâmica + filtro CÍCLICO de categoria na lista de inscritos
// (torneios com muitos inscritos). Filtra IN-PLACE (mostra/esconde cards) — NÃO
// re-renderiza, então não pula a tela nem perde o foco do campo de busca.
var _INSC_DIACRITICS = new RegExp('[\\u0300-\\u036f]', 'g');
function _inscNorm(s){ return String(s||'').toLowerCase().normalize('NFD').replace(_INSC_DIACRITICS,''); }
window._inscritosFilter = function(tId) {
  try {
    var inp = document.getElementById('inscritos-search-' + tId);
    var q = inp ? _inscNorm((inp.value||'').trim()) : '';
    var cat = (window._inscritosCat && window._inscritosCat[tId]) || '';
    var container = document.querySelector('[data-merge-container="' + tId + '"]');
    if (!container) return;
    // categoria é derivada dos DADOS do torneio (por nome) — não exige data-attr no card
    var catMap = null;
    if (cat) {
      var t = window._findTournamentById ? window._findTournamentById(tId) : null;
      catMap = {};
      var ps = (t && Array.isArray(t.participants)) ? t.participants : [];
      ps.forEach(function(p){
        var nm = (typeof p === 'string') ? p : (window._pName ? window._pName(p) : ((p && (p.displayName||p.name))||''));
        if (!nm) return;
        catMap[nm] = (window._getParticipantCategories ? window._getParticipantCategories(p) : ((p && p.categories) || (p && p.category ? [p.category] : []))) || [];
      });
    }
    var cards = container.querySelectorAll('.participant-card');
    var shown = 0;
    cards.forEach(function(c){
      var nm = c.getAttribute('data-participant-name') || '';
      var ok = (!q || _inscNorm(nm).indexOf(q) !== -1);
      if (ok && cat) { ok = (catMap[nm] || []).indexOf(cat) !== -1; }
      c.style.display = ok ? '' : 'none';
      if (ok) shown++;
    });
    var empty = document.getElementById('inscritos-empty-' + tId);
    if (empty) empty.style.display = (shown === 0 && cards.length > 0) ? 'block' : 'none';
  } catch (e) {}
};
// Ciclo: cada categoria → ... → Todas (no FINAL) → volta. Estado em window._inscritosCat[tId].
window._inscritosCycleCat = function(tId) {
  try {
    var t = window._findTournamentById ? window._findTournamentById(tId) : null;
    // ciclo derivado das categorias REAIS dos inscritos (mesma fonte do match) —
    // garante que toda opção do ciclo casa com algum card. Ordena pela ordem do
    // torneio quando disponível, senão alfabético.
    var ps = (t && Array.isArray(t.participants)) ? t.participants : [];
    var seen = {}, cats = [];
    ps.forEach(function(p){
      ((window._getParticipantCategories ? window._getParticipantCategories(p) : ((p && p.categories) || (p && p.category ? [p.category] : []))) || []).forEach(function(c){
        if (c && !seen[c]) { seen[c] = 1; cats.push(c); }
      });
    });
    var ord = ((window._getTournamentCategories ? window._getTournamentCategories(t) : (t && t.combinedCategories)) || []);
    if (ord.length) cats.sort(function(a,b){ var ia=ord.indexOf(a), ib=ord.indexOf(b); if(ia===-1)ia=999; if(ib===-1)ib=999; return ia-ib || a.localeCompare(b); });
    else cats.sort(function(a,b){ return a.localeCompare(b); });
    if (!cats.length) return;
    var cycle = cats.concat(['']); // categorias e, por último, '' (Todas)
    window._inscritosCat = window._inscritosCat || {};
    var cur = window._inscritosCat[tId] || '';
    var i = cycle.indexOf(cur); if (i === -1) i = cycle.length - 1;
    var next = cycle[(i + 1) % cycle.length];
    window._inscritosCat[tId] = next;
    var btn = document.getElementById('inscritos-cat-btn-' + tId);
    if (btn) {
      var lbl = next ? (window._displayCategoryName ? window._displayCategoryName(next) : next) : 'Todas';
      btn.textContent = '🏷️ ' + lbl;
      var on = !!next;
      btn.style.background = on ? 'rgba(99,102,241,0.3)' : 'rgba(99,102,241,0.12)';
      btn.style.color = on ? '#c7d2fe' : '#a5b4fc';
      btn.style.borderColor = on ? 'rgba(99,102,241,0.7)' : 'rgba(99,102,241,0.4)';
    }
    window._inscritosFilter(tId);
  } catch (e) {}
};

// v2.7.94: deep-link dos botões Aceitar/Recusar do EMAIL e do WHATSAPP.
// Links antigos de aceite também eram usados por “Ver convite” no resumo.
window._pairActionFromLink = async function(act, tId, reqId) {
    var destination = tId ? '#tournaments/' + tId : '#dashboard';
    if (!tId || !reqId || (act !== 'accept' && act !== 'reject')) {
        window.location.hash = destination;
        return;
    }
    var cu = window.AppStore && window.AppStore.currentUser;
    if (!cu || !cu.uid) {
        try { sessionStorage.setItem('sp_pendingPairAction', JSON.stringify({ act: act, tId: String(tId), reqId: String(reqId) })); } catch (e) {}
        window.location.hash = '#tournaments/' + tId;
        return;
    }
    var _find = function () { return (window.AppStore.tournaments || []).find(function (x) { return String(x.id) === String(tId); }); };
    var t = _find();
    // logo após o login o realtime listener pode não ter populado ainda — espera um pouco.
    for (var i = 0; i < 12 && !t; i++) { await new Promise(function (r) { setTimeout(r, 250); }); t = _find(); }
    if (!t && window.FirestoreDB && typeof window.FirestoreDB.getTournament === 'function') {
        try { var doc = await window.FirestoreDB.getTournament(tId); if (doc) { (window.AppStore.tournaments = window.AppStore.tournaments || []).push(doc); t = doc; } } catch (e) {}
    }
    if (!t) { if (typeof showNotification !== 'undefined') showNotification('Torneio não encontrado', 'Abra pelo app.', 'warning'); window.location.hash = '#tournaments/' + tId; return; }
    try { sessionStorage.setItem('sp_scrollToMyCard', '1'); } catch (e) {}
    window.location.hash = destination;
    if (act === 'reject') {
        window._cancelPairRequest(String(tId), String(reqId));
        return;
    }
    var pending = Array.isArray(t.pairRequests) && t.pairRequests.some(function (request) {
        return request && String(request.id) === String(reqId) && String(request.inviteeUid) === String(cu.uid);
    });
    if (pending && typeof window.showConfirmDialog === 'function') {
        window.showConfirmDialog('Aceitar convite de dupla?', 'Confirme para formar a dupla neste torneio.',
            function () { window._acceptPairRequest(String(tId), String(reqId)); },
            null, { confirmText: 'Aceitar dupla' });
    }
};

// v2.8.52: #cohost/<accept|reject>/<tId>/<type> → aceita/recusa o convite de
// co-organização. _acceptHostInvite/_rejectHostInvite já leem fresh do Firestore e
// validam pelo usuário logado. Deslogado → guarda a intenção (sp_pendingCohostAction)
// e abre o torneio (gate de login); auth.js retoma após o login.
window._coHostActionFromLink = async function(act, tId, inviteType) {
    if (inviteType == null) inviteType = 'cohost';
    if (!tId || (act !== 'accept' && act !== 'reject') ||
        (inviteType !== 'cohost' && inviteType !== 'transfer')) {
        window.location.hash = tId ? '#tournaments/' + tId : '#dashboard';
        return;
    }
    var cu = window.AppStore && window.AppStore.currentUser;
    if (!cu || !cu.uid) {
        try { sessionStorage.setItem('sp_pendingCohostAction', JSON.stringify({ act: act, tId: String(tId), inviteType: inviteType })); } catch (e) {}
        window.location.hash = '#tournaments/' + tId;
        return;
    }
    if (act === 'accept') { if (typeof window._acceptHostInvite === 'function') window._acceptHostInvite(String(tId), inviteType); }
    else { if (typeof window._rejectHostInvite === 'function') window._rejectHostInvite(String(tId), inviteType); }
    window.location.hash = '#tournaments/' + tId;
};

// Card de autopresença do PRÓPRIO participante no detalhe do torneio (dono, jul/2026).
// Ponto de entrada pré/pós-sorteio: o inscrito comum liga o toggle → _applySelfPresence
// resolve pelo GPS (verde=no local / azul=confirmado remoto). Autoridade (org/co-org/
// árbitro) NÃO vê este card — marca todo mundo pela chamada. uid é a chave (dupla: cada
// membro marca a si mesmo pelo próprio uid).
window._myPresenceCard = function (t) {
  try {
    var AS = window.AppStore; var cu = AS && AS.currentUser;
    if (!cu || !cu.uid || !t) return '';
    if (t.status === 'finished' || t._finished) return '';
    var enrolled = (typeof window._isUserEnrolledInTournament === 'function') &&
      window._isUserEnrolledInTournament(cu, t);
    if (!enrolled) return '';
    // Autoridade marca pela chamada — não duplica com o card do participante.
    if (typeof window._canManagePresence === 'function' && window._canManagePresence(t, cu)) return '';
    if (typeof window._idMapHas !== 'function') return '';
    var _who = { uid: cu.uid, displayName: cu.displayName || '' };
    var green = window._idMapHas(t, t.checkedIn || {}, _who) && !window._idMapHas(t, t.absent || {}, _who);
    var blue = !green && window._idMapHas(t, t.checkedInConfirmed || {}, _who);
    var absent = !green && !blue && window._idMapHas(t, t.absent || {}, _who);
    var nmEsc = String(cu.displayName || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    var uidEsc = String(cu.uid).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    var tidEsc = String(t.id).replace(/'/g, "\\'");
    var stateLabel, stateColor, toggleOn, onBg;
    if (green) { stateLabel = 'Presente · GPS confirmou você no local'; stateColor = '#4ade80'; toggleOn = true; onBg = '#10b981'; }
    else if (blue) { stateLabel = 'Confirmado · você avisou que vem'; stateColor = '#60a5fa'; toggleOn = true; onBg = '#3b82f6'; }
    else if (absent) { stateLabel = 'Marcado como ausente pelo organizador'; stateColor = '#f87171'; toggleOn = false; onBg = '#10b981'; }
    else { stateLabel = 'Você ainda não marcou presença'; stateColor = '#94a3b8'; toggleOn = false; onBg = '#10b981'; }
    return '' +
    '<div style="margin-top:1rem;padding:14px 16px;border-radius:14px;background:rgba(30,41,59,0.55);border:1px solid rgba(148,163,184,0.22);">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">' +
        '<div style="min-width:0;flex:1;">' +
          '<div style="font-size:0.9rem;font-weight:800;color:var(--text-bright,#f1f5f9);">📍 Sua presença</div>' +
          '<div style="font-size:0.76rem;font-weight:700;color:' + window._spCor(stateColor, 'color') + ';margin-top:3px;">' + stateLabel + '</div>' +
        '</div>' +
        '<label class="toggle-switch" style="--toggle-on-bg:' + onBg + ';flex-shrink:0;margin:0;">' +
          '<input type="checkbox" ' + (toggleOn ? 'checked' : '') + ' onclick="event.stopPropagation(); window._applySelfPresence(\'' + tidEsc + '\',\'' + nmEsc + '\',\'' + uidEsc + '\');">' +
          '<span class="toggle-slider"></span>' +
        '</label>' +
      '</div>' +
      '<div style="font-size:0.64rem;color:var(--text-muted,#94a3b8);margin-top:9px;line-height:1.55;">' +
        'Ative pra avisar que você vem. Se o GPS confirmar que você está no local, fica ' +
        '<b style="color:var(--sp-c-4ade80,#4ade80);">verde (presente)</b>; se não, fica <b style="color:var(--sp-c-60a5fa,#60a5fa);">azul (confirmado)</b>. ' +
        'Ao chegar no local do torneio, vira presente sozinho.' +
      '</div>' +
    '</div>';
  } catch (e) { return ''; }
};

// Autopresença do participante a partir da presença de LOCAL (dono, jul/2026).
// Se o inscrito JÁ confirmou check-in no local do torneio (presença de local, não um
// plano futuro) e agora está na janela [início−2h, fim], marca PRESENTE (verde) sozinho.
// Regras: (a) self-only — lê só a própria presença (loadMyActive); (b) NUNCA dispara GPS
// silencioso — usa a presença que a pessoa já confirmou; (c) respeita o organizador — se
// marcou ausente, não sobrepõe; (d) só sobe pra verde, nunca remove. Substitui a antiga
// suposição genérica "2h antes = veio" por evidência real de estar no local.
window._autoPresenceFromVenue = function (t) {
  try {
    var AS = window.AppStore; var cu = AS && AS.currentUser;
    if (!cu || !cu.uid || !t || !t.id) return;
    if (t.status === 'finished' || t._finished) return;
    if (!window.PresenceDB || typeof window.PresenceDB.loadMyActive !== 'function') return;
    if (typeof window._idMapHas !== 'function' || typeof window._idMapSet !== 'function') return;
    if (typeof window._isUserEnrolledInTournament !== 'function' ||
        !window._isUserEnrolledInTournament(cu, t)) return;
    var tStart = Date.parse(t.startDate);
    if (isNaN(tStart)) return;
    // v1.6.83: a janela de auto-presença vai até o fim da ÚLTIMA fase — com t.endDate cru o app
    // parava de oferecer presença assim que a classificatória acabava, com a elim ainda rolando.
    var tEnd = window._tournamentEndMs ? window._tournamentEndMs(t) : Date.parse(t.endDate);
    if (isNaN(tEnd)) tEnd = tStart + 12 * 3600 * 1000;
    var now = Date.now();
    if (now < tStart - 2 * 3600 * 1000 || now > tEnd) return;
    var _who = { uid: cu.uid, displayName: cu.displayName || '' };
    if (window._idMapHas(t, t.checkedIn || {}, _who)) return;   // já verde
    if (window._idMapHas(t, t.absent || {}, _who)) return;      // org marcou ausente → respeita
    window._autoPresChk = window._autoPresChk || {};
    if (now - (window._autoPresChk[t.id] || 0) < 90000) return; // throttle: 1 leitura/90s por torneio
    window._autoPresChk[t.id] = now;
    var tPid = t.venuePlaceId || '';
    var tLat = (t.venueLat != null) ? Number(t.venueLat) : NaN;
    var tLon = (t.venueLon != null) ? Number(t.venueLon) : NaN;
    var _near = function (aLat, aLon, bLat, bLon) {
      if (isNaN(aLat) || isNaN(aLon) || isNaN(bLat) || isNaN(bLon)) return false;
      var toRad = function (d) { return d * Math.PI / 180; };
      var dLat = toRad(bLat - aLat), dLon = toRad(bLon - aLon);
      var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
      return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) <= 300;
    };
    window.PresenceDB.loadMyActive(cu.uid).then(function (list) {
      if (!Array.isArray(list) || !list.length) return;
      var hit = list.some(function (d) {
        if (!d || d.type !== 'checkin') return false;          // check-in real (está lá), não plano
        if (d.startsAt && d.startsAt > now) return false;      // já iniciou
        var samePlace = (tPid && d.placeId && String(d.placeId) === String(tPid)) ||
          _near(Number(d.venueLat), Number(d.venueLon), tLat, tLon);
        return samePlace;
      });
      if (!hit) return;
      var ft0 = window._findTournamentById(t.id); if (!ft0) return;
      if (window._idMapHas(ft0, ft0.checkedIn || {}, _who)) return;
      if (window._idMapHas(ft0, ft0.absent || {}, _who)) return;
      if (!(window.FirestoreDB && typeof window.FirestoreDB.setTournamentPresence === 'function')) return;
      window.FirestoreDB.setTournamentPresence(t.id, cu.uid, 'present').then(function () {
        if (typeof showNotification === 'function') showNotification('✅ Presente', 'Você está no local do torneio — presença confirmada automaticamente.', 'success');
        if (typeof window._softRefreshView === 'function') window._softRefreshView();
      }).catch(function () {});
    });
  } catch (e) {}
};

// Mede a altura da barra de filtro/busca dos inscritos (#fbwrap-inscritos) e publica em
// --inscritos-fbar-h. A barra de contagem (Todos/Presentes/Confirmados/Ausentes) usa esse
// valor no seu `top` sticky pra grudar EXATAMENTE abaixo da barra de filtro (sem vão, sem
// sobreposição). Sem a barra de filtro na tela, o valor é 0 e a contagem gruda no cabeçalho.
window._measureInscritosStickyBars = function () {
  try {
    var fb = document.getElementById('fbwrap-inscritos');
    var h = fb ? Math.floor(fb.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty('--inscritos-fbar-h', h + 'px');
  } catch (e) {}
};
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !window._inscritosStickyResizeBound) {
  window._inscritosStickyResizeBound = true;
  window.addEventListener('resize', function () {
    if (window._inscritosStickyRT) clearTimeout(window._inscritosStickyRT);
    window._inscritosStickyRT = setTimeout(function () {
      if (typeof window._measureInscritosStickyBars === 'function') window._measureInscritosStickyBars();
    }, 120);
  });
}

// v1.3.53: barra de chamada do DETALHE (Todos/Presentes/Confirmados/Ausentes + Limpar,
// sticky) — FONTE ÚNICA, conta POR UID (não por nome/email) e com id="rollcall-bar" pra ser
// refrescada IN-PLACE ao marcar presença (sem re-render → sem flicker). Antes o detalhe tinha
// barra própria contando por nome (`_idMapHas(t, checkedIn, nm)`) → quebrava pra inscrito só-uid
// ("Presentes (4)" com 16) e não atualizava no toggle (id não batia). Ver [[project_id_maps_uid_keyed]].
window._detailCheckInBarHtml = function (tId) {
  var t = window._findTournamentById(tId); if (!t) return '';
  var checkedIn = window._presencaViva(t), checkedInConf = window._presencaViva(t, 'checkedInConfirmed'), absent = t.absent || {};
  var parts = Array.isArray(t.participants) ? t.participants : [];
  var seen = {}, total = 0, present = 0, confirmed = 0;
  parts.forEach(function (p) {
    var whos = (typeof window._expandParticipantWho === 'function') ? window._expandParticipantWho(p) : [{ uid: '', name: window._pName(p) }];
    (whos || []).forEach(function (w) {
      var k = ((w.uid || w.name) || '').toLowerCase(); if (!k || seen[k]) return; seen[k] = 1;
      var who = w.uid ? { uid: w.uid, displayName: w.name } : w.name;
      total++;
      if (window._idMapHas(t, checkedIn, who)) present++;
      else if (window._idMapHas(t, checkedInConf, who)) confirmed++;
    });
  });
  var absentCount = Math.max(0, total - present - confirmed);
  var pct = total > 0 ? Math.round(present / total * 100) : 0;
  var cf = window._checkInFilter || 'all';
  var tIdS = String(tId).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  var pill = function (key, label, n, onc, offc) {
    var a = (cf === key);
    return '<button onclick="window._setCheckInFilter(\'' + tIdS + '\', \'' + key + '\')" style="display:inline-flex;align-items:center;gap:6px;padding:6px 13px;border-radius:20px;font-size:0.8rem;font-weight:600;cursor:pointer;border:1px solid ' + window._spCor((a ? onc + '80' : 'rgba(255,255,255,0.1)'), 'borda') + ';background:' + window._spCor((a ? onc + '33' : 'rgba(255,255,255,0.05)'), 'background') + ';color:' + window._spCor((a ? offc : 'var(--text-muted)'), 'color') + ';">' + (key === 'all' ? '' : '<span style="width:8px;height:8px;border-radius:50%;background:' + window._spCor(onc, 'background') + ';flex-shrink:0;"></span>') + label + ' (' + n + ')</button>';
  };
  return '<div id="rollcall-bar" data-rc-mode="detail" style="position:sticky;top:calc(var(--topbar-h,60px) + var(--hamburger-dd-h,0px) + var(--backheader-h,0px) + var(--inscritos-fbar-h,0px) - 2px);z-index:29;background:var(--bg-darker,#111114);padding:8px 10px;margin-bottom:1rem;box-sizing:border-box;border-bottom:1px solid var(--border-color,rgba(255,255,255,0.08));display:flex;align-items:center;gap:8px;flex-wrap:wrap;">'
    + pill('all', 'Todos', total, '#6366f1', '#a5b4fc')
    + pill('present', 'Presentes', present, '#10b981', '#4ade80')
    + pill('confirmed', 'Confirmados', confirmed, '#3b82f6', '#60a5fa')
    + pill('absent', 'Ausentes', absentCount, '#ef4444', '#f87171')
    + '<div style="flex:1;min-width:70px;background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));border-radius:6px;height:8px;"><div style="width:' + pct + '%;height:100%;background:linear-gradient(90deg,#10b981,#4ade80);border-radius:6px;transition:width 0.3s;"></div></div>'
    + '<span style="font-size:0.8rem;color:var(--sp-c-94a3b8,#94a3b8);font-weight:700;">' + pct + '%</span>'
    + ((present > 0 || confirmed > 0) ? '<button onclick="window._resetCheckIn(\'' + tIdS + '\')" style="background:rgba(239,68,68,0.1);color:var(--sp-c-f87171,#f87171);border:1px solid rgba(239,68,68,0.2);padding:4px 12px;border-radius:8px;font-size:0.75rem;font-weight:600;cursor:pointer;">Limpar</button>' : '')
    + '</div>';
};

// O botão Editar existe no HTML da ficha, então a porta dele precisa existir
// antes de renderTournaments() (e não somente depois que uma rotina interna de
// renderização for executada). Em carga direta da ficha essa rotina não roda e
// o clique ficava sem função, embora o botão estivesse visível.
if (typeof window.openEditModal !== 'function') {
    window['openEditModal'] = function (id) {
        var garantir = window._garanteModal;
        if (typeof garantir === 'function') {
            try { garantir('modal-create-tournament'); } catch (e) {}
        }
        // A montagem só é necessária quando a porta de edição ainda não existe.
        // Não condicione a montagem à existência da própria função que ela cria.
        if (!window.openEditTournamentModal &&
            typeof window.setupCreateTournamentModal === 'function') {
            try { window.setupCreateTournamentModal(); } catch (e) {}
        }
        if (typeof window._openEditTournamentFresh === 'function') {
            try { return window._openEditTournamentFresh(id) === true; } catch (e) {
                if (typeof window._captureMessage === 'function') window._captureMessage('openEditModal: falha ao abrir editor', 'error');
            }
        }
        if (typeof window.showNotification === 'function') {
            window.showNotification('Não consegui abrir a edição', 'Atualize a página e tente de novo.', 'warning');
        }
        return false;
    };
}

window._respondRefereeInvite = async function(tournamentId, action) {
  if (action !== 'self-confirm' && action !== 'decline') return;
  var user = window.AppStore && window.AppStore.currentUser;
  if (!user || !user.uid || !window.FirestoreDB || !window.FirestoreDB.manageTournamentReferee) return;
  try {
    await window.FirestoreDB.manageTournamentReferee(tournamentId, action, user.uid);
    if (typeof window.showNotification === 'function') window.showNotification('Arbitragem', action === 'decline' ? 'Convite recusado.' : 'Convite aceito.', 'success');
    var container = document.getElementById('view-container');
    if (container) renderTournaments(container, tournamentId);
  } catch (error) {
    if (typeof window.showNotification === 'function') window.showNotification('Arbitragem', (error && error.message) || 'Não foi possível responder ao convite.', 'error');
  }
};

var _canonicalDetailRecovery = {};
function renderTournaments(container, tournamentId = null) {
    if (!window.AppStore) return;
    /* ⛔ Detalhe e chave não podem usar outra coleção ou exibir o espelho
     * `inscritos` enquanto registrations ainda não foi comprovada. */
    if (tournamentId) {
      var _tRoster = window._findTournamentById && window._findTournamentById(tournamentId);
      if (_tRoster && _tRoster.canonicalRegistrationMigration && _tRoster.canonicalRegistrationMigration.fingerprint &&
          (!window._elencoCanonicoAtual || !window._elencoCanonicoAtual(_tRoster))) {
        var _recovery = _canonicalDetailRecovery[tournamentId] || (_canonicalDetailRecovery[tournamentId] = { pending: false, failed: false });
        if (!_recovery.pending && !_recovery.failed && typeof window._ensureTournamentLoaded === 'function') {
          _recovery.pending = true;
          setTimeout(function () {
            window._ensureTournamentLoaded(tournamentId, function (loaded) {
              _recovery.pending = false;
              var current = window._findTournamentById && window._findTournamentById(tournamentId);
              if (loaded && current && window._elencoCanonicoAtual && window._elencoCanonicoAtual(current)) {
                delete _canonicalDetailRecovery[tournamentId];
              } else {
                _recovery.failed = true;
              }
              if (container && container.isConnected) renderTournaments(container, tournamentId);
            }, true);
          }, 0);
        }
        var _canonicalFailed = typeof window._estadoDasPartes === 'function' &&
          window._estadoDasPartes(_tRoster) === 'erro' || _recovery.failed;
        container.innerHTML = '<div class="card" role="status" style="padding:1.5rem;text-align:center;">' +
          (_canonicalFailed ? 'Não foi possível carregar o torneio. <button type="button" class="btn" data-canonical-retry>Tentar novamente</button>' : 'Carregando…') + '</div>';
        if (_canonicalFailed) {
          var _retryButton = container.querySelector('[data-canonical-retry]');
          if (_retryButton) _retryButton.onclick = function () {
            delete _canonicalDetailRecovery[tournamentId];
            renderTournaments(container, tournamentId);
          };
        }
        return;
      }
      if (_canonicalDetailRecovery[tournamentId]) delete _canonicalDetailRecovery[tournamentId];
    }
    if (window._autoKeepScroll) window._autoKeepScroll(); // v2.8.82: re-render por ação não pula scroll
    // Clear one-time check flags for OTHER tournaments (keep current)
    if (tournamentId) {
        var _curKey = '_tournChecks_' + tournamentId;
        Object.keys(window).forEach(function(k) {
            if (k.indexOf('_tournChecks_') === 0 && k !== _curKey) delete window[k];
        });
    }
    var _t = window._t || function(k) { return k; };

    // v2.4.13: se o perfil ainda não terminou de carregar, o botão de inscrição
    // renderiza como "⏳ Carregando…" desabilitado (gate _profileReady abaixo).
    // venues/dashboard/auth re-renderizam ao evento scoreplace:profile-loaded —
    // a view de torneio NÃO escutava, então o botão ficava travado em "Carregando…"
    // ("fica processando e não inscreve") até um snapshot não-relacionado disparar
    // _softRefreshView. Sob carga (torneio com muitos inscritos satura as reads e
    // atrasa o loadUserProfile), essa janela pode ser longa. Listener one-shot +
    // safety-net espelham o padrão canônico do venues.js (v0.17.3).
    var _cuTourn = window.AppStore && window.AppStore.currentUser;
    if (_cuTourn && _cuTourn._profileLoaded !== true && !window._tournWaitingForProfile) {
      window._tournWaitingForProfile = true;
      var _onTournProfile = function() {
        window._tournWaitingForProfile = false;
        var _h = window.location.hash || '';
        if (_h.indexOf('#tournaments') === 0) {
          try { if (typeof window._softRefreshView === 'function') window._softRefreshView(); } catch (e) {}
        }
      };
      document.addEventListener('scoreplace:profile-loaded', _onTournProfile, { once: true });
      setTimeout(function() {
        if (window._tournWaitingForProfile) {
          window._tournWaitingForProfile = false;
          var _h = window.location.hash || '';
          if (_h.indexOf('#tournaments') === 0) {
            try { if (typeof window._softRefreshView === 'function') window._softRefreshView(); } catch (e) {}
          }
        }
      }, 5000);
    }

    let visible = window.AppStore.getVisibleTournaments() || [];

    // ── Drag-drop para formar duplas na seção "Sem Dupla" ─────────────────
    window._duplaDragStart = function(evt, uidOrName, tId) {
        evt.dataTransfer.setData('text/plain', JSON.stringify({ uidOrName: uidOrName, tId: tId }));
        evt.dataTransfer.effectAllowed = 'move';
        // v2.7.89: guarda onde o card foi pego (centra a seção compacta nesse ponto).
        window._spDragPickY = (typeof evt.clientY === 'number' && evt.clientY > 0) ? evt.clientY : (window.innerHeight / 2);
        // Ao formar dupla, os demais cards não podem trocar de posição no meio do
        // gesto: isso faz o alvo parecer escapar. O card de origem vira só um
        // fantasma invisível, preservando exatamente seu espaço na grade.
        setTimeout(function () {
          if (document.body) document.body.classList.add('sp-dupla-drag');
          if (window._markDragSource) window._markDragSource(evt.target);
        }, 0);
        // v2.8.50: TAMBÉM popular _participantDragData + ativar a vaga de co-organização.
        // Sem isto, arrastar um card "Sem dupla" pra vaga de co-org lia null e "nada
        // acontecia" (só _duplaDragData era setado, que serve pra parear, não pra co-org).
        try {
          var _td = (window.AppStore && window.AppStore.tournaments || []).find(function(x){ return String(x.id) === String(tId); });
          var _pd = null;
          if (_td && Array.isArray(_td.participants)) {
            _pd = _td.participants.find(function(p){
              if (!p || typeof p !== 'object') return false;
              return !!(p.uid && p.uid === uidOrName);
            });
          }
          window._participantDragData = (_pd && typeof _pd === 'object') ? _pd : { displayName: uidOrName, name: uidOrName };
          if (window._setOrgDropActive) window._setOrgDropActive(true);
        } catch (e) {}
    };

    window._duplaDropOn = function(evt, targetUidOrName, tId) {
        var raw = evt.dataTransfer.getData('text/plain');
        if (!raw) return;
        var data;
        try { data = JSON.parse(raw); } catch(e) { return; }
        var sourceUidOrName = data.uidOrName;
        if (!sourceUidOrName || sourceUidOrName === targetUidOrName) return;

        var t = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tId); });
        if (!t) return;
        var arr = Array.isArray(t.participants) ? t.participants : [];

        function findP(identity) {
            // O arraste recebe UID ou manualParticipantId; nome é só leitura.
            return arr.findIndex(function(p) {
                return typeof p === 'object' && p && (p.uid === identity || p.manualParticipantId === identity);
            });
        }

        var i1 = findP(sourceUidOrName);
        var i2 = findP(targetUidOrName);
        if (i1 === -1 || i2 === -1 || i1 === i2) return;

        var p1 = arr[i1], p2 = arr[i2];
        var name1 = typeof p1 === 'string' ? p1 : (p1.displayName || p1.name || '');
        var name2 = typeof p2 === 'string' ? p2 : (p2.displayName || p2.name || '');
        if (!name1 || !name2 || name1.includes('/') || name2.includes('/')) return;

        var uid1 = typeof p1 === 'object' ? (p1.uid || '') : '';
        var uid2 = typeof p2 === 'object' ? (p2.uid || '') : '';
        var manualParticipantId1 = typeof p1 === 'object' ? (p1.manualParticipantId || '') : '';
        var manualParticipantId2 = typeof p2 === 'object' ? (p2.manualParticipantId || '') : '';

        var isOrg = window._souOrganizador(t);

        // ── v2.7.78: CANONIZADO — mesmo fluxo do drag de card (handleDropTeam).
        //    Organizador → overlay (🔵 Formar equipe / 🔴 Mesclar / Cancelar);
        //    participante → pareia a si mesmo (convite com aceite). Sem confirm
        //    avulso "Formar dupla?" que destoava do resto.
        var _hasMatchesDD = (Array.isArray(t.matches) && t.matches.length) ||
                            (Array.isArray(t.rounds) && t.rounds.length) ||
                            (Array.isArray(t.groups) && t.groups.length);
        if (isOrg && t.manualPairing !== 'athletes_only') {
            if (typeof window._showDropChoiceOverlay === 'function') {
                window._showDropChoiceOverlay({
                    tId: tId,
                    sourceName: name1, sourceUid: uid1, sourceManualParticipantId: manualParticipantId1,
                    targetName: name2, targetUid: uid2, targetManualParticipantId: manualParticipantId2,
                    ruleAllowsTeam: (parseInt(t.teamSize || 1, 10) >= 2) ||
                        (typeof window._isTeamEnrollMode === 'function' && window._isTeamEnrollMode(t.enrollmentMode || t.enrollment)),
                    drawDone: !!_hasMatchesDD || t.status === 'started' || t.status === 'in_progress',
                    canMerge: (!!uid1) !== (!!uid2)
                });
            }
            return;
        }
        // Participante: pareia A SI MESMO (convite pendente que o parceiro aceita).
        if (typeof window._participantSelfPair === 'function') window._participantSelfPair(tId, name1, uid1, name2, uid2);
    };

    // v2.7.85: _formDuplaByUids / _pairErrorMsg / _acceptPairRequest / _cancelPairRequest
    // foram movidos pra ESCOPO DE MÓDULO (logo antes de renderTournaments) — antes só
    // existiam DEPOIS de abrir um torneio (eram atribuídos dentro de renderTournaments),
    // então o botão Confirmar/Cancelar no DASHBOARD quebrava. Agora estão no load.

    // _splitDupla foi movido pra ESCOPO DE MÓDULO (v1.3.x) — ver logo antes de _pairErrorMsg.

    // Inscrever solo em torneio de duplas (sem parceiro definido) — mantido para compat
    window._enrollSoloInDoubles = function(tId) {
        var mod = document.getElementById('team-enroll-modal-' + tId);
        if (mod) mod.style.display = 'none';
        if (typeof window._doEnrollCurrentUser === 'function') {
            window._doEnrollCurrentUser(tId, null);
        }
    };

    // _showPartnerPicker removido — duplas agora são formadas pelo
    // arrastar e soltar na seção "Sem Dupla" do torneio (v1.8.81)
    window._showPartnerPicker = function(tId) { /* removido */ };

    // ── _autoMoveSoloToWaitlist / _autoMoveAbsentToStandby / _isParticipantPresent /
    //    _moveAbsentToWaitlistForPresentDraw MOVERAM-SE para js/views/draw-decisions.js
    //    (v1.2.29): são mutadores puros do elenco que o SORTEIO usa, e o sorteio roda na
    //    CF — que carrega draw-decisions.js vendorado, mas não esta view. Ver
    //    docs/sorteio-ciclo-decisoes.md. As chamadas seguem iguais (window._x).

    // v2.2.39: diálogo de escolha do modo de sorteio quando as inscrições
    // seguem ABERTAS após o sorteio. Organizador escolhe entre sortear com
    // todos (antes da chamada) ou garantir o sorteio só entre os presentes.
    window._showPresenceDrawChoice = function(tId, startDraw, opts) {
        opts = opts || {};
        var t = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tId); });
        if (!t) return;
        var formedOpening=window._hasFormedOpening(t);
        if (formedOpening) { if (typeof startDraw === 'function') startDraw(); return; }
        // v2.8.4: Liga/Pontos Corridos NÃO tem chamada/presença — é multi-dia, normalmente
        // auto-draw, ninguém "presente". O sorteio é entre TODOS OS ATIVOS (ligaActive) e
        // quem não fecha grupo de 4 (Rei/Rainha) vai pra lista de espera (o motor de rodada
        // já faz isso). O diálogo "Sortear com todos / Só entre os presentes" só faz sentido
        // em torneio PRESENCIAL de 1 dia (Eliminatórias / Fase de Grupos). Pular pra Liga.
        if (window._faseCorrenteDispensaPresencaNoSorteio && window._faseCorrenteDispensaPresencaNoSorteio(t)) { if (typeof startDraw === 'function') startDraw(); return; }
        var existing = document.getElementById('presence-draw-choice');
        if (existing) existing.remove();
        var dialog = document.createElement('div');
        dialog.id = 'presence-draw-choice';
        dialog.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;z-index:100010;';
        // v3.0.x: o modo vira SELEÇÃO (não dispara no clique); só o botão "Sortear"
        // (verde, no topo, ao lado de Cancelar) confirma. Antes "Sortear com todos"
        // executava direto no clique — pedido: ter Cancelar/Confirmar explícito.
        var _optBase = 'text-align:left;width:100%;padding:13px 16px;font-size:0.92rem;border-radius:12px;cursor:pointer;line-height:1.4;transition:all .12s;';
        var _optStyle = function(sel) {
            return _optBase + (sel
                ? 'background:rgba(34,197,94,0.14);border:2px solid #22c55e;color:var(--text-bright,#f1f5f9);font-weight:700;'
                : 'background:var(--sp-g-255-255-255-004,rgba(255,255,255,0.04));border:2px solid var(--sp-b-255-255-255-012,rgba(255,255,255,0.12));color:var(--text-main);font-weight:600;');
        };
        var _radio = function(sel) {
            return '<span style="display:inline-block;width:14px;height:14px;border-radius:50%;border:2px solid ' + window._spCor((sel ? '#22c55e' : 'var(--text-muted)'), 'borda') + ';background:' + window._spCor((sel ? '#22c55e' : 'transparent'), 'background') + ';margin-right:8px;vertical-align:-2px;box-shadow:' + (sel ? 'inset 0 0 0 2px var(--surface-color)' : 'none') + ';"></span>';
        };
        dialog.innerHTML =
            '<div style="background:var(--surface-color);border:1px solid var(--border-color);border-radius:16px;max-width:460px;width:90%;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,0.5);">' +
              '<div style="background:rgba(59,130,246,0.1);border-bottom:1px solid var(--border-color);padding:1rem 1.25rem;display:flex;align-items:center;gap:12px;">' +
                '<span style="font-size:1.8rem;">🎲</span>' +
                '<div style="font-size:1.1rem;font-weight:700;color:var(--text-color);">Como deseja sortear?</div>' +
              '</div>' +
              // Cancelar / Sortear NO TOPO (padrão dos outros diálogos)
              '<div style="display:flex;gap:10px;padding:1rem 1.25rem 0.5rem;">' +
                '<button id="pdc-cancel" style="flex:1;padding:12px;border-radius:12px;border:none;background:#dc2626;color:#fff;font-weight:700;font-size:0.92rem;cursor:pointer;">✕ Cancelar</button>' +
                '<button id="pdc-confirm" style="flex:2;padding:12px;border-radius:12px;border:none;background:linear-gradient(135deg,#16a34a,#22c55e);color:#fff;font-weight:800;font-size:0.92rem;cursor:pointer;box-shadow:0 6px 18px rgba(34,197,94,0.35);">✓ Confirmar</button>' +
              '</div>' +
              '<div style="padding:0.25rem 1.25rem 0.5rem;color:var(--text-muted);font-size:0.88rem;line-height:1.5;">' + (opts.lateMode ? 'As inscrições continuarão <b>abertas</b> após o sorteio. ' : (opts.closeOnDraw ? 'As inscrições serão <b>encerradas</b> com o sorteio. ' : '')) + 'Escolha como montar a chave:</div>' +
              '<div style="padding:0.25rem 1.25rem 1.25rem;display:flex;flex-direction:column;gap:10px;">' +
                '<button id="pdc-opt-all" data-mode="all" style="' + _optStyle(true) + '">' +
                  _radio(true) + '🎲 Sortear com todos<br><span style="font-weight:400;font-size:0.82rem;color:var(--text-muted);">Inclui todos os inscritos, presentes ou não (antes da chamada).</span>' +
                '</button>' +
                '<button id="pdc-opt-present" data-mode="present" style="' + _optStyle(false) + '">' +
                  _radio(false) + '✅ Só entre os presentes<br><span style="font-weight:400;font-size:0.82rem;color:var(--text-muted);">Ausentes vão para a lista de espera (podem substituir W.O. ou entrar depois).</span>' +
                '</button>' +
              '</div>' +
            '</div>';
        document.body.appendChild(dialog);
        var close = function() { dialog.remove(); }; // confirmar fecha e SEGUE o sorteio (botão fica "Sorteando…")
        // v1.3.85: CANCELAR restaura o botão "Sortear" (tira o cinza "Sorteando…"). Agora que a
        // presença é a 1ª pergunta de TODO presencial, cancelar aqui é o caminho comum de desistir.
        var _cancelClose = function() { dialog.remove(); if (typeof window._drawBtnDone === 'function') window._drawBtnDone(); };
        var _pdcMode = 'all';
        var _optAll = dialog.querySelector('#pdc-opt-all');
        var _optPresent = dialog.querySelector('#pdc-opt-present');
        var _paintOpts = function() {
            _optAll.setAttribute('style', _optStyle(_pdcMode === 'all'));
            _optAll.innerHTML = _radio(_pdcMode === 'all') + '🎲 Sortear com todos<br><span style="font-weight:400;font-size:0.82rem;color:var(--text-muted);">Inclui todos os inscritos, presentes ou não (antes da chamada).</span>';
            _optPresent.setAttribute('style', _optStyle(_pdcMode === 'present'));
            _optPresent.innerHTML = _radio(_pdcMode === 'present') + '✅ Só entre os presentes<br><span style="font-weight:400;font-size:0.82rem;color:var(--text-muted);">Ausentes vão para a lista de espera (podem substituir W.O. ou entrar depois).</span>';
        };
        _optAll.addEventListener('click', function() { _pdcMode = 'all'; _paintOpts(); });
        _optPresent.addEventListener('click', function() { _pdcMode = 'present'; _paintOpts(); });
        dialog.querySelector('#pdc-cancel').addEventListener('click', _cancelClose);
        dialog.querySelector('#pdc-confirm').addEventListener('click', function() {
            if (_pdcMode === 'all') {
                // v1.3.158 (dono): "sortear entre todos ... a presença deve ser IGNORADA e todos
                // entram na chave". A escolha vira DECISÃO no pacote — sem isso o pacote ia vazio,
                // a CF não sabia de nada e a REGRA do move de ausentes filtrava assim mesmo.
                window._setDrawDecision(tId, { scope: 'all' });
                close();
                // v1.3.103 (dono): loader ENTRE a tela de presença e o próximo painel — sem isto o
                // usuário fica no limbo achando que nada acontece. Some sozinho quando o painel entra.
                if (typeof window._showLoading === 'function') window._showLoading('Processando…');
                startDraw();
                return;
            }
            // modo "só entre os presentes"
            var tt = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tId); });
            if (!tt) { close(); return; }
            var _nm = function(p) { return typeof p === 'string' ? p : (p && (p.displayName || p.name) || ''); };
            var parts = Array.isArray(tt.participants) ? tt.participants : [];
            // ENTRADA, não rótulo — a presença é dos uids dos slots (ver _entryIsPresent).
            var presentCount = parts.filter(function(p) { return window._isParticipantPresent(tt, p); }).length;
            if (presentCount < 2) {
                if (typeof showNotification !== 'undefined') {
                    showNotification('⚠️ Poucos presentes', 'Marque pelo menos 2 participantes presentes (check-in) antes de sortear só entre os presentes.', 'warning');
                }
                return; // mantém o diálogo aberto pra ajustar a escolha
            }
            // v1.3.91 (dono, "sorteou entre todos apesar de escolher só entre os presentes"): grava a
            // DECISÃO scope:'present' no pacote da CF. Antes o present-only vivia SÓ do move client-side +
            // persist — a CF não sabia que era present-only, então se o move não propagasse a tempo (ou o
            // onSnapshot devolvesse os ausentes), a CF sorteava TODOS. Agora a CF RE-aplica present-only no
            // doc fresco (_applyDrawDecisions → _moveAbsentToWaitlistForPresentDraw, já vendorado) usando o
            // checkedIn persistido → autoridade no servidor, o move client-side vira só feedback imediato.
            window._setDrawDecision(tId, { scope: 'present' }); // v1.3.93: mapa por tId (sobrevive ao onSnapshot do persist do move) → a CF SEMPRE recebe scope:'present'
            var moved = window._moveAbsentToWaitlistForPresentDraw(tt);
            close();
            // v1.3.103 (dono): loader DURANTE o save async (mutate) até o próximo painel entrar —
            // era AQUI o limbo ("parece que não vai acontecer nada"). Some sozinho quando o painel entra.
            if (typeof window._showLoading === 'function') window._showLoading('Processando…');
            var proceed = function() {
                if (moved > 0 && typeof showNotification !== 'undefined') {
                    showNotification('✅ Sorteio entre presentes', moved + ' ausente(s) enviado(s) para a lista de espera.', 'info');
                }
                startDraw();
            };
            // v1.3.x (migração→CF): NÃO persiste mais o move aqui. A decisão `scope:'present'`
            // viaja no pacote (setado acima) e a CF RE-aplica _moveAbsentToWaitlistForPresentDraw
            // sobre o roster ORIGINAL restaurado no despacho (usando o checkedIn persistido). O
            // move local acima é só preview/feedback. Elimina o mutate client-side do sorteio.
            proceed();
        });
    };

    // v4.0.100: skipGates = re-entrada (ex.: o painel sem-dupla resolveu e re-chama o
    // handler) — PULA o gate "Encerrar Inscrições?" / escolha de presença, que já foram
    // mostrados na 1ª passada. Sem isso, o diálogo aparecia 2× (Sortear + confirmar espera).
    window._handleSortearClick = function (tId, isAberto, skipGates) {
        window._lastActiveTournamentId = tId;
        // v1.3.93: um NOVO Sortear (não re-entrada de painel) começa com decisões LIMPAS — senão
        // um scope='present'/solo/p2 de uma tentativa anterior (cancelada) contaminaria esta.
        if (!skipGates && window._clearDrawDecisions) window._clearDrawDecisions(tId);
        if (window._dtrace) window._dtrace('handleSortear', { skipGates: !!skipGates, isAberto: !!isAberto });
        // v1.3.x: SNAPSHOT PRISTINO no topo — ANTES de QUALQUER gate/move. A base do Cancelar
        // (_cancelDrawResolution) e do restore-antes-do-despacho. Antes o snapshot era tirado só
        // em _startDraw, DEPOIS do move "só entre os presentes" (que joga ausentes p/ espera) →
        // Cancelar restaurava o estado JÁ-MOVIDO (ausentes sumiam). Agora é pré-tudo: Cancelar
        // volta EXATAMENTE ao estado de antes de clicar em Sortear. Só na 1ª entrada (!skipGates).
        if (!skipGates) {
            try {
                var _t0 = window._findTournamentById(tId);
                if (_t0) {
                    window._drawPrepSnapshots = window._drawPrepSnapshots || {};
                    window._drawPrepSnapshots[String(tId)] = JSON.parse(JSON.stringify({
                        participants: _t0.participants || [],
                        waitlist: _t0.waitlist || [],
                        standbyParticipants: _t0.standbyParticipants || [],
                        monarchWaitlist: _t0.monarchWaitlist || {},
                        teamOrigins: _t0.teamOrigins || {}
                    }));
                }
            } catch (_eSnap0) {}
        }
        var _startDraw = function() {
            if (window._dtrace) window._dtrace('startDraw');
            // v4.0.88: "carregando…" enquanto o sorteio processa (save async + diagnóstico)
            // até a tela de resultado (sem-dupla / resto / pow2 / chave) chegar. Some sozinho
            // via MutationObserver/hashchange (ver _showLoading no store.js).
            if (typeof window._showLoading === 'function') window._showLoading('Preparando sorteio…');
            // Auto-mover solos para waitlist em torneios de duplas
            var t = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tId); });
            // v4.5.6: SNAPSHOT do elenco no INÍCIO do ciclo de decisões do sorteio (sem-dupla /
            // pow2 / standby movem o elenco EM MEMÓRIA). Guardado FORA do doc (map por tId) → não
            // persiste. Cancelar QUALQUER painel antes do sorteio efetivo restaura isto (ver
            // _cancelDrawResolution) → as decisões são reavaliadas do zero no próximo Sortear
            // (pedido do dono). Só na 1ª entrada: re-entradas via _soloResolved não re-snapshotam;
            // o snapshot é DESCARTADO quando o sorteio efetiva (generateDrawFunction) ou no reset.
            // v1.3.x: NÃO sobrescreve o snapshot pristino já tirado no topo de _handleSortearClick
            // (senão voltaria a capturar o estado pós-move "só presentes"). Só cria se não existe.
            if (t && !t._soloResolved && !(window._drawPrepSnapshots && window._drawPrepSnapshots[String(tId)])) {
                try {
                    window._drawPrepSnapshots = window._drawPrepSnapshots || {};
                    window._drawPrepSnapshots[String(tId)] = JSON.parse(JSON.stringify({
                        participants: t.participants || [],
                        waitlist: t.waitlist || [],
                        standbyParticipants: t.standbyParticipants || [],
                        monarchWaitlist: t.monarchWaitlist || {},
                        teamOrigins: t.teamOrigins || {}
                    }));
                } catch (_eSnap) {}
            }
            // v4.0.53: solos sem dupla → resolução CONSCIENTE antes do sorteio
            // (Ajuste manual / Lista de espera / Exclusão), em vez de mover pra
            // waitlist em silêncio. One-shot: o painel seta _soloResolved e re-chama
            // este handler; aqui consumimos a flag e seguimos o sorteio.
            if (t && t._soloResolved) {
                delete t._soloResolved;
            } else if (t) {
                var _eMode = t.enrollmentMode || t.enrollment || 'individual';
                var _tSz = parseInt(t.teamSize) || 1;
                if (window._isTeamEnrollMode(_eMode) && _tSz === 2 &&
                    typeof window._listSoloEntries === 'function' && typeof window._showSoloResolutionPanel === 'function' &&
                    window._listSoloEntries(t).length > 0) {
                    window._showSoloResolutionPanel(tId, isAberto);
                    return;
                }
            }
            // v2.1.64: modo "Times Montados" SEM nenhum time formado (ex.: só
            // jogadores individuais). Não adianta abrir o painel de potência de 2
            // (que mostraria "0 times"). Avisa que os times precisam ser montados
            // (pelo organizador ou pelos participantes) e leva pra edição do Modo
            // de Inscrição. Intercepta ANTES de mover solos pra lista de espera.
            if (t) {
                var _enrM = t.enrollmentMode || t.enrollment || 'individual';
                if ((_enrM === 'time' || _enrM === 'teams') && typeof window._diagnoseAll === 'function') {
                    var _diagTeams = window._diagnoseAll(t);
                    // v4.4.x: só dispara quando NÃO há NENHUM time formado (pow2 mostraria
                    // "0 times"). Se já existem times formados, os avulsos são resolvidos pelo
                    // painel sem-dupla (_showSoloResolutionPanel, acima) → lista de espera /
                    // exclusão / ajuste manual; depois disso o sorteio segue pra resolução de
                    // pow2 com os times que sobraram. Antes o gate também disparava com
                    // `individuals > 0`, o que fazia a tela "Falta montar os times" voltar em
                    // loop mesmo depois do organizador mandar os sem-dupla pra espera.
                    if (_diagTeams.preFormedTeams === 0) {
                        if (typeof window._warnTeamsNotFormed === 'function') { window._warnTeamsNotFormed(tId); return; }
                    }
                }
            }
            // Sem dupla e ausentes são tratados por drawRound no documento fresco.
            // A tela só conduz as escolhas; ela não antecipa mutações no seu snapshot.
            // Ausentes são removidos dentro de drawRound, no documento fresco e
            // na mesma transação que cria a chave. Não há cópia local a reconciliar.
            var _continueDraw = function() {
                if (window._dtrace) window._dtrace('continueDraw');
                try {
                    if (typeof window.showUnifiedResolutionPanel === 'function') {
                        window.showUnifiedResolutionPanel(tId);
                    } else if (typeof window.showFinalReviewPanel === 'function') {
                        window.showFinalReviewPanel(tId);
                    } else if (window._dtrace) { window._dtrace('continueDraw:NO-PANEL-FN'); }
                } catch (_eCont) {
                    if (window._dtrace) window._dtrace('continueDraw:THREW', { msg: String(_eCont && _eCont.message || _eCont) });
                    throw _eCont;
                }
            };
            // v1.6.40: o gênero de quem joga vem do PERFIL e o motor lê `p.gender` do
            // INSCRITO — no servidor (CF autoDraw) não existe perfil pra consultar. Sem
            // hidratar antes, o "equilibrado" não equilibra NADA (medido no Confra: 105
            // inscritos, gênero conhecido de 4). Vale pra QUALQUER formato, inclusive Liga
            // (onde a tela de duplas não aparece, mas o espalhamento nos grupos existe).
            var _doGenderThenDraw = function() {
                var _abrirTela = function () {
                    if (typeof window._maybeShowGenderDrawDialog === 'function' &&
                        window._maybeShowGenderDrawDialog(tId, _continueDraw)) return;
                    _continueDraw();
                };
                if (typeof window._hydrateParticipantGenders !== 'function') { _abrirTela(); return; }
                Promise.resolve(window._hydrateParticipantGenders(window._findTournamentById(tId)))
                    .then(_abrirTela).catch(_abrirTela);
            };
            // v2.1.20: em duplas mistas com sorteio livre (sem categoria masc/fem),
            // mostra o diálogo de gênero + modo (livre/equilibrado) antes do sorteio.
            // (a hidratação de gênero acontece dentro de _doGenderThenDraw)
            _doGenderThenDraw();
        };
        // v2.1.2: se "Fechadas" está OFF (lateEnrollment 'standby'/'expand'), o
        // SORTEIO não encerra as inscrições — elas seguem abertas. Não mostra o
        // diálogo "encerrar prematuramente"; sorteia direto SEM setar 'closed'.
        var _tSort = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tId); });
        var _leSort = _tSort ? (window._effectiveLateEnrollment ? window._effectiveLateEnrollment(_tSort) : _tSort.lateEnrollment) : null;
        var _lateMode = !!(_tSort && (_leSort === 'standby' || _leSort === 'expand'));
        // v4.5.9: o gate dispara SEMPRE que as inscrições NÃO estão formalmente fechadas
        // (status !== 'closed'), não só quando `isAberto` — que fica false quando o PRAZO
        // já venceu mesmo com o torneio ainda aberto. Pedido do dono: "com as inscrições
        // abertas, clicar Sortear deve SEMPRE avisar e perguntar se quer encerrar as
        // inscrições e realizar sorteio antecipado (cancelar/confirmar)". Só status=='closed'
        // (inscrições já encerradas pelo organizador) pula direto pro sorteio.
        var _inscricoesAbertas = !!(_tSort && (_tSort.status !== 'closed' || _tSort._autoClosedByDeadline));
        var _isLigaSort = !!(window._faseCorrenteDispensaPresencaNoSorteio && _tSort && window._faseCorrenteDispensaPresencaNoSorteio(_tSort));
        var _teamDrawCfg = window.ScoreplaceTeamCompetition && window.ScoreplaceTeamCompetition.configurationForTournament
            ? window.ScoreplaceTeamCompetition.configurationForTournament(_tSort)
            : (_tSort && (_tSort.teamCompetition || ((_tSort.phases || [])[0] || {}).teamCompetition));
        if (window._dtrace) window._dtrace('gate', { skipGates: !!skipGates, abertas: !!_inscricoesAbertas, lateMode: !!_lateMode, liga: !!_isLigaSort });
        // Competição por times tem QUATRO decisões obrigatórias: escopo (todos/presentes),
        // estruturado/livre, dias+ordem das categorias e prioridade das quadras. Elas são uma
        // única tela e antecedem qualquer painel ou chamada do sorteio — nunca uma pergunta de
        // presença isolada seguida de defaults silenciosos.
        if (!skipGates && _teamDrawCfg && _teamDrawCfg.enabled === true && typeof window._showTeamCompetitionDrawReview === 'function') {
            var _closeTeamDraw = _inscricoesAbertas && !_lateMode;
            var _teamPanelOpened = false;
            try {
                _teamPanelOpened = window._showTeamCompetitionDrawReview(tId, {
                    includePresenceChoice: !_isLigaSort,
                    onCancel: function () { if (typeof window._drawBtnDone === 'function') window._drawBtnDone(); },
                    onReady: function (choice) {
                        var scope = choice && choice.scope === 'present' ? 'present' : 'all';
                        if (window._setDrawDecision) window._setDrawDecision(tId, { scope:scope });
                        if (scope === 'present') {
                            var current = window._findTournamentById ? window._findTournamentById(tId) : _tSort;
                            var moved = current && window._moveAbsentToWaitlistForPresentDraw ? window._moveAbsentToWaitlistForPresentDraw(current) : 0;
                            if (moved > 0 && typeof showNotification !== 'undefined') showNotification('Sorteio entre presentes', moved + ' ausente(s) irão para a lista de espera.', 'info');
                        }
                        var proceed = function () { _startDraw(); };
                        if (!_closeTeamDraw) { proceed(); return; }
                        if (typeof window._setTournamentEnrollmentStatus !== 'function') { if (typeof window._drawBtnDone === 'function') window._drawBtnDone(); return; }
                        window._setTournamentEnrollmentStatus(tId, 'close', { forDraw:true }).then(function (saved) { if (saved && saved.changed !== false) proceed(); else if (typeof window._drawBtnDone === 'function') window._drawBtnDone(); });
                    }
                });
            } catch (_teamReviewError) {
                if (window._dtrace) window._dtrace('gate:teamDrawReview:error', { message: String(_teamReviewError && _teamReviewError.message || _teamReviewError) });
            }
            if (_teamPanelOpened) return;
            // A configuração de competição por times exige esta tela; não é
            // permitido cair no fluxo genérico ou parecer que o clique funcionou.
            if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
            if (typeof showNotification === 'function') showNotification('Configuração do sorteio indisponível', 'Não foi possível abrir a tela obrigatória de modo, categorias e quadras. Recarregue a página e tente novamente.', 'error');
            return;
        }
        // v1.3.85 (dono): a pergunta "sortear entre os PRESENTES ou entre TODOS" é a PRIMEIRA do
        // fluxo canônico de QUALQUER torneio PRESENCIAL (não-Liga), independente de lateMode. Num
        // torneio de 1 dia, incluir ausentes na chave frequentemente INVIABILIZA o torneio (vira
        // W.O.) — por isso a escolha vem ANTES de sem-dupla/gênero/numérica. Se as inscrições estão
        // abertas e NÃO é lateMode, confirmar a presença ENCERRA as inscrições (absorve o antigo
        // confirm "Encerrar Inscrições?"). Liga (multi-dia, sem chamada) e re-entrada (skipGates)
        // pulam. Ver [[project_presence_draw_choice]], ciclo canônico em docs/sorteio-ciclo-decisoes.md.
        if (!skipGates && !_isLigaSort) {
            if (window._dtrace) window._dtrace('gate:presenceChoice');
            var _closeOnDraw = _inscricoesAbertas && !_lateMode;
            var _afterPresence = function () {
                if (!_closeOnDraw) { _startDraw(); return; }
                if (typeof window._setTournamentEnrollmentStatus !== 'function') return;
                window._setTournamentEnrollmentStatus(tId, 'close', { forDraw: true }).then(function(saved) { if (saved && saved.changed !== false) _startDraw(); });
            };
            window._showPresenceDrawChoice(tId, _afterPresence, { lateMode: _lateMode, closeOnDraw: _closeOnDraw, enrollmentClosed: !_inscricoesAbertas });
            return;
        }
        // Liga (ou re-entrada skipGates): sem escolha de presença. Liga aberta ainda pergunta
        // "encerrar inscrições?" (comportamento antigo preservado).
        if (!skipGates && _inscricoesAbertas) {
            showConfirmDialog(
                _t('org.closeRegConfirmTitle'),
                _t('org.closeRegConfirmMsg'),
                () => {
                    if (typeof window._setTournamentEnrollmentStatus !== 'function') return;
                    window._setTournamentEnrollmentStatus(tId, 'close', { forDraw: true }).then(function(saved) { if (saved && saved.changed !== false) _startDraw(); });
                },
                function() { if (typeof window._drawBtnDone === 'function') window._drawBtnDone(); },
                { type: 'warning', confirmText: _t('btn.finishAndDraw'), cancelText: _t('btn.keepOpen') }
            );
        } else {
            _startDraw();
        }
    };

    if (!window.inviteModalSetupDone) {
        window.openInviteModal = function (id) {
            const mod = document.getElementById('invite-modal-' + id);
            if (mod) {
                mod.style.display = 'flex';
                // Force scroll to top of modal overlay and inner content
                requestAnimationFrame(function() {
                    mod.scrollTop = 0;
                    var children = mod.children;
                    for (var i = 0; i < children.length; i++) children[i].scrollTop = 0;
                });
            }
        };
        window.closeInviteModal = function (id) {
            const mod = document.getElementById('invite-modal-' + id);
            if (mod) mod.style.display = 'none';
        };

        // Convidar todos os amigos para o torneio (via notificação na plataforma)
        window._inviteFriendsToTournament = async function(tournamentId, inviteTextSafe) {
            var cu = window.AppStore.currentUser;
            if (!cu || !cu.uid) return;
            if (!cu.friends || cu.friends.length === 0) {
                if (typeof showNotification === 'function') {
                    showNotification(_t('tourn.noFriends'), _t('tourn.noFriendsMsg'), 'info');
                }
                return;
            }
            var myUid = cu.uid;
            var t = window.AppStore.tournaments.find(function(tour) { return String(tour.id) === String(tournamentId); });
            if (!t) return;

            var btn = document.getElementById('invite-friends-btn-' + tournamentId);
            var statusDiv = document.getElementById('invite-friends-status-' + tournamentId);
            if (btn) { btn.disabled = true; btn.style.opacity = '0.6'; btn.textContent = _t('tourn.sending'); }

            var inviteUrl = window._tournamentUrl(t.id) + '?ref=' + encodeURIComponent(myUid);
            var sent = 0;
            for (var i = 0; i < cu.friends.length; i++) {
                var friendUid = cu.friends[i];
                try {
                    // Convite não precisa baixar telefone ou e-mail de amigo. Nome/foto e
                    // preferências de aviso vivem no espelho; a entrega por e-mail é
                    // resolvida no servidor a partir do UID por `_sendUserNotification`.
                    var profile = await window.FirestoreDB.carregarPerfilPublico(friendUid);
                    if (!profile) continue;

                    // Check if already enrolled
                    var parts = Array.isArray(t.participants) ? t.participants : [];
                    var alreadyIn = parts.some(function(p) {
                        if (!p || typeof p !== 'object') return false;
                        if (String(p.uid || '') === String(friendUid) ||
                            String(p.p1Uid || '') === String(friendUid) ||
                            String(p.p2Uid || '') === String(friendUid)) return true;
                        return false;
                    });
                    if (alreadyIn) continue;

                    // A porta canônica decide plataforma/e-mail com as preferências do
                    // destinatário; o navegador entrega somente seu UID.
                    if (typeof window._sendUserNotification === 'function') {
                        await window._sendUserNotification(friendUid, {
                            type: 'tournament_invite',
                            fromUid: myUid,
                            fromName: cu.displayName || '',
                            tournamentId: String(t.id),
                            tournamentName: t.name || '',
                            message: _t('tourn.friendInvitedMsg', {name: cu.displayName || _t('tourn.aFriend'), tournament: t.name || ''}),
                            inviteUrl: inviteUrl,
                            createdAt: new Date().toISOString(),
                            read: false
                        });
                        sent++;
                    }
                } catch(e) {
                    window._warn('Error inviting friend', friendUid, e);
                }
            }

            // Update UI
            if (btn) { btn.disabled = false; btn.style.opacity = '1'; btn.innerHTML = '👥 Convites Enviados!'; }
            var statusParts = [];
            if (sent > 0) statusParts.push(sent + ' convite' + (sent !== 1 ? 's' : '') + ' enviado' + (sent !== 1 ? 's' : ''));
            var statusMsg = statusParts.length > 0 ? statusParts.join(', ') + '.' : _t('tourn.noInvitesSent');
            if (statusDiv) statusDiv.textContent = statusMsg;
            if (typeof showNotification !== 'undefined') {
                showNotification(_t('tourn.invitesSent'), statusMsg, 'success');
            }

        };
        window.switchInviteTab = function (btn, tabName, id) {
            const modal = btn.closest('.invite-modal-container');
            modal.querySelectorAll('.invite-tab-btn').forEach(b => {
                b.style.borderBottom = '1px solid var(--border-color)';
                b.style.color = 'var(--text-muted)';
                b.style.fontWeight = '500';
            });
            btn.style.borderBottom = '2px solid var(--text-bright)';
            btn.style.color = 'var(--text-bright)';
            btn.style.fontWeight = '700';
            modal.querySelectorAll('.invite-tab-content').forEach(c => c.style.display = 'none');
            const content = modal.querySelector('#tab-' + tabName + '-' + id);
            if (content) content.style.display = 'block';
        };
        window.inviteModalSetupDone = true;
    }

    if (!window.addPlaceholdersFunctionSetup) {
        // v2.1.28: botão de teste do organizador — cria N inscritos "placeholder".
        // Antes do sorteio: vão pra INSCRITOS. Depois do sorteio: vão pra LISTA DE
        // ESPERA (o pool de tardios), útil pra testar o fluxo de inscrição tardia.
        window.addPlaceholdersFunction = function (id) {
            var raw = prompt('➕ Placeholders\nQuantos inscritos placeholder deseja incluir?', '8');
            if (raw === null) return;
            var qtd = parseInt(raw, 10);
            if (isNaN(qtd) || qtd <= 0) { showNotification('Número inválido', 'Informe um número maior que zero.', 'warning'); return; }
            window._addPlaceholdersCore(id, qtd); // core definido no top-level do módulo (v4.0.90)
        };
        window.addPlaceholdersFunctionSetup = true;
    }

    if (!window.editModalSetupDone) {
        /* ⛔ 2.1.99 — O "✏️ EDITAR" DO CARD MORRIA CALADO.
         * Relato do dono (02/set/2026): _"o botao editar no card do torneio nao esta
         * funcionando"_. Medido em produção, em carga limpa: `openEditTournamentModal`
         * vinha `undefined`, o `typeof` abaixo ENGOLIA, e o clique não fazia nada —
         * sem erro no console, sem Sentry, sem nada.
         *
         * A CAUSA: `openEditTournamentModal` é definida DENTRO de
         * `setupCreateTournamentModal` (create-tournament.js), e a 2.0.84 tirou o
         * `#modal-create-tournament` do arranque — ele passa a nascer sob demanda, pela
         * porta única `_garanteModal` (js/ui.js). Enquanto ninguém abrisse "criar
         * torneio" naquela sessão, a função não existia. Quem tivesse aberto o criar
         * antes via o Editar funcionar; quem não, não — e é por isso que parecia
         * intermitente. (`_recalcDuration`, `_findTournamentById` e outras 176 nascem
         * no mesmo lugar; ver a nota de 2.0.84 em main.js.)
         *
         * ⛔ DUAS CORREÇÕES, e a segunda importa tanto quanto a primeira:
         *   1. MONTA o modal antes de chamar — pela porta única, não reimplementando;
         *   2. se ainda assim faltar, FALA. Um `typeof` que devolve silêncio transforma
         *      um botão quebrado em "às vezes não funciona", que é o relato mais caro
         *      de diagnosticar que existe. */
        window.openEditModal = function (id) {
            if (typeof window._garanteModal === 'function') {
                try { window._garanteModal('modal-create-tournament'); } catch (e) {}
            }
            if (typeof window._openEditTournamentFresh !== 'function' && typeof window.setupCreateTournamentModal === 'function') {
                try { window.setupCreateTournamentModal(); } catch (e) {}
            }
            if (typeof window._openEditTournamentFresh === 'function') {
                return window._openEditTournamentFresh(id) === true;
            }
            if (typeof window.showNotification === 'function') {
                window.showNotification('Não consegui abrir a edição', 'Atualize a página e tente de novo.', 'warning');
            }
            return false;
        };
        window.editModalSetupDone = true;
    }


    // ─── Invite fallback card — shown when tournament can't be loaded yet ─────
    window._renderInviteFallbackCard = function(container, tId) {
        // Show loading message for all users (logged in or visitor)
        container.innerHTML = '<div style="max-width:500px;width:100%;margin:2rem auto;text-align:center;padding:2rem;box-sizing:border-box;">' +
            '<div style="font-size:3rem;margin-bottom:1rem;">\u{1F3C6}</div>' +
            '<h2 style="color:var(--text-bright);margin-bottom:0.5rem;">Carregando torneio...</h2>' +
            '<p style="color:var(--text-muted);margin-bottom:1.5rem;">Aguarde enquanto carregamos os dados do torneio.</p>' +
            '<button class="btn hover-lift" onclick="window.location.hash=\'#dashboard\'" style="background:var(--sp-g-255-255-255-015,rgba(255,255,255,0.15));color:white;border:1px solid var(--sp-b-255-255-255-03,rgba(255,255,255,0.3));font-weight:600;font-size:0.9rem;padding:10px 24px;border-radius:10px;">Voltar ao In\u00EDcio</button></div>';
    };

    // ========== Categories: moved to tournaments-categories.js ==========

    if (!window.enrollDeenrollSetupDone) {
        // ========== Enrollment: moved to tournaments-enrollment.js ==========
        // All functions below are now defined in tournaments-enrollment.js
        // They are loaded via a separate <script> tag in index.html

        window.enrollDeenrollSetupDone = true;
    }

    // [v0.4.3] Removed ~435 lines of dead code (old enrollment/delete functions
    // moved to tournaments-enrollment.js in v0.4.2). See git history if needed.

    if (tournamentId) {
        const contingency = window.ScoreplaceContingencyUI;
        const local = contingency?.localActive(String(tournamentId)) && contingency.projection(String(tournamentId));
        visible = local ? [local] : visible.filter(t => t.id && t.id.toString() === tournamentId.toString());
        // If tournament not found in visible list, try loading it directly from Firestore
        if (visible.length === 0 && window.FirestoreDB && window.FirestoreDB.db) {
            container.innerHTML = '<div style="text-align:center;padding:3rem;color:var(--text-muted);">Carregando torneio...</div>';
            window.FirestoreDB._tRef(tournamentId).get().then(function(doc) {
                if (doc.exists) {
                    var t = doc.data();
                    // Add to AppStore if not there
                    var exists = window.AppStore.tournaments.some(function(x) { return String(x.id) === String(t.id); });
                    if (!exists) {
                        /* ⭐ PELA PORTA CANÔNICA (FIX.SANDBOX.P4, 2.1.91) — e não mais `push(doc.data())`.
                         * ⛔ O QUE ESTA PORTA FAZIA, e o estrago: empurrava o documento CRU na lista. Num
                         * torneio DIVIDIDO (o caso do Confra e o de qualquer sandbox dele) esse documento
                         * é MAGRO — elenco, jogos e grupos moram em subcoleção. Ninguém marcava
                         * `_faltamPesados`, ninguém agendava a montagem e ninguém religava os grupos:
                         * a ficha abria com as Ferramentas do organizador, mas com 0 inscritos, 0 jogos
                         * e SEM o atalho "Avançar de Fase" — estado ESTÁVEL, não transitório, porque
                         * nada aqui ia buscar o resto. Medido em produção: só um snapshot do ouvinte
                         * curava, e o eco seguinte de `tournaments` derrubava tudo de novo.
                         * ⚠️ Depender de um snapshot futuro é depender de o torneio ecoar — e sandbox
                         * NÃO ecoa: ninguém mais escreve nele.
                         * ⭐ São as MESMAS funções do ouvinte (`_preservaPartesMontadas` +
                         * `_hydrateMonarchGroups` + `_marcaPartesQueFaltam` + `_montaPesadosQueFaltam`),
                         * com as mesmas tentativas, o mesmo piso entre elas e o mesmo estado de erro com
                         * botão. Vale igual pro torneio real aberto por link de convite. */
                        var _pronto = (typeof window._preservaPartesMontadas === 'function')
                            ? window._preservaPartesMontadas(t, null) : t;
                        // rotear já: é o que faz a montagem ler de `sandboxes/{id}/…` (e `resultsSandbox`)
                        if (_pronto && _pronto.isSandbox === true) {
                            window._sbIdsConhecidos = window._sbIdsConhecidos || {};
                            window._sbIdsConhecidos[String(_pronto.id)] = true;
                        }
                        window.AppStore.tournaments.push(_pronto);
                        try { if (typeof window._hydrateMonarchGroups === 'function') window._hydrateMonarchGroups(_pronto); } catch (_hmR) {}
                        if (typeof window._marcaPartesQueFaltam === 'function' &&
                            window._marcaPartesQueFaltam(_pronto) &&
                            window.AppStore && typeof window.AppStore._montaPesadosQueFaltam === 'function') {
                            /* ⚠️ O PISO ENTRE TENTATIVAS É PRA RAJADA DE ECO, NÃO PRA ABERTURA.
                             * `_montaPesadosQueFaltam` pula quem tentou há menos de 15s — e uma
                             * abertura logo depois de o objeto sair da memória cairia justamente
                             * nesse `continue`, ficando MAGRA sem nada agendado. Aqui não há
                             * rajada possível: assim que o objeto entra na lista, esta porta não
                             * é mais alcançada. Mesmo gesto do `_retentarDepois` (store.js), que
                             * limpa o carimbo antes de retentar pelo mesmo motivo.
                             * ⛔ `_montandoPesados` NÃO é tocado: se há uma montagem EM VOO, ela
                             * continua sendo a única. */
                            try { if (window.AppStore._ultimaMontagem) delete window.AppStore._ultimaMontagem[String(_pronto.id)]; } catch (_pmR) {}
                            window.AppStore._montaPesadosQueFaltam([String(_pronto.id)]);
                        }
                    }
                    // Track as invited
                    if (window.AppStore._invitedTournamentIds.indexOf(String(tournamentId)) === -1) {
                        window.AppStore._invitedTournamentIds.push(String(tournamentId));
                        try { sessionStorage.setItem('_invitedTournamentIds', JSON.stringify(window.AppStore._invitedTournamentIds)); } catch(e) {}
                    }
                    // Re-render
                    renderTournaments(container, tournamentId);
                } else {
                    // Tournament deleted or doesn't exist — go to dashboard
                    if (typeof showNotification === 'function') {
                        showNotification(_t('tournament.notFound'), '', 'warning');
                    }
                    window.location.hash = '#dashboard';
                }
            }).catch(function(err) {
                window._warn('Error loading tournament:', err);
                // Firestore read failed (permissions or network) — show invite card
                window._renderInviteFallbackCard(container, tournamentId);
            });
            return;
        }
    }

    // Fallback card for non-logged users or when Firestore can't load the tournament
    // Shows tournament name if available, and a single "Inscrever-se" button that handles everything
    if (tournamentId && visible.length === 0) {
        window._renderInviteFallbackCard(container, tournamentId);
        return;
    }

    const cleanSportName = (sport) => sport ? sport.replace(/^[^\w\u00C0-\u024F]+/u, '').trim() : '';
    // v0.17.16: delega ao resolver global em store.js (centralização).
    const getSportIcon = (sport) => window._sportIcon ? window._sportIcon(sport) : '🏆';

    const renderTournamentCard = (t, isOrg) => {
        const _refereeUid = window.AppStore && window.AppStore.currentUser && window.AppStore.currentUser.uid;
        const _refereeEntry = _refereeUid && Array.isArray(t.arbitros) && t.arbitros.find(a => a && a.uid === _refereeUid);
        const isConfirmedReferee = !!(_refereeEntry && _refereeEntry.status === 'confirmed');
        const publicText = t.isPublic ? _t('tournament.public') : _t('tournament.private');

        const formatDateBr = (dStr) => {
            if (!dStr) return '';
            try {
                const datePart = dStr.includes('T') ? dStr.split('T')[0] : dStr;
                const timePart = dStr.includes('T') ? dStr.split('T')[1] : '';
                const [y, m, d] = datePart.split('-');
                if (y && m && d) {
                    let result = d + '/' + m + '/' + y;
                    if (timePart) result += ' ' + timePart.substring(0, 5);
                    return result;
                }
            } catch (e) { }
            return dStr;
        };

        // v3.1.35: CANÔNICO — início da 1ª fase → fim da ÚLTIMA fase (nunca t.endDate cru,
        // que é só a Fase 1). Mesmo helper usado no card da dashboard.
        const _tdr = (typeof window._tournamentDateRange === 'function') ? window._tournamentDateRange(t) : { start: t.startDate, end: t.endDate };
        const _shownTdr = window.ScorePlaceDateCard ? window.ScorePlaceDateCard.displayRange(t, _tdr) : _tdr;
        const start = formatDateBr(_shownTdr.start);
        const end = formatDateBr(_shownTdr.end);
        const dates = start ? (end ? `${start} ${_t('tourn.dateTo')} ${end}` : `${start}`) : _t('tourn.dateTbd');
        // v2.6.23/24: data em grid — [🗓️ | data | hora] / ["A" | data | hora].
        // Colunas separadas de data e hora + tabular-nums = data e hora
        // PERFEITAMENTE alinhadas entre as duas linhas.
        const _dateToLbl = _t('tourn.dateTo');
        const _splitDT = (s) => { var p = String(s || '').trim().split(' '); return { d: p[0] || '', t: p.slice(1).join(' ') }; };
        const _sDT = _splitDT(start), _eDT = _splitDT(end);
        const datesGridHtml = (start && end)
          ? `<span style="display:grid;grid-template-columns:auto auto auto;column-gap:9px;row-gap:3px;align-items:center;font-variant-numeric:tabular-nums;">`
              + `<span style="font-size:1.1rem;justify-self:center;line-height:1;">🗓️</span><span style="white-space:nowrap;">${_sDT.d}</span><span style="white-space:nowrap;">${_sDT.t}</span>`
              + `<span style="justify-self:center;opacity:0.8;font-weight:700;">${_dateToLbl}</span><span style="white-space:nowrap;">${_eDT.d}</span><span style="white-space:nowrap;">${_eDT.t}</span>`
            + `</span>`
          : `<span style="display:inline-flex;align-items:center;gap:8px;"><span style="font-size:1.1rem;">🗓️</span><span style="font-variant-numeric:tabular-nums;">${dates}</span></span>`;
        const dateCardHtml = tournamentId && window.ScorePlaceDateCard ? window.ScorePlaceDateCard.render(_shownTdr.start, _shownTdr.end, t.dateCardColors, { estimatedEnd:_shownTdr.estimated }) : '';
        const regLimit = formatDateBr(t.registrationLimit);
        const _configuredCats = typeof window._getTournamentCategories === 'function' ? window._getTournamentCategories(t) : (t.combinedCategories || []);
        const cats = _configuredCats.length ? window._sortCategoriesBySkillOrder(_configuredCats, t.skillCategories).join(', ') : _t('tourn.singleCat');

        if (typeof window._requestExpiredLeagueSeasonClose === 'function') window._requestExpiredLeagueSeasonClose(t);

        // Inscrições fecham após sorteio (status 'active'), exceto Liga/Ranking com inscrições abertas na temporada
        const isClosed = t.status === 'finished' || t._finished === true;
        const allScheduledResultsComplete = !isClosed &&
            !!(window._tournamentResultsComplete?.(t) || window._completedOfficialBracketAwaitingClose?.(t));
        const isFinished = isClosed || allScheduledResultsComplete;
        const calendarDateHtml = (content) => {
            if (!content || !tournamentId || isFinished || !t.startDate) return content;
            return `<div class="sp-date-card-trigger" role="button" tabindex="0" data-tournament-id="${window._safeHtml(t.id)}"
              aria-label="Adicionar ${window._safeHtml(t.name)} à agenda"
              onclick="event.stopPropagation();window._tournamentAddToCalendar(this.dataset.tournamentId)"
              onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();window._tournamentAddToCalendar(this.dataset.tournamentId)}">${content}</div>`;
        };
        const sorteioRealizado = (Array.isArray(t.matches) && t.matches.length > 0) || (Array.isArray(t.rounds) && t.rounds.length > 0) || (Array.isArray(t.groups) && t.groups.length > 0);
        // v2.1.6: torneio encerrado (campeão definido) SEMPRE fecha inscrição,
        // inclusive Liga — ligaAberta nunca vale com status 'finished'.
        // v1.8.40: a regra vem do CANÔNICO (waitlist-core._enrollmentOpenState, a MESMA do
        // servidor). A cópia daqui exigia `sorteioRealizado` — uma Liga aberta ANTES do 1º
        // sorteio com registrationLimit vencido dava isAberto=false e o bloco de auto-close
        // logo abaixo gravava status:'closed' num torneio que o SERVIDOR considerava aberto.
        const _openSt = window._enrollmentOpenState(t);
        const ligaAberta = _openSt.ligaOpen;
        // Rótulo "(Permanente)" só depois do sorteio; antes, a Liga mostra "Abertas" comum.
        const ligaAbertaLabel = ligaAberta && sorteioRealizado;
        // v2.1.0: quando "Fechadas" está OFF (lateEnrollment 'standby'/'expand'),
        // o SORTEIO não encerra as inscrições — elas seguem abertas após o
        // sorteio e só fecham quando o organizador clica "Encerrar Inscrições"
        // (que seta status='closed'). lateEnrollManaged = quando esse modo está
        // ativo após o sorteio (pra mostrar o botão Encerrar/Reabrir).
        const _leMng = window._effectiveLateEnrollment ? window._effectiveLateEnrollment(t) : t.lateEnrollment;
        const lateEnrollManaged = sorteioRealizado && !isFinished && (_leMng === 'standby' || _leMng === 'expand');
        // v4.5.15 (regra do dono): a inscrição tardia só fica ABERTA durante a R1 da fase —
        // FECHA no 1º resultado (ou 1º ponto no placar ao vivo) da R2. window._lateEnrollWindowOpen
        // já é essa regra canônica (round>=2 com resultado, por fase). Depois de fechar, isAberto
        // vira false → +Participante inativo + estado "encerradas (em andamento)".
        const lateEnrollOpen = _openSt.lateOverrideAllowed && lateEnrollManaged && (typeof window._lateEnrollWindowOpen === 'function'
          ? window._lateEnrollWindowOpen(t)
          : t.status !== 'closed');
        const isAberto = _openSt.open || lateEnrollOpen;

        // Auto-close: if deadline passed but status hasn't been updated yet, close it now
        if (!isAberto && !isFinished && !sorteioRealizado && t.status !== 'closed' && t.registrationLimit && new Date(t.registrationLimit) < new Date()) {
          // O prazo já fechou para a UI. A Function relê e grava o status somente se o
          // documento fresco ainda estiver aberto e sem chave; a tela nunca salva esse estado.
          if (typeof window._requestExpiredEnrollmentClose === 'function') {
            window._requestExpiredEnrollmentClose(String(t.id), t);
          }
        }


        // A promoção de espera é feita pela Function sobre o documento fresco.
        // Esta renderização não pode alterar `t`: ela só recebe o recibo canônico.

        // A primeira chamada ou entrada em quadra é o início efetivo do torneio.
        const tournamentStarted = typeof window._tournamentHasStartedOnCourt === 'function'
          ? window._tournamentHasStartedOnCourt(t) : !!(t.tournamentStarted || t.status === 'in_progress');
        const statusText = isFinished
          ? '🏆 ' + _t('status.finished')
          : (ligaAbertaLabel ? _t('tournament.leagueOpenEnroll')
            : (isAberto ? _t('status.open')
              : (tournamentStarted ? _t('status.active')
                : _t('status.closed'))));
        const statusBg = isFinished
          ? 'rgba(251,191,36,0.15)'
          : (isAberto || ligaAberta ? '#fbbf24'
            : (tournamentStarted ? 'rgba(16,185,129,0.2)'
              : 'rgba(0,0,0,0.3)'));
        const statusColor = isFinished
          ? '#fbbf24'
          : (isAberto || ligaAberta ? '#78350f'
            : (tournamentStarted ? '#34d399'
              : '#fca5a5'));
        const statusFontWeight = isAberto ? '700' : '600';

        let enrollmentText = _t('enroll.modeMixed');
        if (t.enrollmentMode === 'individual') enrollmentText = _t('enroll.modeIndividual');
        else if (t.enrollmentMode === 'time' || t.enrollmentMode === 'teams') enrollmentText = _t('enroll.modeTeam');
        else if (t.enrollmentMode === 'misto') enrollmentText = _t('enroll.modeMixed');

        const sortearOnClick = `event.stopPropagation(); window._drawBtnBusy&&window._drawBtnBusy(this,'${t.id}'); window._handleSortearClick('${t.id}', ${isAberto})`;

        /* ⭐ R1.1 · TRÊS ESTADOS. `if (t.participants && …)` parecia um guard, mas num
         * torneio DIVIDIDO `t.participants` EXISTE e está incompleto — o guard passava e
         * a resposta saía `false` pra quem está inscrito. Pior: com `participants`
         * ausente de vez, `isParticipating` já nascia `false` sem ninguém perguntar nada.
         * Agora quem responde é a porta única, que devolve `null` quando o elenco ainda
         * não chegou. Ver `_souInscrito` (store.js). */
        let isParticipating = (typeof window._souInscrito === 'function')
          ? window._souInscrito(t, window.AppStore.currentUser)
          : (t.participants && window.AppStore.currentUser && typeof window._isUserEnrolledInTournament === 'function'
              ? window._isUserEnrolledInTournament(window.AppStore.currentUser, t) : false);
        const _inscricaoIndefinida = (isParticipating === null);
        const _partesEmErro = (typeof window._partesFalharam === 'function') && window._partesFalharam(t);
        // A inscrição paga continua acessível mesmo após o fechamento das
        // inscrições. O índice memberUids inclui reservas pendentes; não
        // exigir que o elenco pesado já tenha chegado para abrir a consulta
        // privada de pagamentos da própria conta no servidor.
        const _myPaymentAccess = !!(tournamentId && !t.isSandbox && window.AppStore.currentUser
          && t.registrationSettings && t.registrationSettings.source === 'scoreplace'
          && t.registrationSettings.paymentMethods
          && (isParticipating === true || Array.isArray(t.memberUids)
            && t.memberUids.includes(String(window.AppStore.currentUser.uid || ''))));

        // v2.1.3: usuário está na LISTA DE ESPERA (standby/waitlist)? Inscrição
        // tardia (pós-sorteio, Fechadas OFF) coloca o novo inscrito aqui — e o
        // detalhe precisa mostrar "Lista de espera" + "Sair", não "Inscrever-se".
        let _isInStandby = false;
        if (window.AppStore.currentUser) {
            var _cuStb = window.AppStore.currentUser;
            var _matchStb = function(p) {
                // Uma conta só pode reconhecer a própria inscrição pela sua identidade
                // estável. Nome/e-mail aqui fazia um homônimo aparecer como suplente e
                // permitia que uma conta nova "reivindicasse" uma entrada legada.
                return !!(p && typeof p === 'object' && _cuStb.uid && p.uid === _cuStb.uid);
            };
            _isInStandby = (Array.isArray(t.standbyParticipants) && t.standbyParticipants.some(_matchStb)) ||
                           (Array.isArray(t.waitlist) && t.waitlist.some(_matchStb));
        }

        // Card gradients adaptam ao tema — consistentes com dashboard.js
        // v0.17.32: paleta sincronizada com dashboard.js — dark themes
        // (Noturno/Oceano) usam deep tints pros 3 estados; Sunset agora é
        // light cream (corrigido pós v0.17.25 redesign).
        var _theme = (document.documentElement.getAttribute('data-theme') || 'dark');
        var _isLight = (_theme === 'light');
        var bgGradient = window._tournamentCardSolidBackground
            ? window._tournamentCardSolidBackground(t, _isLight)
            : (_isLight ? '#f1f5f9' : '#111827');

        // Apenas a capa do próprio torneio pode receber foto de fundo.
        var overlayGradient = isOrg
            ? 'linear-gradient(135deg, rgba(67,56,202,0.5) 0%, rgba(99,102,241,0.42) 100%)'
            : isParticipating
                ? 'linear-gradient(135deg, rgba(15,118,110,0.5) 0%, rgba(20,184,166,0.42) 100%)'
                : 'linear-gradient(135deg, rgba(30,41,59,0.5) 0%, rgba(15,23,42,0.42) 100%)';
        var _usesCoverPhoto = window._tourUsesCoverPhoto ? window._tourUsesCoverPhoto(t) : !!window._tourCoverSrc(t);
        var _coverBackground = window._tournamentCoverBackground ? window._tournamentCoverBackground(t) : null;
        let venuePhotoBg = '';
        if (_usesCoverPhoto) {
            // v4.0.21: foto de fundo custom do organizador — substitui a do Google.
            // Já vem enquadrada (cropper), então só cover+center, sem hidratar Google.
            // 1.9.50: a base64 saiu da string de HTML (ver a nota em
            // `_hydrateTournamentPhotos`). Fica o gradiente; a foto é pintada depois.
            venuePhotoBg = overlayGradient ? ('background-image: ' + overlayGradient + ';') : '';
        } else if (_coverBackground) {
            venuePhotoBg = 'background:' + _coverBackground.css + ';';
        }
        var vphotoAttrs = '';
        if (_usesCoverPhoto) {
            vphotoAttrs += ' data-tcover-tid="' + window._safeHtml(String(t.id)) + '" data-tcover-overlay="' + overlayGradient + '"';
        }

        // v3.0.x: contagem canônica (deduplicada, equipe-aware) — estável antes E
        // depois do sorteio. Ver window._countCompetitors.
        /* ⛔ PELO ACESSADOR, NÃO PELA LISTA CRUA. Contar `t.participants` direto era o que
         * fazia o DETALHE afirmar "14 inscritos" enquanto o cartão, que já passava pelo
         * acessador, dizia "…": duas telas, a mesma fonte incompleta, respostas diferentes.
         * `_cardCompetidores` devolve `null` enquanto a subcoleção não chegou, e o
         * `_dashNum` abaixo transforma isso em reticências. */
        const _ccDetail = (typeof window._cardCompetidores === 'function')
          ? window._cardCompetidores(t)
          : ((typeof window._countCompetitors === 'function') ? window._countCompetitors(t) : { people: 0, teams: 0 });
        let individualCount = _ccDetail.people;
        let teamCount = _ccDetail.teams;
        const standbyCount = (typeof window._waitlistPeopleCount === 'function')
            ? window._waitlistPeopleCount(t)
            : ((Array.isArray(t.standbyParticipants) ? t.standbyParticipants.length : 0) + (Array.isArray(t.waitlist) ? t.waitlist.length : 0));

        const expectedTeammates = Math.max(0, parseInt(t.teamSize || 2) - 1);
        // Para duplas (teamSize===2) usa o fluxo individual + partner picker.
        // Para times maiores (teamSize>2) mantém modal com inputs de texto.
        const isDoublesTournament = parseInt(t.teamSize || 2) === 2;

        // Participantes já inscritos individualmente (sem "/" = sem dupla ainda)
        const _enrolledSolo = window._soloPartnerCandidates(t.participants,
          window.AppStore && window.AppStore.currentUser && window.AppStore.currentUser.uid);

        // Para duplas (teamSize===2): modal suprimido — fluxo é direto (inscrição + _showPartnerPicker)
        const teamEnrollModalHtml = isDoublesTournament ? '' : `
         <div id="team-enroll-modal-${t.id}" class="team-enroll-modal-container" style="display: none; position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.6);  z-index: 10000; align-items: flex-start; justify-content: center; cursor: default; overflow-y: auto; padding: 2rem 0;" onclick="event.stopPropagation()">
            <div style="background: var(--bg-card); width: 90%; max-width: 450px; border-radius: 16px; border: 1px solid var(--border-color); box-shadow: 0 20px 40px rgba(0,0,0,0.4); margin: auto; animation: fadeIn 0.2s ease;">

               <div style="padding: 1.5rem; border-bottom: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center;">
                  <h3 style="margin: 0; font-size: 1.2rem; color: var(--text-bright);">👥 ${isDoublesTournament ? 'Escolher parceiro(a)' : _t('enroll.team')}</h3>
                  <button style="background: none; border: none; color: var(--text-muted); font-size: 1.5rem; cursor: pointer;" onclick="event.stopPropagation(); document.getElementById('team-enroll-modal-${t.id}').style.display='none'">&times;</button>
               </div>

               <div style="padding: 1.5rem; color: var(--text-main); font-size: 0.9rem; text-align: left;">
                  <div style="margin-bottom: 1.2rem;">
                     <label style="display: block; margin-bottom: 0.5rem; font-weight: 600; color: var(--text-muted);">Você</label>
                     <div style="padding: 10px; border-radius: 8px; border: 1px solid var(--border-color); background: var(--sp-g-0-0-0-03,rgba(0,0,0,0.3)); color: var(--text-muted); display:flex;align-items:center;gap:8px;">
                       ${window._avatarHtml(window.AppStore && window.AppStore.currentUser, 24)}
                       <span>${window.AppStore && window.AppStore.currentUser ? window._safeHtml(window.AppStore.currentUser.displayName || '') : ''}</span>
                     </div>
                  </div>

                  <form id="form-team-enroll-${t.id}" onsubmit="event.stopPropagation(); event.preventDefault(); window.submitTeamEnroll('${t.id}')">
                     <div id="team-members-inputs-${t.id}">
                        ${isDoublesTournament ? `
                        <!-- Picker inteligente de parceiro para duplas -->
                        <div style="margin-bottom:1rem;">
                           <label style="display:block;margin-bottom:6px;font-weight:600;color:var(--text-muted);">Parceiro(a)</label>
                           <div style="position:relative;">
                              <input type="text"
                                 id="partner-search-${t.id}"
                                 class="team-member-name-${t.id}"
                                 placeholder="Buscar por nome ou amigo..."
                                 autocomplete="off"
                                 style="width:100%;padding:10px 10px 10px 36px;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-dark);color:var(--text-main);box-sizing:border-box;"
                                 oninput="window._partnerPickerSearch('${t.id}', this.value)"
                                 onfocus="window._partnerPickerInit('${t.id}'); window._partnerPickerSearch('${t.id}', this.value)"
                                 required>
                              <span style="position:absolute;left:10px;top:50%;transform:translateY(-50%);font-size:1rem;pointer-events:none;">🔍</span>
                              <div id="partner-chip-${t.id}" style="display:none;position:absolute;top:8px;left:8px;background:rgba(99,102,241,0.15);border:1px solid rgba(99,102,241,0.4);border-radius:20px;padding:2px 8px 2px 6px;font-size:0.8rem;color:var(--sp-c-a5b4fc,#a5b4fc);display:none;align-items:center;gap:5px;max-width:calc(100% - 40px);">
                                 <span id="partner-chip-name-${t.id}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></span>
                                 <button type="button" class="cancel-x-btn" title="Limpar" onclick="window._partnerPickerClear('${t.id}')" style="--cx-size:18px;">✕</button>
                              </div>
                           </div>
                           <div id="partner-dropdown-${t.id}" style="display:none;position:absolute;z-index:1000;background:var(--bg-card);border:1px solid var(--border-color);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,0.4);max-height:240px;overflow-y:auto;width:min(400px,calc(90vw - 3rem));margin-top:2px;"></div>
                        </div>
                        ` : Array.from({ length: expectedTeammates }).map((_, i) => `
                           <div style="margin-bottom: 1rem;">
                              <label style="display: block; margin-bottom: 0.5rem; font-weight: 600; color: var(--text-muted);">${i + 2}. Nome do Integrante:</label>
                              <input type="text" class="team-member-name-${t.id}" placeholder="Ex: Maria Souza" style="width: 100%; padding: 10px; border-radius: 8px; border: 1px solid var(--border-color); background: var(--bg-dark); color: var(--text-main);" required>
                           </div>
                        `).join('')}
                     </div>

                     <div style="display: flex; gap: 10px; justify-content: flex-end; border-top: 1px solid var(--border-color); padding-top: 1.5rem; margin-top: 1rem;">
                        <button type="button" class="btn btn-outline hover-lift" onclick="event.stopPropagation(); document.getElementById('team-enroll-modal-${t.id}').style.display='none'">${_t('btn.cancel')}</button>
                        <button type="submit" class="btn btn-success hover-lift" id="partner-confirm-${t.id}">Confirmar dupla</button>
                     </div>
                  </form>
                  ${isDoublesTournament ? `
                  <div style="margin-top:1rem;padding-top:1rem;border-top:1px dashed rgba(255,255,255,0.1);text-align:center;">
                     <button type="button" class="btn btn-outline btn-sm hover-lift" onclick="event.stopPropagation(); window._enrollSoloInDoubles('${t.id}')" style="font-size:0.8rem;opacity:0.75;">
                        🙋 Inscrever sem parceiro — escolher depois
                     </button>
                     <div style="font-size:0.68rem;color:var(--text-muted);margin-top:5px;">Quem não tiver dupla no sorteio vai para a lista de espera.</div>
                  </div>` : ''}
               </div>
            </div>
         </div>
      `;
        // Para duplas (teamSize===2): não renderizar o modal antigo.
        // O fluxo é: inscrever individual → _showPartnerPicker pós-inscrição.
        // Guardar lista de inscritos solo para o picker (acessada via window)
        window._partnerPickerEnrolled = window._partnerPickerEnrolled || {};
        window._partnerPickerEnrolled[t.id] = _enrolledSolo;

        // Botão inscrever/desinscrever — disponível em todos os contextos (detalhe e listagem)
        // Detect if user arrived via invite link for this tournament
        const _isInviteTarget = tournamentId && !isParticipating && isAberto && (
          window._pendingInviteHash === '#tournaments/' + t.id ||
          (function() { try { return sessionStorage.getItem('_pendingEnrollTournamentId') === String(t.id); } catch(e) { return false; } })()
        );
        const _enrollFlash = _isInviteTarget ? 'animation:enrollPulse 1.5s ease-in-out infinite;' : '';
        // Perfil carregado = currentUser existe E _profileLoaded = true.
        // Enquanto carrega, botão fica cinza desabilitado para evitar inscrições
        // com uid indefinido que gerariam participantes fantasmas no Firestore.
        const _profileReady = !!(window.AppStore.currentUser && window.AppStore.currentUser._profileLoaded);
        // v2.1.3: se está na LISTA DE ESPERA, mostra a tag + "Sair da lista de
        // espera" (tem prioridade sobre o botão "Inscrever-se", que aparecia
        // errado pra quem já entrou na espera via inscrição tardia).
        /* Os DOIS estados em que o chip do grupo já sai colado no botão de inscrição
         * (desinscrever-se e inscrever-se). O outro ponto de inserção usa a negação
         * disto — um só lugar decide, então nunca aparece duas vezes nem nenhuma. */
        const _waChipJuntoDoEnroll = !_isInStandby && isAberto;
        const enrollBtnHtml = _isInStandby ? `
             <div style="font-size: 0.6rem; font-weight: 800; color: var(--sp-c-fbbf24,#fbbf24); background: rgba(251,191,36,0.15); padding: 2px 8px; border-radius: 6px; text-transform: uppercase; letter-spacing: 0.4px;">⏳ ${_t('enroll.onWaitlist') || 'Lista de espera'}</div>
             <button class="btn btn-sm btn-danger hover-lift" onclick="event.stopPropagation(); window._spinButton(this, '${_t('enroll.processing')}'); window._leaveStandby('${t.id}')">🛑 ${_t('enroll.leaveWaitlist') || 'Sair da lista de espera'}</button>
          ` : (isParticipating && isAberto) ? `
             <div style="display:flex;align-items:stretch;justify-content:flex-end;gap:6px;flex-wrap:wrap;">
               ${(typeof window._waGrpTournamentJoinChip === 'function') ? window._waGrpTournamentJoinChip(t) : ''}
               <button class="btn btn-sm btn-danger hover-lift" onclick="event.stopPropagation(); window._spinButton(this, '${_t('enroll.processing')}'); window.deenrollCurrentUser('${t.id}')">🛑 ${_t('enroll.unenrollBtn')}</button>
             </div>
          ` : (isAberto && _inscricaoIndefinida && _partesEmErro && window.AppStore.currentUser) ? `
             ${/* ⛔ R1.1.1 — o teto de tentativas acabou: NADA está a caminho. Manter
                  "⏳ Carregando…" aqui é girar sem nada girando por trás, e sem console
                  (PWA no iOS) a única saída era fechar o app. */ ''}
             <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
               <span style="font-size:0.62rem;font-weight:800;text-transform:uppercase;letter-spacing:0.4px;color:var(--sp-c-fca5a5,#fca5a5);">⚠️ Lista não carregou</span>
               ${window._botaoTentarPartes(t.id)}
             </div>
          ` : (isAberto && (!_profileReady || _inscricaoIndefinida) && window.AppStore.currentUser) ? `
             ${/* ⛔ R1.1 — o MESMO gate de "⏳ Carregando…" passa a cobrir o elenco que ainda
                  não chegou. Oferecer "Inscrever-se" a quem já está inscrito não é só um
                  rótulo errado: o clique dispara uma inscrição em cima de outra. */ ''}
             <button class="btn btn-sm" disabled style="opacity:0.45;cursor:not-allowed;padding:6px 12px;font-size:0.78rem;background:var(--bg-darker);border:1px solid var(--border-color);border-radius:8px;color:var(--text-muted);">⏳ Carregando…</button>
          ` : (isAberto ? `
             <div style="display:flex;align-items:stretch;justify-content:flex-end;gap:6px;flex-wrap:wrap;">
               ${/* ⭐ 2.1.41 — O GRUPO OFICIAL FICA À ESQUERDA DE "INSCREVER-SE". Ordem do dono,
                     pedida três vezes: _"esse botão de criar o grupo oficial deveria estar na
                     esquerda do inscrever-se"_. Ele já morava à esquerda do "Desinscrever-se"
                     (o ramo de cima) — só que o ramo de QUEM AINDA NÃO SE INSCREVEU não tinha
                     o par, e o botão caía lá embaixo, na fila do Convidar/Compartilhar.
                     ⛔ Ele não pode nascer duas vezes: o outro ponto de inserção passa a ser
                     o complemento exato disto, via `_waChipJuntoDoEnroll`. */ ''}
               ${(typeof window._waGrpTournamentJoinChip === 'function') ? window._waGrpTournamentJoinChip(t) : ''}
               <button class="btn btn-sm btn-success hover-lift" style="${_enrollFlash}" onclick="event.stopPropagation(); window._spinButton(this, '${_t('enroll.processing')}'); window.enrollCurrentUser('${t.id}')">✅ ${_t('enroll.enrollBtn')}</button>
             </div>
          ` : (isParticipating ? `
             <div style="font-size: 0.65rem; font-weight: 700; color: var(--sp-c-fef08a,#fef08a); text-transform: uppercase; letter-spacing: 0.5px;">${_t('enroll.enrolled')} ✓</div>
          ` : ''));

        // v0.16.90: Liga active toggle ("Ativado/Desativado p/ próximo sorteio")
        // renderizado na linha acima do countdown (compartilhado entre card de
        // detalhe e card da lista de torneios na dashboard).
        let ligaActiveToggleHtml = (typeof window._buildLigaActiveToggleHtml === 'function')
          ? window._buildLigaActiveToggleHtml(t)
          : '';

        // ─── Pending co-org/transfer invite banner ───
        let pendingInviteBannerHtml = '';
        if (tournamentId && window.AppStore.currentUser) {
          const _cu = window.AppStore.currentUser;
          const _cuEmail = _cu.email || '';
          const _cuUid = _cu.uid || '';
          // Check co-host pending invite
          let _pendingType = '';
          if (Array.isArray(t.coHosts)) {
            const _pendingCh = t.coHosts.find(function(ch) {
              return ch.status === 'pending' && (ch.email === _cuEmail || (_cuUid && ch.uid === _cuUid));
            });
            if (_pendingCh) _pendingType = 'cohost';
          }
          // Check pending transfer
          if (!_pendingType && t.pendingTransfer && (t.pendingTransfer.targetEmail === _cuEmail || (_cuUid && t.pendingTransfer.targetUid === _cuUid))) {
            _pendingType = 'transfer';
          }
          if (_pendingType) {
            const _safeTid = String(t.id).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const _invLabel = _pendingType === 'transfer' ? _t('tourn.inviteTransfer') : _t('tourn.inviteCohost');
            const _invDesc = _pendingType === 'transfer'
              ? _t('tourn.inviteTransferDesc')
              : _t('tourn.inviteCoHostDesc');
            pendingInviteBannerHtml = `
              <div class="pending-invite-banner" style="margin-top:1rem;padding:18px 20px;background:linear-gradient(135deg,rgba(251,191,36,0.18),rgba(217,119,6,0.12));border:2px solid rgba(251,191,36,0.5);border-radius:16px;text-align:center;animation:invitePulse 2s ease-in-out infinite;">
                <div style="font-size:1.3rem;font-weight:800;color:var(--sp-c-fbbf24,#fbbf24);margin-bottom:6px;">${_invLabel}</div>
                <p style="color:var(--sp-c-fef3c7,#fef3c7);font-size:0.88rem;margin-bottom:14px;">${_invDesc}</p>
                <div style="display:flex;gap:10px;justify-content:center;">
                  <button class="btn btn-sm hover-lift" style="background:#fbbf24;color:#78350f;font-weight:700;border:none;padding:8px 24px;font-size:0.9rem;border-radius:10px;animation:inviteBtnPulse 1.5s ease-in-out infinite;" onclick="event.stopPropagation(); window._acceptHostInvite('${_safeTid}','${_pendingType}'); setTimeout(function(){var c=document.getElementById('view-container');if(c&&typeof renderTournaments==='function')renderTournaments(c,'${_safeTid}');},800);">✅ Aceitar</button>
                  <button class="btn btn-sm hover-lift" style="background:transparent;color:var(--sp-c-f87171,#f87171);border:1px solid rgba(239,68,68,0.5);padding:8px 24px;font-size:0.9rem;border-radius:10px;" onclick="event.stopPropagation(); window._rejectHostInvite('${_safeTid}','${_pendingType}'); setTimeout(function(){var c=document.getElementById('view-container');if(c&&typeof renderTournaments==='function')renderTournaments(c,'${_safeTid}');},800);">❌ Recusar</button>
                </div>
              </div>
            `;
          }
        }

        if (tournamentId && _refereeEntry && _refereeEntry.status === 'invited') {
          // `dates` vem do mesmo renderTournamentCard (calculado acima do banner).
          const safeTid = _escAttr(t.id);
          const safe = window._safeHtml || (v => String(v || ''));
          pendingInviteBannerHtml += `<div class="pending-invite-banner referee-invite-banner" style="margin-top:1rem;padding:18px 20px;border:2px solid var(--success-color);border-radius:14px;background:var(--bg-card);color:var(--text-bright);">
            <strong>Convite para arbitrar ${safe(t.name || 'este torneio')}</strong>
            <div>Organização: ${safe(t.organizerName || 'Organização do torneio')}</div>
            <div>Quando: ${safe(dates)} · Local: ${safe(t.venue || 'a confirmar')}</div>
            <a href="#participants/${safeTid}" onclick="event.stopPropagation()">Ver inscritos</a>
            <div style="display:flex;gap:8px;margin-top:10px;">
              <button class="btn btn-success" onclick="event.stopPropagation();window._respondRefereeInvite('${safeTid}','self-confirm')">Aceitar</button>
              <button class="btn btn-outline" onclick="event.stopPropagation();window._respondRefereeInvite('${safeTid}','decline')">Recusar</button>
            </div></div>`;
        }

        // Ações Específicas da tela Explore
        let actionsHtml = '';
        // v2.1.16: pódio do torneio encerrado agora vive no TOPO do card (logo
        // abaixo do nome), não dentro de actionsHtml. Declarado no escopo do card.
        // A classificação é pública: a mesma fonte canônica atende todos os visitantes.
        let podiumHtml = (tournamentId && !(window._isAutoClosed && window._isAutoClosed(t)) &&
            (isFinished || (typeof window._categoryFinalPlacements === 'function' &&
              window._categoryFinalPlacements(t).some(function (section) { return section.entries.length; }))) &&
            typeof window._renderPodiumsAndClassif === 'function') ? window._renderPodiumsAndClassif(t) : '';
        const hasDraw = (Array.isArray(t.matches) && t.matches.length > 0) || (Array.isArray(t.rounds) && t.rounds.length > 0) || (Array.isArray(t.groups) && t.groups.length > 0);

        // --- Variáveis de botões do organizador (escopo global do card para evitar ReferenceError) ---
        const allowsIndividual = !t.enrollmentMode || t.enrollmentMode === 'individual' || t.enrollmentMode === 'misto';
        const allowsTeams = window._isTeamEnrollMode(t.enrollmentMode);
        // Para duplas (teamSize===2 com enrollmentMode=time): mostrar "+ Participante"
        // pois inscrições são individuais e duplas formadas por arrastar e soltar.
        const isDoublesMode = allowsTeams && parseInt(t.teamSize || 2) === 2;
        // v2.1.10: "+ Participante" fica disponível enquanto a INSCRIÇÃO não
        // estiver encerrada (isAberto já respeita late enrollment standby/expand
        // e Liga) — antes era só `!hasDraw`, então sumia após o sorteio mesmo
        // com inscrição aberta. O "+ Time" continua só antes do sorteio (o fluxo
        // de time não trata lista de espera). addParticipantFunction já roteia
        // pra lista de espera quando o sorteio já saiu.
        // v2.2.43: +Participante e +Placeholders seguem o estado REAL da inscrição
        // Regra v4.5.15 substituída pelo pedido explícito do dono em 14/out/2026:
        // O organizador pode adicionar pessoas para estudar cenários mesmo com
        // inscrições fechadas ou lotação atingida. O servidor autoriza cada inclusão;
        // a capacidade não é aumentada automaticamente. O controle só some ao fim.
        const addParticipantBtns = isOrg ? `
             ${!isFinished
               ? `<button class="btn btn-cyan hover-lift" onclick="event.stopPropagation(); if(window._openParticipantTools){window._openParticipantTools('${t.id}');}else{window.addParticipantFunction('${t.id}');}">👤 + Participante</button>`
               : ''}
             ${(!isFinished && allowsTeams && !isDoublesMode && !sorteioRealizado) ? `<button class="btn btn-purple hover-lift" onclick="event.stopPropagation(); window.addTeamFunction('${t.id}')">👥 + Time</button>` : ''}
        ` : '';

        // Categorias button removed — category management is now inline in "Inscritos Confirmados"
        const categoriasBtn = '';
        // v1.3.1-beta: botão de análise sempre visível pro organizador, mesmo
        // sem inscritos — modal trata empty state. User: 'Essa função de
        // relatório de inscritos deve estar entre os botoes ferramentas do
        // organizador no card de detalhe do torneio.'
        // v2.2.44: brilho de atenção nos botões do organizador.
        // _enoughForGame = inscritos confirmados (sem lista de espera) suficientes
        // pra montar pelo menos 1 jogo (2 lados de teamSize jogadores cada).
        const _confirmedPlayers = Math.max(0, (individualCount || 0) - (Array.isArray(t.waitlist) ? t.waitlist.length : 0));
        const _teamSizeN = parseInt(t.teamSize) || 1;
        const _enoughForGame = Math.floor(_confirmedPlayers / _teamSizeN) >= 2;
        const _glowGame = (_enoughForGame && !sorteioRealizado) ? ' btn-shine' : '';
        // v2.3.1: brilho de Análise e Editar usa o MESMO efeito dos botões
        // especiais da hero box (.btn-shine — sweep de luz periódico), não o
        // pulse box-shadow (sp-glow-*). Sempre ligado, igual à hero box.
        // v2.6.106: Análise CONTINUA visível pro organizador depois do sorteio/início
        // (analisa o perfil dos inscritos — útil a qualquer momento). Antes (v2.1.45)
        // sumia após o sorteio; o organizador pediu de volta.
        const enrollmentReportBtn = isOrg ? `<button class="btn btn-indigo hover-lift btn-shine" onclick="event.stopPropagation(); window._openEnrollmentReport('${t.id}')">🔍 Análise</button>` : '';

        // A ação operacional é da FASE ATUAL. O rótulo histórico do torneio
        // (ou `currentStage` legado) pode continuar descrevendo a
        // classificatória depois que a chave eliminatória já abriu; usá-lo
        // aqui ressuscitava "Rodada Extra" na eliminatória. A porta abaixo
        // conhece a configuração canônica de pareamento por clusters e só cai
        // no legado quando o documento ainda não tem `phases[]`.
        const isClassificationRounds = typeof window._faseCorrenteEhClassificatoriaPorRodadas === 'function'
          ? window._faseCorrenteEhClassificatoriaPorRodadas(t)
          : (t.format === 'Suíço Clássico' || t.classifyFormat === 'swiss' || t.currentStage === 'swiss');
        const isLigaFormat = window._isLigaFormat(t);
        // `_isLigaFormat` descreve o torneio para compatibilidade e apresentação.
        // Ação de sorteio, porém, pertence à fase atual: num híbrido que saiu da
        // classificação para a chave, manter esse rótulo não pode recriar o botão
        // "Próxima Rodada" nem esconder os indicadores da eliminatória.
        const isCurrentLeaguePhase = Array.isArray(t.phases)
          ? !!(window._faseCorrenteEhLiga && window._faseCorrenteEhLiga(t))
          : isLigaFormat;
        // A fase atual governa as ferramentas. Em um evento concentrado
        // completo, o servidor pode reconciliar a chave já jogada ao encerrar.
        const _currentPhaseForTools = typeof window._faseDoTorneio === 'function'
          ? window._faseDoTorneio(t, t.currentPhaseIndex || 0) : null;
        const isCurrentClassificationPhase = _currentPhaseForTools && _currentPhaseForTools.kind
          ? _currentPhaseForTools.kind === 'classification'
          : isLigaFormat;
        // A inscrição contínua legada só vale durante a classificatória atual.
        // Em um híbrido, `format:'Liga'` continua no documento após avançar para
        // a eliminatória, mas não pode esconder controles daquela fase.
        const isLigaOpenEnroll = typeof window._ligaOpenEnrollmentNaFaseAtual === 'function'
          ? window._ligaOpenEnrollmentNaFaseAtual(t)
          : (isCurrentClassificationPhase && isLigaFormat && t.ligaOpenEnrollment !== false);
        // v2.1.0: mostra o botão Encerrar/Reabrir também APÓS o sorteio quando as
        // inscrições tardias estão ativas (lateEnrollManaged) — é o único jeito de
        // fechar as inscrições nesse modo (o sorteio não fecha).
        // v4.5.16 (regra do dono): o botão Encerrar/Reabrir Inscrições SOME quando a R2 (2ª
        // rodada) começa a ser jogada — a inscrição já fechou sozinha, não há mais o que
        // encerrar nem reabrir. Antes some só o lateEnrollManaged, agora gated por R2 não iniciada.
        const _r2Started = (typeof window._lateEnrollR2Started === 'function') && window._lateEnrollR2Started(t);
        // REGRESSÃO: o organizador precisa enxergar o ESTADO e a próxima ação no mesmo botão.
        // "Encerrar inscrições" isolado parecia uma ação única; depois de fechar, o caminho
        // para reabrir não pode sumir nem depender de achar outra tela.
        const _regIsClosed = t.status === 'closed';
        const _regLabel = _regIsClosed ? 'Abrir inscrições' : 'Fechar inscrições';
        const _registration = t.registrationSettings;
        const _regPricing = _registration && _registration.pricing;
        const _regPaid = _registration && (_registration.passServiceFeeToParticipant === true || _regPricing && (_regPricing.mode === 'single'
          ? Number(_regPricing.cents) > 0
          : Object.keys(_regPricing.centsByCategory || {}).some(k => Number(_regPricing.centsByCategory[k]) > 0)));
        let toggleRegBtn = (!isFinished && (!hasDraw || (lateEnrollManaged && !_r2Started)) && (!isLigaOpenEnroll || t.superEight === true) && isOrg && !(_registration && _registration.source === 'external')) ? `<button class="btn ${_regIsClosed ? 'btn-success' : 'btn-danger'} hover-lift" title="${_regIsClosed ? 'Reabrir inscrições' : 'Encerrar inscrições'}" onclick="event.stopPropagation(); window._regBtnBusy&&window._regBtnBusy(this,'${t.id}','${_regIsClosed ? 'Reabrindo…' : 'Encerrando…'}'); window.toggleRegistrationStatus('${t.id}')">${_regLabel}</button>` : '';
        // v4.1.18: Reabrir/Encerrar EM ANDAMENTO deste torneio → botão cinza "Reabrindo…"/
        // "Encerrando…" (mesma UX do Sortear) mesmo se o detalhe re-renderizar antes de
        // concluir. Limpo em _regBtnDone (dialog/painel/refresh/backstop).
        if (window._togglingRegTid && String(window._togglingRegTid) === String(t.id) && toggleRegBtn) {
            const _regBusyLabel = t.status === 'closed' ? 'Reabrindo…' : 'Encerrando…';
            toggleRegBtn = `<button class="btn btn-secondary" disabled style="filter:grayscale(0.9) brightness(0.82);opacity:0.85;cursor:wait;"><span class="btn-spinner" aria-hidden="true"></span>${_regBusyLabel}</button>`;
        }

        // v0.16.55: Liga com sorteio automático (drawManual !== true) nunca mostra
        // botão Sortear nas ferramentas — o auto-draw cuida de tudo.
        // v0.16.56: regra agora exige `drawFirstDate` setado pra considerar
        // "auto-draw funcional". Liga auto SEM data agendada (estado inválido
        // que ligas antigas podem ter) volta a mostrar o botão manual como
        // fallback de recovery — assim organizador não fica preso sem ação.
        // Ligas novas criadas a partir da v0.16.56 sempre têm drawFirstDate
        // (default: amanhã 19:00) — esse fallback só pega legado.
        const isLigaAutoDraw = window._isLigaAutoDraw(t); // v2.7.5: canônico (store.js)
        const isAutoDrawFormat = isClassificationRounds || isLigaAutoDraw;
        let sortearBtn = '';
        let sortearAberto = '';
        if (isOrg && !isFinished) {
            /* ── "AVANÇAR DE FASE" É UM BOTÃO SÓ, E ELE MORA AQUI ────────────────────────
             * ⛔ Havia DOIS nas Ferramentas do Organizador, lado a lado, disparando a MESMA
             * `_advanceMultiPhase`: este (dentro do ramo `isLigaAutoDraw`, rotulado
             * "⏭️ Avançar de Fase") e uma segunda renderização direta no bloco "v4.4.50"
             * lá embaixo ("🏆 Avançar de fase"). Medido no render real da Confra: 2 botões.
             * A segunda saiu.
             * ⚠️ E o cálculo SUBIU pra fora do ramo de propósito. Medido nas três formas:
             * sem `isLigaAutoDraw` (drawFirstDate vazio, ou drawManual) o `sortearBtn` NÃO
             * tinha botão de avanço nenhum — quem servia aquelas era justamente o bloco
             * removido. Apagar só ele deixaria esses torneios SEM ação de avanço nas
             * Ferramentas. Aqui em cima, a condição é a mesma de antes e vale pros três
             * ramos: exatamente UM botão, sempre.
             * ⛔ A regra de avanço não muda: mesma `_phaseCanAdvance`, mesma
             * `_advanceMultiPhase`. O botão CONTEXTUAL da chave (bracket.js) é outra coisa
             * e continua independente. */
            var _phaseCanAdvance = !isFinished && window._isMultiPhase && window._isMultiPhase(t) &&
                window._phasesPhaseComplete && window._phasesPhaseComplete(t) &&
                ((t.currentPhaseIndex || 0) + 1) < ((t.phases || []).length);
            var _advBtn = '';
            if (_phaseCanAdvance) {
                var _nextPhNm = window._safeHtml(((t.phases[(t.currentPhaseIndex || 0) + 1] || {}).name) || 'próxima fase');
                _advBtn = `<button class="btn btn-success hover-lift${_glowGame}" onclick="event.stopPropagation(); window._drawBtnBusy&&window._drawBtnBusy(this,'${t.id}'); window._advanceMultiPhase('${t.id}')" title="Sorteia ${_nextPhNm} pela classificação e configuração do torneio">⏭️ Avançar de Fase</button>`;
            }
            if (isLigaAutoDraw) {
                // v2.7.82: o sorteio é automático, então o botão manual era OMITIDO.
                // Mas o organizador ainda pode precisar sortear na mão (ex.: auto-draw
                // não agendado pro futuro). Mostra o botão COM confirmação de que o
                // torneio é de sorteio automático. Vale pra todo organizador (não dev).
                if (t.status !== 'finished') {
                    // DUAS ações distintas, ambas disponíveis:
                    //  • "Rodada Extra (manual)" → gera mais UMA rodada nos moldes da fase
                    //    (fica na fase atual; adia a próxima). Vale mesmo sem rodada programada.
                    //  • "Avançar de Fase" → sorteia a PRÓXIMA fase (dispara o painel unificado).
                    //    Só quando a fase atual está completa e existe próxima fase.
                    // "Rodada Extra" só existe em fase de RODADAS SUCESSIVAS (Pontos
                    // Corridos / Suíço / Rei-Rainha), onde gerar mais uma rodada é uma ação
                    // que faz sentido. Na ELIMINATÓRIA a chave é uma árvore fechada: a
                    // próxima rodada sai dos vencedores, não de um sorteio novo — o botão
                    // ali só oferece uma ação impossível (reportado pelo dono nas Oitavas).
                    // Detecção pela FASE ATUAL: se ela já materializou chave (bracket
                    // main/upper/lower/grand), é eliminatória.
                    // NÃO listar nomes de bracket aqui. As linhas de uma fase usam o nome
                    // que o organizador deu ('gold'/'silver' na Confra), não só
                    // main/upper/lower/grand — foi por assumir a lista fixa que este
                    // guard não pegou nada e o botão continuou nas Oitavas.
                    // Critério estrutural: fase de RODADAS guarda os jogos em
                    // `t.rounds[].matches`; fase de CHAVE guarda em `t.matches` com
                    // `bracket`. Se a fase atual tem jogo em t.matches, é eliminatória.
                    // v1.6.98: a conta saiu daqui pra window._currentPhaseIsElimination
                    // (tournaments-utils.js) porque a TRAVA de re-sorteio precisa da MESMA
                    // leitura — divergir faria o gate recusar numa fase que este botão trata
                    // como de rodadas. Comportamento idêntico ao inline que estava aqui.
                    var _faseEhElim = window._currentPhaseIsElimination(t);
                    var _adManualLbl = hasDraw ? '🎲 Rodada Extra (manual)' : '🎲 Sortear agora (manual)';
                    var _super8Complete = hasDraw && t.superEight === true && t.superEightDrawMode === 'single';
                    var _manualBtn = (_faseEhElim || _super8Complete) ? '' : `<button class="btn btn-warning hover-lift${_glowGame}" onclick="event.stopPropagation(); window._drawBtnBusy&&window._drawBtnBusy(this,'${t.id}'); window._confirmManualAutoDraw('${t.id}')">${_adManualLbl}</button>`;
                    sortearBtn = _manualBtn;   // o "Avançar de Fase" entra depois, uma vez só, pros três ramos
                }
            } else if (isCurrentLeaguePhase && t.drawManual) {
                sortearBtn = (t.status === 'closed' && !hasDraw) ? `<button class="btn btn-warning hover-lift${_glowGame}" onclick="event.stopPropagation(); window._drawBtnBusy&&window._drawBtnBusy(this,'${t.id}'); window.generateDrawFunction('${t.id}')">🎲 Sortear</button>` : '';
                sortearAberto = (t.status !== 'closed' && !hasDraw) ? `<button class="btn btn-warning hover-lift${_glowGame}" onclick="${sortearOnClick}">🎲 Sortear</button>` : '';
                if (hasDraw && !(t.superEight === true && t.superEightDrawMode === 'single')) {
                    sortearBtn = `<button class="btn btn-warning hover-lift" onclick="event.stopPropagation(); window._drawBtnBusy&&window._drawBtnBusy(this,'${t.id}'); window.generateDrawFunction('${t.id}')">🎲 Próxima Rodada</button>`;
                }
            } else {
                // v1.0.96-beta: status='closed' agora roteia via _handleSortearClick(false)
                // → showUnifiedResolutionPanel → painel correto (P2 / grupos / final review).
                // Antes chamava generateDrawFunction direto, que pulava painel de grupos
                // quando user havia cancelado antes — sorteava com defaults silenciosos.
                // User: 'quando coloquei para sortear depois de ter cancelado ele sorteou
                // direto sem me perguntar novamente a formação dos grupos.'
                const _formedOpening=typeof window._hasFormedOpening==='function' && window._hasFormedOpening(t);
                const firstAction=_formedOpening ? '🎾 Gerar jogos' : '🎲 ' + _t('btn.draw');
                sortearBtn = (t.status === 'closed' && !hasDraw) ? `<button class="btn btn-warning hover-lift${_glowGame}" onclick="event.stopPropagation(); window._drawBtnBusy&&window._drawBtnBusy(this,'${t.id}'); window._handleSortearClick('${t.id}', false)">${firstAction}</button>` : '';
                sortearAberto = (t.status !== 'closed' && !hasDraw) ? `<button class="btn btn-warning hover-lift${_glowGame}" onclick="${sortearOnClick}">${firstAction}</button>` : '';
                if (!hasDraw && window._autoStructuredOpeningEligible && window._autoStructuredOpeningEligible(t)) {
                    var _preparation=window._structuredOpeningPreparation && window._structuredOpeningPreparation[String(t.id)];
                    var _retry=_preparation && _preparation.error;
                    if (!_preparation) {
                        try { _retry=!!sessionStorage.getItem('sp_structured_opening_attempt_'+String(t.id)); } catch (_) {}
                    }
                    sortearBtn=_retry
                      ? `<button class="btn btn-warning hover-lift" onclick="event.stopPropagation();window._prepareStructuredOpeningOnce('${_escAttr(t.id)}',true)">Tentar preparar jogos</button>`
                      : `<button class="btn btn-outline" disabled>Preparando jogos…</button>`;
                    sortearAberto='';
                }
            }
            // v4.1.14: Sorteio EM ANDAMENTO deste torneio → o botão fica cinza "Sorteando…"
            // mesmo se o detalhe re-renderizar (save async / onSnapshot) ANTES do painel de
            // solução (resto/pow2/sem-dupla) aparecer — não reverte pra "Sortear".
            if (window._drawingTid && String(window._drawingTid) === String(t.id)) {
                const _busyLabel=typeof window._hasFormedOpening==='function' && window._hasFormedOpening(t) ? 'Gerando jogos…' : 'Sorteando…';
                const _busyBtn = `<button class="btn btn-warning" disabled style="filter:grayscale(0.9) brightness(0.82);opacity:0.85;cursor:wait;"><span class="btn-spinner" aria-hidden="true"></span>${_busyLabel}</button>`;
                if (sortearBtn) sortearBtn = _busyBtn;
                if (sortearAberto) sortearAberto = _busyBtn;
            }
            // ⭐ O "Avançar de Fase" entra POR ÚLTIMO e UMA VEZ SÓ — depois do troca-por-"Sorteando…"
            // acima, que é sobre o SORTEIO e não deve engolir a ação de avançar.
            if (_advBtn) sortearBtn = _advBtn + sortearBtn;
        }

        if (tournamentId) {
            const _inviterUid = (window.AppStore.currentUser && window.AppStore.currentUser.uid) || '';
            const inviteUrl = window._tournamentUrl(t.id) + (_inviterUid ? '?ref=' + encodeURIComponent(_inviterUid) : '');
            const inviteText = (typeof window._tournamentInviteText === 'function')
                ? window._tournamentInviteText(t, inviteUrl)
                : ('🏆 Torneio: ' + t.name + '\nAcesse o link abaixo para se inscrever:\n' + inviteUrl);
            // Safe version for embedding in onclick attributes (escape quotes and newlines)
            const inviteTextSafe = inviteText.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n');
            const _friendCount = (window.AppStore.currentUser && window.AppStore.currentUser.friends && window.AppStore.currentUser.friends.length > 0) ? ' (' + window.AppStore.currentUser.friends.length + ')' : '';
            // ── v1.8.11 · O CONVITE NÃO NASCE ATRÁS DO CHROME ───────────────────────
            // O card usava `top:1rem` — 16px do TOPO DA VIEWPORT, ou seja, atrás da
            // topbar, do back-header e da barra de busca sticky. Medido no relato do dono
            // (print, 11/ago): a primeira linha do convite (Amigos / WhatsApp / Copiar)
            // some por baixo da barra.
            //
            // `--scroll-anchor` é a FONTE ÚNICA de "tudo que fica grudado no topo"
            // (topbar + dropdown do hamburger + back-header + barra sticky + 12px de
            // respiro), publicada pelo _reflowChrome e já usada por todo scrollIntoView do
            // app. Ela nasceu do MESMO defeito: o auto-scroll do "meu jogo" pousava com o
            // card atrás da barra. Número fixo erraria — a topbar quebra em 2 linhas no
            // mobile, o dropdown abre/fecha e a barra só existe em algumas telas.
            //
            // O `max-height` fecha a outra metade: sem teto o conteúdo (QR + campo de
            // e-mail) estoura a tela em aparelho baixo e o fim do convite fica
            // inalcançável — o mesmo defeito que a v1.6.91 corrigiu no showAlertDialog.
            // ⚠️ `100%`, NUNCA `100vh`: o overlay pai já é fixed com height:100%, e sob
            // `zoom` no body a unidade de viewport estoura a tela. É cânone do projeto e
            // tem teste varrendo (tests/area-scaling-canon.test.js) — foi ele que pegou
            // este erro meu. Ver [[project_web_area_scaling_canon]].
            const inviteModalHtml = `
             <div id="invite-modal-${t.id}" class="invite-modal-container" style="display: none; position: fixed; top: var(--scroll-anchor, 120px); left: 0; width: 100%; height: calc(100% - var(--scroll-anchor, 120px)); background: rgba(0,0,0,0.6); z-index: 9999; cursor: default; box-sizing: border-box;" onclick="event.stopPropagation();if(event.target===this)closeInviteModal('${t.id}')">
                <div style="position:absolute;top:4px;left:50%;transform:translateX(-50%);background: var(--bg-card); width: calc(100% - 2rem); max-width: 340px; max-height:calc(100% - 16px); overflow-y:auto; -webkit-overflow-scrolling:touch; border-radius: 16px; border: 1px solid var(--border-color); box-shadow: 0 20px 40px rgba(0,0,0,0.4); animation: fadeIn 0.2s ease; box-sizing: border-box;" onclick="event.stopPropagation()">

                   <div style="padding:0.65rem 0.75rem;border-bottom:1px solid var(--border-color);text-align:center;font-size:0.85rem;font-weight:700;color:var(--text-bright);">Convidar para o Torneio</div>

                   <div style="padding: 0.6rem 0.85rem; display: flex; flex-direction: column; gap: 0.6rem; box-sizing: border-box;">

                      <!-- 3 buttons row -->
                      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">
                         <button class="btn btn-success btn-sm hover-lift" id="invite-friends-btn-${t.id}" style="flex-direction:column;gap:1px;padding:8px 4px;font-size:0.65rem;display:flex;align-items:center;justify-content:center;" onclick="event.stopPropagation(); window._inviteFriendsToTournament('${t.id}', '${inviteTextSafe}')">
                            <span style="font-size:1.1rem;">👥</span>Amigos${_friendCount}
                         </button>
                         <button class="btn btn-whatsapp btn-sm hover-lift" style="flex-direction:column;gap:1px;padding:8px 4px;font-size:0.65rem;display:flex;align-items:center;justify-content:center;" onclick="window.open('https://api.whatsapp.com/send?text=' + encodeURIComponent('${inviteTextSafe}'), '_blank')">
                            <span style="font-size:1.1rem;">💬</span>WhatsApp
                         </button>
                         <button class="btn btn-primary btn-sm hover-lift" style="flex-direction:column;gap:1px;padding:8px 4px;font-size:0.65rem;display:flex;align-items:center;justify-content:center;" onclick="event.stopPropagation(); navigator.clipboard.writeText('${inviteTextSafe}').then(function(){showNotification(window._t('share.copied'),'Mensagem do convite copiada','success');}).catch(function(){try{var i=document.createElement('textarea');i.value='${inviteTextSafe}';document.body.appendChild(i);i.select();document.execCommand('copy');document.body.removeChild(i);showNotification(window._t('share.copied'),'Mensagem do convite copiada','success');}catch(e){showNotification('Link','${inviteUrl}','info');}})">
                            <span style="font-size:1.1rem;">📋</span>Copiar
                         </button>
                      </div>
                      <button class="btn btn-outline btn-sm hover-lift" style="width:100%;display:flex;align-items:center;justify-content:center;gap:7px;padding:8px 12px;font-size:0.76rem;font-weight:800;border-color:rgba(96,165,250,0.7);color:var(--sp-c-93c5fd,#93c5fd);" onclick="event.stopPropagation(); window._shareTournament('${t.id}')">
                         📤 Compartilhar convite
                      </button>
                      <div id="invite-friends-status-${t.id}" style="font-size: 0.68rem; color: var(--text-muted); text-align: center; min-height:0;"></div>

                      <!-- QR Code centered -->
                      <div style="text-align: center;">
                         <div style="background: white; padding: 6px; border-radius: 10px; display: inline-block;">
                            <img src="https://api.qrserver.com/v1/create-qr-code/?size=120x120&color=111111&data=${encodeURIComponent(inviteUrl)}" alt="QR Code" width="120" height="120" style="display: block;">
                         </div>
                         <div style="font-size: 0.6rem; color: var(--text-muted); margin-top: 3px;">Escaneie para se inscrever</div>
                         <button class="btn btn-sm hover-lift" style="margin-top:8px;background:rgba(139,92,246,0.15);color:var(--sp-c-c4b5fd,#c4b5fd);border:1px solid rgba(139,92,246,0.3);border-radius:10px;padding:7px 16px;font-size:0.72rem;font-weight:600;cursor:pointer;" onclick="event.stopPropagation(); window._openTournamentInvitePrint('${t.id}')">🖨️ Imprimir convite</button>
                      </div>

                      <!-- Email — SÓ organizador/co-organizador (L1.3a, 2.1.69) -->
                      <!-- ⛔ Este bloco vivia dentro de if (tournamentId) e ANTES de qualquer
                           if (isOrg): QUALQUER pessoa logada via o campo e mandava e-mail com
                           assunto e corpo escolhidos por ela, saindo do remetente do produto.
                           ⚠️ Esconder o campo NAO E a defesa — e so a cortesia. A autoridade
                           final e a Function sendTournamentInvite, que confere a mesma regua
                           canonica de organizador no servidor e recusa com permission-denied
                           mesmo que alguem chame por fora da tela.
                           ⚠️ Sem crase neste comentario: ele mora dentro de um template
                           literal e uma crase fecharia a string do html inteiro. -->
                      ${(typeof window._isUserOrgOrCoHost === 'function' && window._isUserOrgOrCoHost(t, window.AppStore.currentUser)) ? `
                      <div style="font-size:0.65rem;font-weight:600;color:var(--text-muted);letter-spacing:0.3px;">Convide por e-mail</div>
                      <div style="display: flex; gap: 6px; align-items: stretch; margin-top:-3px;">
                         <input type="email" placeholder="email@exemplo.com" id="invite-email-${t.id}" style="flex: 1; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--border-color); background: var(--bg-dark); color: var(--text-main); font-size: 0.75rem; min-width: 0; box-sizing: border-box;">
                         <button class="btn btn-indigo btn-sm hover-lift" style="font-size:0.75rem;" onclick="event.stopPropagation(); window._sendTournamentInviteEmail('${t.id}')">E-mail</button>
                      </div>` : ''}

                   </div>
                </div>
             </div>
          `;

            const editModalHtml = '';

            const rulesActionLabel = _t('org.rules');

            if (isOrg) {
                const startTournamentBanner = '';

                // v4.1.x: o status "Torneio em andamento" agora vive no TOPO-CENTRO do box de
                // progresso (window._buildProgressInner) — não duplica aqui. Ver tournaments-utils.
                const startedBadge = '';

                // Contagem regressiva de sorteio automático (Suíço com auto-draw; Liga usa o countdown com ticker na seção de eventos)
                let autoDrawCountdownHtml = '';
                if (isAutoDrawFormat && !isLigaFormat && !t.drawManual && t.drawFirstDate) {
                    const _nextDraw = window._calcNextDrawDate(t);
                    if (_nextDraw) {
                        const _now = new Date();
                        const _diff = _nextDraw.getTime() - _now.getTime();
                        if (_diff > 0) {
                            const _d = Math.floor(_diff / 86400000);
                            const _h = Math.floor((_diff % 86400000) / 3600000);
                            const _m = Math.floor((_diff % 3600000) / 60000);
                            const _parts = [];
                            if (_d > 0) _parts.push(_d + 'd');
                            if (_h > 0) _parts.push(_h + 'h');
                            _parts.push(_m + 'min');
                            autoDrawCountdownHtml = `<div style="display:inline-flex;align-items:center;gap:8px;padding:8px 14px;background:rgba(251,146,60,0.12);border:1px solid rgba(251,146,60,0.3);border-radius:10px;font-size:0.8rem;">
                                <span style="color:var(--sp-c-fb923c,#fb923c);font-weight:700;">⏱️ Próximo sorteio em</span>
                                <span style="color:var(--sp-c-fb923c,#fb923c);font-weight:800;">${_parts.join(' ')}</span>
                            </div>`;
                        } else {
                            autoDrawCountdownHtml = `<div style="display:inline-flex;align-items:center;gap:8px;padding:8px 14px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.3);border-radius:10px;font-size:0.8rem;">
                                <span style="color:var(--sp-c-34d399,#34d399);font-weight:700;">⏱️ Sorteio pendente</span>
                                <span style="color:var(--text-muted);">Rodada pronta para ser gerada</span>
                            </div>`;
                        }
                    }
                }

                // --- Build actionsHtml based on tournament state ---
                if (isFinished) {
                    // Torneio encerrado — mostrar pódio + Ver Chaves
                    // v3.1.33: CANÔNICO — pódio(s) + classificação(ões) numa fonte só
                    // (store.js · _renderPodiumsAndClassif). Regra por configuração: 1 linha
                    // ou N linhas com grande final → 1 pódio + classificação geral; 2/4 linhas
                    // separadas → 1 pódio + 1 classificação POR linha. NÃO duplicar a lógica
                    // aqui — qualquer ajuste de apresentação é feito SÓ na função canônica.
                    actionsHtml = `
                   ${inviteModalHtml}
                   <div class="tournament-action-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:1rem;">
                     <button class="btn btn-outline btn-sm hover-lift" onclick="window.location.hash='#rules/${t.id}'">📋 ${rulesActionLabel}</button>
                     <button class="btn btn-outline btn-sm hover-lift" onclick="window.location.hash='#participants/${t.id}'">👥 Inscritos</button>
                     <button class="btn btn-outline btn-sm hover-lift" onclick="event.stopPropagation(); window._printTournament('${t.id}')">🖨️ Imprimir</button>
                     <button class="btn btn-outline btn-sm hover-lift" onclick="event.stopPropagation(); window._exportTournamentCSV('${t.id}')">📊 Exportar CSV</button>
                     ${!isOrg && isConfirmedReferee && typeof window._downloadTournamentSumula === 'function' ? `<button class="btn btn-outline btn-sm hover-lift" onclick="event.stopPropagation();window._downloadTournamentSumula('${_escAttr(t.id)}', 'both')">📋 Súmulas</button><button class="btn btn-outline btn-sm hover-lift" onclick="event.stopPropagation();window._downloadTournamentSumula('${_escAttr(t.id)}', 'landscape', true)">📋 Presença</button>` : ''}
                   </div>
                 `;
                } else if (hasDraw) {
                    // Sorteio já feito — mostrar Iniciar Torneio ou badge Em Andamento
                    actionsHtml = `
                   ${inviteModalHtml}
                   ${isCurrentLeaguePhase ? '' : startTournamentBanner}
                   ${isCurrentLeaguePhase ? '' : startedBadge}
                   ${autoDrawCountdownHtml ? `<div style="margin-top:1rem;text-align:center;">${autoDrawCountdownHtml}</div>` : ''}
                   <div class="tournament-action-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:1rem;">
                     <button class="btn btn-outline btn-sm hover-lift" onclick="window.location.hash='#rules/${t.id}'">📋 ${rulesActionLabel}</button>
                     <button class="btn btn-outline btn-sm hover-lift" onclick="window.location.hash='#participants/${t.id}'">👥 Inscritos</button>
                     <button class="btn btn-outline btn-sm hover-lift" onclick="event.stopPropagation(); window._printTournament('${t.id}')">🖨️ Imprimir</button>
                     <button class="btn btn-outline btn-sm hover-lift" onclick="event.stopPropagation(); window._exportTournamentCSV('${t.id}')">📊 Exportar CSV</button>
                     ${!isOrg && isConfirmedReferee && typeof window._downloadTournamentSumula === 'function' ? `<button class="btn btn-outline btn-sm hover-lift" onclick="event.stopPropagation();window._downloadTournamentSumula('${_escAttr(t.id)}', 'both')">📋 Súmulas</button><button class="btn btn-outline btn-sm hover-lift" onclick="event.stopPropagation();window._downloadTournamentSumula('${_escAttr(t.id)}', 'landscape', true)">📋 Presença</button>` : ''}
                   </div>
                 `;
                } else {
                    // A ficha mostra os cards, mas a CHAMADA continua sendo uma rota explícita.
                    // O botão não depende de haver sorteio: é a porta para filtros, presença e W.O.
                    actionsHtml = `
                   ${inviteModalHtml}
                   ${teamEnrollModalHtml}
                   <div class="tournament-action-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:1rem;">
                     <button class="btn btn-outline btn-sm hover-lift" onclick="event.stopPropagation(); window.location.hash='#rules/${t.id}'">📋 ${rulesActionLabel}</button>
                     <button class="btn btn-outline btn-sm hover-lift" onclick="event.stopPropagation(); window.location.hash='#participants/${t.id}'">👥 Inscritos</button>
                   </div>
                   ${autoDrawCountdownHtml ? `<div style="margin-top:1rem;text-align:center;">${autoDrawCountdownHtml}</div>` : ''}
                 `;
                }
            } else if (!window.AppStore.currentUser) {
                // Non-logged-in visitor viewing tournament
                if (isAberto) {
                    // Enrollments open — show enroll CTA (login triggered on click)
                    actionsHtml = `
                   ${teamEnrollModalHtml}
                   <div id="visitor-enroll-cta" style="margin-top:1.5rem;padding:24px;background:linear-gradient(135deg,rgba(16,185,129,0.18),rgba(5,150,105,0.12));border:2px solid rgba(16,185,129,0.5);border-radius:16px;text-align:center;">
                      <h3 style="color:var(--sp-c-4ade80,#4ade80);font-size:1.3rem;font-weight:800;margin-bottom:6px;">Participe deste torneio!</h3>
                      <p style="color:var(--sp-c-94a3b8,#94a3b8);font-size:0.9rem;margin-bottom:16px;">Clique abaixo para se inscrever.</p>
                      <button class="btn btn-success btn-cta hover-lift" onclick="event.stopPropagation(); window._spinButton(this, '${_t('enroll.processing')}'); window.enrollCurrentUser('${t.id}')">
                         \u2705 Inscrever-se
                      </button>
                   </div>
                 `;
                } else if (isFinished) {
                    // Tournament finished
                    actionsHtml = `
                   <div id="visitor-closed-cta" style="margin-top:1.5rem;padding:24px;background:linear-gradient(135deg,rgba(239,68,68,0.12),rgba(185,28,28,0.08));border:2px solid rgba(239,68,68,0.35);border-radius:16px;text-align:center;">
                      <h3 style="color:var(--sp-c-f87171,#f87171);font-size:1.15rem;font-weight:700;margin-bottom:6px;">Torneio Encerrado</h3>
                      <p style="color:var(--sp-c-94a3b8,#94a3b8);font-size:0.88rem;margin-bottom:16px;">Este torneio j\u00E1 foi finalizado. Que tal criar o seu pr\u00F3prio?</p>
                      <button class="btn btn-primary btn-cta hover-lift" onclick="event.stopPropagation(); window.location.hash='#dashboard'">
                         \u{1F3C6} Criar Meu Torneio
                      </button>
                   </div>
                 `;
                } else {
                    // Enrollments closed but tournament still running
                    actionsHtml = `
                   <div id="visitor-closed-cta" style="margin-top:1.5rem;padding:24px;background:linear-gradient(135deg,rgba(251,191,36,0.12),rgba(217,119,6,0.08));border:2px solid rgba(251,191,36,0.35);border-radius:16px;text-align:center;">
                      <h3 style="color:var(--sp-c-fbbf24,#fbbf24);font-size:1.15rem;font-weight:700;margin-bottom:6px;">Inscri\u00E7\u00F5es Encerradas</h3>
                      <p style="color:var(--sp-c-94a3b8,#94a3b8);font-size:0.88rem;margin-bottom:16px;">Infelizmente as inscri\u00E7\u00F5es deste torneio j\u00E1 foram encerradas. Que tal criar o seu pr\u00F3prio?</p>
                      <button class="btn btn-primary btn-cta hover-lift" onclick="event.stopPropagation(); window.location.hash='#dashboard'">
                         \u{1F3C6} Criar Meu Torneio
                      </button>
                   </div>
                 `;
                }
            } else {
                actionsHtml = `
               ${inviteModalHtml}
               ${teamEnrollModalHtml}
               ${hasDraw ? `
               <div style="margin-top:1rem;">
                 <button class="btn btn-primary hover-lift sp-view-bracket" style="width:100%;font-size:0.95rem;padding:12px;margin-bottom:10px;" onclick="window._scrollToBracketSection('${t.id}')">🏆 Ver Chaves</button>
                 <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                   <button class="btn btn-outline btn-sm hover-lift" onclick="window.location.hash='#rules/${t.id}'">📋 ${rulesActionLabel}</button>
                   <button class="btn btn-outline btn-sm hover-lift" onclick="window.location.hash='#participants/${t.id}'">👥 Inscritos</button>
                 </div>
               </div>` : `
               <div class="d-flex justify-between align-center mt-4 pt-4" style="border-top: 1px solid var(--sp-b-255-255-255-015,rgba(255,255,255,0.15));">
                  <div class="d-flex gap-2">
                     <button class="btn btn-sm hover-lift" style="background: var(--sp-g-255-255-255-02,rgba(255,255,255,0.2)); color: white; border: none; font-weight: 600;" onclick="window.location.hash='#rules/${t.id}'">${rulesActionLabel}</button>
                  </div>
               </div>`}
             `;
            }
        } else {
            actionsHtml = `
            ${teamEnrollModalHtml}
          `;
        }

        var _cardTextColor = _coverBackground ? _coverBackground.textColor : ((_isLight && !venuePhotoBg) ? '#1f2937' : 'white');
        // v2.3.72: SEM box no card inteiro (não mata a foto). Caixas de leitura
        // ficam SÓ nos blocos de info de fonte pequena/cor fraca (datas,
        // cronômetro, inscritos, formato/acesso). _pReadBg = fundo escuro legível
        // aplicado por bloco só quando há foto do local.
        var _photoPanel = '';
        // v2.6.43: read box theme-aware (escuro→box claro/texto escuro; claro→box escuro/texto claro)
        var _rb = (venuePhotoBg && typeof window._photoReadBox === 'function') ? window._photoReadBox() : null;
        var _pReadBg = _rb ? _rb.bg : '';
        var _pReadFg = _rb ? _rb.fg : '#f1f5f9';
        var _pReadBd = _rb ? _rb.border : 'rgba(255,255,255,0.12)';

        // Em toda ficha, data e resumo de inscritos/categorias ficam junto da
        // identidade do torneio, antes de pódios e classificação. Cards de lista
        // preservam o resumo no rodapé.
        var _detailOverviewAtTop = !!tournamentId;
        var _statsSummaryHtml = `
               <!-- Stats Column -->
                <div style="display: inline-flex; flex-direction: column; gap: 8px; width: 100%;">
                    <div id="stat-boxes-row" ${_pReadBg ? 'data-photo-bg="'+_pReadBg+'" data-photo-fg="'+_pReadFg+'" data-photo-bd="'+_pReadBd+'"' : ''} style="display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-start;">
                        <div class="stat-box" data-stat="inscritos" ${_pReadBg ? 'style="background:' + window._spCor(_pReadBg, 'background')+';color:'+_pReadFg+' !important;border:1px solid ' + window._spCor(_pReadBd, 'borda')+';"' : ''}>
                           <span style="font-size: 1.1rem; margin-right: 4px;">👤</span>
                           <span class="stat-value" style="font-size: 1.4rem; font-weight: 800; line-height: 1; opacity: 0.95;">${window._dashNum ? window._dashNum(individualCount, t, _ccDetail.confiavel) : individualCount}</span>
                           <span style="font-size: 0.65rem; text-transform: uppercase; letter-spacing: 1px; margin-left: 8px; opacity: 0.8;">Inscritos</span>
                        </div>
                        ${teamCount > 0 ? `
                        <div class="stat-box" data-stat="equipes" ${_pReadBg ? 'style="background:' + window._spCor(_pReadBg, 'background')+';color:'+_pReadFg+' !important;border:1px solid ' + window._spCor(_pReadBd, 'borda')+';"' : ''}>
                           <span style="font-size: 1.1rem; margin-right: 4px;">👥</span>
                           <span class="stat-value" style="font-size: 1.4rem; font-weight: 800; line-height: 1; opacity: 0.95;">${window._dashNum ? window._dashNum(teamCount, t, _ccDetail.confiavel) : teamCount}</span>
                           <span style="font-size: 0.65rem; text-transform: uppercase; letter-spacing: 1px; margin-left: 8px; opacity: 0.8;">Equipes</span>
                        </div>
                        ` : ''}
                        ${standbyCount > 0 ? `
                        <div class="stat-box" data-stat="waitlist" style="${window._waitlistStatBoxStyle(_rb)}">${window._waitlistStatBoxHtml(standbyCount, _rb)}</div>
                        ` : ''}
                    </div>
                    ${(typeof window._buildCategoryCountHtml === 'function') ? window._buildCategoryCountHtml(t) : ''}
                </div>
        `;

        var _isMoveerFinalsCard = String(t.id) === 'tour_1795032904592_b767e74d477070775d1086045c6bfe12';
        var _isMoveerFinalsDetail = _isMoveerFinalsCard && !!tournamentId;
        var _detailLogoSrc = _isMoveerFinalsDetail ? '' : window._tourLogoSrc(t);
        var _dateInActions = !!(tournamentId && dateCardHtml && (_detailLogoSrc || _isMoveerFinalsDetail));
        return `
        <div class="card mb-3${venuePhotoBg ? ' card-has-photo' : ''}${_isMoveerFinalsCard ? ' sp-moveer-finals-card' : ''}"${vphotoAttrs} style="position:relative;${venuePhotoBg ? venuePhotoBg : 'background: ' + window._spCor(bgGradient, 'background') + ';'} color: ${window._spCor(_cardTextColor, 'color')}; border: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.1); transition: transform 0.2s; ${!tournamentId ? 'cursor: pointer;' : ''}" ${!tournamentId ? `onclick="window._openTournamentCard(event, '${t.id}')" ` : ''}>
          <div class="card-body p-4" style="${_photoPanel}${isOrg ? 'padding-bottom: 38px;' : ''}">
            ${_isMoveerFinalsCard && !tournamentId ? '<div class="sp-moveer-finals-mark" role="img" aria-label="MOVEER SÉRIES 2026 FINALS · REI E RAINHA"><img src="/assets/moveer-2026/tv/event-art.jpeg" alt=""></div>' : ''}
            <!-- Top Row: Icon/Modality | Status (same line on mobile) -->
            <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.8rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; flex-wrap: wrap; gap: 4px;">
               <div style="display: flex; align-items: center; gap: 6px; opacity: 0.65; min-width: 0;">
                  <span style="font-size: 1.1rem;">${getSportIcon(t.sport)}</span>
                  <span>${cleanSportName(t.sport) || 'Esporte'}</span>
               </div>
               <div style="color: ${window._spCor(statusColor, 'color')}; background: ${window._spCor(statusBg, 'background')}; padding: 4px 10px; border-radius: 12px; font-size: 0.7rem; font-weight: ${statusFontWeight}; white-space: nowrap; margin-left: auto;">
                  ${statusText}
               </div>
            </div>
            ${enrollBtnHtml ? `<div style="display: flex; flex-direction: column; align-items: flex-end; margin-top: 6px; gap: 4px;">
               ${enrollBtnHtml}
               ${tournamentId ? `<div style="font-size: 0.65rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; opacity: 0.6;">Inscrição: ${enrollmentText}</div>` : ''}
            </div>` : (tournamentId ? `<div style="display: flex; justify-content: flex-end; margin-top: 6px; font-size: 0.65rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; opacity: 0.6;">Inscrição: ${enrollmentText}</div>` : '')}
            ${_myPaymentAccess ? `<div style="display:flex;justify-content:flex-end;margin-top:6px;"><button class="btn btn-sm btn-indigo hover-lift" type="button" onclick="event.stopPropagation();window._openTournamentRegistrationPayment('${_escAttr(t.id)}')">💳 Pagamento da inscrição</button></div>` : ''}
            ${!tournamentId && t.isPublic === true && !t.organizerOnly && !t.membersOnly && !t.isSandbox &&
              /^[A-Za-z0-9_-]+$/.test(String(t.id))
              ? `<div style="display:flex;justify-content:flex-end;margin-top:6px;"><button class="btn btn-outline btn-sm" type="button" onclick="event.stopPropagation();window.location.hash='#phase-preview/${_escAttr(t.id)}'">Prévia da fase</button></div>`
              : ''}

            ${pendingInviteBannerHtml}

            ${/* ⭐ A IDENTIDADE DE SANDBOX É ESTA TARJA, NÃO O NOME (2.1.88).
                 Até a 2.1.87 o sandbox se anunciava com um "(SB) " colado no nome — e nome
                 é ESTADO do torneio: prefixá-lo é adulterar a cópia que o sandbox existe
                 pra reproduzir. Ordem do dono: _"preserve a identidade visual de sandbox por
                 banner/isSandbox, não pelo nome"_. A tarja é a mesma do cartão do dashboard,
                 e some sozinha em torneio real porque depende só de `isSandbox`. */ ''}
            ${t.isSandbox ? `<div style="background:#b91c1c;color:#fff;text-align:center;font:800 11px/1.5 -apple-system,BlinkMacSystemFont,sans-serif;letter-spacing:1.5px;padding:6px 8px;border-radius:8px;margin-top:10px;">🧪 SANDBOX · TORNEIO DE TESTE</div>` : ''}

            <!-- Middle Left: Nome + Logo + Favorito -->
            <!-- Logo: na tela de detalhe ocupa 1/3 da largura do card (max 160px), cap responsivo via CSS min() -->
            <div class="sp-tournament-identity-row" style="display: flex; align-items: ${(_detailLogoSrc || _isMoveerFinalsDetail) && tournamentId ? 'flex-start' : 'center'}; gap: ${(_detailLogoSrc || _isMoveerFinalsDetail) && tournamentId ? '18px' : '14px'}; margin: 1.8rem 0 0.5rem 0;">
              ${tournamentId && dateCardHtml && !_dateInActions ? `<div class="sp-tournament-date-stack sp-tournament-identity-date">${calendarDateHtml(dateCardHtml)}</div>` : ''}
              ${_isMoveerFinalsDetail ? '<div class="sp-moveer-finals-mark" role="img" aria-label="MOVEER SÉRIES 2026 FINALS · REI E RAINHA"><img src="/assets/moveer-2026/tv/event-art.jpeg" alt=""></div>' : ''}
              ${_detailLogoSrc ? `
                <div class="sp-tournament-logo" style="position:relative;width:33%;min-width:100px;flex-shrink:0;aspect-ratio:${window._tournamentLogoAspect ? window._tournamentLogoAspect(t) : 1};">
                  <img src="${_detailLogoSrc}" alt="Logo do torneio"
                    style="width:100%;height:100%;border-radius:${window._tournamentLogoRadius(t)};object-fit:contain;display:block;${tournamentId && isOrg ? 'cursor:pointer;' : ''}"
                    ${tournamentId && isOrg ? `onclick="event.stopPropagation(); window._editTournamentLogoFromDetail('${window._safeHtml(t.id)}')" title="Clique para editar o logo"` : ''}
                  >
                </div>
              ` : ''}
              <div class="sp-tournament-title-slot" style="flex:1;min-width:0;display:flex;flex-direction:column;align-self:stretch;">
                <h4 class="tournament-card-title${String(t.name || '').trim().length <= 12 ? ' tournament-card-title--short' : ''}" style="margin:0;font-weight:800;color:${/^#[0-9a-f]{6}$/i.test(t.titleColor || '') ? t.titleColor : 'white'};text-shadow:0 1px 3px rgba(0,0,0,0.9);text-align:left;">
                  ${window._safeHtml(t.name)}
                </h4>
                ${tournamentId && t.venuePlaceId && (_dateInActions || !dateCardHtml) ? '<span data-vlogo-pid="' + window._safeHtml(t.venuePlaceId) + '" title="Logo do local" aria-label="Logo do local" style="width:clamp(42px,6vw,64px);aspect-ratio:1/1;display:none;margin-top:10px;"></span>' : ''}
              </div>
              ${/* v2.7.36: coração de favorito SEMPRE à direita, alinhado à 1ª linha do nome
                    (align-self:flex-start + margin-top centra na primeira linha do h4). */ ''}
              ${tournamentId ? `<div class="sp-tournament-right-rail"><span data-fav-id="${t.id}" onclick="event.stopPropagation(); window._toggleFavorite('${t.id}', event)" title="${(typeof window._isFavorite === 'function' && window._isFavorite(t.id)) ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}" style="font-size:1.5rem;cursor:pointer;flex-shrink:0;align-self:flex-start;margin-top:6px;color:${window._spCor((typeof window._isFavorite === 'function' && window._isFavorite(t.id)) ? '#f43f5e' : 'rgba(255,255,255,0.4)', 'color')};transition:all 0.2s;line-height:1;" onmouseover="this.style.opacity='0.8'" onmouseout="this.style.opacity='1'">${(typeof window._isFavorite === 'function' && window._isFavorite(t.id)) ? '❤️' : '♡'}</span>${dateCardHtml && !_dateInActions && t.venuePlaceId ? '<span data-vlogo-pid="' + window._safeHtml(t.venuePlaceId) + '" title="Logo do local" aria-label="Logo do local" style="width:clamp(42px,6vw,64px);aspect-ratio:1/1;display:none;"></span>' : ''}</div>` : ''}
              ${!tournamentId ? `<span data-fav-id="${t.id}" onclick="event.stopPropagation(); window._toggleFavorite('${t.id}', event)" style="font-size:1.8rem;cursor:pointer;flex-shrink:0;align-self:flex-start;color:${window._spCor((typeof window._isFavorite === 'function' && window._isFavorite(t.id)) ? '#f43f5e' : 'rgba(255,255,255,0.4)', 'color')};transition:all 0.2s;line-height:1;" onmouseover="this.style.opacity='0.8'" onmouseout="this.style.opacity='1'">${(typeof window._isFavorite === 'function' && window._isFavorite(t.id)) ? '❤️' : '♡'}</span>` : ''}
            </div>
            ${/* v2.8.67: enquete ativa → botão brilhante logo abaixo do nome */ ''}
            ${(tournamentId && typeof window._opButtonHtml === 'function') ? window._opButtonHtml(t) : ''}
            ${/* v2.3.96: rede de segurança — sorteio em revisão (só organizador) */ ''}
            ${(typeof window._renderPendingDrawBanner === 'function') ? window._renderPendingDrawBanner(t) : ''}
            ${/* Na ficha, pódio e classificação vêm depois da visão geral do evento. */ ''}
            ${tournamentId ? `<div class="sp-tournament-date-actions${_dateInActions ? ' sp-tournament-date-actions--logo' : ''}"><div class="sp-tournament-actions">
              ${(tournamentId && isOrg && typeof window._devWhatsAppBtnHtml === 'function') ? window._devWhatsAppBtnHtml({ twoLine: true, extra: 'min-height:44px;padding:4px 10px;font-size:0.75rem;' }) : ''}
              ${!isFinished ? `<button class="btn btn-warning btn-sm hover-lift" onclick="event.stopPropagation(); openInviteModal('${t.id}')">📤 Convidar</button>` : ''}
              ${/* Grupo do torneio no WhatsApp — BOTÃO ÚNICO (1.8.31). Ele mora à esquerda de
                    "Desinscrever-se" quando esse bloco existe (inscrito + inscrições abertas);
                    AQUI é o mesmo botão, pra TODOS os outros estados. A condição é o
                    complemento exato da de lá, então ele aparece sempre e nunca duas vezes.
                    ⚠️ O buraco que isto fecha: organizador INSCRITO com as inscrições já
                    FECHADAS não caía em nenhum dos dois lados — e como o chip das Ferramentas
                    saiu na 1.8.30, ele ficava sem NENHUM acesso ao grupo (era o estado do
                    Confra). Criar/trocar/abrir agora vivem no painel que este botão abre. */ ''}
              ${(!_waChipJuntoDoEnroll && typeof window._waGrpTournamentJoinChip === 'function') ? window._waGrpTournamentJoinChip(t) : ''}
            </div>${_dateInActions ? `<div id="sp-tournament-detail-date" class="sp-tournament-date-stack">${calendarDateHtml(dateCardHtml)}</div>` : ''}</div>` : ''}

            <!-- Sem card visual de data, a data textual permanece sob a identidade. -->
            <div style="display:${dateCardHtml ? 'none' : 'flex'};align-items:center;gap:12px;min-width:0;">
              ${dateCardHtml ? '' : `
              ${calendarDateHtml(`<div style="display:inline-block;font-size:0.9rem;font-weight:500;${_pReadBg ? 'background:' + window._spCor(_pReadBg, 'background')+';color:'+_pReadFg+' !important;border-radius:10px;padding:7px 11px;align-self:flex-start;' : 'opacity:0.7;'}">${datesGridHtml}</div>`)}
              `}
              ${!tournamentId && !dateCardHtml && t.venuePlaceId ? '<span data-vlogo-pid="' + window._safeHtml(t.venuePlaceId) + '" title="Logo do local" aria-label="Logo do local" style="flex-shrink:0;width:clamp(42px,11vw,64px);aspect-ratio:1/1;display:none;"></span>' : ''}
            </div>
            <div class="sp-overview-stats">${_statsSummaryHtml}</div>
            ${t.venue ? `
            <div style="display: flex; align-items: flex-start; gap: 8px; font-size: 0.85rem; font-weight: 500; margin-top: 8px; ${_pReadBg ? 'background:' + window._spCor(_pReadBg, 'background')+';color:'+_pReadFg+' !important;border-radius:10px;padding:8px 11px;' : 'opacity: 0.65;'}">
               ${t.venueLat && t.venueLon ? '<a href="' + (t.venuePlaceId ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(t.venue) + '&query_place_id=' + t.venuePlaceId : 'https://www.google.com/maps/search/?api=1&query=' + t.venueLat + ',' + t.venueLon) + '" target="_blank" title="Ver no mapa" style="font-size:1.15rem; flex-shrink:0; line-height:1; text-decoration:none;">🗺️</a>' : '<span style="font-size: 1rem; flex-shrink:0;">📍</span>'}
               <span style="flex:1; min-width:0; display:flex; flex-direction:column; gap:1px;">
                 <span style="font-weight:600;">${window._safeHtml(t.venue)}</span>
                 ${t.courtCount > 0 ? '<span style="font-size:0.75rem; font-weight:400; opacity:0.7;">' + t.courtCount + (t.courtCount > 1 ? ' quadras' : ' quadra') + '</span>' : ''}
                 ${t.venueAddress ? '<span style="font-size:0.75rem; font-weight:400; opacity:0.7;">' + window._safeHtml(t.venueAddress) + '</span>' : ''}
               </span>
               <div style="display:flex; flex-direction:column; align-items:flex-end; gap:6px; flex-shrink:0; align-self:stretch;">
                 ${(t.venuePlaceId || t.venue) ? '<button onclick="event.stopPropagation();window._openVenueFromTournament(\'' + String(t.id).replace(/\\/g, '\\\\').replace(/\'/g, "\\'") + '\')" title="Ver detalhes do local (movimento, contatos, reviews)" style="background:linear-gradient(135deg,#FFD700,#DAA520);border:none;color:#1a0f00;border-radius:8px;padding:5px 10px;font-size:0.72rem;font-weight:800;cursor:pointer;white-space:nowrap;">📍 Place</button>' : ''}
               </div>
            </div>
            ${tournamentId && t.venueLat && t.venueLon ? '<div id="tournament-venue-map" data-lat="' + t.venueLat + '" data-lng="' + t.venueLon + '" data-venue="' + window._safeHtml(t.venue || '') + '" style="width:100%;height:180px;border-radius:10px;overflow:hidden;border:1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1));margin-top:8px;background:#1a1a2e;"></div>' : ''}` : ''}


            ${tournamentId ? podiumHtml : ''}
            ${ligaActiveToggleHtml ? `<div style="display:flex;align-items:center;gap:8px;margin-top:4px;flex-wrap:wrap;" onclick="event.stopPropagation();"><div style="margin-left:auto;">${ligaActiveToggleHtml}</div></div>` : ''}
            ${/* v1.3.15 (dono): tabela "DURAÇÃO ESTIMADA" (8/16/32/64 simulações) REMOVIDA do detalhe —
                 ela é planejamento e vive só na tela de EDIÇÃO (_buildPhaseEstimate por fase). Aqui no
                 detalhe fica só a "Estimativa de duração" REAL (_buildDurationForecast, abaixo da regressiva).
                 _buildTimeEstimation segue existindo (usado por _buildDurationForecast com {dataOnly:true}). */''}

            ${(() => {
              if (isFinished) return '';
              var _now = Date.now();
              var _isLiga = window._isLigaFormat && window._isLigaFormat(t);

              // Liga: um único countdown excludente (início → próximo sorteio → prazo da
              // rodada → fim da temporada)
              if (_isLiga) {
                // v1.6.85: FONTE ÚNICA do BOX INTEIRO — window._ligaCountdownBoxHtml
                // (tournaments-utils.js), o MESMO render do card do dashboard. Antes cada
                // tela desenhava a sua cópia do markup a partir do _ligaCountdownEvent, e as
                // cópias divergiram no tratamento do evento vazio ('round-in-progress' sem
                // linha de decorrido pra mostrar): aqui sumia o box, no card saía "null null 0s".
                // O toggle de Pontos Corridos tem linha própria junto às ações da data.
                // v1.8.78: a previsão do tempo do LOCAL entra logo abaixo do box (pedido do
                // dono: "abaixo de rodada em andamento"). O slot nasce vazio e é preenchido
                // pela rede — ver `_hydrateWeatherSlots` (uma requisição por local, cacheada).
                // v2.1.1: o BOX de "Fim da rodada / Rodada em andamento" SAIU DAQUI (ordem
                // do dono, olhando o detalhe do Confra: "podemos eliminar essa sessao...
                // ela repete as informacoes que estao logo abaixo da previsao do tempo").
                // O box do PROGRESSO (logo abaixo da previsão) já diz rodada, jogos, % e os
                // horários da janela — o countdown no topo era a mesma história contada duas
                // vezes, empurrando a previsão pra baixo.
                // ⛔ CORREÇÃO 2.1.9 — este comentário dizia "removido SÓ no DETALHE: no card
                // do dashboard o box é a ÚNICA fonte dessa informação (o card não desenha o
                // box de progresso)". Era FALSO, e foi ele que segurou a meia-remoção: o card
                // chama `_renderTournamentProgress` desde a v2.1.52, o MESMO box de progresso
                // do detalhe. O dono viu a redundância de novo na tela inicial e teve que
                // mandar tirar duas vezes. Agora o box saiu das DUAS telas.
                return '';
              }

              // Evento concentrado: a janela publicada manda no relógio, não a chave.
              // Antes do início: "Início do torneio". Depois: "Fim do torneio".
              var _concentratedCountdown = (typeof window._concentratedTournamentCountdownEvent === 'function')
                ? window._concentratedTournamentCountdownEvent(t, _now) : null;
              var _events = _concentratedCountdown ? [_concentratedCountdown] : [];
              if (!_concentratedCountdown && _openSt.notOpenYet && _openSt.opensAt) {
                _events.push({ ts: _openSt.opensAt, label: 'Inscrições abrem', icon: '🔓', color: '#38bdf8' });
              }
              if (!_concentratedCountdown && isAberto && t.registrationLimit) {
                var _rd = new Date(t.registrationLimit).getTime();
                if (!isNaN(_rd) && _rd > _now) _events.push({ ts: _rd, label: _t('event.enrollClose'), icon: '⏰', color: '#f59e0b' });
              }
              if (!_concentratedCountdown && t.startDate) {
                var _sd2 = new Date(t.startDate).getTime();
                if (!isNaN(_sd2) && _sd2 > _now && !sorteioRealizado) _events.push({ ts: _sd2, label: _t('event.tournamentStart'), icon: '🏁', color: '#10b981' });
              }
              // v1.6.83: fim da ÚLTIMA fase (ver dashboard.js — mesma contagem regressiva).
              var _edRaw = window._tournamentEndDate ? window._tournamentEndDate(t) : t.endDate;
              if (!_concentratedCountdown && _edRaw) {
                var _ed = new Date(_edRaw).getTime();
                if (!isNaN(_ed) && _ed > _now) _events.push({ ts: _ed, label: _t('event.tournamentEnd'), icon: '🏆', color: '#8b5cf6' });
              }
              if (_events.length === 0) return '';
              _events.sort(function(a,b) { return a.ts - b.ts; });
              var _colorMap2 = { '#38bdf8': '56,189,248', '#f59e0b': '245,158,11', '#10b981': '16,185,129', '#8b5cf6': '139,92,246' };
              var _next = _events[0];
              if (_next.labelKey) _next.label = _t(_next.labelKey);
              var _countdownText2 = window._formatCountdown ? window._formatCountdown(_next.ts - _now) : '';
              var _rgb2 = _colorMap2[_next.color] || '139,92,246';
              // v2.6.21: tarja escura → texto claro; sem tarja → cor semântica.
              var _rbCt2 = (typeof window._photoReadBox === 'function') ? window._photoReadBox() : { bg: 'rgba(0,0,0,0.5)', fg: '#f1f5f9', border: 'rgba(255,255,255,0.12)' };
              var _ctColor2 = _rbCt2.fg; // SEMPRE tarja escura + texto claro → legível em qualquer tema/foto
              return '<div style="margin-top:10px;display:flex;align-items:center;gap:10px;padding:10px 14px;background:' + window._spCor(_rbCt2.bg, 'background') + ';border:1px solid rgba(' + _rgb2 + ',0.55);border-radius:12px;">' +
                '<span style="font-size:1.3rem;">' + _next.icon + '</span>' +
                '<span style="font-size:0.85rem;font-weight:700;color:' + _ctColor2 + ' !important;">' + _next.label + '</span>' +
                '<span data-countdown-target="' + _next.ts + '" style="margin-left:auto;font-size:1.15rem;font-weight:900;color:' + _ctColor2 + ' !important;font-variant-numeric:tabular-nums;letter-spacing:0.3px;white-space:nowrap;flex-shrink:0;">' + _countdownText2 + '</span>' +
              '</div>';
            })()}

            ${(typeof window._buildDurationForecast === 'function') ? window._buildDurationForecast(t) : ''}


            <!-- Linha separadora -->
            <div style="height: 1px; background: var(--sp-g-255-255-255-01,rgba(255,255,255,0.1)); margin: 1.8rem 0;"></div>

            <!-- Bottom Section -->
            <div style="display: flex; gap: 1.5rem; flex-wrap: wrap; align-items: center;">

               ${t.ligaSeasonMonths ? (() => {
                    const _sm = t.ligaSeasonMonths;
                    if (!t.startDate) return '';
                    const _sd = new Date(t.startDate);
                    if (isNaN(_sd.getTime())) return '';
                    const _ed = new Date(_sd); _ed.setMonth(_ed.getMonth() + parseInt(_sm));
                    const _daysLeft = Math.ceil((_ed - new Date()) / 86400000);
                    if (!(_daysLeft > 0 && _daysLeft <= 7)) return '';
                    return `<div class="info-box" style="font-size:0.72rem;padding:5px 10px;border-radius:8px;margin-top:6px;color:var(--sp-c-f59e0b,#f59e0b);font-weight:700;${_pReadBg ? 'background:' + window._spCor(_pReadBg, 'background')+';color:'+_pReadFg+' !important;border:1px solid ' + window._spCor(_pReadBd, 'borda')+';' : ''}">⚠️ Temporada encerra em ${_daysLeft}d (${_ed.toLocaleDateString('pt-BR')})</div>`;
                  })() : ''}
            </div>

            ${(tournamentId && isOrg) ? (function() {
              // A escala pode ser preparada antes de habilitar lançamento por árbitro.
              var _arbitrosBtn = t.id
                ? '<button class="btn hover-lift sp-referee-action" onclick="event.stopPropagation();window.location.hash=\'#arbitros/' + t.id + '\'">🧑‍⚖️ Árbitros</button>'
                : '';
              // v1.2.13: "FERRAMENTAS DO ORGANIZADOR" era `rgba(255,255,255,0.35)` HARDCODED —
              // branco a 35% não dá leitura em NENHUM dos casos reportados: sobre a foto do
              // local some na imagem (qualquer tema), e no tema CLARO sem foto é branco em
              // fundo claro. Agora: com foto → texto claro + text-shadow duplo (o scrim não
              // cobre este label, então a sombra é o que garante contraste sobre foto
              // arbitrária); sem foto → var(--text-muted), que já é tema-aware.
              // ⚠️ `!important` inline é OBRIGATÓRIO no caso da foto: o tema claro tem CSS
              // com !important que inverte cores claras inline (#f1f5f9 → escuro) e viraria
              // texto escuro sobre foto. Inline !important vence. Ver feedback_dark_tarja_light_text.
              // ── O RÓTULO "FERRAMENTAS DO ORGANIZADOR" (1.8.31) ────────────────────────
              // Relato do dono: _"ficou uma merda. antes da regressao era bem melhor com
              // muito mais contraste sem ser fonte maior"_. Os dois lados da frase são
              // verdade, e vinham de commits DIFERENTES:
              //   • O CONTRASTE cai se um rótulo tema-aware for aplicado sobre a capa própria
              //     do torneio. Por isso o hidratador marca a capa efetivamente pintada e o CSS
              //     fornece contraste específico somente nesse estado.
              //   • A FONTE MAIOR foi a 1.8.30, que tentou consertar a legibilidade pelo lado
              //     errado: aumentou corpo e espaçamento sem tocar na COR, que era o problema.
              // Agora o tamanho volta ao pré-1.8.30 (0.7rem) e o contraste é resolvido pelo
              // CSS `[data-vphoto-on] .org-tools-label`, ligado pelo hidratador SÓ quando a
              // foto foi mesmo pintada — se ela não vier, o rótulo segue no estilo de fundo
              // liso, que é o correto ali. A fonte de TÍTULO (--font-display) FICA: o pedido
              // de 1.8.30 era por ela ("uma fonte diferente mais legivel"); o que sobrou é só
              // o corpo maior. Ver [[feedback_measure_dont_declare_fixed]].
              // ⚠️ Fica numa const, e não em comentário HTML no meio do template, porque o
              // bloco é varrido por `tests/torneio-abandonado.test.js`, que exige "Reabrir
              // Torneio" a menos de 1600 chars de `_isAutoClosed`: comentário longo ali dentro
              // empurra o texto pra fora da janela e derruba um teste que nada tem a ver.
              var _TOOLS_LABEL_CSS = 'font-family: var(--font-display); font-size: 0.7rem; ' +
                                     'font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;';
              var _toolsCss = venuePhotoBg
                ? 'color:#f1f5f9 !important; text-shadow:0 1px 3px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.95);'
                : 'color:var(--text-muted);';
              var _toolsBorder = venuePhotoBg ? 'rgba(255,255,255,0.28)' : 'var(--border-color, rgba(255,255,255,0.12))';
              // ── ENCERRADO POR INATIVIDADE: a ÚNICA ferramenta é Reabrir ──────────────
              // Ordem do dono (02/ago/2026): _"depois de encerrado, a única ferramenta ativa
              // seria o reabrir torneio"_. Não é decoração: enquanto o torneio está parado,
              // sortear/editar/comunicar/apagar só produziriam estado inconsistente. Reabrir
              // exige as datas — é exatamente o que faltava pra ele não ser abandonado.
              if (window._isAutoClosed && window._isAutoClosed(t)) {
                return `
            <div style="margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid ${_toolsBorder};">
              <div class="org-tools-label" style="${_TOOLS_LABEL_CSS} ${_toolsCss} margin-bottom: 10px;">${_t('org.tools')}</div>
              <div style="background:rgba(251,191,36,0.10);border:1px solid rgba(251,191,36,0.35);border-radius:10px;padding:10px 12px;margin-bottom:10px;">
                <div style="font-weight:800;font-size:0.82rem;color:var(--sp-c-fbbf24,#fbbf24);margin-bottom:4px;">⏸️ Encerrado por inatividade</div>
                <div style="font-size:0.76rem;${_toolsCss}line-height:1.45;">
                  Este torneio ficou sem placar novo e foi encerrado automaticamente.
                  <b>A classificação não foi fechada</b> — nada de pódio, título ou troféu.
                  Se ainda há jogos a fazer, reabra informando as datas e conclua normalmente.
                </div>
              </div>
              <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                <button class="btn btn-success hover-lift btn-shine" onclick="event.stopPropagation(); window._reopenAbandonedTournament('${t.id}')">🔓 Reabrir Torneio</button>
              </div>
            </div>`;
              }
              var testResetButton = '';
              var developer = isOrg && typeof window._isDeveloperIdentity === 'function' && window._isDeveloperIdentity();
              if (developer && t.rehearsal && (t.rehearsal.state === 'active' || t.rehearsal.state === 'resetting')) {
                if (t.isSandbox !== true && !isFinished && t.isPublic === false && t.organizerOnly === true &&
                    window.AppStore.currentUser && t.creatorUid === window.AppStore.currentUser.uid) {
                  var resetLabel = t.rehearsal.state === 'resetting' ? _t('org.resumeTestReset') : 'Restaurar ensaio';
                  testResetButton = `<button class="btn btn-danger hover-lift" onclick="event.stopPropagation();window._realTournamentRehearsalAction('${_escAttr(t.id)}','reset')">🔄 ${resetLabel}</button>`;
                }
              } else if (developer && hasDraw && t.testModeEnabled === true && (t.isSandbox !== true || !isFinished)) {
                var resetHandler = t.isSandbox === true ? '_resetTournamentToEnrollment' : '_restoreTournamentPrePublication';
                testResetButton = `<button class="btn btn-warning hover-lift" onclick="event.stopPropagation();window.${resetHandler}('${_escAttr(t.id)}')">🔄 ${_t('org.resetTest')}</button>`;
              }
              var _previousMore = container && typeof container.querySelector === 'function'
                ? container.querySelector('details[data-organizer-more]') : null;
              var _moreToolsOpen = !!(_previousMore && _previousMore.open &&
                _previousMore.getAttribute('data-tournament-id') === String(t.id));
              return `
            <div style="margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid ${_toolsBorder};">
              <div class="org-tools-label" style="${_TOOLS_LABEL_CSS} ${_toolsCss} margin-bottom: 10px;">${_t('org.tools')}</div>
              <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                ${/* create-tournament.js is deferred after this view; the hash fallback is intentional so a direct detail render never loses Editar during that load window. */ !isFinished ? `<button class="btn btn-indigo hover-lift btn-shine" onclick="event.stopPropagation(); if (typeof window._navigateToCreateTournament === 'function') { window._navigateToCreateTournament('${_escAttr(t.id)}'); } else { window.location.hash = '#novo-torneio/${_escAttr(t.id)}'; }">${_t('btn.edit')} ${window._editPencilHtml?.() || '<span class="sp-edit-pencil-fallback" aria-hidden="true">✏️</span>'}</button>` : ''}
                ${hasDraw ? `<button class="btn btn-primary hover-lift sp-view-bracket" onclick="window._scrollToBracketSection('${t.id}')">🏆 ${_t('btn.viewBracket')}</button>` : ''}
                ${isOrg && t.status === 'finished' && !t.isSandbox && t.testModeEnabled !== true ? `<button type="button" class="btn btn-outline hover-lift" data-final-report-tool="${window._safeHtml(t.id)}" onclick="event.stopPropagation(); if (typeof window._openFinalTournamentReport === 'function') window._openFinalTournamentReport(this.dataset.finalReportTool)">${_t('report.final')}</button>` : ''}
                ${addParticipantBtns}
                ${toggleRegBtn}
                ${sortearBtn}
                ${sortearAberto}
                ${window._teamTieDrawVisible(t) ? `<button class="btn btn-tool-amber hover-lift" onclick="event.stopPropagation();window._openTeamTieDrawOrder('${_escAttr(t.id)}')">🎲 Registrar sorteio de desempate</button>` : ''}
                ${(!isClosed && hasDraw && (allScheduledResultsComplete || !isCurrentClassificationPhase)) ? `<button class="btn btn-tool-amber hover-lift" onclick="event.stopPropagation(); window.finishTournament('${t.id}')">🏁 ${_t('org.finishTournament')}</button>` : ''}
              </div>
              <details class="sp-disclosure" data-organizer-more style="margin-top:8px;padding:0 10px;border-radius:10px;background:var(--bg-card);color:var(--text-bright);" data-tournament-id="${_escAttr(t.id)}"${_moreToolsOpen ? ' open' : ''}>
                <summary>${_t('org.moreTools')}</summary>
                <div style="display:flex;gap:8px;flex-wrap:wrap;padding:8px 0;">
                ${hasDraw && typeof window._downloadTournamentSumula === 'function' ? `<button class="btn btn-outline hover-lift" onclick="event.stopPropagation();window._downloadTournamentSumula('${_escAttr(t.id)}', 'both')">📋 Súmulas</button>` : ''}
                ${isOrg && t.scheduleWindow && t.scheduleWindow.interleavedPlan ? `<button class="btn btn-tool-amber hover-lift" onclick="event.stopPropagation();window._openOrganizerDistribution('${_escAttr(t.id)}')">🗓️ Distribuição de jogos</button>` : ''}
                ${isOrg && Array.isArray(t.matches) && t.matches.some(m => m && (m.isMonarch === true || m.monarchGroup != null)) ? `<button class="btn btn-outline hover-lift" onclick="event.stopPropagation(); window._openPublishedInitialDrawResult('${_escAttr(t.id)}')">${window._hasFormedOpening(t) ? '🖼️ Jogos gerados' : '🖼️ Resultado do sorteio'}</button>` : ''}
                <button class="btn btn-purple hover-lift" onclick="event.stopPropagation(); window.location.hash='#comunicados/${t.id}'">📢 Comunicados</button>
                ${isOrg && !hasDraw && t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint ? `<button class="btn btn-indigo hover-lift" onclick="event.stopPropagation(); window._openTournamentClaimLink('${_escAttr(t.id)}', ${window._isSandboxTournament && window._isSandboxTournament(t) ? 'true' : 'false'})">🔗 Vincular contas às vagas</button>` : ''}
                ${/* v1.9.98: CSV removido daqui — já está no grid de ações geral do organizador (Regras/Inscritos/Imprimir/CSV). Evita duplicação. */ ''}
                ${isOrg ? `<button class="btn btn-tool-amber hover-lift" onclick="event.stopPropagation(); window._saveAsTemplate('${t.id}')">💾 ${window._t ? window._t('btn.saveTemplate') : 'Salvar como Template'}</button>` : ''}
                ${categoriasBtn}
                ${enrollmentReportBtn}
                ${isOrg ? `<button class="btn hover-lift" style="background:linear-gradient(135deg,#f59e0b,#ea580c);color:#fff;border:none;" onclick="event.stopPropagation(); window._opOpenManage('${t.id}')">📊 Enquete</button>` : ''}
                ${/* ⛔ 1.8.31 — o chip do grupo do torneio SAIU daqui. Ordem do dono: "existe esse
                      botao la em cima ao lado do inscrever-se/desinscrever-se. nao é o mesmo? tem
                      que ficar só ele com toda a funcionalidade". É um botão só, lá em cima, e
                      pro organizador ele abre o painel completo: criar, trocar, abrir e
                      compartilhar. O grupo do JOGO continua sendo outra coisa e mora no card da
                      chave — é dos jogadores, não do organizador. */ ''}
                ${/* v4.1.24: "📅 Combinar jogos" REMOVIDO das Ferramentas do Organizador — NÃO é
                      ferramenta de organizador. Combinar horário é ação de PARTICIPANTE (mesmo que
                      ele seja o organizador), feita a partir do próprio JOGO no chaveamento
                      (_schCardChip / _schGroupChip no bracket). Ver pedido do dono. */ ''}
                ${_arbitrosBtn}
                ${t.billingContract && !t.isSandbox ? `<button class="btn btn-indigo hover-lift" onclick="event.stopPropagation();window._openTournamentFeeModal('${_escAttr(t.id)}')">💳 Taxa do torneio</button>` : ''}
                ${_regPaid && _registration && _registration.paymentMethods && !t.isSandbox ? `<button class="btn btn-indigo hover-lift" onclick="event.stopPropagation();window._openTournamentPaymentReview('${_escAttr(t.id)}')">🧾 Conferir pagamentos</button>` : ''}
                ${/* v1.3.65/66: "INSCRIÇÕES DURANTE A FASE" (Fechadas/Suplentes Apenas/Novos
                      Confrontos) REMOVIDO das Ferramentas do Organizador — não foi pedido e não
                      serve ali (a escolha de novos confrontos já é feita no sorteio, e a config vem
                      da criação/edição do torneio). Funções _phaseLateEnrollControlHtml +
                      _setPhaseLateEnrollment DELETADAS (v1.3.66). Pedido do dono. */ ''}
                ${testResetButton}
                ${/* ⛔ REMOVIDO: a segunda renderização de "Avançar de fase" (bloco v4.4.50).
                      Ela criava "🏆 Avançar de fase" sob a MESMA condição do "⏭️ Avançar de
                      Fase" que já vem em `sortearBtn` logo acima — os dois apareciam LADO A
                      LADO nas Ferramentas, disparando a mesma `_advanceMultiPhase` (medido no
                      render real: 2 botões). Agora o botão é UM SÓ e nasce em `sortearBtn`,
                      calculado fora do ramo `isLigaAutoDraw` pra valer nos três ramos.
                      ⚠️ NÃO reintroduzir aqui: quem quiser mudar rótulo/condição mexe no
                      `_advBtn`, que é o único lugar. O botão da CHAVE (bracket.js) é outra
                      ação, no contexto dela, e continua independente.
                      Travado por tests/avancar-de-fase-e-um-botao-so.test.js. */ ''}
                ${/* v2.6.29/31: botão "Configurar Playoffs (Fase Final)" removido e o
                      módulo de playoff (tournaments-playoff.js, rota #fase-final,
                      _renderPlayoffSection) deletado de vez — confirmado que nenhum
                      torneio no banco usava. A fase final da Liga agora é uma fase do
                      construtor de fases (t.phases[]), adicionada em sequência à Liga. */ ''}
                ${window.AppStore.isCreator(t) ? `<button class="btn btn-danger hover-lift" style="margin-top:4px;" onclick="event.stopPropagation(); window.deleteTournamentFunction('${t.id}')">🗑️ ${_t('enroll.deleteTournament') || 'Apagar Torneio'}</button>` : ''}
                </div>
              </details>
            </div>`;
            })() : ''}

            ${/* Sandbox (só o dev): FORA do bloco de organizador — o dev cria/abre o SB de
                  QUALQUER torneio que enxerga, mesmo sem ser o organizador. Não aparece no
                  próprio SB. */ ''}

            ${/* v2.1.51: box de progresso movido pra logo acima do badge
                  "Torneio em andamento" (topo do actionsHtml), abaixo das
                  Ferramentas do Organizador. */ ''}
            ${(tournamentId && typeof window._renderTournamentProgress === 'function') ? window._renderTournamentProgress(t) : ''}

            ${/* Autopresença do participante (jul/2026): card com toggle verde/azul,
                  só pra inscrito comum (autoridade marca pela chamada). */ ''}
            ${(tournamentId && typeof window._myPresenceCard === 'function') ? window._myPresenceCard(t) : ''}

            ${/* v2.1.13: ações gerais (Regras/Inscritos/Imprimir/CSV + pódio
                  quando encerrado) movidas pra DEPOIS das Ferramentas do Organizador,
                  ficando no pé do card. */ ''}
            ${tournamentId && isFinished && window.AppStore.currentUser && !t.isSandbox ? `<div style="margin-top:10px;"><button class="btn btn-outline hover-lift" onclick="event.stopPropagation();window._openHistoricalAthleteClaims('${_escAttr(t.id)}')">Reconhecer minha participação</button></div>` : ''}
            ${actionsHtml}
            <div class="sp-tournament-weather">
            ${(typeof window._weatherSlotHtml === 'function') ? window._weatherSlotHtml(t, 'lg') : ''}
            </div>
            <div class="sp-tournament-config-overview${tournamentId ? ' mt-2' : ''}">
              ${(typeof window._buildTournamentConfigBox === 'function')
                ? window._buildTournamentConfigBox(t, { bg: _pReadBg || '', open: !!tournamentId, detail: !!tournamentId })
                : ''}
            </div>

          </div>
          ${isOrg ? `<div style="position:absolute;bottom:6px;right:8px;opacity:0.9;pointer-events:none;" title="Organizador">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="rgba(251,191,36,0.95)"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
          </div>` : ''}
          ${(tournamentId && window.AppStore.isCreator(t)) ? `<div id="crown-org-btn" style="position:absolute;bottom:6px;right:8px;width:48px;height:48px;border-radius:50%;background:linear-gradient(135deg,#fbbf24,#f59e0b);box-shadow:0 4px 20px rgba(251,191,36,0.4),0 0 15px rgba(251,191,36,0.3);z-index:100;cursor:pointer;display:none;align-items:center;justify-content:center;transition:transform 0.2s,box-shadow 0.3s;animation:crownGlow 2s ease-in-out infinite;"
            ondragover="event.preventDefault();event.dataTransfer.dropEffect='move';this.style.transform='scale(1.15)';"
            ondragleave="this.style.transform='scale(1)';"
            ondrop="this.style.transform='scale(1)';window._handleCrownDrop(event,'${t.id}')"
            onclick="window._openOrgPickerDialog('${t.id}')" title="${_t('org.organization')}">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="#78350f"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
          </div>
          <style>@keyframes crownGlow{0%,100%{box-shadow:0 4px 20px rgba(251,191,36,0.4),0 0 15px rgba(251,191,36,0.3)}50%{box-shadow:0 4px 25px rgba(251,191,36,0.6),0 0 30px rgba(251,191,36,0.5)}}</style>` : ''}
        </div>
      `;
    };

    let gridHtml = '';
    if (visible.length === 0) {
        gridHtml = `<div class="card p-4 text-center" style="grid-column: 1/-1;"><p class="text-muted mt-3 mb-3">${_t('tournament.noTournamentsMsg')}</p></div>`;
    } else {
        gridHtml = visible.map(t => {
            const isOrg = window._souOrganizador(t);
            return renderTournamentCard(t, isOrg);
        }).join('');
    }

    let headerHtml = (typeof window._renderBackHeader === 'function'
      ? window._renderBackHeader({ href: '#dashboard' })
      : '') + `
    <div class="d-flex justify-between align-center mb-4">
      <div>
        <h2>${_t('tournament.title')}</h2>
        <p class="text-muted">Gerencie ou inscreva-se nos torneios disponíveis.</p>
      </div>
    </div>
  `;

    // A ficha mostra os inscritos logo após a Organização, mas não vira a CHAMADA:
    // presença, filtros e W.O. ficam exclusivamente em #participants/:id.
    let detailParticipantsHtml = '';
    var _organizersHtml = '';
    var _refereesHtml = '';
    // Barra canônica dos inscritos: nasce uma vez, logo abaixo do título da
    // seção, e só gruda no cabeçalho depois que a rolagem chega até ela.
    var _inscritosFilterBarHtml = '';
    var _detailCompetitorCount = 0;

    // v3.1.44: pop-up da enquete pro inscrito que ainda não votou — roda em TODO render
    // do detalhe (não no bloco one-time): a trava interna (_opPoppedPollId + hashchange)
    // dedup por VISITA, então aparece sempre que ele reentra no torneio até votar.
    if (tournamentId && visible.length === 1 && typeof window._opMaybePopup === 'function') window._opMaybePopup(visible[0]);

    // ── One-time checks per tournament view (run once, not on every re-render from sort/scroll) ──
    var _checksKey = tournamentId ? ('_tournChecks_' + tournamentId) : null;
    var _checksRan = _checksKey && window[_checksKey];
    if (tournamentId && visible.length === 1 && !_checksRan) {
        if (_checksKey) window[_checksKey] = true;

        // v2.8.86: se o CRIADOR abre um torneio com enquete ativa ainda não
        // notificada, dispara a notificação (fundamental) pra todos os inscritos.
        if (typeof window._opMaybeNotifyExisting === 'function') window._opMaybeNotifyExisting(visible[0]);

        // v4.5.72: _fixOrphanedMatchNames e _autoFixStaleNames removidos — sob
        // identidade-por-uid o render resolve o nome vivo do perfil por uid e
        // nunca lê nome gravado no match/inscrito, então esses remendos de
        // reconciliação de nome (heurística por iniciais/homônimo + reads de
        // perfil) viraram código morto.

        // Higiene do elenco é sempre canônica: a tela só pede à Function que
        // deduplique ou promova; ela nunca altera a cópia que está renderizando.
        var _canonicalRoster = !!(visible[0] && visible[0].canonicalRegistrationMigration && visible[0].canonicalRegistrationMigration.fingerprint);
        // Dedupe/drenagem são rotas de saneamento do espelho legado. O elenco
        // canônico já é validado pelo recibo e por documentos determinísticos;
        // reexecutar esses writers ao abrir a tela seria uma regressão.
        var _canReconcile = window.AppStore && window._souOrganizador(visible[0]) && !_canonicalRoster;
        var _reconcile = window.FirestoreDB && typeof window.FirestoreDB._callFn === 'function';
        if (_canReconcile && _reconcile) {
            window.FirestoreDB._callFn('deduplicateTournamentParticipants', { tournamentId: String(visible[0].id) })
                .then(function(result) { if (result && result.tournament && typeof window._applyCFTournament === 'function') window._applyCFTournament(visible[0].id, result.tournament); })
                .catch(window._falhouCalado('torneio-3603'));
            window.FirestoreDB._callFn('drainTournamentWaitlists', { tournamentId: String(visible[0].id) })
                .then(function(result) { if (result && result.tournament && typeof window._applyCFTournament === 'function') window._applyCFTournament(visible[0].id, result.tournament); })
                .catch(window._falhouCalado('torneio-3606'));
        }
    }

    // Build organizers section — always shown in detail view regardless of participants
    if (tournamentId && visible.length === 1) {
      (function() {
        var _t = visible[0];
        var _crownSvg = window._CROWN_SVG || '<svg width="18" height="18" viewBox="0 0 24 24" fill="rgba(251,191,36,0.9)"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>';
        var _isCreatorNow = window.AppStore.isCreator(_t);
        var _competitors = typeof window._getCompetitors === 'function' ? window._getCompetitors(_t) : (_t.participants ? (Array.isArray(_t.participants) ? _t.participants : Object.values(_t.participants)) : []);

        var _orgCards = '';
        // Helper: build organizer card with avatar + crown next to name.
        // v2.4.83: quando isDropTarget=true (card do organizador principal, visto
        // pelo criador), o card vira ALVO DE SOLTAR — arrastar um inscrito até a
        // estrela do organizador "transforma" o card (pulsa + estrela brilha) e o
        // soltar abre o convite de co-organização (_handleCrownDrop).
        // v1.9.26: `roleUid` + `roleM`/`roleF` — o rótulo declara de QUEM ele fala e
        // quais são as duas formas, pra `_hydrateUidNames` corrigi-lo quando o perfil
        // chegar (abertura fria). Sem uid, nada muda: fica o texto passado.
        function _buildOrgCard(name, role, bgStyle, canRemove, removeEmail, isTapPicker, roleUid, roleM, roleF, roleTournamentGender) {
          var _safeTId = window._safeHtml(String(_t.id));
          // v2.8.52: card do organizador principal (criador) é TOCÁVEL → abre o seletor
          // de quem promover (entrada por toque, mobile). O ALVO de soltar é a VAGA
          // separada (_buildDropzone), que só aparece durante o arraste.
          var _tapAttrs = isTapPicker ? ' title="Toque para co-organizar" onclick="if(window._openOrgPickerDialog)window._openOrgPickerDialog(\'' + _safeTId + '\')"' : '';
          // v1.8.3 — O CARD DE ORGANIZAÇÃO ENTRA NO FILTRO DA BUSCA.
          // Relato do dono (11/ago/2026), com o filtro em "debora": _"os organizadores
          // nenhum é debora e ficam lá atrapalhando a tela. se tiver organizador que bate
          // com o filtro deve aparecer. se não deve sumir"_. Estes cards ficam ACIMA do
          // chaveamento na página do torneio, então continuavam ocupando a primeira tela
          // inteira enquanto o resultado da busca ficava empurrado pra baixo.
          // `data-players` é o MESMO atributo que os cards de jogo usam — quem filtra
          // segue sendo `_bracketApplyFilter`, um lugar só; aqui só se declara que este
          // card também é "gente com nome". Sem filtro ativo nada muda; e como o filtro
          // sobe pelos ancestrais (1.6.87), o rótulo "ORGANIZAÇÃO" some junto quando
          // nenhum organizador casa, em vez de ficar um título órfão.
          // `data-my-match="1"`: organizador não é JOGO, então o toggle "Só meus jogos"
          // não pode apagá-lo — mesma decisão dos chips de quem ficou de fora (1.6.93).
          var _orgFiltro = ' data-players="' + window._safeHtml(String(name || '') + ' ' + String(role || '')) + '" data-my-match="1"';
          return '<div class="sp-org-card"' + _tapAttrs + _orgFiltro + ' style="box-sizing:border-box;position:relative;' + (isTapPicker ? 'cursor:pointer;' : '') + 'display:flex;align-items:center;gap:8px;padding:8px 12px;' + bgStyle + 'border-radius:10px;flex:1 1 13.5rem;max-width:100%;min-height:48px;">' +
            // ⭐ AVATAR PELO PONTO ÚNICO (_personAvatarHtml). Antes o ícone era semeado
            // pelo NOME e a foto vinha de `_playerPhotoCache[name]` — com o perfil ainda
            // não resolvido o nome é VAZIO, a seed vazia devolvia o MESMO círculo mudo
            // pra todas as co-organizadoras, e nada curava depois. Agora o uid viaja no
            // <img> e `_hydrateUidNames` preenche foto e nome quando o perfil chega.
            window._personAvatarHtml(roleUid, name,
              'width:2rem;height:2rem;border-radius:50%;object-fit:cover;flex-shrink:0;border:2px solid rgba(99,102,241,0.3);', ' alt=""') +
            '<div style="flex:1;min-width:0;">' +
              // A caixa que o `.sp-name-fit` mede PRECISA TER LARGURA ESTÁVEL. Ela já
              // era `flex:0 1 auto`: ao diminuir a fonte, a caixa diminuía junto; o
              // ResizeObserver mandava medir de novo e o nome ficava vibrando, às vezes
              // acabando cortado. A faixa fixa (responsiva no card estreito) interrompe
              // esse ciclo. A estrela é um pseudo-elemento DO PRÓPRIO nome: acompanha o
              // fim do texto com uma folga curta, em vez de ocupar uma coluna no card.
              '<div class="sp-org-name-row" style="display:flex;align-items:center;min-width:0;width:min(100%,12rem);">' +
                '<div class="sp-org-name-box" style="flex:1;min-width:0;min-height:1.15rem;display:flex;align-items:center;">' +
                  // e o NOME pelo mesmo caminho: escrito no render, ele CONGELAVA vazio
                  // (a tela não se redesenha só porque um perfil chegou depois).
                  window._personNameHtml(roleUid, name,
                    'font-weight:700;color:var(--text-bright);white-space:nowrap;',
                    'sp-name-fit sp-org-name-fit', ' data-maxrem="0.82" data-minrem="0.55"') +
                '</div></div>' +
              '<div style="font-size:0.65rem;color:var(--text-muted);line-height:1.2;"' +
                (roleUid && roleM && roleF
                  ? ' data-uid-role="' + window._safeHtml(String(roleUid)) + '"' +
                    ' data-role-m="' + window._safeHtml(String(roleM)) + '"' +
                    ' data-role-f="' + window._safeHtml(String(roleF)) + '"' +
                    (roleTournamentGender ? ' data-role-tournament-gender="' + window._safeHtml(String(roleTournamentGender)) + '"' : '')
                  : '') +
              '>' + role + '</div>' +
            '</div>' +
            (canRemove ? '<button type="button" class="cancel-x-btn" style="--cx-size:20px;" title="Remover co-organizador" onclick="event.stopPropagation();window._removeCoHost(\'' + window._safeHtml(String(_t.id)) + '\',\'' + window._safeHtml(removeEmail) + '\')">✕</button>' : '') +
          '</div>';
        }
        // v2.8.48: convite de co-organização PENDENTE → box âmbar PONTILHADO ao lado
        // do organizador (onde a pessoa ficará se aceitar), já com a tag "Pendente de
        // aceite". Substitui o antigo "só na lista de inscritos". canRemove (criador)
        // mostra ✕ pra cancelar o convite.
        function _buildPendingOrgCard(name, removeKey, canRemove, uid) {
          var _safeTId = window._safeHtml(String(_t.id));
          var _rmBtn = canRemove ? '<button type="button" class="cancel-x-btn" style="--cx-size:20px;" title="Cancelar convite" onclick="event.stopPropagation();window._removeCoHost(\'' + _safeTId + '\',\'' + window._safeHtml(removeKey) + '\')">✕</button>' : '';
          // Convite pendente é gente com nome igual aos demais — entra no filtro do
          // mesmo jeito (ver _buildOrgCard).
          var _pendFiltro = ' data-players="' + window._safeHtml(String(name || '') + ' co-organizador pendente') + '" data-my-match="1"';
          return '<div class="sp-org-card sp-org-pending"' + _pendFiltro + ' style="box-sizing:border-box;position:relative;display:flex;align-items:center;gap:8px;padding:8px 12px;background:rgba(251,191,36,0.08);border:2px dashed rgba(251,191,36,0.6);border-radius:10px;flex:1 1 13.5rem;max-width:100%;height:58px;overflow:hidden;">' +
            // mesmo ponto único do card ativo — o convidado pendente também é uid+perfil
            window._personAvatarHtml(uid, name,
              'width:2rem;height:2rem;border-radius:50%;object-fit:cover;flex-shrink:0;border:2px solid rgba(251,191,36,0.5);opacity:0.85;', ' alt=""') +
            '<div style="flex:1;min-width:0;">' +
              '<div style="height:1.15rem;overflow:hidden;display:flex;align-items:center;">' +
                window._personNameHtml(uid, name,
                  'font-weight:700;color:var(--text-bright);white-space:nowrap;',
                  'sp-name-fit', ' data-maxrem="0.82" data-minrem="0.55"') + '</div>' +
              '<div style="font-size:0.6rem;font-weight:800;color:var(--sp-c-fbbf24,#fbbf24);text-transform:uppercase;letter-spacing:0.3px;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">⭐ Pendente de aceite</div>' +
            '</div>' +
            _rmBtn +
          '</div>';
        }
        // v2.8.50: VAGA de co-organização — box dashed âmbar SEPARADO, à direita do
        // organizador, onde cai o co-org. É o alvo de soltar (drag) E o toque (picker).
        // Tem a classe .sp-org-droptarget → o listener global de dragstart o faz pulsar.
        function _buildDropzone() {
          var _safeTId = window._safeHtml(String(_t.id));
          // v2.8.52: MESMO tamanho do card do organizador; aparece SÓ durante o arraste
          // (CSS .sp-org-dropzone + body.sp-org-dragging). Estilo = barra dourada EM CIMA
          // (.sp-org-drop-hint) com estrela + "Arraste para co-organizar" (preferência do
          // dono); corpo limpo com estrela fraca, sem texto interno.
          return '<div class="sp-org-card sp-org-droptarget sp-org-dropzone" data-org-drop="1" title="Arraste um inscrito aqui para co-organizar" ' +
            'ondragover="event.preventDefault();event.dataTransfer.dropEffect=\'move\';this.classList.add(\'sp-org-drop-hover\');" ' +
            'ondragleave="this.classList.remove(\'sp-org-drop-hover\');" ' +
            'ondrop="this.classList.remove(\'sp-org-drop-hover\');if(window._handleCrownDrop)window._handleCrownDrop(event,\'' + _safeTId + '\')" ' +
            'style="box-sizing:border-box;position:relative;align-items:center;justify-content:center;padding:8px 12px;background:rgba(251,191,36,0.05);border:2px dashed rgba(251,191,36,0.55);border-radius:10px;flex:1 1 13.5rem;max-width:100%;height:58px;">' +
            '<div class="sp-org-drop-hint">⭐ Arraste para co-organizar</div>' +
            '<span class="sp-org-star" style="display:inline-flex;align-items:center;opacity:0.32;">' + _crownSvg + '</span>' +
          '</div>';
        }
        var _orgBgPrimary = 'background:linear-gradient(135deg,rgba(99,102,241,0.15),rgba(139,92,246,0.1));border:1px solid rgba(99,102,241,0.3);';
        var _orgBgCohost = 'background:rgba(99,102,241,0.08);border:1px solid rgba(99,102,241,0.2);';

        // Resolve organizer display name (prefer name, fallback to finding it from participants or current user)
        /* ⛔⛔ O NOME DA ORGANIZAÇÃO NUNCA É UM E-MAIL (LGPD, 25/set/2026). Este trecho procurava
         * o nome comparando `_t.organizerEmail` com o e-mail de cada participante e com o do
         * usuário logado, e — pior — CAÍA para mostrar o próprio endereço como nome na tela.
         * O campo saiu do documento; a busca agora é por uid, e sem nome a tela diz
         * "o organizador", nunca um endereço. */
        var _orgDisplayName = _t.organizerName;
        if (!_orgDisplayName && _t.creatorUid) {
          var _partsArr = Array.isArray(_t.participants) ? _t.participants : (_t.participants ? Object.values(_t.participants) : []);
          for (var _oi = 0; _oi < _partsArr.length; _oi++) {
            var _op = _partsArr[_oi];
            if (typeof _op === 'object' && _op && _op.uid === _t.creatorUid) {
              _orgDisplayName = _op.displayName || _op.name || '';
              break;
            }
          }
          if (!_orgDisplayName && window.AppStore.currentUser && window.AppStore.currentUser.uid === _t.creatorUid) {
            _orgDisplayName = window.AppStore.currentUser.displayName || '';
          }
        }

        // Backfill organizerName if we found it and it was missing
        if (_orgDisplayName && !_t.organizerName) {
          _t.organizerName = _orgDisplayName;
        }

        // Primary organizer — always shown in Organização, regardless of self-enrollment
        var _gw = typeof window._genderWord === 'function' ? window._genderWord : function(_,m){return m;};
        var _cu2 = window.AppStore && window.AppStore.currentUser;
        // v2.4.6: rótulo de papel usa o gênero COLETIVO da organização. Em
        // português, basta UM homem na organização pra a forma ir pro masculino
        // ("Organizador"/"Co-organizador"); só vira feminino ("Organizadora"/
        // "Co-organizadora") quando TODA a organização é do gênero feminino.
        // Resolve o gênero de cada membro: usuário logado → participante → co-host.
        var _resolveOrgGender = function(uid) {
          /* ⛔ só uid (LGPD, 25/set/2026): o e-mail que este resolvedor recebia saiu do documento. */
          if (_cu2 && uid && _cu2.uid === uid && _cu2.gender) return _cu2.gender;
          // O PERFIL DA PESSOA VEM PRIMEIRO. Co-organizadora quase nunca está em
          // `participants` com gênero (o doc deixou de guardar dados de quem tem perfil),
          // então a busca caía na forma neutra e a tela mostrava "Co-organizador(a)" pra
          // Kelly e pra Raquel, que têm gênero declarado. O cache de perfis por uid é a
          // fonte de verdade — é o mesmo que já resolve nome, e-mail e telefone.
          if (uid && typeof window._genderForUid === 'function') {
            var _pg = window._genderForUid(uid);
            if (_pg) return _pg;
          }
          var _pa = Array.isArray(_t.participants) ? _t.participants : (_t.participants ? Object.values(_t.participants) : []);
          for (var _gi = 0; _gi < _pa.length; _gi++) {
            var _pp = _pa[_gi];
            if (_pp && typeof _pp === 'object' && _pp.gender) {
              if (uid && _pp.uid === uid) return _pp.gender;
            }
          }
          // Em torneios com categoria por gênero, a inscrição da dupla também
          // resolve o tratamento do card NESTE torneio. Não escreve no perfil:
          // a categoria competitiva não é uma declaração global da pessoa.
          for (var _ci = 0; uid && _ci < _competitors.length; _ci++) {
            var _pair = _competitors[_ci];
            if (!_pair || typeof _pair !== 'object') continue;
            var _side = _pair.p1Uid === uid ? 'p1' : (_pair.p2Uid === uid ? 'p2' : '');
            if (!_side) continue;
            var _memberGender = typeof window._pGenderMembro === 'function' ? window._pGenderMembro(_pair, _side) : _pair[_side + 'Gender'];
            if (_memberGender) return _memberGender;
            var _cat = String(_pair.category || '').trim();
            if (/^(?:Fem|Feminino)(?:\s|$)/i.test(_cat)) return 'feminino';
            if (/^(?:Masc|Masculino)(?:\s|$)/i.test(_cat)) return 'masculino';
          }
          return '';
        };
        // v2.4.36: cada card de organização usa o gênero INDIVIDUAL daquela
        // pessoa — Organizador/Organizadora pro principal conforme o gênero dele,
        // Co-organizador/Co-organizadora pra cada co-org conforme o gênero dela.
        // Sem gênero conhecido → forma neutra "Organizador(a)" / "Co-organizador(a)".
        var _primaryGender = _resolveOrgGender(_t.creatorUid);
        var _orgRoleLabel = _gw(_primaryGender, 'Organizador', 'Organizadora');
        // Card principal vira alvo de soltar só pro CRIADOR (quem pode promover).
        // v2.8.50/52: o card do organizador NÃO é o alvo de soltar (sem dashed em
        // volta); o alvo é a VAGA separada (_buildDropzone, só aparece no arraste). O
        // card do CRIADOR é tocável → abre o seletor (entrada por toque no mobile).
        _orgCards += _buildOrgCard(_orgDisplayName, _orgRoleLabel, _orgBgPrimary, false, '', _isCreatorNow, _t.creatorUid || _t.organizerId, 'Organizador', 'Organizadora', _primaryGender);
        if (Array.isArray(_t.coHosts)) {
          _t.coHosts.forEach(function(ch) {
            if (!ch) return;
            // Nome do co-host: PERFIL VIVO por uid primeiro (jul/2026 — o doc deixou de
            // guardar displayName pra quem tem perfil; ver _stripStoredNamesForUidEntries).
            // Só cai no que está gravado quando não há perfil resolvível.
            var _chName = (ch.uid && typeof window._nameForUid === 'function' && window._nameForUid(ch.uid))
              || ch.displayName || '';
            if (ch.status === 'active') {
              var _chGender = ch.gender || _resolveOrgGender(ch.uid);
              var _chLabel = _gw(_chGender, 'Co-organizador', 'Co-organizadora');
              _orgCards += _buildOrgCard(_chName, _chLabel, _orgBgCohost, _isCreatorNow, ch.uid || '', false, ch.uid, 'Co-organizador', 'Co-organizadora', _chGender);
            } else if (ch.status === 'pending') {
              // v2.8.48: convidado pendente aparece AQUI (box âmbar pontilhado, ao
              // lado do organizador), não mais só na lista de inscritos.
              _orgCards += _buildPendingOrgCard(_chName, ch.uid || '', _isCreatorNow, ch.uid || '');
            }
          });
        }
        // Reserva por identidade manual: mostra a escolha da organização sem
        // conceder acesso por nome. O UID vira organizador após reivindicar a vaga.
        (Array.isArray(_t.coHostReservations) ? _t.coHostReservations : []).forEach(function(reservation) {
          if (!reservation || !reservation.manualParticipantId) return;
          var _member = null;
          (_competitors || []).some(function(entry) {
            if (!entry || typeof entry !== 'object') return false;
            if (entry.p1ManualId === reservation.manualParticipantId) {
              _member = entry.p1Name || ''; return true;
            }
            if (entry.p2ManualId === reservation.manualParticipantId) {
              _member = entry.p2Name || ''; return true;
            }
            if (entry.manualParticipantId === reservation.manualParticipantId) {
              _member = entry.displayName || entry.name || ''; return true;
            }
            return false;
          });
          if (!_member) return;
          _orgCards += '<div class="sp-org-card sp-org-reserved" data-players="' + window._safeHtml(_member) + '" data-my-match="1" style="box-sizing:border-box;padding:8px 12px;border-radius:10px;border:1px dashed rgba(251,191,36,.65);background:rgba(251,191,36,.07);flex:1 1 13.5rem;max-width:100%;min-height:58px;">' +
            '<div style="font-weight:700;color:var(--text-bright);">' + window._safeHtml(_member) + '</div>' +
            '<div style="font-size:.65rem;color:var(--sp-c-fbbf24,#fbbf24);">⭐ Organização designada · aguardando vínculo da conta</div></div>';
        });
        // VAGA de co-organização (alvo de drag + toque) — só pra quem pode promover.
        if (_isCreatorNow) _orgCards += _buildDropzone();
        // "Falar com o organizador" — visível só pra quem NÃO faz parte da
        // organização (participantes/visitantes logados). O próprio organizador
        // e co-organizadores não veem o botão.
        var _viewerIsOrg = window._souOrganizador(_t);
        var _contactBtnHtml = '';
        // v2.4.82: botão canônico (padronizado com a dashboard) — azul=e-mail,
        // verde=WhatsApp via hidratação assíncrona conforme o telefone do org.
        if (_cu2 && !_viewerIsOrg && typeof window._contactOrgButtonHtml === 'function') {
          _contactBtnHtml = window._contactOrgButtonHtml(_t, {});
        }
        var _orgDropCss = '<style>' +
          '.sp-org-droptarget{transition:outline 0.15s,box-shadow 0.2s,transform 0.15s;}' +
          '.sp-org-droptarget .sp-org-star{transition:transform 0.2s,filter 0.2s;}' +
          '.sp-org-droptarget.sp-org-drag-active{outline:2px dashed rgba(251,191,36,0.7);outline-offset:3px;animation:spOrgPulse 1.3s ease-in-out infinite;}' +
          '.sp-org-droptarget.sp-org-drag-active .sp-org-star{transform:scale(1.45);filter:drop-shadow(0 0 6px rgba(251,191,36,0.9));}' +
          '.sp-org-droptarget.sp-org-drop-hover{outline:2px solid #fbbf24;outline-offset:4px;transform:scale(1.04);box-shadow:0 0 18px rgba(251,191,36,0.45);}' +
          '.sp-org-droptarget.sp-org-drop-hover .sp-org-star{transform:scale(1.7);filter:drop-shadow(0 0 8px rgba(251,191,36,1));}' +
          '.sp-org-drop-hint{position:absolute;top:-11px;left:50%;transform:translateX(-50%);background:#f59e0b;color:#1a1a2e;font-size:0.58rem;font-weight:800;padding:2px 8px;border-radius:999px;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.4);opacity:0;pointer-events:none;transition:opacity 0.15s;z-index:5;}' +
          '.sp-org-droptarget.sp-org-drag-active .sp-org-drop-hint{opacity:1;}' +
          // v2.8.52: a VAGA só aparece durante o arraste (body.sp-org-dragging).
          '.sp-org-dropzone{display:none !important;}' +
          'body.sp-org-dragging .sp-org-dropzone{display:flex !important;}' +
          '@keyframes spOrgPulse{0%,100%{box-shadow:0 0 0 rgba(251,191,36,0);}50%{box-shadow:0 0 16px rgba(251,191,36,0.4);}}' +
          '</style>';
        _organizersHtml = '<div style="margin-top:1.25rem;margin-bottom:0.5rem;">' + _orgDropCss +
          '<div style="font-size:0.7rem;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);margin-bottom:8px;">ORGANIZAÇÃO</div>' +
          /* ⭐ MESMA GRADE CANÔNICA DOS INSCRITOS (2.1.39). Ordem do dono: "o card do
           * organizador deve ter a mesma largura dos cards dos jogadores" — e, quando eu
           * perguntei se os cards eram os canônicos, a resposta foi que NÃO eram.
           * ⛔ Ele estava certo: a Organização usava `display:flex;flex-wrap:wrap`, onde o
           * card não tem trilha e se estica até o fim da linha. E existia desde sempre uma
           * constante canônica pra isso — `_INSCRITO_GRID_SOLO` — que nem esta seção nem a
           * de inscritos estavam usando. Cada uma tinha a sua medida escrita à mão.
           * ⚠️ Minha primeira tentativa criou um helper novo: seria a TERCEIRA cópia da
           * mesma medida. A constante já existe; o certo é chamá-la.
           * [[feedback_reuse_what_already_works]] [[feedback_unify_dual_entry_points]] */
          '<div style="' + window._INSCRITO_GRID_SOLO + '">' + _orgCards + '</div>' +
          (_viewerIsOrg ? '<button type="button" class="btn btn-sm sp-friend-invite-open" style="margin-top:8px;" onclick="window._openTournamentFriendInvitePicker(\'' + String(_t.id).replace(/'/g, "\\'") + '\',\'cohost\')">+ Convidar organizador</button>' : '') +
          _contactBtnHtml + '</div>';
      })();
    }

    // Escala pública do torneio: convites ainda não aceitos só pertencem à
    // organização. Os nomes e avatares seguem os mesmos helpers por UID dos
    // demais cards da ficha, para acompanhar alterações posteriores do perfil.
    if (tournamentId && visible.length === 1) {
      var _refTournament = visible[0];
      var _refRoster = typeof ScoreplaceRefereeRoster !== 'undefined'
        ? ScoreplaceRefereeRoster.sanitizeAll(_refTournament.arbitros) : [];
      var _refCanSeeInvites = window._souOrganizador(_refTournament);
      var _visibleReferees = _refRoster.filter(function(entry) {
        return entry.status === 'confirmed' || _refCanSeeInvites;
      });
      if (_visibleReferees.length || _refCanSeeInvites) {
        var _refCards = _visibleReferees.map(function(entry) {
          var _liveName = typeof window._nameForUid === 'function' ? window._nameForUid(entry.uid) : '';
          var _name = _liveName || entry.name || 'Árbitro';
          var _pending = entry.status !== 'confirmed';
          return '<div class="sp-org-card" data-players="' + window._safeHtml(_name + ' árbitro arbitragem') + '" data-my-match="1" ' +
            'style="box-sizing:border-box;display:flex;align-items:center;gap:8px;padding:8px 12px;' +
            (_pending ? 'background:rgba(251,191,36,0.08);border:2px dashed rgba(251,191,36,0.6);' : 'background:rgba(20,184,166,0.08);border:1px solid rgba(20,184,166,0.35);') +
            'border-radius:10px;max-width:100%;min-height:58px;">' +
            window._personAvatarHtml(entry.uid, _name, 'width:2rem;height:2rem;border-radius:50%;object-fit:cover;flex-shrink:0;border:2px solid rgba(20,184,166,0.5);') +
            '<div style="min-width:0;flex:1;">' +
              '<div style="min-width:0;display:flex;align-items:center;">' +
                window._personNameHtml(entry.uid, _name, 'font-weight:700;color:var(--text-bright);white-space:nowrap;', 'sp-name-fit', ' data-maxrem="0.82" data-minrem="0.55"') +
              '</div>' +
              '<div style="font-size:0.65rem;color:' + (_pending ? 'var(--sp-c-fbbf24,#fbbf24)' : 'var(--text-muted)') + ';">' +
                (_pending ? 'Convite pendente' : 'Árbitro(a) confirmado(a)') + '</div>' +
            '</div></div>';
        }).join('');
        _refereesHtml = '<section style="margin-top:1.25rem;margin-bottom:0.5rem;">' +
          '<div style="font-size:0.7rem;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);margin-bottom:8px;">ARBITRAGEM</div>' +
          '<div style="' + window._INSCRITO_GRID_SOLO + '">' + _refCards + '</div>' +
          (_refCanSeeInvites ? '<button type="button" class="btn btn-sm sp-friend-invite-open" style="margin-top:8px;" onclick="window._openTournamentFriendInvitePicker(\'' + String(_refTournament.id).replace(/'/g, "\\'") + '\',\'referee\')">+ Convidar árbitro</button>' : '') + '</section>';
      }
    }

    if (tournamentId && visible.length === 1) {
        const t = visible[0];
        const isOrg = window._souOrganizador(t);
        const _hasTournCats = (typeof window._getTournamentCategories === 'function' ? window._getTournamentCategories(t).length > 0 : !!(t.combinedCategories && t.combinedCategories.length));
        // Snapshot de transição pode conter lacunas. A lista canônica que alimenta cards,
        // ordenação e perfis nunca carrega uma entrada nula para o restante da tela.
        const parts = (typeof window._getCompetitors === 'function' ? window._getCompetitors(t) : (t.participants ? (Array.isArray(t.participants) ? t.participants : Object.values(t.participants)) : [])).filter(function (p) { return p != null; });
        _detailCompetitorCount = parts.length;

        // v4.5.63: PERFIS DOS PARTICIPANTES = PRÉ-REQUISITO DO RENDER. Junta os uids de
        // TODOS os inscritos (incl. p1Uid/p2Uid de dupla) e garante os perfis no cache.
        // Se algum ainda não carregou, dispara o load e re-renderiza quando chega (soft) —
        // o nome resolve VIVO por uid no render, sem fallback pra nome gravado. Cache
        // persiste → revisita já está quente (sem "…" nem re-render). Guard evita loop.
        (function _ensureParticipantProfiles() {
            if (typeof window._preloadUserProfiles !== 'function') return;
            var _uidsNeeded = [];
            var _pushUid = function(u) { if (u && typeof u === 'string' && u.indexOf(' ') === -1 && !window._userProfileCache[u]) _uidsNeeded.push(u); };
            (parts || []).forEach(function(p) {
                if (typeof window._participantUids === 'function') { (window._participantUids(p) || []).forEach(_pushUid); }
                else if (p && typeof p === 'object') { _pushUid(p.uid); _pushUid(p.p1Uid); _pushUid(p.p2Uid); }
            });
            if (Array.isArray(t.memberUids)) t.memberUids.forEach(_pushUid);
            if (!_uidsNeeded.length) return; // tudo quente → render resolve síncrono
            var _key = '_tprof_' + tournamentId;
            if (window[_key]) return; // já em voo pra este torneio → não re-disparar
            window[_key] = true;
            window._preloadUserProfiles(_uidsNeeded).then(function() {
                window[_key] = false;
                var _h = window.location.hash || '';
                if (_h.indexOf('#tournaments') === 0 && typeof window._softRefreshView === 'function') { try { window._softRefreshView(); } catch (e) {} }
            }).catch(function() { window[_key] = false; });
        })();

        // v4.5.62: hidrata NOMES por uid — resolve do perfil vivo (users/{uid}) e
        // preenche [data-uid-name]. TEM QUE rodar PÓS-innerHTML (os cards só existem no
        // DOM depois que renderTournaments termina de montar o html) — por isso vai
        // dentro do .then() das fotos (microtask, pós-render), NÃO síncrono no meio da
        // função (aí o querySelectorAll não achava nada → nomes em branco). Fim do
        // "Maira/Maira". Ver [[project_uid_audit_sweep]].
        function _hydrateNamesNow() {
            if (typeof window._hydrateUidNames === 'function') { try { window._hydrateUidNames(container); } catch (_e) {} }
        }
        // v1.8.78: preenche o slot da previsão do tempo (o próprio hidratador marca o slot
        // como feito, então re-render por snapshot NÃO gera requisição nova).
        setTimeout(function () {
            if (typeof window._hydrateWeatherSlots === 'function') { try { window._hydrateWeatherSlots(); } catch (_e) {} }
        }, 0);
        // Pre-load player photos for avatar display (async, updates DOM after load)
        if (typeof _preloadPlayerPhotos === 'function') {
            _preloadPlayerPhotos(t).then(function() {
                if (typeof window._refreshPersonPhotos === 'function') window._refreshPersonPhotos(container);
            }).catch(function() {}).then(_hydrateNamesNow);
        } else {
            // sem preload de fotos → ainda hidrata, mas defer pra rodar pós-innerHTML
            setTimeout(_hydrateNamesNow, 0);
        }
        // v2.3.52: carrega perfis (gênero/nível/idade) e aplica nos badges de
        // meta dos cards de inscritos. Mesmos helpers compartilhados usados na
        // página #participants (store.js).
        // v2.4.70: hidrata pra TODOS os inscritos, não só o organizador — as
        // categorias são informação pública da chave.
        if (typeof window._loadParticipantProfilesByName === 'function') {
            window._loadParticipantProfilesByName(parts).then(function() {
                if (typeof window._patchProfileMetaSlots === 'function') window._patchProfileMetaSlots(container, t);
            }).catch(function() {});
        }
        // L6.R2.2: o aviso de fuso indeterminado é PATCH pós-render (mesmo idioma do
        // _patchProfileMetaSlots) — some sozinho quando o local passa a resolver.
        setTimeout(function () {
            try { if (typeof window._patchAvisoFusoNaFicha === 'function') window._patchAvisoFusoNaFicha(container, t); } catch (e) {}
        }, 0);
        // v2.7.97: conta PESSOAS (dupla = 2). Antes usava "/" no nome → dupla com
        // displayName sem "/" (ex.: "Kelly Barth", p1Name/p2Name) contava como 1
        // ("12 em vez de 13"). _personCount conta pela estrutura (p1Name && p2Name).
        let individualCountParts = (typeof window._personCount === 'function')
            ? window._personCount(t)
            : (function(){ var c = 0; parts.forEach(p => { const s = window._pName(p); c += s.includes('/') ? s.split('/').filter(n => n.trim().length > 0).length : 1; }); return c; })();

        if (parts.length > 0) {
            // Liga context: each participant has a ligaActive toggle (default ON; undefined ⇒ active)
            var _tIsLiga = !!(window._isLigaFormat && window._isLigaFormat(t));
            var _tCurUser = window.AppStore && window.AppStore.currentUser;
            var _tIsActive = function(p) {
              // v3.0.x: "Deixar inscritos de fora" desativado → TODOS ativos (ignora ligaActive).
              if (t.allowSelfDeactivation === false) return true;
              if (typeof p !== 'object' || !p) return true;
              return p.ligaActive !== false;
            };

            // Sort preference: alpha_asc/alpha_desc = alphabetical, chrono/chrono_desc = enrollment order, active_asc/active_desc = liga availability
            var _enrollSort = window._enrollSortMode || 'chrono';
            if (_enrollSort === 'alpha_asc' || _enrollSort === 'alpha_desc') {
                var _alphaDir = (_enrollSort === 'alpha_desc') ? -1 : 1;
                parts.sort(function(a, b) {
                    var nA = (typeof a === 'string' ? a : (a.displayName || a.name || '')).toLowerCase();
                    var nB = (typeof b === 'string' ? b : (b.displayName || b.name || '')).toLowerCase();
                    return _alphaDir * nA.localeCompare(nB, 'pt-BR', { sensitivity: 'base' });
                });
            } else if (_enrollSort === 'chrono_desc') {
                parts.reverse();
            } else if (_tIsLiga && (_enrollSort === 'active_asc' || _enrollSort === 'active_desc')) {
                var _actDir = (_enrollSort === 'active_desc') ? -1 : 1;
                parts.sort(function(a, b) {
                    var aA = _tIsActive(a) ? 0 : 1;
                    var bA = _tIsActive(b) ? 0 : 1;
                    return _actDir * (aA - bA);
                });
            }
            // (chrono = original array order = enrollment order, no sort needed)

            // Check-in state
            if (!t.checkedIn) t.checkedIn = {};
            if (!t.checkedInConfirmed) t.checkedInConfirmed = {};
            const checkedIn = t.checkedIn;
            const checkedInConf = t.checkedInConfirmed;
            const hasMatches = (t.matches && t.matches.length > 0) || (t.rounds && t.rounds.length > 0) || (t.groups && t.groups.length > 0);
            const drawDone = hasMatches || t.status === 'started' || t.status === 'in_progress';

            // Com a chave publicada, a chamada de presença já pode ser usada.
            const canCheckIn = drawDone;
            // v1.3.16 (dono): CHAMADA pré-sorteio DIRETO no detalhe (org) — a barra de contagem
            // (presentes/ausentes) que trava abaixo do cabeçalho e o filtro aparecem também antes
            // do sorteio, não só depois de iniciar. Elimina a página duplicada #participants.
            const _rcActiveD = isOrg && !drawDone;
            const _rollCallBarOn = canCheckIn || _rcActiveD;

            // Count check-in stats. Verde (checkedIn) = presente; azul (checkedInConfirmed) =
            // confirmado remoto, NÃO é presente (só avisa); vermelho (absent) = fora.
            let totalIndividuals = 0;
            let checkedCount = 0;      // verde (presente)
            let confirmedCount = 0;    // azul (confirmado, não-presente)
            let absentPeople = 0;      // vermelho
            const _tallyPresence = (nm) => {
                if (!nm) return;
                totalIndividuals++;
                if (window._idMapHas(t, checkedIn, nm)) checkedCount++;
                else if (window._idMapHas(t, checkedInConf, nm)) confirmedCount++;
                else if (window._idMapHas(t, t.absent || {}, nm)) absentPeople++;
            };
            parts.forEach(p => {
                const pName = window._pName(p);
                if (pName.includes('/')) pName.split('/').forEach(n => _tallyPresence(n.trim()));
                else _tallyPresence(pName);
            });

            // Current filter state
            const currentFilter = window._checkInFilter || 'all';

            // Build organizer emails + uids sets (shared by check-in and normal modes)
            // _orgUids é necessário para que co-organizadores com uid (mas sem email
            // no participant object) também mostrem a coroa.
            /* ⛔ ORGANIZAÇÃO POR UID: a autoria de card não depende de contato. */
            var _orgUidsShared = {};
            if (t.creatorUid) _orgUidsShared[t.creatorUid] = true;
            if (Array.isArray(t.coHosts)) t.coHosts.forEach(function(ch) {
                if (ch.status === 'active' && ch.uid) _orgUidsShared[ch.uid] = true;
            });

            // ── Check-in mode: show each individual with checkbox ──
            let cardsStr = '';
            {
                // v1.3.35 (dono): INDIVIDUAL renderiza pelo CARD ÚNICO
                // window._inscritoIndividualCard — a MESMA função do #participants.
                // PIRATA APAGADA: a lista de check-in flat E o card rico duplicado.
                // Um caminho só → o SB testa exatamente o que a produção mostra.
                var _orgUidsSort = _orgUidsShared;
                var _sortedParts = parts.slice().sort(function(a, b) {
                  if (_tIsLiga && (_enrollSort === 'active_asc' || _enrollSort === 'active_desc')) {
                    var aActive = _tIsActive(a) ? 0 : 1;
                    var bActive = _tIsActive(b) ? 0 : 1;
                    if (aActive !== bActive) return (_enrollSort === 'active_desc' ? -1 : 1) * (aActive - bActive);
                    return parts.indexOf(a) - parts.indexOf(b);
                  }
                  var aUid   = (typeof a === 'object' ? (a.uid   || '') : '');
                  var bUid   = (typeof b === 'object' ? (b.uid   || '') : '');
                  var aIsOrg = _orgUidsSort[aUid] ? 0 : 1;
                  var bIsOrg = _orgUidsSort[bUid] ? 0 : 1;
                  if (aIsOrg !== bIsOrg) return aIsOrg - bIsOrg;
                  if (_enrollSort === 'alpha_asc' || _enrollSort === 'alpha_desc') {
                    var nA = (typeof a === 'string' ? a : (a.displayName || a.name || '')).toLowerCase();
                    var nB = (typeof b === 'string' ? b : (b.displayName || b.name || '')).toLowerCase();
                    return (_enrollSort === 'alpha_desc' ? -1 : 1) * nA.localeCompare(nB, 'pt-BR', { sensitivity: 'base' });
                  }
                  return parts.indexOf(a) - parts.indexOf(b);
                });
                var _enrollOrderMap = window._buildEnrollOrderMap(t);
                var _rcOn = canCheckIn || _rcActiveD;
                var _icPresCtx = (_rcOn && typeof window._rollCallPresenceCtx === 'function')
                    ? window._rollCallPresenceCtx(t, { isOrg: isOrg, active: _rcOn, postDraw: false, woScope: t.woScope })
                    : null;
                var _icNameMap = {}; parts.forEach(function (pp) { var nn = (window._pName ? window._pName(pp) : '') || ''; if (nn) _icNameMap[nn] = pp; });
                var _icWaitSet = (typeof window._waitlistNameSet === 'function') ? window._waitlistNameSet(t) : {};
                var _icCtx = { isOrg: isOrg, drawDone: drawDone, canRollCall: _rcActiveD, postDrawPresence: false, enrollOrderMap: _enrollOrderMap, nameToParticipant: _icNameMap, waitSet: _icWaitSet, cardPresence: _icPresCtx ? _icPresCtx.cardPresence : null };
                /* ⛔ UMA FUNÇÃO AUSENTE NÃO PODE APAGAR A TELA INTEIRA (2.1.35).
                 * Esta chamada era CRUA. `_inscritoIndividualCard` mora em participants.js,
                 * e se aquele arquivo não tiver executado até aqui — erro no meio dele,
                 * ordem trocada num bundle futuro — o `map` estoura e leva junto o render
                 * do DETALHE inteiro: MEDIDO no harness, `0 bytes` de HTML. A pessoa vê
                 * página em branco e nenhum erro.
                 * ⭐ O irmão desta chamada, em bracket.js:1904, JÁ tinha a guarda. Duas
                 * chamadas da mesma função, uma protegida e outra não — e a desprotegida
                 * era a da tela mais usada do app.
                 * ⛔ A queda NÃO é silenciosa nem vazia: sem o builder, o inscrito ainda
                 * aparece pelo NOME, e a falha vai pro Sentry. Card feio é recuperável;
                 * tela em branco não. [[feedback_init_que_morre_no_meio_e_silencioso]] */
                var _mkCard = window._inscritoIndividualCard;
                if (typeof _mkCard !== 'function') {
                    try { if (window._captureException) window._captureException(new Error('_inscritoIndividualCard ausente no render do detalhe'), { tournamentId: String(t.id) }); } catch (_eIC) {}
                }
                /* ⛔ 2.1.46 — A PIRATA MORREU, E ELA ERA MINHA. Aqui existia um card de
                 * emergência escrito à mão pro caso de `_inscritoIndividualCard` não ter
                 * nascido. Ordem do dono, depois de um dia inteiro de regressões: _"é pra
                 * tirar o que não está aprovado e fica causando essas merdas de
                 * regressões"_ e _"não mandei eliminar qualquer coisa que não seja a
                 * canônica exatamente para não ter que ficar fazendo tudo de novo"_.
                 * Ele está certo, e o commit 23931d4b já tinha matado uma pirata daqui em
                 * 1.3.35 ("mata a versão pirata do detalhe") — eu a ressuscitei hoje com
                 * intenção boa. Card de emergência é uma SEGUNDA versão do card: nasce
                 * simples, alguém a melhora, e vira a divergência que o dono vê na tela.
                 * ⭐ O QUE A 2.1.35 ENSINOU FICA: a ausência não pode derrubar o render do
                 * DETALHE inteiro (medido: 0 bytes de HTML, tela branca, sem erro). Então
                 * a queda é: reporta ao Sentry e a SEÇÃO fica vazia — o resto da tela (as
                 * ferramentas do organizador, o botão de sortear) continua de pé.
                 * ⚠️ Perde-se ver os nomes nesse caso. É o preço que o dono escolheu, e é
                 * o menor: uma seção vazia se conserta; uma segunda versão do card se
                 * arrasta por meses. [[feedback_unify_dual_entry_points]] */
                cardsStr = (typeof _mkCard === 'function')
                    ? _sortedParts.map(function (p) { return _mkCard(t, p, parts.indexOf(p), _icCtx); }).join('')
                    : '';
            }

            // Filter buttons + progress. Ausentes = quem NÃO é verde nem azul (pendente + fora);
            // % conta SÓ o verde (presente de verdade). Confirmados (azul) fica numa pílula à parte.
            const absentCount = Math.max(0, totalIndividuals - checkedCount - confirmedCount);
            const pctPresent = totalIndividuals > 0 ? Math.round(checkedCount / totalIndividuals * 100) : 0;
            const _ciPill = (key, label, n, onc, offc, active) =>
              `<button onclick="window._setCheckInFilter('${t.id}', '${key}')" style="display:inline-flex;align-items:center;gap:6px;padding:6px 13px;border-radius:20px;font-size:0.8rem;font-weight:600;cursor:pointer;border:1px solid ${active ? onc + '80' : 'rgba(255,255,255,0.1)'};background:${window._spCor(active ? onc + '33' : 'rgba(255,255,255,0.05)', 'background')};color:${window._spCor(active ? offc : 'var(--text-muted)', 'color')};">${key === 'all' ? '' : `<span style="width:8px;height:8px;border-radius:50%;background:${window._spCor(onc, 'background')};flex-shrink:0;"></span>`}${label} (${n})</button>`;
            // v1.3.23: barra de contagem STICKY logo abaixo da barra de filtro/busca. Trava
            // no cabeçalho (topbar+dropdown+back-header + altura da barra de filtro, medida em
            // --inscritos-fbar-h por window._measureInscritosStickyBars). z-index 29 fica ABAIXO
            // da barra de filtro (30); o -2px sobrepõe o seam subpixel (mesma cor de fundo).
            // v1.3.53: barra pela FONTE ÚNICA (conta por UID + id="rollcall-bar" p/ refresh in-place).
            const checkInControls = _rollCallBarOn ? window._detailCheckInBarHtml(t.id) : '';

            // v1.3.54: em telas largas, APROVEITA A ÁREA — grid responsivo (até 3-4 colunas de
            // cards), 1 coluna no mobile (min(100%,…) evita overflow). Vale pro check-in também
            // (antes era coluna única). Ver [[feedback_maximize_screen_area_all_devices]].
            // align-items:stretch → cards da mesma linha com a MESMA ALTURA (dono: "sempre igual").
            /* ⭐ A GRADE VEM DA CONSTANTE CANÔNICA (2.1.39), não de uma medida escrita
             * aqui. `_INSCRITO_GRID_SOLO` já era o cânone (e o `inscritos-grid-canon`
             * existe pra travá-lo) — esta seção mantinha uma cópia própria, que foi como
             * a Organização e os inscritos acabaram com larguras diferentes.
             * ⚠️ Na CHAMADA os cards ganham controles (Ausente/W.O.) e precisam de mais
             * largura: aí a trilha vai a 320px. É a única diferença, e ela é do MODO, não
             * uma segunda régua. */
            const gridStyle = (canCheckIn || _rcActiveD)
                ? window._INSCRITO_GRID_SOLO.replace('100%, 260px', '100%, 320px')
                : window._INSCRITO_GRID_SOLO;

            var _sortAlphaAsc = _enrollSort === 'alpha_asc';
            var _sortAlphaDesc = _enrollSort === 'alpha_desc';
            var _sortAlphaActive = _sortAlphaAsc || _sortAlphaDesc;
            var _sortChronoAsc = _enrollSort === 'chrono' || (!_enrollSort);
            var _sortChronoDesc = _enrollSort === 'chrono_desc';
            var _sortChronoActive = _sortChronoAsc || _sortChronoDesc;
            var _sortActiveAsc = _enrollSort === 'active_asc';
            var _sortActiveDesc = _enrollSort === 'active_desc';
            var _sortActiveActive = _sortActiveAsc || _sortActiveDesc;
            var _alphaLabel = _sortAlphaDesc ? _t('tourn.sortAlphaDesc') : _t('tourn.sortAlphaAsc');
            var _alphaNextMode = _sortAlphaAsc ? 'alpha_desc' : 'alpha_asc';
            var _chronoLabel = _sortChronoDesc ? '🕐 ↑' : '🕐 ↓';
            var _chronoNextMode = _sortChronoAsc ? 'chrono_desc' : 'chrono';
            var _activeLabel = _sortActiveDesc ? '🔴 ↑' : '🟢 ↓';
            var _activeNextMode = _sortActiveAsc ? 'active_desc' : 'active_asc';
            var _activeTitle = _sortActiveDesc ? (_t('liga.sortInactiveFirst') || 'Inativos primeiro') : (_t('liga.sortActiveFirst') || 'Ativos primeiro');
            var _ligaSortBtn = _tIsLiga ? `<button onclick="var _sy=window.scrollY;window._enrollSortMode='${_activeNextMode}';if(typeof renderTournaments==='function'){var c=document.getElementById('view-container');if(c)renderTournaments(c,'${t.id}');}setTimeout(function(){window.scrollTo(0,_sy);},50);" title="${_activeTitle}" style="padding:3px 10px;border-radius:0;font-size:0.72rem;font-weight:700;cursor:pointer;border:1px solid ${_sortActiveActive ? 'rgba(99,102,241,0.5)' : 'rgba(255,255,255,0.1)'};background:${window._spCor(_sortActiveActive ? 'rgba(99,102,241,0.2)' : 'rgba(255,255,255,0.04)', 'background')};color:${window._spCor(_sortActiveActive ? '#a5b4fc' : 'var(--text-muted)', 'color')};transition:all 0.2s;border-left:0;">${_activeLabel}</button>` : '';
            var _alphaBtnRadius = 'border-radius:8px 0 0 8px;';
            var _chronoBtnRadius = _tIsLiga ? 'border-radius:0;' : 'border-radius:0 8px 8px 0;';
            var _activeBtnRadius = 'border-radius:0 8px 8px 0;';
            var _ligaSortBtnFinal = _ligaSortBtn.replace('border-radius:0;', _activeBtnRadius);
            var _sortBtns = `<div style="display:inline-flex;gap:2px;margin-left:auto;">
              <button onclick="var _sy=window.scrollY;window._enrollSortMode='${_alphaNextMode}';if(typeof renderTournaments==='function'){var c=document.getElementById('view-container');if(c)renderTournaments(c,'${t.id}');}setTimeout(function(){window.scrollTo(0,_sy);},50);" title="${_sortAlphaDesc ? _t('tourn.sortAlphaDesc') : _t('tourn.sortAlphaAsc')}" style="padding:3px 10px;${_alphaBtnRadius}font-size:0.72rem;font-weight:700;cursor:pointer;border:1px solid ${_sortAlphaActive ? 'rgba(99,102,241,0.5)' : 'rgba(255,255,255,0.1)'};background:${window._spCor(_sortAlphaActive ? 'rgba(99,102,241,0.2)' : 'rgba(255,255,255,0.04)', 'background')};color:${window._spCor(_sortAlphaActive ? '#a5b4fc' : 'var(--text-muted)', 'color')};transition:all 0.2s;">${_alphaLabel}</button>
              <button onclick="var _sy=window.scrollY;window._enrollSortMode='${_chronoNextMode}';if(typeof renderTournaments==='function'){var c=document.getElementById('view-container');if(c)renderTournaments(c,'${t.id}');}setTimeout(function(){window.scrollTo(0,_sy);},50);" title="${_sortChronoDesc ? _t('tourn.sortChronoDesc') : _t('tourn.sortChronoAsc')}" style="padding:3px 10px;${_chronoBtnRadius}font-size:0.72rem;font-weight:700;cursor:pointer;border:1px solid ${_sortChronoActive ? 'rgba(99,102,241,0.5)' : 'rgba(255,255,255,0.1)'};background:${window._spCor(_sortChronoActive ? 'rgba(99,102,241,0.2)' : 'rgba(255,255,255,0.04)', 'background')};color:${window._spCor(_sortChronoActive ? '#a5b4fc' : 'var(--text-muted)', 'color')};transition:all 0.2s;border-left:0;">${_chronoLabel}</button>
              ${_ligaSortBtnFinal}
            </div>`;

            // ── Inscritos NA FICHA, só ANTES do sorteio ─────────────────────
            // Pré-sorteio a ficha responde “quem está inscrito?”. Depois do sorteio, a
            // lista tem operações (presença, W.O. e exclusão) e pertence exclusivamente
            // à CHAMADA em #participants/:id. Não duplicar os cards no detalhe.
            var _formedOpeningBeforeGames = window._hasFormedOpening(t) &&
              !(Array.isArray(t.matches) && t.matches.length) &&
              !(Array.isArray(t.rounds) && t.rounds.length) &&
              !(Array.isArray(t.groups) && t.groups.some(function(group) {
                return (Array.isArray(group.matches) && group.matches.length) ||
                  (Array.isArray(group.rounds) && group.rounds.some(function(round) {
                    return Array.isArray(round.matches) && round.matches.length;
                  }));
              }));
            if (_formedOpeningBeforeGames) {
              detailParticipantsHtml = window._renderFormedOpeningGroupsHtml(t);
            } else if (!drawDone) {
            if (typeof window._inscritosBar === 'function') {
              _inscritosFilterBarHtml = window._inscritosBar(t, _detailCompetitorCount > 1, { fullBleed: true });
            }
            var _dsec = (typeof window._buildDoublesInscritosSection === 'function')
              ? window._buildDoublesInscritosSection(t, {
                  isOrg: isOrg, drawDone: drawDone,
                  orgUids: _orgUidsShared,
                  peopleCount: individualCountParts, hasTournCats: _hasTournCats,
                  chrome: false
                })
              : null;
            if (_dsec && _dsec.isDoubles) {
              detailParticipantsHtml = `
                <div class="mt-5 mb-4" data-detail-participants="1">
                  <h3 style="margin-bottom:1.2rem;font-size:1.1rem;color:var(--text-bright);border-bottom:1px solid var(--border-color);padding-bottom:0.5rem;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">👥 Inscritos <span style="font-size:0.8rem;background:var(--sp-g-255-255-255-01,rgba(255,255,255,0.1));padding:3px 10px;border-radius:12px;font-weight:600;margin-left:5px;color:var(--text-muted);">${individualCountParts}</span></h3>
                  ${_inscritosFilterBarHtml}
                  ${_dsec.html}
                </div>`;
            } else {
              // Individual pré-sorteio: mesmo card canônico, sem os controles da chamada.
              var _detailCardCtx = { isOrg: isOrg, drawDone: drawDone, canRollCall: false,
                postDrawPresence: false, enrollOrderMap: _enrollOrderMap,
                nameToParticipant: _icNameMap, waitSet: _icWaitSet, cardPresence: null };
              var _detailCards = (typeof _mkCard === 'function')
                ? _sortedParts.map(function (p) { return _mkCard(t, p, parts.indexOf(p), _detailCardCtx); }).join('')
                : '';
              detailParticipantsHtml = parts.length ? `
                <div class="mt-5 mb-4" data-detail-participants="1">
                   <h3 style="margin-bottom: 1.5rem; font-size: 1.3rem; color: var(--text-bright); border-bottom: 1px solid var(--border-color); padding-bottom: 0.5rem; display: flex; align-items: center; gap: 8px; flex-wrap:wrap;">
                      👥 Inscritos Confirmados <span style="font-size: 0.8rem; background: var(--sp-g-255-255-255-01,rgba(255,255,255,0.1)); padding: 3px 10px; border-radius: 12px; font-weight: 600; margin-left: 5px; color: var(--text-muted);">${individualCountParts}</span>
                   </h3>
                   ${_inscritosFilterBarHtml}
                   ${isOrg && drawDone ? '<div style="font-size:0.72rem;color:var(--text-muted);opacity:0.6;margin-bottom:8px;font-style:italic;">💡 Segure e arraste um nome sobre outro para mesclar participantes duplicados</div>' : ''}
                   ${(window.AppStore.isCreator(t) && drawDone) ? '<div style="font-size:0.72rem;color:var(--sp-c-fbbf24,#fbbf24);margin-bottom:8px;background:rgba(251,191,36,0.08);border:1px solid rgba(251,191,36,0.22);border-radius:8px;padding:6px 10px;">👑 <b>Compartilhar a organização:</b> arraste um inscrito até a <b>estrela do organizador</b> (no card da ORGANIZAÇÃO) — ela brilha quando você começa a arrastar. No celular, <b>toque na estrela do organizador</b> e escolha quem promover. Funciona durante o torneio também.</div>' : ''}
                   <div data-merge-container="${t.id}" class="sp-dnd-host" style="${window._INSCRITO_GRID_SOLO}">
                      ${_detailCards}
                   </div>
                </div>` : '';
            }
            }
        }

        // Check if tournament has bracket content for "Só meus jogos" toggle
        const _hasDrawContent = visible.length > 0 && (
          (Array.isArray(visible[0].matches) && visible[0].matches.length > 0) ||
          (Array.isArray(visible[0].rounds) && visible[0].rounds.length > 0) ||
          (Array.isArray(visible[0].groups) && visible[0].groups.length > 0)
        );
        const _myToggleHtml = window._bracketHeaderFilterButtons
          ? window._bracketHeaderFilterButtons(isOrg, _hasDrawContent, visible[0]) : '';

        // Navegação de grupos é da FASE ATUAL. `format`/`currentStage` no topo
        // são ponte de documentos antigos; num torneio híbrido eles podem continuar
        // dizendo "grupos" depois de a eliminatória ter sido materializada.
        const _grpTour = visible[0];
        const _grpPhase = _grpTour && window._faseDoTorneio
          ? window._faseDoTorneio(_grpTour, _grpTour.currentPhaseIndex || 0)
          : null;
        const _hasCanonicalGrpPhase = !!(_grpPhase && _grpPhase.kind);
        const _isGruposFmt = _grpTour && (_hasCanonicalGrpPhase
          ? (_grpPhase.kind === 'classification' && _grpPhase.classification && _grpPhase.classification.structure === 'groups')
          : (_grpTour.format === 'Fase de Grupos + Eliminatórias'));
        const _hasGrpNav = _isGruposFmt && _grpTour.groups && _grpTour.groups.length > 0 &&
          (_hasCanonicalGrpPhase ? _grpPhase.kind === 'classification' : _grpTour.currentStage !== 'elimination');
        const _grpColors = ['#f59e0b', '#8b5cf6', '#10b981', '#ef4444', '#3b82f6', '#ec4899', '#14b8a6', '#f97316'];
        const _grpNavHtml = _hasGrpNav ? '<div style="display:flex;gap:5px;flex-wrap:nowrap;align-items:center;">' +
          _grpTour.groups.map(function(g, i) {
            var c = _grpColors[i % _grpColors.length];
            var letter = window._groupLetter(i);
            return '<button onclick="var el=document.getElementById(\'group-section-' + i + '\');if(el){el.scrollIntoView({behavior:\'smooth\',block:\'start\'});}" style="min-width:28px;height:28px;padding:0 8px;border-radius:8px;font-size:0.7rem;font-weight:700;cursor:pointer;border:1.5px solid ' + window._spCor(c, 'borda') + ';background:' + window._spCor(c, 'background') + '20;color:' + window._spCor(c, 'color') + ';transition:all 0.15s;white-space:nowrap;line-height:1;" onmouseover="this.style.background=\'' + c + '40\'" onmouseout="this.style.background=\'' + c + '20\'">' + letter + '</button>';
          }).join('') + '</div>' : '';

        // v2.8.1: nome do torneio NO MEIO do cabeçalho (entre Voltar e "Só meus jogos"),
        // pra lembrar que NÃO está na dashboard. Fonte e nº de linhas (até 2) escalam com
        // o tamanho do nome. Quando há nav de grupos, fica abaixo do nome.
        var _hdrNameHtml = function (nm) {
          nm = String(nm || '').trim(); if (!nm) return '';
          var len = nm.length;
          var fs = len <= 16 ? '1.05rem' : len <= 28 ? '0.95rem' : len <= 44 ? '0.83rem' : '0.74rem';
          return '<div title="' + window._safeHtml(nm) + '" style="font-weight:800;color:var(--text-bright);font-size:' + fs + ';line-height:1.15;text-align:center;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word;padding:0 4px;">' + window._safeHtml(nm) + '</div>';
        };
        var _hdrMiddle = '<div style="flex:1;min-width:0;display:flex;align-items:center;gap:8px;">' +
          (isOrg ? '<button type="button" class="btn btn-outline btn-sm hover-lift no-print" aria-label="Voltar aos controles do torneio" title="Voltar aos controles do torneio" onclick="if(window._bracketFocusOperationsControls)window._bracketFocusOperationsControls(\'' + String(_grpTour.id).replace(/['\\]/g, '') + '\',\'smooth\')" style="display:inline-flex;align-items:center;justify-content:center;flex:0 0 36px;width:36px;height:36px;padding:0;border-radius:50%;">' +
          '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h6m4 0h6M4 12h3m4 0h9M4 18h10m4 0h2"/><circle cx="12" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="16" cy="18" r="2"/></svg></button>' : '') +
          (isOrg ? '<button type="button" class="btn btn-outline btn-sm hover-lift no-print" data-tournament-control-fullscreen aria-label="' + (document.fullscreenElement ? 'Sair da tela cheia' : 'Abrir tela cheia') + '" aria-pressed="' + !!document.fullscreenElement + '" title="' + (document.fullscreenElement ? 'Sair da tela cheia (Esc)' : 'Abrir tela cheia') + '" onclick="window._toggleTournamentControlFullscreen()" style="display:inline-flex;align-items:center;justify-content:center;flex:0 0 36px;width:36px;height:36px;padding:0;border-radius:50%;">' +
          '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5"/></svg></button>' : '') +
          '<a href="#participants/' + window._safeHtml(String(_grpTour.id || '')) + '" class="btn btn-outline btn-sm hover-lift no-print" data-tournament-control-participants aria-label="Abrir inscritos" title="Abrir inscritos" style="display:inline-flex;align-items:center;justify-content:center;flex:0 0 36px;width:36px;height:36px;padding:0;border-radius:50%;text-decoration:none;">' +
          '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M17 11a3 3 0 1 0-1-5.8M17 14a5 5 0 0 1 4 5v1"/></svg></a>' +
          '<div style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:3px;">' +
          _hdrNameHtml(_grpTour && _grpTour.name) +
          (_grpNavHtml ? '<div style="max-width:100%;overflow-x:auto;">' + _grpNavHtml + '</div>' : '') +
          '</div></div>';
        headerHtml = (typeof window._renderBackHeader === 'function'
          ? window._renderBackHeader({
              href: '#dashboard',
              middleHtml: _hdrMiddle,
              rightHtml: _myToggleHtml,
              headerClass: 'sp-tournament-detail-header'
              // v3.0.91: a barra de filtro/busca dos inscritos saiu do belowHtml — agora
              // é STICKY no fluxo do conteúdo (dentro de participantsHtml, acima dos cards).
            })
          : '');
    }

    // Se o torneio já tem chaveamento, ocultar inscritos (terá botão na tela de chaves)
    const hasDrawn = tournamentId && visible.length > 0 && (
      (Array.isArray(visible[0].matches) && visible[0].matches.length > 0) ||
      (Array.isArray(visible[0].rounds) && visible[0].rounds.length > 0) ||
      (Array.isArray(visible[0].groups) && visible[0].groups.length > 0)
    );

    // Poll banner for tournament detail view
    var pollBannerHtml = '';
    if (tournamentId && visible.length > 0 && window._renderPollBanner) {
        pollBannerHtml = window._renderPollBanner(visible[0]);
    }

    /* ⛔ BARRA À MÃO, FORA DO CÂNONE — E QUEBRADA. Pergunta do dono (03/set/2026):
     * _"se a barra é canônica, pq outra barra de filtro porra?"_. Não havia motivo: era
     * um `<input>` + `<select>` montados aqui, com filtro próprio.
     *
     * ⛔ E ELE NÃO FILTRAVA. O handler capturava os cards UMA vez
     * (`querySelectorAll('#tourn-grid-container > div')`) e depois escrevia `display` NAQUELA
     * lista. Esta tela repinta a cada dado que chega — e aí os nós capturados já estão
     * DESLIGADOS do DOM: o filtro mexia em elementos fora da tela e não acontecia nada,
     * sem erro nenhum. Filtro que morre calado parece "não tem resultado".
     *
     * ⭐ Agora é a barra CANÔNICA em `mode:'tournaments'` — a mesma de "Todos os torneios" e
     * da tela inicial — e o filtro RELÊ o DOM a cada chamada. [[project_canonical_filter_bar_sticky]] */
    var filterBarHtml = '';
    if (!tournamentId && visible.length > 3 && typeof window._inscritosFilterBar === 'function') {
      filterBarHtml = window._inscritosFilterBar({
        stateKey: 'tournList', mode: 'tournaments', sticky: true, searchOnly: true,
        searchId: 'tourn-filter-input',
        onChange: 'window._tournListAplicarFiltro()'
      });
    }

    const html = `
    ${tournamentId && visible[0] && visible[0].testModeEnabled === true
      ? '<div class="sp-test-mode-frame" aria-label="Modo de teste ativo"></div>' : ''}
    ${headerHtml}
    ${/* v1.7.43 — A BUSCA DA CHAVE VAI PRO TOPO DO FLUXO, logo abaixo do cabeçalho.
          MEDIDO no navegador do dono (05/ago): emitida acima do #inline-bracket-container,
          ela caía em y=2826 — havia 2.320px de detalhe do torneio ANTES dela. E `sticky`
          NÃO PUXA nada pra cima: só prende depois que a rolagem leva a posição natural
          acima do `top`. Ou seja, era preciso rolar ~2.700px antes de ela grudar.
          O "funciona quando entra e depois quebra" era o conteúdo acima terminando de
          montar e empurrando-a pra baixo — daí a intermitência.
          Ordem do dono: "travado no topo sempre visível e ativo". Como 1ª irmã depois do
          cabeçalho ela já nasce em 124 (o fundo do header) e fica lá o tempo todo, sem
          precisar de `fixed` nem de compensação de espaço. A 1.7.14 continua valendo: o
          pai segue sendo o #view-container, não o container do chaveamento. */''}
    ${hasDrawn && typeof window._bracketBar === 'function' ? window._bracketBar(visible[0], true) : ''}
    ${filterBarHtml}
    ${pollBannerHtml}

    <div class="tournaments-grid" id="tourn-grid-container" style="display: grid; grid-template-columns: ${tournamentId ? '1fr' : 'repeat(auto-fill, minmax(300px, 1fr))'}; gap: 1.5rem;">
      ${gridHtml}
    </div>

    ${hasDrawn ? `
      <div class="mt-5">
         <h3 style="margin-bottom: 1.5rem; font-size: 1.3rem; color: var(--text-bright); border-bottom: 1px solid var(--border-color); padding-bottom: 0.5rem; display: flex; align-items: center; gap: 8px;">
            🎲 Chaveamento do Torneio
         </h3>
      </div>
      ${/* v1.7.10 — A BUSCA FICA ONDE SEMPRE ESTEVE (topo do chaveamento), mas passa a ser
            IRMÃ DIRETA do #view-container em vez de 1º filho do #inline-bracket-container.
            Motivo medido (390px, print do dono): `position:sticky` só gruda ENQUANTO O PAI
            está na viewport — com o pai terminando antes do fim da página, a barra DESCOLAVA
            do cabeçalho e subia junto com o conteúdo (medido: topo em -187px, ~358px antes
            do fim). Com o #view-container como pai, ela trava embaixo do cabeçalho enquanto
            houver página, e volta ao lugar quando o scroll volta — o mesmo comportamento das
            outras telas. Mesma barra canônica (window._bracketBar), mesma posição visual.
            Quem emite aqui é esta tela; o renderBracket inline não emite (senão duplicaria). */''}
      <div id="inline-bracket-container"></div>
    ` : ''}

    ${tournamentId && typeof window._meuCardNoTopo === 'function' ? window._meuCardNoTopo(visible[0]) : ''}
    ${tournamentId ? _organizersHtml : ''}
    ${tournamentId ? _refereesHtml : ''}
    ${tournamentId ? detailParticipantsHtml : ''}

    ${tournamentId ? `<div id="activity-log-section"></div>` : ''}
  `;
    container.innerHTML = html;
    if (tournamentId && typeof window._applyFormedOpeningBar === 'function') window._applyFormedOpeningBar();

    /* O listener pode estar um snapshot atrás exatamente quando o sorteio acabou.
       A organização consulta o marcador canônico uma vez e repinta o painel de
       revisão; sem isso o toast dizia "em revisão" enquanto Ver/Anular/Publicar
       sumiam da própria tela de detalhe. */
    if (tournamentId && visible.length === 1 && window._souOrganizador(visible[0]) && typeof window._hydratePendingDrawMarker === 'function') {
        window._hydratePendingDrawMarker(visible[0].id);
    }

    // O logo do local é parte do cabeçalho recém-renderizado. Hidratá-lo aqui evita
    // depender do observador global e o mantém visível já no primeiro paint.
    try { if (window._hydrateVenueLogos) window._hydrateVenueLogos(container); } catch (e) {}

    // v1.3.23: mede a barra de filtro/busca pra travar a barra de contagem logo abaixo dela.
    if (typeof window._measureInscritosStickyBars === 'function') {
        window._measureInscritosStickyBars();
        // 2ª medida no próximo frame — layout/fontes podem mudar a altura após o 1º paint.
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(window._measureInscritosStickyBars);
    }

    // Aplica a barra canônica após o render — ordem de inscrição se o elenco tem
    // sequência densa, A-Z nos demais; respeita escolhas manuais persistidas.
    if (_inscritosFilterBarHtml) {
        if (window._fitInscritosBarToViewport) window._fitInscritosBarToViewport();
        setTimeout(function () { try { if (window._partApplyFilter) window._partApplyFilter(); } catch (e) {} }, 0);
    }

    // Hydrate inline category manager (when organizer views tournament detail with categories)
    if (tournamentId && typeof window._hydrateInlineCatMgr === 'function') {
        setTimeout(function() {
            var _inlineCatEl = document.getElementById('inline-cat-mgr-' + tournamentId);
            if (_inlineCatEl) window._hydrateInlineCatMgr(tournamentId);
        }, 0);
    }

    /* A barra canônica chama `window._tournListAplicarFiltro()` no onChange. O filtro
     * RELÊ os cards a cada chamada — nunca uma lista capturada antes, que é o que fazia
     * ele parar de funcionar depois do primeiro repinte da grade. */
    window._tournListAplicarFiltro = function () {
      var inp = document.getElementById('tourn-filter-input');
      var q = (inp ? String(inp.value) : '').toLowerCase().trim();
      var cards = document.querySelectorAll('#tourn-grid-container > div');
      var vistos = 0;
      Array.prototype.forEach.call(cards, function (card) {
        var texto = (card.textContent || '').toLowerCase();
        var bate = !q || texto.indexOf(q) !== -1;
        if (card.dataset.tlDisp === undefined) card.dataset.tlDisp = card.style.display || '';
        card.style.display = bate ? card.dataset.tlDisp : 'none';
        if (bate) vistos++;
      });
      return vistos;
    };

    // Check category/poll notifications (only once per tournament view, not on re-render)
    if (tournamentId && !_checksRan) {
        var _nt = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tournamentId); });
        if (_nt && window._checkCategoryNotifications) {
            window._checkCategoryNotifications(_nt);
        }
        if (_nt && window._checkPollNotifications) {
            window._checkPollNotifications(_nt);
        }
        // v2.7.75: pedido de vínculo (mescla) pendente pro usuário real aceitar/recusar
        if (_nt && window._checkPendingMerges) {
            window._checkPendingMerges(_nt);
        }
        // v2.1.67: sincroniza o "Planejar ida" do usuário com a data/hora/local
        // atuais do torneio — propaga mudanças feitas pelo organizador (cada um
        // atualiza o próprio plano ao abrir o torneio).
        if (_nt && typeof window._syncTournamentPresencePlan === 'function') {
            var _cuSync = window.AppStore && window.AppStore.currentUser;
            if (_cuSync && _cuSync.uid) { try { window._syncTournamentPresencePlan(_nt, _cuSync); } catch (_sp) {} }
        }
        // Autopresença (jul/2026): se o participante já confirmou check-in NO LOCAL do
        // torneio (via presença de local) dentro de [início−2h, fim], vira PRESENTE (verde)
        // sozinho. Lê a presença já confirmada — NÃO dispara GPS silencioso.
        if (_nt && typeof window._autoPresenceFromVenue === 'function') {
            try { window._autoPresenceFromVenue(_nt); } catch (_ap) {}
        }
    }

    // Init merge touch drag for mobile (after DOM is ready)
    if (tournamentId && typeof window._initMergeTouchDrag === 'function') {
        window._initMergeTouchDrag(tournamentId);
    }

    // O detalhe possui UMA entrada canônica. Um atalho explícito da dashboard
    // preserva o jogo clicado; sem atalho, a própria abertura do torneio escolhe
    // o próximo jogo pendente do usuário. Em ambos os casos a aba é definida
    // ANTES do render: um card de outra categoria nasce hidden e não pode ser
    // ancorado depois. [[regression_open_tournament_goes_to_my_next_match]]
    var _pendingBracketTarget = null;
    try {
        var _requestedBracketTarget = JSON.parse(sessionStorage.getItem('sp_bracketScroll') || 'null');
        // Um cartão genérico da dashboard pode chegar antes de o resumo ter os
        // jogos completos. Nesse caso ele grava uma intenção SEM id. Tratar esse
        // objeto vazio como alvo válido era o defeito: bloqueava o cálculo já no
        // detalhe e a página ficava no topo do card do torneio.
        if (_requestedBracketTarget && String(_requestedBracketTarget.tId) === String(tournamentId) &&
            _requestedBracketTarget.matchId) {
            _pendingBracketTarget = _requestedBracketTarget;
        }
    } catch (_pendingBracketTargetErr) {}
    var _openedFromDashboard = !!(_requestedBracketTarget && String(_requestedBracketTarget.tId) === String(tournamentId));
    if (!_pendingBracketTarget && (_openedFromDashboard ||
        (window._navScrollTid && String(window._navScrollTid) === String(tournamentId)))) {
        var _detailTournamentForTarget = window._findTournamentById ? window._findTournamentById(tournamentId) : null;
        // Em torneio concentrado, a faixa operacional é o destino da entrada
        // genérica da autoridade. Não persistir um jogo sintético que venceria
        // a âncora da faixa montada pela chave.
        var _operationalGenericEntry = _tournamentOperationalEntryAllowed(_detailTournamentForTarget) &&
            !!document.getElementById('tourn-grid-container') &&
            typeof window._bracketOperationsSelect === 'function' &&
            !!window._bracketOperationsSelect(_detailTournamentForTarget);
        // A rota da dashboard não escolhe o jogo pelo resumo: o detalhe já tem
        // a fonte completa. Portanto, toda entrada genérica resolve primeiro o
        // próximo confronto PENDENTE do usuário autenticado. Só quem não tem
        // partida pendente cai no próximo jogo agendado do torneio.
        // Isso impede que um card global/pronto de outra pessoa ou a
        // classificação substituam a agenda de quem entrou.
        if (!_operationalGenericEntry && typeof window._nextParticipantTournamentMatchTarget === 'function') {
            _pendingBracketTarget = window._nextParticipantTournamentMatchTarget(_detailTournamentForTarget);
        }
        if (!_operationalGenericEntry && !_pendingBracketTarget && typeof window._nextScheduledTournamentMatchTarget === 'function') {
            _pendingBracketTarget = window._nextScheduledTournamentMatchTarget(_detailTournamentForTarget);
        }
        if (_pendingBracketTarget && _pendingBracketTarget.matchId) {
            try { sessionStorage.setItem('sp_scrollToMatch', _pendingBracketTarget.matchId); } catch (_targetStoreErr) {}
        }
    }
    if (_pendingBracketTarget && _pendingBracketTarget.tab && _pendingBracketTarget.tab.category) {
        window._bracketTabState = window._bracketTabState || {};
        window._bracketTabState[String(tournamentId)] = _pendingBracketTarget.tab;
    }
    // O renderizador da chave consome este marcador depois de montar os cards.
    // A aba precisa ser decidida antes da pintura, mas o card só existe após
    // renderBracket; manter o mesmo alvo nos dois contratos evita cair na
    // classificação enquanto Próximos jogos aparece selecionada.
    if (_pendingBracketTarget && _pendingBracketTarget.matchId) {
        try {
            sessionStorage.setItem('sp_scrollToMatch', String(_pendingBracketTarget.matchId));
            // O resumo da dashboard pode ainda não conter as partidas. Depois
            // que o detalhe completo calculou o alvo, substitui também a
            // intenção incompleta que disparou a navegação. Sem isso, o
            // consumidor tardio abaixo recebia `matchId: null` e voltava ao
            // topo/classificação mesmo com o card correto já escolhido.
            if (typeof window._setTournamentMatchTarget === 'function') {
                window._setTournamentMatchTarget(tournamentId, _pendingBracketTarget.matchId, _pendingBracketTarget.tab);
            }
        } catch (_targetStoreErr2) {}
        // O alvo vindo da dashboard já escolheu a aba, mas renderBracket só arma
        // sua rolagem automática quando a navegação veio pelo router. O leitor
        // em `_applyMyMatchesFilter` (bracket.js) consome este marcador depois
        // dos cards montados e aguarda o assentamento antes de rolar. Sem ele,
        // o atalho posterior tenta achar o card cedo demais e a tela fica no
        // topo do detalhe.
        window._bracketPendingScroll = String(tournamentId);
    }
    // Renderiza a chave de forma transparente associada a esse torneio
    if (hasDrawn && typeof renderBracket === 'function') {
        const inlineContainer = document.getElementById('inline-bracket-container');
        if (inlineContainer) {
            try {
                renderBracket(inlineContainer, tournamentId, true);
            } catch (inlineErr) {
                window._error('[InlineBracket] Error:', inlineErr);
                inlineContainer.innerHTML = '<div style="padding:1rem;color:var(--sp-c-f87171,#f87171);font-size:0.85rem;">Erro ao renderizar chaveamento: ' + window._safeHtml(String(inlineErr)) + '</div>';
            }
        }
    }
    if (_pendingBracketTarget && _pendingBracketTarget.matchId) {
        // O render da chave pode completar de forma assíncrona. Esta retentativa
        // usa o mesmo ID escolhido antes da pintura e só atua na entrada.
        window._focusTournamentMatchWhenReady(tournamentId, _pendingBracketTarget.matchId,
            { behavior: 'auto', reaffirm: true });
    }

    // ── CARIMBA A ASSINATURA DO DETALHE NA 1ª PINTURA (1.9.77) ───────────────
    // O gate do _softRefreshView compara `_tournamentDetailSig` com `_tdetailSig`
    // — mas SÓ ELE gravava a assinatura. A primeira pintura (rota) não gravava
    // nada, então o PRIMEIRO eco do snapshot (cache→servidor, sempre chega
    // segundos após abrir) NUNCA via "igual" e reconstruía a página inteira:
    // era o "carrega os detalhes, volta a carregar e volta pros detalhes" que o
    // dono via EM TODA abertura. Carimbando aqui, eco sem mudança real = silêncio.
    if (tournamentId) {
        try {
            var _tSigDet = window._findTournamentById ? window._findTournamentById(tournamentId) : null;
            if (_tSigDet && typeof window._stampTournamentDetailSig === 'function') window._stampTournamentDetailSig(_tSigDet);
        } catch (_eSigDet) {}
    }

    // v2.0.8: veio de #bracket/:id (redirecionado) ou de "Ir para Torneio"?
    // Rola até a seção de chaveamento (ou o jogo específico) após o render inline.
    try {
        const _bs = sessionStorage.getItem('sp_bracketScroll');
        if (_bs) {
          const _bso = JSON.parse(_bs);
          if (_bso && String(_bso.tId) === String(tournamentId)) {
            sessionStorage.removeItem('sp_bracketScroll');
            /* Um destino de jogo já foi armado por `_bracketPendingScroll` antes
             * de a chave nascer. Repassá-lo 200ms depois a `_scrollToBracketSection`
             * criava uma segunda rolagem concorrente: primeiro ia ao jogo certo,
             * depois saltava quando o detalhe/snapshot terminava de montar.
             * Consome a intenção aqui, mas só usa o rolador genérico quando não
             * existe matchId (entrada realmente sem alvo específico). */
            if (!_bso.matchId) {
              setTimeout(function() {
                if (typeof window._scrollToBracketSection === 'function') {
                  window._scrollToBracketSection(tournamentId, null);
                }
              }, 200);
            }
          }
        }
    } catch (_bse) {}

    // Build activity log
    if (tournamentId && typeof window._buildActivityLog === 'function') {
        window._buildActivityLog(tournamentId);
    }

    // Efeito após a pintura: nenhuma escrita nasce do HTML ou de um observador.
    // A trava de sessão impede chamadas repetidas em snapshots e re-renders.
    if (tournamentId && typeof window._prepareStructuredOpeningOnce==='function') {
        setTimeout(function() { window._prepareStructuredOpeningOnce(tournamentId,false); },0);
    }

    // Init venue map if lat/lng available
    if (tournamentId) {
        var _mapEl = document.getElementById('tournament-venue-map');
        if (_mapEl) {
            window._initTournamentVenueMap(_mapEl);
        }
    }

    // Auto-scroll to Edit button after Quick Create (item 5)
    if (tournamentId) {
      try {
        var _scrollFlag = sessionStorage.getItem('scoreplace_scroll_to_edit');
        if (_scrollFlag === '1') {
          sessionStorage.removeItem('scoreplace_scroll_to_edit');
          setTimeout(function() {
            var editBtn = container.querySelector('[onclick*="openEditModal"]');
            if (editBtn) {
              editBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
              // Force show the org-edit-new hint after scroll completes
              setTimeout(function() {
                if (typeof window._forceShowHint === 'function') {
                  window._forceShowHint('org-edit-new');
                }
              }, 600);
            }
          }, 300);
        }
      } catch (e) {}
    }

    // --- Invited visitor: scroll to enrollment CTA and show hint ---
    // Gate by sessionStorage so Voltar back to the same tournament doesn't
    // trigger another smooth-scroll (which left the user parked mid-page and
    // made the Voltar button look broken).
    var _ctaScrollKey = tournamentId ? ('_ctaScrolled_' + tournamentId) : null;
    var _alreadyScrolledCta = false;
    try { _alreadyScrolledCta = _ctaScrollKey && !!sessionStorage.getItem(_ctaScrollKey); } catch(e) {}
    if (tournamentId && !window.AppStore.currentUser && !_alreadyScrolledCta) {
      try { if (_ctaScrollKey) sessionStorage.setItem(_ctaScrollKey, '1'); } catch(e) {}
      var _isInvite = false;
      try {
        var _h = window.location.hash || '';
        _isInvite = _h.indexOf('ref=') !== -1 || !!sessionStorage.getItem('_inviteRefUid');
      } catch(e) {}
      // Scroll to CTA for any visitor viewing a tournament detail (invited or direct link)
      setTimeout(function() {
        var ctaEl = document.getElementById('visitor-enroll-cta') || document.getElementById('visitor-closed-cta');
        if (ctaEl) {
          ctaEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          // Pulse animation to draw attention
          ctaEl.style.transition = 'transform 0.3s ease, box-shadow 0.3s ease';
          setTimeout(function() {
            ctaEl.style.transform = 'scale(1.03)';
            ctaEl.style.boxShadow = '0 0 20px rgba(16,185,129,0.4)';
            setTimeout(function() {
              ctaEl.style.transform = '';
              ctaEl.style.boxShadow = '';
            }, 600);
          }, 400);
        }
      }, 500);
    }
}

// ── Partner Picker para inscrição em duplas ───────────────────────────────
// Mostra dropdown com: (1) já inscritos solo no torneio; (2) amigos do usuário.
// Seleção preenche o input e mostra chip visual. Digitação livre também aceita.

window._partnerPickerSelected = {}; // tId → {name, uid}
window._partnerPickerFriendsCache = {}; // tId → [{name,uid,photo}]
window._partnerPickerDebounce = {}; // tId → timer

// Pré-carrega perfis dos amigos quando o modal abre
window._partnerPickerInit = async function(tId) {
  var cu = window.AppStore && window.AppStore.currentUser;
  if (!cu || !window.FirestoreDB || !window.FirestoreDB.db) return;
  var friendUids = (Array.isArray(cu.friends) ? cu.friends : [])
    .filter(function(id) { return typeof id === 'string' && !id.includes('@') && id !== cu.uid; });
  if (!friendUids.length) return;
  var cache = window._friendProfilesCache || {};
  var toLoad = friendUids.filter(function(uid) { return !cache[uid]; });
  // Só precisamos de nome e foto. A carga canônica lê `usersPublic`; buscar os
  // documentos completos aqui faria o picker de parceiro voltar a baixar e-mail,
  // telefone e preferências privadas de cada amigo.
  if (toLoad.length && typeof window._preloadUserProfiles === 'function') {
    try {
      await window._preloadUserProfiles(toLoad);
      var publicCache = window._userProfileCache || {};
      toLoad.forEach(function(uid) {
        var d = publicCache[uid] || {};
        if (!window._friendProfilesCache) window._friendProfilesCache = {};
        window._friendProfilesCache[uid] = { displayName: d.displayName || '', photoURL: d.photoURL || '' };
      });
    } catch(e) { window._warn('[partnerPicker] load friends:', e && e.message); }
  }
  // Montar lista de amigos filtrada para este tId
  var enrolled = (window._partnerPickerEnrolled && window._partnerPickerEnrolled[tId]) || [];
  var friends = [];
  friendUids.forEach(function(uid) {
    var prof = (window._friendProfilesCache || {})[uid];
    if (!prof) return;
    var nm = prof.displayName || '';
    if (!nm) return;
    // Um nome igual não significa a mesma pessoa. Só o UID prova que este amigo
    // já ocupa uma vaga; entradas manuais/legadas permanecem independentes.
    if (enrolled.some(function(e) { return e && e.uid === uid; })) return;
    friends.push({ name: nm, uid: uid, photo: prof.photoURL || '' });
  });
  window._partnerPickerFriendsCache[tId] = friends;
  // Mostrar sugestões iniciais (sem query)
  window._partnerPickerRender(tId, '', enrolled, friends, []);
};

// Renderiza o dropdown com as seções de resultados
window._partnerPickerRender = function(tId, q, enrolled, friends, searchResults) {
  var dropdown = document.getElementById('partner-dropdown-' + tId);
  if (!dropdown) return;

  function _item(p, badge, color) {
    var liveName = p.uid && window._displayNameForUid ? window._displayNameForUid(p.uid, p.name) : p.name;
    var livePhoto = p.uid && window._profilePhotoForUid ? window._profilePhotoForUid(p.uid) : '';
    var avatar = livePhoto
      ? '<img src="' + window._safeHtml(livePhoto) + '" style="width:2rem;height:2rem;border-radius:50%;object-fit:cover;flex-shrink:0;" onerror="this.style.display=\'none\'">'
      : '<div style="width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,' + color + ');display:flex;align-items:center;justify-content:center;font-size:0.75rem;color:#fff;font-weight:700;flex-shrink:0;">' + window._safeHtml((liveName[0]||'?').toUpperCase()) + '</div>';
    return '<div onclick="event.stopPropagation();window._partnerPickerSelect(\'' + tId + '\',\'' + _escAttr(liveName) + '\',\'' + _escAttr(p.uid||'') + '\')" ' +
      'style="display:flex;align-items:center;gap:10px;padding:9px 12px;cursor:pointer;transition:background 0.1s;" ' +
      'onmouseover="this.style.background=\'rgba(99,102,241,0.12)\'" onmouseout="this.style.background=\'none\'">' +
      avatar +
      '<div style="flex:1;min-width:0;">' +
        '<div style="font-size:0.88rem;font-weight:600;color:var(--text-bright);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + window._safeHtml(liveName) + '</div>' +
        '<div style="font-size:0.68rem;color:var(--text-muted);">' + badge + '</div>' +
      '</div></div>';
  }

  function _section(title, items, badge, color, sep) {
    if (!items.length) return '';
    return (sep ? '<div style="height:1px;background:var(--border-color);margin:2px 0;"></div>' : '') +
      '<div style="padding:6px 12px 3px;font-size:0.62rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.8px;">' + title + '</div>' +
      items.map(function(p) { return _item(p, badge, color); }).join('');
  }

  var html = '';
  html += _section('Já inscritos', enrolled, 'Inscrito(a)', '#3b82f6,#8b5cf6', false);
  html += _section('Meus amigos', friends, 'Amigo(a)', '#10b981,#059669', enrolled.length > 0);
  // v1.9.80: SEM busca de usuários arbitrários — você só vincula um USUÁRIO
  // (com conta) se ele for seu AMIGO. Qualquer outro nome é usado como TEXTO
  // simples (o input alimenta submitTeamEnroll direto). Sem a pergunta "Usar X
  // como nome" — basta digitar e confirmar.

  dropdown.innerHTML = html || '';
  dropdown.style.display = html ? 'block' : 'none';

  if (html) {
    setTimeout(function() {
      document.addEventListener('click', function _close() {
        if (dropdown) dropdown.style.display = 'none';
        document.removeEventListener('click', _close);
      }, { once: true });
    }, 50);
  }
};

window._partnerPickerSearch = function(tId, query) {
  var dropdown = document.getElementById('partner-dropdown-' + tId);
  var input    = document.getElementById('partner-search-' + tId);
  if (!dropdown || !input) return;
  if (window._partnerPickerSelected[tId] && window._partnerPickerSelected[tId].confirmed) return;

  var q = (query || '').trim().toLowerCase();
  var enrolled = (window._partnerPickerEnrolled && window._partnerPickerEnrolled[tId]) || [];
  var friends  = (window._partnerPickerFriendsCache && window._partnerPickerFriendsCache[tId]) || [];

  // Filtrar pelo query local (instantâneo)
  var filtEnrolled = q ? enrolled.filter(function(p) { return p.name.toLowerCase().includes(q); }) : enrolled;
  var filtFriends  = q ? friends.filter(function(p) { return p.name.toLowerCase().includes(q); }) : friends;

  // Renderizar imediatamente com resultados locais
  window._partnerPickerRender(tId, q, filtEnrolled, filtFriends, []);

  // v1.9.80: sem busca remota de usuários arbitrários — só amigos/inscritos no
  // autocomplete. Qualquer outro nome entra como texto simples.
  if (window._partnerPickerDebounce[tId]) { clearTimeout(window._partnerPickerDebounce[tId]); window._partnerPickerDebounce[tId] = null; }
};

window._partnerPickerSelect = function(tId, name, uid) {
  var input   = document.getElementById('partner-search-' + tId);
  var dropdown = document.getElementById('partner-dropdown-' + tId);
  var chip    = document.getElementById('partner-chip-' + tId);
  var chipName = document.getElementById('partner-chip-name-' + tId);
  if (!input) return;

  // Preenche o input (lido por submitTeamEnroll)
  input.value = name;
  // Armazena uid para uso futuro (notificações, vinculação de perfil)
  input.dataset.partnerUid = uid || '';

  // Mostra chip visual
  if (chip && chipName) {
    chipName.textContent = name;
    chip.style.display = 'flex';
    input.style.paddingLeft = '8px'; // empurra texto pra dar espaço ao chip
    input.style.color = 'transparent'; // esconde texto do input atrás do chip
  }

  if (dropdown) dropdown.style.display = 'none';
  window._partnerPickerSelected[tId] = { name: name, uid: uid, confirmed: true };
};

window._partnerPickerClear = function(tId) {
  var input   = document.getElementById('partner-search-' + tId);
  var chip    = document.getElementById('partner-chip-' + tId);
  if (input) {
    input.value = '';
    input.style.color = '';
    input.style.paddingLeft = '36px';
    input.focus();
    delete input.dataset.partnerUid;
  }
  if (chip) chip.style.display = 'none';
  if (window._partnerPickerSelected) delete window._partnerPickerSelected[tId];
};

function _escAttr(s) {
  return String(s || '').replace(/\\/g,'\\\\').replace(/'/g,"\\'");
}

// Linha direta participante → organização. Disparado pelo botão "Falar com o
// organizador" da seção ORGANIZAÇÃO (detalhe do torneio). Resolve o telefone do
// organizador no perfil dele (Firestore) e abre o WhatsApp com a mensagem já
// preenchida; sem telefone cai pro e-mail; sem nenhum dos dois avisa o usuário.
// v2.4.82: `_contactOrganizer` foi unificado e movido pra tournaments-organizer.js
// (mesma função pra dashboard e detalhe). Mantido aqui só este comentário pra
// evitar redefinição que sobrescreveria a versão canônica (tournaments.js carrega
// depois de tournaments-organizer.js).
