/* tabela de cor ausente (teste headless) => devolve a cor crua, como antes da 2.0.94 */
if (typeof window !== 'undefined' && !window._spCor) window._spCor = function (c) { return c; };
// ========================================
// scoreplace.app — Notificações (View + Badge)
// ========================================

function renderNotifications(container) {
  var _t = window._t || function(k) { return k; };
  var cu = window.AppStore.currentUser;
  if (!cu || !cu.uid) {
    container.innerHTML = '<div class="card" style="padding: 2rem; text-align: center;">' +
      '<p style="color: var(--text-muted); font-size: 1.1rem;">' + _t('notif.loginRequired') + '</p>' +
      '<button class="btn btn-primary" onclick="if(typeof openModal===\'function\')openModal(\'modal-login\');" style="margin-top: 1rem;">' + _t('notif.login') + '</button>' +
    '</div>';
    return;
  }

  var uid = cu.uid;

  // ⭐ REDESENHO DE TELA ABERTA NÃO ROUBA A ROLAGEM. Trocar o `innerHTML` do container
  // encolhe a página pro esqueleto de "carregando" por um instante, e o navegador prende
  // a rolagem no zero. Entrando na tela isso é o certo (começa do topo); num redesenho de
  // quem JÁ está lendo — aviso novo chegando, "Carregar mais" — é perder o lugar do dedo.
  // Quem sabe distinguir os dois casos é o roteador, pelo mesmo sinal de visita nova que
  // decide o agrupamento logo abaixo.
  var _rolagemAntes = (window._notifNovaVisita === true)
    ? 0 : (window.pageYOffset || (document.documentElement && document.documentElement.scrollTop) || 0);

  container.innerHTML =
    '<div style="max-width: 700px; margin: 0 auto;">' +
      (typeof window._renderBackHeader === 'function'
        ? window._renderBackHeader({ href: '#dashboard', label: _t('notif.back') })
        : '') +
      '<h2 style="font-size: 1.4rem; font-weight: 700; margin-bottom: 1.5rem; color: var(--text-bright);">' + _t('notif.title') + '</h2>' +
      '<div id="notif-list" style="display: flex; flex-direction: column; gap: 10px;">' +
        '<div style="text-align: center; padding: 2rem; color: var(--text-muted);">' + _t('notif.loading') + '</div>' +
      '</div>' +
    '</div>';

  // ── v1.8.92: as 50 mais recentes + TODAS as não lidas ───────────────────────
  // Relato do dono: "nao há nenhuma notificacao nao lida. nao tem que ter o ponto
  // vermelho no sino indicando haver nao lidas." O sino estava CERTO — medido na conta
  // dele: 466 notificações, 60 não lidas, todas de 11–15/jul. A tela pedia só as 50 mais
  // recentes (agosto, todas lidas), então as 60 não tinham como aparecer: o ponto
  // apontava pra algo inalcançável, sem gesto nenhum que resolvesse.
  //
  // A busca das não lidas é SEPARADA de propósito, e não um `limit` maior: aumentar o
  // limite só empurra o problema (com 500 notificações e uma não lida na 501ª, volta).
  // O que a tela precisa garantir é o INVARIANTE — nenhuma não lida fica fora —, e isso
  // se consegue perguntando por elas, não por mais páginas.
  // Quantas "recentes" a tela pede. Cresce em blocos pelo "Carregar mais" do fim, e
  // VOLTA ao padrão quando a tela é aberta de novo — quem rolou muito numa visita não
  // deve pagar por isso (em leituras) em todas as seguintes. O sinalizador distingue
  // "re-render por causa do botão" de "entrei na tela".
  window._NOTIF_PAGE = 50;
  // ── v1.9.97 · O BLOCO DE CIMA É DA VISITA, NÃO DO INSTANTE ────────────────
  // Ordem do dono (20/ago/2026): _"as notificacoes que ficam na tela por 5s sao dadas
  // como lidas esta bom, quando isso acontece, nao pode ir para as mais antigas. tem
  // que ficar no topo na mais nova nao lida."_
  //
  // A leitura por permanência (5s) já evitava re-render pra não reordenar embaixo do
  // dedo — mas QUALQUER re-render depois ("Carregar mais", voltar pra tela) reagrupava
  // pelo `read` do instante e jogava lá pra baixo, junto das antigas, o aviso que a
  // pessoa acabou de ler. Some da vista o que ela ainda estava olhando.
  //
  // O conserto é fixar o grupo pela VISITA: quem estava não lida quando esta visita
  // começou continua no bloco de cima até a pessoa SAIR e VOLTAR. O cartão ainda
  // esmaece e perde o ponto azul (a leitura é real e o sininho zera) — o que não muda
  // é o LUGAR. Reabrir a tela é o gesto que reclassifica.
  // 2.0.5 — quem decide "é uma visita nova?" é o ROTEADOR (window._notifNovaVisita), porque
  // só ele sabe que a pessoa ENTROU na tela. O critério antigo (`!window._notifKeepLimit`)
  // dava visita nova em TODO render que não fosse "Carregar mais" — e o ouvinte em tempo real
  // re-renderiza a cada mudança de documento, inclusive a que os próprios 5s de permanência
  // provocam ao marcar como lida. Era isso que fazia o aviso recém-lido pular pro fim.
  var _visitaNova = window._notifNovaVisita === true;
  window._notifNovaVisita = false;
  if (window._notifKeepLimit) { window._notifKeepLimit = false; }
  else if (_visitaNova) { window._notifLimit = window._NOTIF_PAGE; }
  if (_visitaNova) window._notifSessionUnread = {};
  window._notifLoadMore = function () {
    window._notifLimit = (window._notifLimit || window._NOTIF_PAGE) + window._NOTIF_PAGE;
    window._notifKeepLimit = true;
    if (typeof window.renderNotifications === 'function') window.renderNotifications(container);
  };

  Promise.all([
    window.FirestoreDB.getNotifications(uid, window._notifLimit),
    (typeof window.FirestoreDB.getUnreadNotifications === 'function')
      ? window.FirestoreDB.getUnreadNotifications(uid)
      : Promise.resolve([])
  ]).then(function(res) {
    var recentes = res[0] || [];
    var naoLidas = res[1] || [];
    // Funde sem duplicar: a não lida que JÁ está entre as recentes tem que aparecer uma
    // vez só. A entrada das recentes vence (é a mesma, e mantém a ordem já resolvida).
    var vistos = {};
    var notifs = [];
    recentes.forEach(function (n) { if (n && n._id && !vistos[n._id]) { vistos[n._id] = 1; notifs.push(n); } });
    naoLidas.forEach(function (n) { if (n && n._id && !vistos[n._id]) { vistos[n._id] = 1; notifs.push(n); } });
    var listDiv = document.getElementById('notif-list');
    if (!listDiv) return;

    if (notifs.length === 0) {
      listDiv.innerHTML = '<div style="text-align: center; padding: 3rem; color: var(--text-muted);">' +
        '<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="opacity: 0.3; margin-bottom: 1rem;"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>' +
        '<p>' + _t('notif.empty') + '</p>' +
      '</div>';
      return;
    }

    // v2.1.17: cor por IMPORTÂNCIA (nível): 🔴 fundamental · 🟠 importante · 🟢 geral.
    var _LEVEL_META = {
      fundamental: { emoji: '🔴', color: '#ef4444', label: 'Fundamental' },
      important:   { emoji: '🟠', color: '#f59e0b', label: 'Importante' },
      all:         { emoji: '🟢', color: '#10b981', label: 'Geral' }
    };
    // v1.6.9: o convite de co-organização/transferência é ACIONÁVEL enquanto o convite
    // ESTIVER PENDENTE no torneio — não enquanto a notificação estiver "não lida".
    // Antes os botões Aceitar/Recusar eram gateados só por `isUnread` E o clique marcava
    // a notificação como lida NA HORA, antes de saber se o aceite tinha gravado. Um
    // aceite que falhava (era o caso de TODO convidado com conta antes da 1.6.1 —
    // permission-denied) queimava o convite: a notificação virava "lida", os botões
    // desapareciam e a pessoa não tinha mais como responder. Caso real: Raquel Unger
    // (Confra BT) clicou Aceitar 2× (30/mai e 29/jul), o organizador recebeu
    // "aceitou ser co-organizador" nas duas, e o card seguiu "Pendente de aceite".
    // Agora a verdade é o doc do torneio: se ainda há convite pendente pra MIM, os
    // botões estão lá — independente de leitura. Quem marca lida é o SUCESSO
    // (_markInviteNotifsRead no aceite/recusa aplicados). Ver [[project_cohost_invite_cf_uid_only]].
    function _findTourn(tId) {
      if (!tId || !window.AppStore || !Array.isArray(window.AppStore.tournaments)) return null;
      return window.AppStore.tournaments.find(function (x) { return String(x.id) === String(tId); }) || null;
    }
    // Convite AINDA pendente PRA MIM (identidade = uid, sempre). Torneio não carregado
    // localmente → devolve null ("não sei"), e aí vale o comportamento antigo (isUnread).
    function _invitePendingForMe(tId, invType) {
      var t = _findTourn(tId);
      if (!t) return null;
      var myUid = cu && cu.uid;
      if (!myUid) return false;
      if (invType === 'transfer') {
        return !!(t.pendingTransfer && t.pendingTransfer.targetUid === myUid);
      }
      return !!(Array.isArray(t.coHosts) && t.coHosts.some(function (ch) {
        return ch && ch.status === 'pending' && ch.uid && ch.uid === myUid;
      }));
    }
    function _refereePendingForMe(tId) {
      var t = _findTourn(tId);
      if (!t) return null;
      return !!(Array.isArray(t.arbitros) && t.arbitros.some(function(a) {
        return a && a.uid === cu.uid && a.status === 'invited';
      }));
    }
    // Convite que EU enviei e ainda está pendente (botão Cancelar do organizador).
    function _sentInviteStillPending(tId, invType) {
      var t = _findTourn(tId);
      if (!t) return null;
      if (invType === 'transfer') return !!t.pendingTransfer;
      return !!(Array.isArray(t.coHosts) && t.coHosts.some(function (ch) { return ch && ch.status === 'pending'; }));
    }
    // O RESULTADO desta notificação ainda está PENDENTE? (v1.8.70)
    //
    // Relato do dono (print de 14/ago, três cards seguidos): "essas notificações
    // precisavam ser dinâmicas. na medida em que já foram aprovadas, não deveria
    // mais ter o confirmar ou contestar (apenas o editar)". A notificação é um
    // RETRATO do instante em que foi criada; o jogo continua andando. Oferecer
    // "Confirmar" pra um placar JÁ aprovado é pedir uma decisão que não existe
    // mais — e, pior, promete uma ação que a chave vai recusar.
    //
    // A régua é a MESMA do card da chave (bracket.js): pendente = tem
    // `pendingResult` E ainda não tem vencedor. Aqui não se reimplementa nada —
    // se as duas divergissem, a notificação voltaria a mentir por outro caminho.
    // Torneio/jogo não carregado localmente → null ("não sei"), e aí vale o
    // comportamento antigo, exatamente como nos convites logo acima.
    function _resultStillPending(n) {
      var t = _findTourn(n && n.tournamentId);
      if (!t) return null;
      if (!n.matchId || typeof window._findMatch !== 'function') return null;
      var m = window._findMatch(t, n.matchId);
      if (!m) return null;                       // jogo sumiu (re-sorteio) → não decide
      return !!m.pendingResult && !m.winner;
    }
    // Mesmo payload do digest: no app os sets ficam em colunas, e não como uma
    // sequência ambígua de números. A cor só aparece quando há vencedor proposto.
    function _scoreboardHtml(n) {
      var b = n && n.scoreboard;
      if (!b || !Array.isArray(b.sets) || !b.sets.length) return '';
      var safe = window._safeHtml;
      var heads = b.sets.map(function (s, i) {
        return '<td style="text-align:center;padding:0 4px 4px;color:var(--text-muted);font-size:.65rem;font-weight:800;text-transform:uppercase;">' + safe((s && s.label) || ((s && s.superTiebreak) ? 'STB' : 'Set ' + (i + 1))) + '</td>';
      }).join('');
      var row = function (name, side, won) {
        var color = won ? 'var(--success-color)' : (b.winner ? 'var(--danger-color)' : 'var(--text-bright)');
        return '<tr><td style="padding:5px 8px 5px 0;color:' + color + ';font-size:.8rem;font-weight:700;">' + safe(name || '?') + '</td>' + b.sets.map(function (s) {
          return '<td style="text-align:center;padding:5px 4px;color:' + color + ';font-size:1rem;font-weight:800;">' + safe(String(s && s[side] != null ? s[side] : '–')) + '</td>';
        }).join('') + '</tr>';
      };
      // Mesma regra canônica do card: nome pode envelhecer depois de uma troca de dupla.
      // A identidade carimbada e, no legado, o placar resolvem o lado vencedor.
      var winnerSide = (typeof window._matchWinnerSide === 'function') ? window._matchWinnerSide(b) : null;
      return '<div style="margin-top:9px;padding:8px 10px;background:rgba(148,163,184,.08);border:1px solid var(--border-color);border-radius:8px;overflow-x:auto;"><table style="border-collapse:collapse;min-width:100%;"><tr><td></td>' + heads + '</tr>' + row(b.p1, 'p1', winnerSide === 1) + row(b.p2, 'p2', winnerSide === 2) + '</table></div>';
    }
    function _renderNotifCard(n) {
      var isUnread = !n.read;
      // Use centralized notification catalog for icon + IMPORTANCE (level) color.
      var _catEntry = (window.NOTIF_CATALOG && window.NOTIF_CATALOG[n.type]) || {};
      var icon = _catEntry.icon || '🔔';
      var _lvl = _catEntry.level || 'all';
      var _lvlMeta = _LEVEL_META[_lvl] || _LEVEL_META.all;
      var accentColor = _lvlMeta.color;

      var timeAgo = _timeAgo(n.createdAt);
      var unreadDot = isUnread ? '<div class="notif-unread-dot" style="width: 8px; height: 8px; border-radius: 50%; background: var(--primary-color); flex-shrink: 0;"></div>' : '';

      var actionHtml = '';
      var safeFromUid = (n.fromUid || '').replace(/'/g, "\\'").replace(/\\/g, "\\\\");
      var safeNotifId = (n._id || '').replace(/'/g, "\\'").replace(/\\/g, "\\\\");
      var safeTournamentId = (n.tournamentId || '').replace(/'/g, "\\'").replace(/\\/g, "\\\\");
      var _isInvite = (n.type === 'host_transfer_invite' || n.type === 'cohost_invite');
      var _isRefInvite = n.type === 'referee_invite';
      var _isSent = (n.type === 'host_transfer_sent' || n.type === 'cohost_invite_sent');
      var _hasInviteStatus = n.type === 'cohost_invite' && typeof n.inviteStatus === 'string';
      var _pend = _isInvite && !_hasInviteStatus ? _invitePendingForMe(n.tournamentId, n.type === 'host_transfer_invite' ? 'transfer' : 'cohost') : null;
      var _inviteActionPending = _hasInviteStatus ? n.inviteStatus === 'pending' : (_pend === true || (_pend === null && isUnread));
      var _hasRefInviteStatus = _isRefInvite && typeof n.inviteStatus === 'string';
      var _refPend = _isRefInvite && !_hasRefInviteStatus ? _refereePendingForMe(n.tournamentId) : null;
      var _refActionPending = _hasRefInviteStatus ? n.inviteStatus === 'pending' : (_refPend === true || (_refPend === null && isUnread));
      var _sentPend = _isSent ? _sentInviteStillPending(n.tournamentId, n.inviteType || 'cohost') : null;
      if (_isRefInvite && _refActionPending) {
        var safeMyUid = String(cu.uid || '').replace(/'/g, "\\'").replace(/\\/g, "\\\\");
        actionHtml = '<div style="display:flex;gap:6px;margin-top:8px;">' +
          '<button class="btn btn-sm" style="background:transparent;color:var(--danger-color);border:1px solid var(--danger-color);padding:4px 14px;" onclick="event.stopPropagation();window._arbitrosDecline(\'' + safeMyUid + '\',\'' + safeTournamentId + '\')">' + _t('notif.reject') + '</button>' +
          '<button class="btn btn-sm" style="background:var(--success-color);color:#fff;border:none;padding:4px 14px;" onclick="event.stopPropagation();window._arbitrosSelfConfirm(\'' + safeMyUid + '\',\'' + safeTournamentId + '\')">' + _t('notif.accept') + '</button>' +
        '</div>';
      } else if (_isInvite && _inviteActionPending) {
        var _invType = n.type === 'host_transfer_invite' ? 'transfer' : 'cohost';
        // Sem _markNotifRead no clique: quem marca lida é o aceite/recusa APLICADO
        // (_markInviteNotifsRead). Se a gravação falhar, o convite continua respondível.
        actionHtml = '<div style="display: flex; gap: 6px; margin-top: 8px;">' +
          '<button class="btn btn-sm" style="background: transparent; color: var(--danger-color); border: 1px solid var(--danger-color); padding: 4px 14px; font-size: 0.75rem;" onclick="event.stopPropagation(); window._rejectHostInvite(\'' + safeTournamentId + '\',\'' + _invType + '\')">' + _t('notif.reject') + '</button>' +
          '<button class="btn btn-sm" style="background: var(--success-color); color: #fff; border: none; padding: 4px 14px; font-size: 0.75rem; font-weight: 600;" onclick="event.stopPropagation(); window._acceptHostInvite(\'' + safeTournamentId + '\',\'' + _invType + '\')">' + _t('notif.accept') + '</button>' +
        '</div>';
      } else if (_isSent && (_sentPend === true || (_sentPend === null && isUnread))) {
        var _cancelType = n.inviteType || 'cohost';
        actionHtml = '<div style="display: flex; gap: 6px; margin-top: 8px;">' +
          '<button class="btn btn-sm" style="background: transparent; color: var(--danger-color); border: 1px solid var(--danger-color); padding: 4px 14px; font-size: 0.75rem;" onclick="event.stopPropagation(); window._cancelHostInvite(\'' + safeTournamentId + '\',\'' + _cancelType + '\'); _markNotifRead(\'' + safeNotifId + '\')">' + _t('notif.cancelInvite') + '</button>' +
        '</div>';
      } else if (n.type === 'tournament_invite' && n.tournamentId) {
        // Convite não inscreve: a própria pessoa abre a ficha e escolhe
        // Inscrever-se. Isso também funciona depois de marcar o aviso como lido.
        actionHtml = '<div style="margin-top:8px;"><button class="btn btn-sm" style="background:var(--primary-color);color:#fff;border:none;padding:6px 14px;font-size:0.78rem;font-weight:700;" onclick="event.stopPropagation();window.location.hash=\'#tournaments/' + safeTournamentId + '\';_markNotifRead(\'' + safeNotifId + '\')">' + _t('notif.viewTournamentDecide') + '</button></div>';
      } else if (n.type === 'friend_request' && isUnread) {
        actionHtml = '<div style="display: flex; gap: 6px; margin-top: 8px;">' +
          '<button class="btn btn-sm" style="background: transparent; color: var(--danger-color); border: 1px solid var(--danger-color); padding: 4px 14px; font-size: 0.75rem;" onclick="event.stopPropagation(); _rejectFriend(\'' + safeFromUid + '\'); _markNotifRead(\'' + safeNotifId + '\')">' + _t('notif.reject') + '</button>' +
          '<button class="btn btn-sm" style="background: var(--success-color); color: #fff; border: none; padding: 4px 14px; font-size: 0.75rem; font-weight: 600;" onclick="event.stopPropagation(); _acceptFriend(\'' + safeFromUid + '\'); _markNotifRead(\'' + safeNotifId + '\')">' + _t('notif.accept') + '</button>' +
        '</div>';
      } else if (n.type === 'match-pending-approval' && n.tournamentId) {
        // v2.1.18: resultado pendente — botões Confirmar (verde) e Editar/Contestar
        // (âmbar) levam direto pra chave, onde a ação real acontece com o card
        // do jogo (Confirmar/Editar/Contestar bem testados). A mensagem já mostra
        // o placar quebrado em linhas, então a escolha é informada.
        //
        // v1.8.70 — E OS BOTÕES SEGUEM O JOGO, NÃO A NOTIFICAÇÃO: aprovado o
        // placar, "Confirmar" e "Contestar" saem de cena (não há mais o que
        // decidir) e sobra só EDITAR, que continua valendo — corrigir resultado
        // é sempre possível. `null` = não sei (torneio/jogo não carregado) →
        // mantém os dois, que é o comportamento antigo.
        var _pendRes = _resultStillPending(n);
        var _btnEditar =
          '<button class="btn btn-sm" style="background:#f59e0b;color:#1a1a2e;border:none;padding:6px 18px;font-size:0.78rem;font-weight:700;" onclick="event.stopPropagation(); window.location.hash=\'#bracket/' + safeTournamentId + '\'; _markNotifRead(\'' + safeNotifId + '\')">' +
          (_pendRes === false ? 'Editar' : (_t('notif.editContest') || 'Editar / Contestar')) + ' ' + (window._editPencilHtml?.() || '') + '</button>';
        var _btnConfirmar = (_pendRes === false) ? '' :
          '<button class="btn btn-sm" style="background:#10b981;color:#fff;border:none;padding:6px 18px;font-size:0.78rem;font-weight:700;" onclick="event.stopPropagation(); window.location.hash=\'#bracket/' + safeTournamentId + '\'; _markNotifRead(\'' + safeNotifId + '\')">✅ ' + (_t('notif.confirm') || 'Confirmar') + '</button>';
        // Já resolvido: uma linha diz o que aconteceu, senão o card vira só um
        // botão solto e a pessoa não entende por que os outros sumiram.
        var _jaResolvido = (_pendRes === false)
          ? '<div style="margin-top:8px;font-size:0.74rem;color:var(--text-muted);display:flex;align-items:center;gap:6px;"><span>✅</span><span>Resultado já confirmado</span></div>'
          : '';
        actionHtml = _jaResolvido + '<div style="display: flex; gap: 8px; margin-top: 10px; flex-wrap:wrap;">' +
          _btnEditar + _btnConfirmar +
        '</div>';
      } else if (n.type === 'category-data-request') {
        // v2.3.92: inscrição pendente por falta de dado no perfil. Botão principal
        // abre o perfil; secundário leva ao torneio.
        actionHtml = '<div style="display: flex; gap: 8px; margin-top: 10px; flex-wrap:wrap;">' +
          '<button class="btn btn-sm" style="background:#f59e0b;color:#1a1a2e;border:none;padding:6px 18px;font-size:0.78rem;font-weight:700;" onclick="event.stopPropagation(); window.location.hash=\'#profile\'; _markNotifRead(\'' + safeNotifId + '\')">👤 Abrir meu perfil</button>' +
          (n.tournamentId ? '<button class="btn btn-sm" style="background: var(--primary-color); color: #fff; border: none; padding: 6px 14px; font-size: 0.78rem; font-weight: 600;" onclick="event.stopPropagation(); window.location.hash=\'#tournaments/' + safeTournamentId + '\'; _markNotifRead(\'' + safeNotifId + '\')">' + (_t('notif.viewTournament') || 'Ver torneio') + '</button>' : '') +
        '</div>';
      } else if (n.type === 'pair_invite' && n.tournamentId && n.pairRequestId) {
        // v2.7.94: convite de dupla — Recusar (vermelho) / Aceitar (verde), botões
        // padrão do app. Clicar faz a ação E pula pro card do usuário no torneio.
        var safePairReq = String(n.pairRequestId).replace(/'/g, "\\'").replace(/\\/g, "\\\\");
        actionHtml = '<div style="display: flex; gap: 8px; margin-top: 10px; flex-wrap:wrap;">' +
          '<button class="btn btn-sm" style="background: var(--danger-color); color:#fff; border:none; padding:6px 16px; font-size:0.78rem; font-weight:700;" onclick="event.stopPropagation(); if(window._cancelPairRequest)window._cancelPairRequest(\'' + safeTournamentId + '\',\'' + safePairReq + '\'); _markNotifRead(\'' + safeNotifId + '\'); window.location.hash=\'#tournaments/' + safeTournamentId + '\';">❌ Recusar</button>' +
          '<button class="btn btn-sm" style="background:#10b981; color:#fff; border:none; padding:6px 16px; font-size:0.78rem; font-weight:700;" onclick="event.stopPropagation(); if(window._acceptPairRequest)Promise.resolve(window._acceptPairRequest(\'' + safeTournamentId + '\',\'' + safePairReq + '\')).then(function(ok){if(ok===true){_markNotifRead(\'' + safeNotifId + '\');window.location.hash=\'#tournaments/' + safeTournamentId + '\';}});">✅ Aceitar</button>' +
        '</div>';
      } else if (n.type === 'wa_group' && n.waGroupLink) {
        // v1.3.17: convite pro grupo de WhatsApp — o botão abre o link direto
        // (window.open), + "Ver torneio" secundário. Link do organizador (confiável); escapa
        // aspas/barras/aspas-duplas pro contexto onclick.
        // v1.7.25 — A TERCEIRA SUPERFÍCIE. O tipo `wa_group` serve aos DOIS grupos, e aqui
        // o botão era verde e dizia só "Entrar no grupo" — mesmo apontando pro GERAL do
        // torneio. É a confusão que a 1.7.24 desfez nos chips, viva na notificação.
        // Quem distingue é o payload: `matchId` só existe no grupo do JOGO
        // (ver `_notifyOthers` em wa-group.js). Verde = do jogo, azul = geral, e o rótulo
        // é o mesmo do chip — a pessoa lê a mesma frase nos dois lugares.
        var safeWaLink = String(n.waGroupLink).replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/"/g, '');
        var _waIsMatch = !!n.matchId;
        var _waBg = _waIsMatch ? '#25D366' : '#3b82f6';
        var _waLbl = _waIsMatch ? '💬 Seu grupo de whats de jogo' : '💬 Entrar no grupo geral oficial do torneio';
        actionHtml = '<div style="display: flex; gap: 8px; margin-top: 10px; flex-wrap:wrap;">' +
          '<button class="btn btn-sm" style="background:' + window._spCor(_waBg, 'background') + '; color:#fff; border:none; padding:6px 16px; font-size:0.78rem; font-weight:700;" onclick="event.stopPropagation(); window.open(\'' + safeWaLink + '\',\'_blank\'); _markNotifRead(\'' + safeNotifId + '\')">' + _waLbl + '</button>' +
          (n.tournamentId ? '<button class="btn btn-sm" style="background: var(--primary-color); color: #fff; border: none; padding: 6px 14px; font-size: 0.78rem; font-weight: 600;" onclick="event.stopPropagation(); window.location.hash=\'#tournaments/' + safeTournamentId + '\'; _markNotifRead(\'' + safeNotifId + '\')">' + (_t('notif.viewTournament') || 'Ver torneio') + '</button>' : '') +
        '</div>';
      } else if (n.tournamentId && n.type !== 'tournament_deleted') {
        // For draw/result/new_round: navigate to bracket; for others: tournament detail
        var _navTarget = (n.type === 'draw' || n.type === 'new_round' || n.type === 'result' || n.type === 'tournament_finished') ? '#bracket/' : '#tournaments/';
        var _btnLabel = (n.type === 'draw' || n.type === 'new_round' || n.type === 'result' || n.type === 'tournament_finished') ? _t('notif.viewBracket') : _t('notif.viewTournament');
        actionHtml = '<div style="display: flex; gap: 6px; margin-top: 8px;">' +
          '<button class="btn btn-sm" style="background: var(--primary-color); color: #fff; border: none; padding: 4px 14px; font-size: 0.75rem; font-weight: 600;" onclick="event.stopPropagation(); window.location.hash=\'' + _navTarget + safeTournamentId + '\'; _markNotifRead(\'' + safeNotifId + '\')">' + _btnLabel + '</button>' +
        '</div>';
      } else if ((n.type === 'presence_plan' || n.type === 'presence_checkin') && n.placeId) {
        // Amigo planejou/chegou num local — botão leva direto à modal do
        // venue onde o usuário pode fazer "Estou aqui" / "Planejar ida"
        // pra se juntar. Label muda de acordo com o tipo pra reforçar a
        // urgência: presence_checkin é "vem agora".
        var safePlaceId = String(n.placeId).replace(/'/g, "\\'").replace(/\\/g, "\\\\");
        var _presLabel = n.type === 'presence_checkin' ? '📡 Vou também' : '🏢 Ver local';
        actionHtml = '<div style="display: flex; gap: 6px; margin-top: 8px;">' +
          '<button class="btn btn-sm" style="background: var(--primary-color); color: #fff; border: none; padding: 4px 14px; font-size: 0.75rem; font-weight: 600;" onclick="event.stopPropagation(); window.location.hash=\'#venues/' + safePlaceId + '\'; _markNotifRead(\'' + safeNotifId + '\')">' + _presLabel + '</button>' +
        '</div>';
      } else if (n.type === 'casual_invite' && n.roomCode) {
        // Convite pra partida casual — leva direto pra #casual/<room> que
        // abre o lobby/live scoring conforme o status da partida.
        var safeRoom = String(n.roomCode).replace(/'/g, "\\'").replace(/\\/g, "\\\\").toUpperCase();
        actionHtml = '<div style="display: flex; gap: 6px; margin-top: 8px;">' +
          '<button class="btn btn-sm" style="background:linear-gradient(135deg,#38bdf8,#0ea5e9); color: #fff; border: none; padding: 4px 14px; font-size: 0.75rem; font-weight: 700;" onclick="event.stopPropagation(); window.location.hash=\'#casual/' + safeRoom + '\'; _markNotifRead(\'' + safeNotifId + '\')">⚡ Entrar na partida</button>' +
        '</div>';
      } else if (n.type === 'live_score_started' && n.liveId) {
        // 🔴 Convite pra assistir — vai direto pro placar ao vivo daquele jogo, em modo
        // espectador (#live/<id>). Sem `liveId` não há botão: o aviso vira só texto.
        var safeLive = String(n.liveId).replace(/'/g, "\\'").replace(/\\/g, "\\\\");
        actionHtml = '<div style="display: flex; gap: 6px; margin-top: 8px;">' +
          '<button class="btn btn-sm" style="background:linear-gradient(135deg,#ef4444,#b91c1c); color: #fff; border: none; padding: 4px 14px; font-size: 0.75rem; font-weight: 700;" onclick="event.stopPropagation(); window.location.hash=\'#live/' + safeLive + '\'; _markNotifRead(\'' + safeNotifId + '\')">👀 Assistir</button>' +
        '</div>';
      } else if (n.type === 'casual_link_request' && isUnread && n.casualMatchDocId) {
        // v1.3.33-beta: amigo do usuário sugere que ele jogou esta partida
        // casual. 2 botões: "Sim, era eu" / "Não". Sim → atualiza match doc
        // pra atribuir uid; Não → só registra rejeição. Ambos notificam de
        // volta o solicitante.
        var notifJsonSafe = JSON.stringify({
          _id: n._id,
          casualMatchDocId: n.casualMatchDocId,
          casualRoomCode: n.casualRoomCode || '',
          casualSlotIndex: n.casualSlotIndex,
          casualGuestName: n.casualGuestName || '',
          casualSport: n.casualSport || ''
        }).replace(/"/g, '&quot;').replace(/'/g, '\\\'');
        actionHtml = '<div style="display: flex; gap: 6px; margin-top: 8px; flex-wrap:wrap;">' +
          '<button class="btn btn-sm" style="background: transparent; color: var(--danger-color); border: 1px solid var(--danger-color); padding: 4px 14px; font-size: 0.75rem;" onclick="event.stopPropagation(); var n=JSON.parse(this.getAttribute(\'data-notif\')); if(window._confirmCasualLinkRequest)window._confirmCasualLinkRequest(n,false);" data-notif="' + notifJsonSafe + '">❌ Não, era outra pessoa</button>' +
          '<button class="btn btn-sm" style="background: var(--success-color); color: #fff; border: none; padding: 4px 14px; font-size: 0.75rem; font-weight: 700;" onclick="event.stopPropagation(); var n=JSON.parse(this.getAttribute(\'data-notif\')); if(window._confirmCasualLinkRequest)window._confirmCasualLinkRequest(n,true);" data-notif="' + notifJsonSafe + '">✅ Sim, era eu</button>' +
        '</div>';
      } else if ((n.type === 'casual_link_accepted' || n.type === 'casual_link_rejected') && n.casualRoomCode) {
        // Confirmação que veio de volta — botão pra revisar a partida.
        var safeRoomCfm = String(n.casualRoomCode).replace(/'/g, "\\'").replace(/\\/g, "\\\\").toUpperCase();
        actionHtml = '<div style="display: flex; gap: 6px; margin-top: 8px;">' +
          '<button class="btn btn-sm" style="background:linear-gradient(135deg,#38bdf8,#0ea5e9); color: #fff; border: none; padding: 4px 14px; font-size: 0.75rem; font-weight: 700;" onclick="event.stopPropagation(); window.location.hash=\'#casual/' + safeRoomCfm + '\'; _markNotifRead(\'' + safeNotifId + '\')">📊 Ver partida</button>' +
        '</div>';
      }

      // Escape HTML in message to prevent XSS — v2.8.37: via window._safeHtml (canônico).
      var safeMessage = window._safeHtml(n.message || _t('notif.fallback'));
      var scoreboardHtml = _scoreboardHtml(n);

      var safeNotifIdOnclick = (n._id || '').replace(/'/g, "\\'").replace(/\\/g, "\\\\");
      // Borda esquerda colorida pela IMPORTÂNCIA (sempre visível, lida ou não).
      // v1.8.78: `data-notif-id` + `data-notif-autoread` alimentam o observador de
      // permanência em tela (ver `_observeNotifDwell` no fim do render). O id já existia,
      // mas só dentro da string do onclick — de onde não dá pra lê-lo.
      // ── v1.8.91: o que barra a leitura automática é AINDA PEDIR DECISÃO ───────
      // Relato do dono: "as notificacoes nao estao sendo marcadas como lidas depois de
      // 5s de tela porra" — sobre avisos que diziam, no próprio card, "✅ Resultado já
      // confirmado". Ele mesmo cravou a regra: "nesses já foi aprovado pelo outro time
      // entao nao tem acao necessaria alguma aqui."
      //
      // A exclusão da v1.8.78 era por TIPO: `match-pending-approval` (e os convites)
      // nunca marcavam por permanência, porque "quem marca é a ação aplicada". Isso vale
      // enquanto a ação EXISTE. Depois de resolvido não há ação nenhuma a aplicar, então
      // a notificação ficava não lida PARA SEMPRE e o sininho nunca zerava — que é o
      // oposto do que a regra queria proteger.
      //
      // A pergunta certa já era respondida no card, logo acima: é o MESMO cálculo que
      // apaga os botões Confirmar/Contestar (`_pendRes`) e os de aceitar/recusar
      // (`_pend`). Reusar essa resposta garante que o card e a marcação nunca discordem —
      // não pode existir aviso mostrando "Confirmar" e sumindo dos não lidos sozinho.
      //
      // ⚠️ `null` = NÃO SEI (torneio/jogo ainda não carregado) e conta como PENDENTE, o
      // mesmo default conservador dos botões: na dúvida, não marca. E `friend_request` /
      // `casual_link_request` seguem de fora — para eles não existe cálculo de "já
      // resolvido", e inventar um aqui seria pior que a espera.
      var _pedeDecisao;
      if (_AUTOREAD_TYPES_OK(n.type)) _pedeDecisao = false;
      else if (n.type === 'match-pending-approval') _pedeDecisao = (_pendRes !== false);
      else if (_isInvite) _pedeDecisao = _hasInviteStatus ? _inviteActionPending : (_pend !== false);
      else if (_isRefInvite) _pedeDecisao = _hasRefInviteStatus ? _refActionPending : (_refPend !== false);
      else if (_isSent) _pedeDecisao = (_sentPend !== false);
      else _pedeDecisao = true;
      var _autoRead = isUnread && !_pedeDecisao;
      return '<div class="card" data-notif-id="' + window._safeHtml(n._id || '') + '"' +
        (_autoRead ? ' data-notif-autoread="1"' : '') +
        ' style="padding: 1rem; display: flex; align-items: flex-start; gap: 12px; cursor: pointer; border-left: 4px solid ' + window._spCor(accentColor, 'borda') + ';' +
        (isUnread ? ' background: rgba(37, 99, 235, 0.05);' : ' opacity: 0.62;') + '" ' +
        (isUnread ? 'onclick="_markNotifRead(\'' + safeNotifIdOnclick + '\', this)"' : '') + '>' +
        '<div style="font-size: 1.5rem; flex-shrink: 0; line-height: 1;">' + icon + '</div>' +
        '<div style="flex: 1; min-width: 0;">' +
          '<div style="font-size: 0.9rem; color: var(--text-bright); font-weight: ' + (isUnread ? '600' : '400') + '; white-space: pre-line;">' + safeMessage + '</div>' + scoreboardHtml +
          '<div style="font-size: 0.72rem; color: var(--text-muted); margin-top: 4px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
            '<span style="display:inline-flex;align-items:center;gap:3px;color:' + window._spCor(accentColor, 'color') + ';font-weight:700;">' + _lvlMeta.emoji + ' ' + _lvlMeta.label + '</span>' +
            '<span style="opacity:0.45;">·</span><span>' + timeAgo + '</span>' +
          '</div>' +
          actionHtml +
        '</div>' +
        unreadDot +
      '</div>';
    }

    // v2.1.17: não lidas EM CIMA, separadas das lidas. Dentro de cada grupo,
    // mantém a ordem do servidor (createdAt desc).
    //
    // v1.9.97: o grupo de cima é o da VISITA (ver o bloco no topo de
    // renderNotifications). Quem chegou aqui não lida FICA aqui mesmo depois de ser
    // marcada como lida pelos 5s de tela — descer pro bloco das antigas o que a pessoa
    // acabou de ler é fazer sumir justamente o que ela estava olhando.
    if (!window._notifSessionUnread) window._notifSessionUnread = {};
    var _g = window._notifAgrupaPorVisita(notifs, window._notifSessionUnread, _t);
    var _unread = _g.topo;
    var _read = _g.antigas;
    var html = '';
    if (_unread.length > 0) {
      html += '<div style="font-size:0.72rem;font-weight:800;text-transform:uppercase;letter-spacing:0.6px;color:var(--sp-c-60a5fa,#60a5fa);margin:0 0 8px 2px;">' + _g.rotulo + '</div>';
      html += '<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:18px;">' + _unread.map(_renderNotifCard).join('') + '</div>';
    }
    if (_read.length > 0) {
      html += '<div style="font-size:0.72rem;font-weight:800;text-transform:uppercase;letter-spacing:0.6px;color:var(--text-muted);opacity:0.7;margin:0 0 8px 2px;">' + (_t('notif.read') || 'Lidas') + ' · ' + _read.length + '</div>';
      html += '<div style="display:flex;flex-direction:column;gap:8px;">' + _read.map(_renderNotifCard).join('') + '</div>';
    }

    // ── v1.8.92: "Carregar mais" no fim ─────────────────────────────────────
    // Pedido do dono: "depois das 50 apresentadas, pode haver um carregar mais la em
    // baixo". O botão só aparece quando a busca das recentes VOLTOU CHEIA — ou seja,
    // quando é plausível existir mais. Voltando menos que o pedido, chegamos ao fim e
    // um botão ali só decepcionaria.
    // ⚠️ Conta as RECENTES, não a lista fundida: a fusão traz também as não lidas
    // antigas, que inflariam o total e fariam o botão aparecer no fim da coleção.
    if (recentes.length >= window._NOTIF_PAGE) {
      html += '<div style="text-align:center;padding:1.25rem 0 0.5rem;">' +
        '<button onclick="window._notifLoadMore()" class="btn hover-lift" style="background:rgba(99,102,241,0.15);color:var(--sp-c-a5b4fc,#a5b4fc);border:1px solid rgba(99,102,241,0.3);border-radius:12px;padding:10px 28px;font-weight:600;font-size:0.85rem;cursor:pointer;">' +
        (_t('dashboard.loadMore', { count: '' }) || 'Carregar mais') + '</button></div>';
    }

    listDiv.innerHTML = html;
    // A lista voltou a ter altura: devolve a rolagem de onde ela estava (ver o comentário
    // de `_rolagemAntes` no topo). Zero = era visita nova, e aí o topo é o lugar certo.
    if (_rolagemAntes > 0) { try { window.scrollTo(0, _rolagemAntes); } catch (e) {} }

    // ── v1.8.78: LIDA = FICOU 5s NA TELA ──────────────────────────────────────
    // Ordem do dono (15/ago): "quando abrimos as notificações, aquelas que aparecerem
    // na tela devem ser consideradas lidas se ficarem mais do que 5 segs na tela."
    // ⚠️ Isto RESTRINGE o comportamento anterior, não o amplia: até aqui o render
    // marcava TODAS como lidas de imediato (um `forEach` sobre a lista inteira), então
    // notificação que morava 20 telas abaixo da dobra — e que ninguém chegou a ver —
    // era carimbada como lida e o contador zerava. Agora só conta o que apareceu de
    // fato, e só depois de permanecer meio visível por 5 segundos: passar batido numa
    // rolagem rápida não marca nada.
    // Os tipos que pedem AÇÃO (convite, pedido de amizade, placar aguardando você)
    // seguem de fora — quem marca lida ali é a ação aplicada, e escondê-los por
    // permanência tiraria o convite da vista de quem ainda não respondeu.
    _observeNotifDwell(uid, listDiv);
  });
}

// Helper: relative time
function _timeAgo(dateStr) {
  if (!dateStr) return '';
  var _t = window._t || function(k) { return k; };
  var now = new Date();
  var date = new Date(dateStr);
  var diffMs = now - date;
  var diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return _t('notif.timeJustNow');
  if (diffMin < 60) return diffMin + ' ' + _t('notif.timeMinAgo');
  var diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return diffH + _t('notif.timeHoursAgo');
  var diffD = Math.floor(diffH / 24);
  if (diffD === 1) return _t('notif.timeYesterday');
  if (diffD < 30) return diffD + ' ' + _t('notif.timeDaysAgo');
  var lang = (window._currentLang && window._currentLang === 'en') ? 'en-US' : 'pt-BR';
  return date.toLocaleDateString(lang);
}

// Mark a single notification as read + update UI
// ── v1.8.78: leitura por PERMANÊNCIA EM TELA ────────────────────────────────
// Tipos que pedem uma AÇÃO do usuário nunca são marcados por permanência: quem os
// marca lida é a ação aplicada (aceitar/recusar/confirmar). Fonte única — o render
// e o observador consultam a MESMA lista; se divergissem, um convite poderia sumir
// da lista de não lidas sem ninguém ter respondido.
window._NOTIF_ACTION_TYPES = ['host_transfer_invite', 'cohost_invite', 'referee_invite', 'host_transfer_sent',
  'cohost_invite_sent', 'friend_request', 'casual_link_request', 'match-pending-approval'];
function _AUTOREAD_TYPES_OK(tipo) {
  return window._NOTIF_ACTION_TYPES.indexOf(tipo) === -1;
}

// Quanto tempo o cartão precisa ficar visível pra contar como lido, e o quanto dele
// precisa estar à vista. Meia altura evita que um cartão só espiando na borda da tela
// durante a rolagem já comece a contar.
// ── v1.9.97 · O BLOCO DE CIMA É DA VISITA, NÃO DO INSTANTE ──────────────────
//
// Ordem do dono (20/ago/2026): _"as notificacoes que ficam na tela por 5s sao dadas
// como lidas esta bom, quando isso acontece, nao pode ir para as mais antigas. tem
// que ficar no topo na mais nova nao lida."_
//
// O observador de permanência já evitava re-render pra não reordenar embaixo do dedo.
// Mas QUALQUER re-render depois ("Carregar mais", voltar pra tela) reagrupava pelo
// `read` do instante e mandava lá pra baixo, junto das antigas, exatamente o aviso que
// a pessoa acabou de ler — some da vista o que ela ainda estava olhando.
//
// `sess` é o conjunto de ids que estavam NÃO LIDOS quando esta visita começou (zerado
// ao entrar na tela, preservado nos re-renders internos). Quem está nele fica no bloco
// de cima até a pessoa SAIR e VOLTAR. O cartão ainda esmaece e perde o ponto azul — a
// leitura é real e o sininho zera; o que não muda é o LUGAR.
//
// Função separada e pura porque é ela que o teste dirige: dentro do .then() do render
// só dava pra testar via DOM inteiro, e a regra que o dono ditou é esta aqui.
window._notifAgrupaPorVisita = function (notifs, sess, _t) {
  _t = _t || function (k) { return k; };
  sess = sess || {};
  (notifs || []).forEach(function (n) { if (n && n._id && !n.read) sess[n._id] = 1; });
  var topo = (notifs || []).filter(function (n) { return !n.read || sess[n._id]; });
  var antigas = (notifs || []).filter(function (n) { return n.read && !sess[n._id]; });
  // O rótulo conta o que É verdade agora. Dizer "Não lidas · 3" com duas já lidas
  // dentro seria mentir no cabeçalho pra consertar a posição.
  var vivas = topo.filter(function (n) { return !n.read; }).length;
  var lidasAgora = topo.length - vivas;
  var sufixo = lidasAgora ? (' · ' + lidasAgora + (lidasAgora === 1 ? ' lida agora' : ' lidas agora')) : '';
  var rotulo = vivas > 0
    ? ('🔵 ' + (_t('notif.unread') || 'Não lidas') + ' · ' + vivas + sufixo)
    : ('🔵 ' + lidasAgora + (lidasAgora === 1 ? ' lida agora' : ' lidas agora'));
  return { topo: topo, antigas: antigas, vivas: vivas, lidasAgora: lidasAgora, rotulo: rotulo };
};

window._NOTIF_DWELL_MS = 5000;
var _NOTIF_DWELL_RATIO = 0.5;

function _observeNotifDwell(uid, listDiv) {
  // Re-render cria cartões novos: o observador velho ficaria vigiando nós órfãos.
  if (window._notifDwellObserver) {
    try { window._notifDwellObserver.disconnect(); } catch (e) {}
    window._notifDwellObserver = null;
  }
  if (window._notifDwellTimers) {
    Object.keys(window._notifDwellTimers).forEach(function(k) { clearTimeout(window._notifDwellTimers[k]); });
  }
  window._notifDwellTimers = {};

  // Sem um container consultável não há o que vigiar. (Acontece de verdade: o
  // `listDiv` pode não existir ainda, e os testes de render usam um DOM mínimo.)
  var alvos = (listDiv && typeof listDiv.querySelectorAll === 'function')
    ? listDiv.querySelectorAll('[data-notif-autoread="1"]') : [];
  if (!alvos.length) return;

  // Sem IntersectionObserver (navegador antigo) o recurso não existe — e aí é melhor
  // marcar ao abrir do que nunca marcar, senão o contador do sininho nunca zera.
  if (typeof IntersectionObserver !== 'function') {
    Array.prototype.forEach.call(alvos, function(el) {
      var id = el.getAttribute('data-notif-id');
      if (id) window.FirestoreDB.markNotificationRead(uid, id);
    });
    setTimeout(function() { window._updateNotificationBadge(); }, 800);
    return;
  }

  var _pendentesDeBadge = 0;
  function _agendaBadge() {
    _pendentesDeBadge++;
    clearTimeout(window._notifBadgeTid);
    // Uma atualização só pro lote — o sininho não precisa piscar a cada cartão.
    window._notifBadgeTid = setTimeout(function() {
      _pendentesDeBadge = 0;
      window._updateNotificationBadge();
    }, 600);
  }

  window._notifDwellObserver = new IntersectionObserver(function(entries) {
    entries.forEach(function(entry) {
      var el = entry.target;
      var id = el.getAttribute('data-notif-id');
      if (!id) return;
      // Já marcado: o `unobserve` abaixo tira o cartão da vigilância, mas uma entrada
      // ENFILEIRADA antes disso ainda pode chegar — e marcaria a mesma notificação duas
      // vezes. A ausência do atributo é o registro de "esse já foi".
      if (!el.getAttribute('data-notif-autoread')) return;
      if (entry.isIntersecting && entry.intersectionRatio >= _NOTIF_DWELL_RATIO) {
        if (window._notifDwellTimers[id]) return;      // já contando
        window._notifDwellTimers[id] = setTimeout(function() {
          delete window._notifDwellTimers[id];
          el.removeAttribute('data-notif-autoread');   // não conta duas vezes
          try { window._notifDwellObserver.unobserve(el); } catch (e) {}
          window.FirestoreDB.markNotificationRead(uid, id);
          // o cartão mostra na hora que foi lido (o ponto azul some) — sem re-render,
          // que reordenaria a lista embaixo do dedo de quem está lendo.
          var dot = el.querySelector('.notif-unread-dot');
          if (dot) dot.style.display = 'none';
          el.style.background = 'transparent';
          el.style.opacity = '0.62';
          _agendaBadge();
        }, window._NOTIF_DWELL_MS);
      } else if (window._notifDwellTimers[id]) {
        // saiu da tela antes dos 5s — a contagem recomeça do zero na próxima vez
        clearTimeout(window._notifDwellTimers[id]);
        delete window._notifDwellTimers[id];
      }
    });
  }, { threshold: [0, _NOTIF_DWELL_RATIO, 1] });

  Array.prototype.forEach.call(alvos, function(el) { window._notifDwellObserver.observe(el); });
}

window._markNotifRead = function(notifId, el) {
  var cu = window.AppStore.currentUser;
  if (!cu || !cu.uid) return;
  var uid = cu.uid;
  window.FirestoreDB.markNotificationRead(uid, notifId);
  if (el) {
    el.style.borderLeft = 'none';
    el.style.background = 'transparent';
    el.style.opacity = '0.7';
    var dot = el.querySelector('.notif-unread-dot');
    if (dot) dot.style.display = 'none';
  }
};

// Update the notification badge count in the header + show banner
window._updateNotificationBadge = function() {
  var cu = window.AppStore.currentUser;
  if (!cu || !cu.uid) return;
  var uid = cu.uid;
  window.FirestoreDB.getUnreadNotificationCount(uid).then(function(count) {
    // Update the small badge on the bell icon in nav
    var badge = document.getElementById('notif-badge');
    if (badge) {
      if (count > 0) {
        badge.textContent = count > 9 ? '9+' : count;
        badge.style.display = 'flex';
      } else {
        badge.style.display = 'none';
      }
    }

    document.querySelectorAll('[data-notification-badge]').forEach(function (indicator) {
      indicator.textContent = count > 9 ? '9+' : String(count);
      indicator.hidden = !(count > 0);
      var link = indicator.closest('a');
      if (link) link.setAttribute('aria-label', count > 0 ? 'Notificações, ' + count + ' não lidas' : 'Notificações');
    });

    // Update the header bell dot (visible in hamburger mode)
    var headerDot = document.getElementById('header-notif-dot');
    if (headerDot) {
      headerDot.style.display = count > 0 ? 'block' : 'none';
    }

    // Remove legacy notification banner if it exists (replaced by header bell)
    var banner = document.getElementById('notif-banner');
    if (banner) { banner.style.display = 'none'; }
  });
};
