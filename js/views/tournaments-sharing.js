/* tabela de cor ausente (teste headless) => devolve a cor crua, como antes da 2.0.94 */
if (typeof window !== 'undefined' && !window._spCor) window._spCor = function (c) { return c; };
// ── Sharing & Export Functions ──
var _t = window._t || function(k) { return k; };
// Fim do TORNEIO (última fase). t.endDate cru é o fim da fase INICIAL — mentiria em multifase.
// Ver _tournamentEndDate em store.js (ponto único) e project_phase_dates_belong_to_initial_phase.
function _tEnd(t) {
  return (typeof window._tournamentEndDate === 'function') ? window._tournamentEndDate(t) : ((t && t.endDate) || '');
}

// v1.8.43-beta: clicar no logo do torneio na tela de detalhe abre o
// editor de crop/zoom/luminosidade. Só disponível para o organizador.
window._editTournamentLogoFromDetail = function(tournamentId) {
  var t = (window.AppStore.tournaments || []).find(function(x) { return String(x.id) === String(tournamentId); });
  if (!t) return;
  // Cria input de arquivo temporário e dispara clique
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.addEventListener('change', function() {
    if (!input.files || !input.files[0]) { input.remove(); return; }
    var file = input.files[0];
    input.remove();
    if (file.size > 5 * 1024 * 1024) {
      if (window.showNotification) window.showNotification('Arquivo muito grande', 'Máximo 5 MB.', 'warning');
      return;
    }
    var reader = new FileReader();
    reader.onload = function(e) {
      if (typeof window._openImageCropEditor !== 'function') return;
      window._openImageCropEditor(e.target.result,
        { shape: 'square', size: 400, title: '🎨 Editar logo do torneio' },
        function(croppedDataUrl) {
          // O navegador envia a imagem; a Function autoriza e altera apenas o logo.
          if (typeof window._callCF !== 'function') { if (window.showNotification) window.showNotification('Erro ao salvar logo', 'Atualize o aplicativo e tente novamente.', 'error'); return; }
          window._callCF('setTournamentBranding', { tournamentId: String(tournamentId), logoData: croppedDataUrl }, 'Entre na sua conta para atualizar o logo.').then(function(res) {
            var data = (res && res.data) || {};
            if (!data.ok) throw new Error('O servidor não confirmou o logo.');
            if (data.tournament && typeof window._applyCFTournament === 'function') window._applyCFTournament(tournamentId, data.tournament);
            if (window.showNotification) window.showNotification('Logo atualizado', '', 'success');
            if (typeof window._softRefreshView === 'function') window._softRefreshView();
          }).catch(function(err) {
            if (window.showNotification) window.showNotification('Erro ao salvar logo', err && err.message, 'error');
          });
        }
      );
    };
    reader.readAsDataURL(file);
  });
  input.click();
};

// Abre a modal de detalhe do venue a partir de um torneio. Compõe o
// venueKey (placeId ou slug de nome) via VenueDB, navega pra
// #venues/<key> — o roteador já sabe abrir a modal via deep link.
// Usado pelo botão "🏢 Local" no header do torneio (v0.15.26).
window._openVenueFromTournament = function(tournamentId) {
    // Busca primeiro em tournaments (scoped); fallback pra publicDiscovery.
    var t = (window.AppStore.tournaments || []).find(function(tour) { return String(tour.id) === String(tournamentId); });
    if (!t && Array.isArray(window.AppStore.publicDiscovery)) {
        t = window.AppStore.publicDiscovery.find(function(tour) { return String(tour.id) === String(tournamentId); });
    }
    if (!t) return;
    if (!t.venuePlaceId && !t.venue) return;
    var key = (window.VenueDB && typeof window.VenueDB.venueKey === 'function')
        ? window.VenueDB.venueKey(t.venuePlaceId || '', t.venue || '')
        : (t.venuePlaceId || '');
    if (!key) return;
    window.location.hash = '#venues/' + encodeURIComponent(key);
};

// Parse "2026-06-14T18:30" / "2026-06-14" → { d:'14/06/2026', time:'18:30'|null }
function _fmtDateBR(s) {
    var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
    if (!m) return null;
    return { d: m[3] + '/' + m[2] + '/' + m[1], time: m[4] ? (m[4] + ':' + m[5]) : null };
}
// Linha de data do convite. MULTIFASE (classificatória + eliminatória) e Liga (temporada)
// mostram a JANELA INTEIRA — "de DD/MM/AAAA a DD/MM/AAAA": início da PRIMEIRA fase, fim da
// ÚLTIMA. Fase única → data de início (+ hora quando houver).
//
// v1.6.80 (relato do dono): num torneio com 2 fases o card mostrava "de 02/08 a 31/08" — as
// datas da fase CLASSIFICATÓRIA — porque lia t.startDate/t.endDate CRUS, e esses campos vêm do
// box "📅 Datas da fase" do formulário, que pertence à fase INICIAL. Agora passa pelo
// _tournamentDateRange (fonte canônica, envelope de todas as fases), a mesma que o card do
// dashboard e a ficha do torneio já usam — o fim da eliminatória (phases[última].endDate)
// entra sozinho. Mesmo dia nos dois lados → data única, em vez de "de X a X".
function _tournamentDateText(t) {
    if (!t) return null;
    var isLiga = !!(window._isLigaFormat && window._isLigaFormat(t));
    var isMultiPhase = Array.isArray(t.phases) && t.phases.length > 1;
    var range = (typeof window._tournamentDateRange === 'function')
        ? window._tournamentDateRange(t)
        : { start: t.startDate, end: t.endDate };
    var s = _fmtDateBR(range.start) || _fmtDateBR(t.startDate);
    var e = _fmtDateBR(range.end);
    if ((isLiga || isMultiPhase) && s && e && e.d !== s.d) return 'de ' + s.d + ' a ' + e.d;
    if (s) return s.d + (s.time ? ' às ' + s.time : '');
    return null;
}

// v2.1.83: texto de convite de torneio — NOME + DATA/HORA + LOCAL, em vez de só
// o nome. Usado no compartilhamento e no modal de convite. `url` opcional: quando
// passado, anexa a linha "Inscreva-se" (clipboard/WhatsApp); no navigator.share a
// url vai no campo próprio, então chamamos SEM url.
window._tournamentInviteText = function(t, url) {
    if (!t) return '';
    // Nome do torneio em destaque: linha em branco antes/depois + *negrito*
    // (WhatsApp/Telegram renderizam asteriscos como bold). Dá respiro e foco
    // ao nome, que é a informação mais importante do convite.
    var lines = ['🏆 Convite para o torneio', '', '*' + (t.name || 'Torneio') + '*', ''];
    var dline = _tournamentDateText(t);
    if (dline) lines.push('📅 ' + dline);
    if (t.venue) lines.push('📍 ' + t.venue);
    if (url) { lines.push(''); lines.push('👉 Inscreva-se: ' + url); }
    return lines.join('\n');
};

/* CONVITE AVULSO POR E-MAIL — agora é a capability `sendTournamentInvite` (L1.3a, 2.1.69).
 *
 * ⛔ O QUE ESTAVA AQUI, e por que era a pior superfície do inventário L1.2:
 *   · `FirestoreDB.queueEmail(email, subject, html)` com o endereço vindo do INPUT, validado
 *     só por `email.indexOf('@') === -1` — passava "a@b", vírgula (múltiplos destinatários em
 *     alguns relays) e quebra de linha (injeção de cabeçalho SMTP);
 *   · assunto e corpo montados AQUI, no cliente;
 *   · `/mail` aberto a qualquer autenticado nas rules;
 *   · e a UI do campo não tinha gate de organizador.
 * Somados, qualquer pessoa logada mandava e-mail arbitrário saindo do remetente do produto.
 *
 * ⛔ O FALLBACK `mailto:` TAMBÉM SAIU. Ele parecia inofensivo — "só abre o cliente de e-mail
 * da pessoa" —, mas era a porta que fazia o fluxo seguir funcionando quando a fila não
 * respondia: mantê-lo é manter um caminho que ignora autorização, cota e cooldown. Se a
 * capability recusa, a resposta certa é DIZER que recusou.
 *
 * O cliente agora manda só `tournamentId` e o e-mail candidato. Torneio, permissão, URL,
 * remetente, assunto e HTML são resolvidos no servidor.
 */
window._sendTournamentInviteEmail = function(tournamentId) {
    var t = (window.AppStore.tournaments || []).find(function(tour) { return String(tour.id) === String(tournamentId); });
    if (!t) return;
    var inp = document.getElementById('invite-email-' + t.id);
    var email = inp ? String(inp.value || '').trim() : '';
    if (!email || email.indexOf('@') === -1) {
        if (typeof showNotification === 'function') showNotification(window._t('tourn.attention'), window._t('tourn.enterEmail'), 'warning');
        return;
    }
    if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
    var btnTexto = 'Convite enviado';
    if (inp) inp.disabled = true;
    /* ⚠️ A checagem de formato acima é só cortesia de tela — a de verdade roda no servidor,
     * onde não dá pra pular. */
    window.FirestoreDB._callFn('sendTournamentInvite', { tournamentId: String(t.id), email: email })
      .then(function (r) {
        if (inp) inp.disabled = false;
        if (r && r.ok) {
            if (inp) inp.value = '';
            if (typeof showNotification === 'function') {
                showNotification(btnTexto, 'E-mail enviado para ' + email +
                    (typeof r.restamHoje === 'number' ? ' · restam ' + r.restamHoje + ' convites hoje' : ''), 'success');
            }
            return;
        }
        var m = {
            'email-invalido': ['E-mail inválido', 'Confira o endereço e tente de novo.', 'warning'],
            'cooldown': ['Aguarde um pouco', 'Você já convidou esse e-mail há pouco. Tente de novo em instantes.', 'info'],
            'limite-diario': ['Limite do dia atingido', 'São até 20 convites por torneio por dia. Tente amanhã.', 'warning']
        }[(r && r.motivo)] || ['Não deu pra enviar', 'Tente novamente.', 'warning'];
        if (typeof showNotification === 'function') showNotification(m[0], m[1], m[2]);
      })
      .catch(function (e) {
        if (inp) inp.disabled = false;
        var negado = e && String(e.code || '').indexOf('permission-denied') !== -1;
        if (typeof showNotification === 'function') {
            showNotification(negado ? 'Sem permissão' : 'Erro ao enviar',
                negado ? 'Só o organizador ou co-organizador pode convidar por e-mail.'
                       : ((e && e.message) || 'Tente novamente.'), negado ? 'warning' : 'error');
        }
      });
};

// Copy tournament link to clipboard (with native share fallback on mobile)
window._shareTournament = function(tournamentId) {
    var t = window._findTournamentById(tournamentId);
    if (!t) return;
    var url = window._tournamentUrl(t.id);
    // Append ref=UID so the recipient auto-friends the sharer
    var cu = window.AppStore.currentUser;
    if (cu && cu.uid) {
        url += '?ref=' + encodeURIComponent(cu.uid);
    }
    var title = t.name;
    var text = '\uD83C\uDFC6 ' + t.name + ' — scoreplace.app';
    // v2.1.83: texto rico (nome + data/hora + local) em vez de só o link.
    text = window._tournamentInviteText(t);              // SEM url (vai no campo url do share)
    var copyText = window._tournamentInviteText(t, url); // COM url (pra colar)
    var _copyFallback = function() {
        navigator.clipboard.writeText(copyText).then(function() {
            if (typeof showNotification === 'function') showNotification(_t('share.copied'), _t('share.copiedMsg'), 'success');
        }).catch(function() {
            try {
                var inp = document.createElement('textarea');
                inp.value = copyText; document.body.appendChild(inp); inp.select();
                document.execCommand('copy'); document.body.removeChild(inp);
                if (typeof showNotification === 'function') showNotification(_t('share.copied'), _t('share.copiedMsg'), 'success');
            } catch (_e) {
                if (typeof showNotification === 'function') showNotification('Link', url, 'info');
            }
        });
    };
    // Nativo (Capacitor): share sheet real via @capacitor/share. No-op na web.
    if (window._spNativeShare && window._spNativeShare({ title: title, text: text, url: url })) return;
    if (navigator.share) {
        navigator.share({ title: title, text: text, url: url }).catch(function() { _copyFallback(); });
    } else {
        _copyFallback();
    }
};

// Página de convite — renderiza no view-container como página normal
window.renderInvitePage = function(container) {
    var baseUrl = window.SCOREPLACE_URL || 'https://scoreplace.app';
    var url = baseUrl;
    var cu = window.AppStore && window.AppStore.currentUser;
    if (cu && cu.uid) {
        url += '/?ref=' + encodeURIComponent(cu.uid);
    }
    var qrImageUrl = window._qrCodeUrl(url, 280, true);
    var qrImageUrlLight = window._qrCodeUrl(url, 280, false);
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    var title = (_t && _t('invite.appQrTitle')) || 'Convidar para o scoreplace.app';
    var desc = (_t && _t('invite.appQrDesc')) || 'Escaneie o QR code para entrar no app';
    var copyLabel = (_t && _t('invite.copyLink')) || 'Copiar Link';
    var dlLabel = (_t && _t('invite.downloadQr')) || 'Baixar QR';
    var printLabel = (_t && _t('invite.printQr')) || 'Imprimir';

    var hdr = typeof window._renderBackHeader === 'function'
      ? window._renderBackHeader({
          href: '#dashboard',
          label: (_t && _t('btn.back')) || 'Voltar',
          middleHtml: '<span style="font-size:0.88rem;font-weight:700;color:var(--text-bright);">📱 ' + window._safeHtml(title) + '</span>'
        })
      : '<div></div>';

    container.innerHTML = hdr +
      '<div style="padding:1rem;text-align:center;max-width:400px;margin:0 auto;">' +
      '<p style="margin:0 0 1rem;font-size:0.85rem;color:var(--text-muted,#94a3b8);">' + window._safeHtml(desc) + '</p>' +
      '<div style="background:' + window._spCor((isLight ? '#ffffff' : '#1a1e2e'), 'background') + ';border-radius:16px;padding:16px;display:inline-block;margin-bottom:1rem;">' +
        '<img id="qr-code-img" src="' + (isLight ? qrImageUrlLight : qrImageUrl) + '" alt="QR Code" style="width:280px;height:280px;border-radius:8px;" onerror="this.parentElement.innerHTML=\'<p style=color:#ef4444;font-size:0.85rem;>Erro ao gerar QR Code. Verifique sua conexão.</p>\'">' +
      '</div>' +
      '<p style="margin:0 0 1rem;font-size:0.78rem;color:var(--text-muted,#94a3b8);word-break:break-all;">' + window._safeHtml(url) + '</p>' +
      '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">' +
        '<button onclick="(function(u){navigator.clipboard.writeText(u).then(function(){if(typeof showNotification===\'function\')showNotification(window._t(\'share.copied\'),window._t(\'share.copiedLinkMsg\'),\'success\');}).catch(function(){try{var i=document.createElement(\'input\');i.value=u;document.body.appendChild(i);i.select();document.execCommand(\'copy\');document.body.removeChild(i);if(typeof showNotification===\'function\')showNotification(window._t(\'share.copied\'),window._t(\'share.copiedLinkMsg\'),\'success\');}catch(e){if(typeof showNotification===\'function\')showNotification(\'Link\',u,\'info\');}});}(\'' + url.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + '\'))" id="invite-copy-btn" class="btn btn-sm hover-lift" style="background:rgba(59,130,246,0.15);color:var(--sp-c-60a5fa,#60a5fa);border:1px solid rgba(59,130,246,0.3);border-radius:10px;padding:8px 16px;font-size:0.8rem;font-weight:500;cursor:pointer;">📋 ' + window._safeHtml(copyLabel) + '</button>' +
        '<button onclick="window._downloadAppInviteQR()" id="invite-download-btn" class="btn btn-sm hover-lift" style="background:rgba(16,185,129,0.15);color:var(--sp-c-4ade80,#4ade80);border:1px solid rgba(16,185,129,0.3);border-radius:10px;padding:8px 16px;font-size:0.8rem;font-weight:500;cursor:pointer;">💾 ' + window._safeHtml(dlLabel) + '</button>' +
        '<button onclick="window._openInvitePrint({kind:\'app\',url:\'' + url.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + '\'})" id="invite-print-btn" class="btn btn-sm hover-lift" style="background:rgba(139,92,246,0.15);color:var(--sp-c-c4b5fd,#c4b5fd);border:1px solid rgba(139,92,246,0.3);border-radius:10px;padding:8px 16px;font-size:0.8rem;font-weight:500;cursor:pointer;">🖨️ ' + window._safeHtml(printLabel) + '</button>' +
      '</div>' +
      '</div>';
    if (typeof window._reflowChrome === 'function') window._reflowChrome();
};

// ─── FASE B: página leve de UM jogo (project_match_result_docs) ──────────────
// Deep-link #match/:tId/:matchId → lê o jogo físico e a raiz para seu nome,
// sem hidratar o torneio inteiro ou consultar o antigo espelho results.
window._matchUrl = function(tId, matchId) {
  return (window.SCOREPLACE_URL || 'https://scoreplace.app') + '/#match/' + encodeURIComponent(tId) + '/' + encodeURIComponent(matchId);
};

// Formata o placar a partir do subdoc (sets "6-4 3-6(5)" ou numérico "6 × 4").
window._faseBScoreStr = function(result) {
  if (!result) return '';
  if (Array.isArray(result.sets) && result.sets.length) {
    return result.sets.map(function(s) {
      s = s || {};
      var base = (s.gamesP1 != null ? s.gamesP1 : '?') + '-' + (s.gamesP2 != null ? s.gamesP2 : '?');
      if (s.tiebreak && (s.tiebreak.pointsP1 != null || s.tiebreak.pointsP2 != null)) {
        base += '(' + (s.tiebreak.pointsP1 != null ? s.tiebreak.pointsP1 : '') + ')';
      }
      return base;
    }).join(' ');
  }
  if (result.scoreP1 != null && result.scoreP2 != null) return result.scoreP1 + ' × ' + result.scoreP2;
  return '';
};

window._faseBSetsToBoard = function(result) {
  var sets = Array.isArray(result.sets) ? result.sets : [];
  return { p1: result.p1 || 'A definir', p2: result.p2 || 'A definir', sets: sets.map(function(s) {
    s = s || {};
    var a = s.gamesP1, b = s.gamesP2;
    if (a != null && s.tiebreak && s.tiebreak.pointsP1 != null)
      a = String(a) + '(' + String(s.tiebreak.pointsP1) + ')';
    return { p1:a, p2:b, superTiebreak:!!s.superTiebreak,
      label:s.superTiebreak ? 'STB' : undefined };
  }) };
};

window._faseBWinnerSide = function(result) {
  if (!result.winner || result.draw || result.winner === 'draw') return null;
  var winners = Array.isArray(result.winnerUids) ? result.winnerUids :
    (result.winnerUid ? [result.winnerUid] : null);
  function wins(name, uids) {
    return winners && Array.isArray(uids) && uids.length
      ? uids.some(function(uid) { return winners.indexOf(uid) !== -1; })
      : result.winner === name;
  }
  var a = wins(result.p1 || 'A definir', result.team1Uids);
  var b = wins(result.p2 || 'A definir', result.team2Uids);
  return a === b ? null : a ? 1 : 2;
};

// PURA: monta o card de um jogo a partir do subdoc. Sem DOM/async → testável.
window._buildFaseBMatchCardHtml = function(result, tId) {
  var esc = function(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  result = result || {};
  var p1 = result.p1 || 'A definir';
  var p2 = result.p2 || 'A definir';
  var tName = result.tournamentName || 'Torneio';
  var rLabel = result.roundLabel || '';
  var scoreStr = window._faseBScoreStr(result);
  var isDraw = !!(result.draw || result.winner === 'draw');
  var isWo = result.wo === true;
  var hasWinner = !!(result.winner && !isDraw);
  var pending = result.pendingResult;

  // status + destaque de vencedor
  var status, statusColor;
  if (isWo) { status = '⚠️ W.O. — ' + esc(result.winner) + ' avança'; statusColor = '#f59e0b'; }
  else if (hasWinner) { status = '✅ Vencedor: ' + esc(result.winner); statusColor = '#4ade80'; }
  else if (isDraw) { status = '🤝 Empate'; statusColor = '#94a3b8'; }
  else if (pending) {
    var ps = (pending.scoreP1 != null ? pending.scoreP1 + ' × ' + pending.scoreP2 : '');
    status = '⏳ Aguardando aprovação' + (ps ? ' (' + esc(ps) + ')' : ''); statusColor = '#fbbf24';
  } else { status = '🕐 Jogo ainda não disputado'; statusColor = '#94a3b8'; }

  var woAbsentSide = result.woAbsentSide; // 'p1' | 'p2'
  function _side(name, sideKey) {
    /* ⭐ Vencedor por UID quando o jogo tem o carimbo (desde a 2.0.1: "o vencedor deixa de
     * ser um NOME"). O nome fica de fallback — e é a exceção legítima do cânone: inscrito
     * digitado pelo organizador não tem uid, e é só pelo nome que ele existe.
     * ⚠️ Sem isto, dois xarás no mesmo torneio acendiam o lado errado no card. */
    var isWinner = window._faseBWinnerSide(result) === (sideKey === 'p1' ? 1 : 2);
    var names = String(name).split(/\s+\/\s+/).filter(Boolean).map(function(n) {
      return '<span class="sp-notif-player">' + esc(n) + '</span>';
    }).join('');
    var isAbsent = isWo && woAbsentSide === sideKey;
    var bg = isWinner ? 'rgba(16,185,129,0.12)' : 'transparent';
    var bd = isWinner ? '1px solid rgba(16,185,129,0.4)' : '1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08))';
    var col = isAbsent ? 'var(--text-muted,#94a3b8)' : 'var(--text-bright)';
    return '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:10px;background:' + window._spCor(bg, 'background') + ';border:' + bd + ';">' +
      '<span style="font-weight:700;font-size:0.95rem;color:' + window._spCor(col, 'color') + ';' + (isAbsent ? 'text-decoration:line-through;' : '') + '">' + (isWinner ? '🏆 ' : '') + names + (isAbsent ? ' <span style="font-size:0.72rem;opacity:0.8;">(ausente)</span>' : '') + '</span>' +
      '</div>';
  }

  var scoreBlock = scoreStr
    ? '<div style="text-align:center;font-size:1.3rem;font-weight:900;color:var(--text-bright);margin:10px 0;letter-spacing:0.02em;">' + esc(scoreStr) + '</div>'
    : '';

  var renderer = window.ScoreplaceNotificationScore;
  var board = !isWo && renderer && typeof renderer.renderScoreboard === 'function'
    ? renderer.renderScoreboard(window._faseBSetsToBoard(result), esc, function() {
        return window._faseBWinnerSide(result);
      }) : '';
  var sidesAndScore = board || (_side(p1, 'p1') + scoreBlock + _side(p2, 'p2'));

  return '<div style="max-width:460px;margin:0 auto;padding:1rem;">' +
    '<div style="text-align:center;margin-bottom:6px;font-size:0.82rem;color:var(--text-muted,#94a3b8);font-weight:600;">📋 ' + esc(tName) + (rLabel ? ' · ' + esc(rLabel) : '') + '</div>' +
    '<div style="background:rgba(99,102,241,0.06);border:1px solid rgba(99,102,241,0.18);border-radius:16px;padding:16px;">' +
      sidesAndScore +
      '<div style="text-align:center;margin-top:12px;font-size:0.85rem;font-weight:700;color:' + window._spCor(statusColor, 'color') + ';">' + status + '</div>' +
    '</div>' +
    '<div style="text-align:center;margin-top:14px;">' +
      '<a href="#tournaments/' + esc(String(tId)) + '" style="display:inline-block;font-size:0.85rem;font-weight:700;color:var(--sp-c-818cf8,#818cf8);text-decoration:none;padding:8px 16px;border:1px solid rgba(129,140,248,0.35);border-radius:10px;">Ir para o torneio →</a>' +
    '</div>' +
    '</div>';
};

// Page-route: carrega o jogo físico (leitura isolada) e renderiza. Estados: carregando,
// não-encontrado, ok. Segue o padrão centralizado (_renderBackHeader + container).
window.renderMatchPage = function(container, tId, matchId) {
  var generation = window.__matchRenderGen = (window.__matchRenderGen || 0) + 1;
  var hash = String(window.location.hash || '');
  var backHref = tId ? ('#tournaments/' + tId) : '#dashboard';
  var hdr = typeof window._renderBackHeader === 'function'
    ? window._renderBackHeader({
        href: backHref,
        label: (_t && _t('btn.back')) || 'Voltar',
        middleHtml: '<span style="font-size:0.88rem;font-weight:700;color:var(--text-bright);">⚔️ Resultado do jogo</span>'
      })
    : '<div></div>';
  var loading = '<div style="text-align:center;padding:2.5rem 1rem;color:var(--text-muted,#94a3b8);font-size:0.9rem;">Carregando o jogo…</div>';
  container.innerHTML = hdr + '<div id="fase-b-match-body">' + loading + '</div>';
  var target = document.getElementById('fase-b-match-body');
  function current() {
    return target && target.isConnected && window.__matchRenderGen === generation &&
      String(window.location.hash || '') === hash;
  }
  if (typeof window._reflowChrome === 'function') window._reflowChrome();

  if (!tId || !matchId || !window.FirestoreDB || typeof window.FirestoreDB.loadCanonicalMatch !== 'function') {
    var body0 = document.getElementById('fase-b-match-body');
    if (body0) body0.innerHTML = '<div style="text-align:center;padding:2.5rem 1rem;color:var(--text-muted,#94a3b8);">Jogo não encontrado.</div>';
    return;
  }
  window.FirestoreDB.loadCanonicalMatch(tId, matchId).then(function(result) {
    if (!current()) return;
    var body = target;
    if (!result) {
      body.innerHTML = '<div style="text-align:center;padding:2.5rem 1rem;color:var(--text-muted,#94a3b8);">' +
        'Este jogo ainda não tem ficha própria.' +
        '<div style="margin-top:12px;"><a href="#tournaments/' + (window._safeHtml ? window._safeHtml(String(tId)) : tId) + '" style="color:var(--sp-c-818cf8,#818cf8);font-weight:700;text-decoration:none;">Abrir o torneio →</a></div></div>';
      return;
    }
    body.innerHTML = window._buildFaseBMatchCardHtml(result, tId);
  }).catch(function(e) {
    if (!current()) return;
    var body = target;
    body.innerHTML = '<div style="text-align:center;padding:2.5rem 1rem;color:var(--sp-c-ef4444,#ef4444);">' +
      ((e && (e.code === 'permission-denied' || e.code === 'firestore/permission-denied'))
        ? 'Sem acesso a este jogo.' : 'Erro ao carregar o jogo.') + '</div>';
    if (window._error) window._error('renderMatchPage', e);
  });
};

window._downloadAppInviteQR = function() {
    var img = document.getElementById('qr-code-img');
    if (!img) return;
    fetch(img.src).then(function(resp) { return resp.blob(); }).then(function(blob) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'scoreplace-app-invite.png';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        if (typeof showNotification === 'function') showNotification(_t('share.qrSaved'), _t('share.qrSavedMsg'), 'success');
    }).catch(function() {
        if (typeof showNotification === 'function') showNotification(_t('auth.error'), _t('share.qrError'), 'error');
    });
};

// Show QR Code modal for a tournament link
window._showQRCode = function(tournamentId) {
    var t = window._findTournamentById(tournamentId);
    if (!t) return;
    var url = window._tournamentUrl(t.id);
    // Append ref=UID so the recipient auto-friends the sharer
    var cu = window.AppStore.currentUser;
    if (cu && cu.uid) {
        url += '?ref=' + encodeURIComponent(cu.uid);
    }
    var qrImageUrl = window._qrCodeUrl(url, 280, true);
    var qrImageUrlLight = window._qrCodeUrl(url, 280, false);
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    var safeN = window._safeHtml(t.name);

    // Remove previous QR modal if any
    var prev = document.getElementById('qr-modal-overlay');
    if (prev) prev.remove();

    var overlay = document.createElement('div');
    overlay.id = 'qr-modal-overlay';
    overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);z-index:9999;display:flex;align-items:center;justify-content:center;padding:1rem;box-sizing:border-box;animation:fadeIn 0.2s ease;';
    overlay.onclick = function(e) { if (e.target === overlay) overlay.remove(); };

    var modal = document.createElement('div');
    modal.style.cssText = 'background:var(--bg-card,#1e2235);border-radius:20px;padding:2rem;max-width:380px;width:90%;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,0.5);position:relative;';

    modal.innerHTML = '' +
      '<button onclick="document.getElementById(\'qr-modal-overlay\').remove()" style="position:absolute;top:12px;right:12px;background:var(--sp-g-255-255-255-015,rgba(255,255,255,0.15));border:none;color:#fff;font-size:1.8rem;cursor:pointer;line-height:1;width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;">&times;</button>' +
      '<h3 style="margin:0 0 0.5rem;font-size:1.2rem;color:var(--text-bright,#fff);">QR Code do Torneio</h3>' +
      '<p style="margin:0 0 1rem;font-size:0.85rem;color:var(--text-muted,#94a3b8);word-break:break-all;">' + safeN + '</p>' +
      '<div style="background:' + window._spCor((isLight ? '#ffffff' : '#1a1e2e'), 'background') + ';border-radius:16px;padding:16px;display:inline-block;margin-bottom:1rem;">' +
        '<img id="qr-code-img" src="' + (isLight ? qrImageUrlLight : qrImageUrl) + '" alt="QR Code" style="width:280px;height:280px;border-radius:8px;" onerror="this.parentElement.innerHTML=\'<p style=color:#ef4444;font-size:0.85rem;>Erro ao gerar QR Code. Verifique sua conexão.</p>\'">' +
      '</div>' +
      '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">' +
        '<button onclick="navigator.clipboard.writeText(\'' + url.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + '\').then(function(){if(typeof showNotification===\'function\')showNotification(window._t(\'share.copied\'),window._t(\'share.copiedLinkMsg\'),\'success\');})" class="btn btn-sm hover-lift" style="background:rgba(59,130,246,0.15);color:var(--sp-c-60a5fa,#60a5fa);border:1px solid rgba(59,130,246,0.3);border-radius:10px;padding:8px 16px;font-size:0.8rem;font-weight:500;cursor:pointer;">📋 Copiar Link</button>' +
        '<button onclick="window._downloadQRCode(\'' + t.id + '\')" class="btn btn-sm hover-lift" style="background:rgba(16,185,129,0.15);color:var(--sp-c-4ade80,#4ade80);border:1px solid rgba(16,185,129,0.3);border-radius:10px;padding:8px 16px;font-size:0.8rem;font-weight:500;cursor:pointer;">💾 Baixar QR</button>' +
        '<button onclick="window._openTournamentInvitePrint(\'' + t.id + '\')" class="btn btn-sm hover-lift" style="background:rgba(139,92,246,0.15);color:var(--sp-c-c4b5fd,#c4b5fd);border:1px solid rgba(139,92,246,0.3);border-radius:10px;padding:8px 16px;font-size:0.8rem;font-weight:500;cursor:pointer;">🖨️ Imprimir</button>' +
      '</div>';

    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    // ESC to close
    var _escHandler = function(e) {
        if (e.key === 'Escape') {
            var el = document.getElementById('qr-modal-overlay');
            if (el) el.remove();
            document.removeEventListener('keydown', _escHandler);
        }
    };
    document.addEventListener('keydown', _escHandler);
};

// Download QR code image
window._downloadQRCode = function(tournamentId) {
    var img = document.getElementById('qr-code-img');
    if (!img) return;
    var t = window._findTournamentById(tournamentId);
    var name = t ? (t.name || 'torneio').replace(/[^a-zA-Z0-9À-ü\s-]/g, '').replace(/\s+/g, '_') : 'torneio';
    // Fetch the image and download it
    fetch(img.src).then(function(resp) { return resp.blob(); }).then(function(blob) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'QRCode_' + name + '.png';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        if (typeof showNotification === 'function') showNotification(_t('share.qrSaved'), _t('share.qrSavedMsg'), 'success');
    }).catch(function() {
        if (typeof showNotification === 'function') showNotification(_t('auth.error'), _t('share.qrError'), 'error');
    });
};

// ─── Flyer de convite imprimível (v2.3.54) ──────────────────────────────────
// Substitui o print "cru" do QR por um flyer configurável: logotipo colorido
// no topo, título (nome do torneio / "Partida Casual" / frase do app editável)
// e QR Code centralizado. O usuário escolhe tamanho do papel (A4/A5/A6/Carta),
// cor (colorido ou P&B) e se quer o flyer completo ou só o QR. A impressão
// abre o diálogo nativo do navegador — que já permite salvar em PDF ou mandar
// pra impressora local/de rede.

// Identidade oficial sobre papel branco; SVG embutido para a impressão carregar sem rede.
function _flyerLogoSvg() {
  return "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"1600\" height=\"420\" viewBox=\"0 0 1600 420\" role=\"img\" aria-label=\"ScorePlace.app - pódio transparente e wordmark para fundo claro\">\n<title>ScorePlace.app - pódio transparente e wordmark para fundo claro</title>\n<g transform=\"translate(-106 -75.5) scale(1.155)\"><rect x=\"118\" y=\"246\" width=\"86\" height=\"160\" rx=\"10\" fill=\"#AEBCCC\"/>\n<rect x=\"213\" y=\"182\" width=\"86\" height=\"224\" rx=\"10\" fill=\"#FFC500\"/>\n<rect x=\"309\" y=\"301\" width=\"86\" height=\"105\" rx=\"10\" fill=\"#E68B2F\"/>\n<polygon points=\"256,100 266,130 299,130 272,150 282,179 256,160 230,179 240,150 213,130 246,130\" fill=\"#FFC500\"/></g>\n<g transform=\"translate(390 105)\"><g fill=\"#15243E\" transform=\"translate(65.864 139.000) scale(0.0634766 -0.0634766)\"><path transform=\"translate(0 0)\" d=\"M74 477 362 505Q388 360 467.5 292.0Q547 224 682 224Q825 224 897.5 284.5Q970 345 970 426Q970 478 939.5 514.5Q909 551 833 578Q781 596 596 642Q358 701 262 787Q127 908 127 1082Q127 1194 190.5 1291.5Q254 1389 373.5 1440.0Q493 1491 662 1491Q938 1491 1077.5 1370.0Q1217 1249 1224 1047L928 1034Q909 1147 846.5 1196.5Q784 1246 659 1246Q530 1246 457 1193Q410 1159 410 1102Q410 1050 454 1013Q510 966 726.0 915.0Q942 864 1045.5 809.5Q1149 755 1207.5 660.5Q1266 566 1266 427Q1266 301 1196.0 191.0Q1126 81 998.0 27.5Q870 -26 679 -26Q401 -26 252.0 102.5Q103 231 74 477Z\"/><path transform=\"translate(1366 0)\" d=\"M1073 748 796 698Q782 781 732.5 823.0Q683 865 604 865Q499 865 436.5 792.5Q374 720 374 550Q374 361 437.5 283.0Q501 205 608 205Q688 205 739.0 250.5Q790 296 811 407L1087 360Q1044 170 922.0 73.0Q800 -24 595 -24Q362 -24 223.5 123.0Q85 270 85 530Q85 793 224.0 939.5Q363 1086 600 1086Q794 1086 908.5 1002.5Q1023 919 1073 748Z\"/><path transform=\"translate(2505 0)\" d=\"M82 546Q82 686 151.0 817.0Q220 948 346.5 1017.0Q473 1086 629 1086Q870 1086 1024.0 929.5Q1178 773 1178 534Q1178 293 1022.5 134.5Q867 -24 631 -24Q485 -24 352.5 42.0Q220 108 151.0 235.5Q82 363 82 546ZM370 531Q370 373 445.0 289.0Q520 205 630 205Q740 205 814.5 289.0Q889 373 889 533Q889 689 814.5 773.0Q740 857 630 857Q520 857 445.0 773.0Q370 689 370 531Z\"/><path transform=\"translate(3756 0)\" d=\"M416 0H135V1062H396V911Q463 1018 516.5 1052.0Q570 1086 638 1086Q734 1086 823 1033L736 788Q665 834 604 834Q545 834 504.0 801.5Q463 769 439.5 684.0Q416 599 416 328Z\"/><path transform=\"translate(4553 0)\" d=\"M762 338 1042 291Q988 137 871.5 56.5Q755 -24 580 -24Q303 -24 170 157Q65 302 65 523Q65 787 203.0 936.5Q341 1086 552 1086Q789 1086 926.0 929.5Q1063 773 1057 450H353Q356 325 421.0 255.5Q486 186 583 186Q649 186 694.0 222.0Q739 258 762 338ZM778 622Q775 744 715.0 807.5Q655 871 569 871Q477 871 417 804Q357 737 358 622Z\"/><path transform=\"translate(5692 0)\" d=\"M149 0V1466H624Q894 1466 976 1444Q1102 1411 1187.0 1300.5Q1272 1190 1272 1015Q1272 880 1223.0 788.0Q1174 696 1098.5 643.5Q1023 591 945 574Q839 553 638 553H445V0ZM445 1218V802H607Q782 802 841.0 825.0Q900 848 933.5 897.0Q967 946 967 1011Q967 1091 920.0 1143.0Q873 1195 801 1208Q748 1218 588 1218Z\"/><path transform=\"translate(7058 0)\" d=\"M147 0V1466H428V0Z\"/><path transform=\"translate(7627 0)\" d=\"M357 738 102 784Q145 938 250.0 1012.0Q355 1086 562 1086Q750 1086 842.0 1041.5Q934 997 971.5 928.5Q1009 860 1009 677L1006 349Q1006 209 1019.5 142.5Q1033 76 1070 0H792Q781 28 765 83Q758 108 755 116Q683 46 601.0 11.0Q519 -24 426 -24Q262 -24 167.5 65.0Q73 154 73 290Q73 380 116.0 450.5Q159 521 236.5 558.5Q314 596 460 624Q657 661 733 693V721Q733 802 693.0 836.5Q653 871 542 871Q467 871 425.0 841.5Q383 812 357 738ZM733 510Q679 492 562.0 467.0Q445 442 409 418Q354 379 354 319Q354 260 398.0 217.0Q442 174 510 174Q586 174 655 224Q706 262 722 317Q733 353 733 454Z\"/><path transform=\"translate(8766 0)\" d=\"M1073 748 796 698Q782 781 732.5 823.0Q683 865 604 865Q499 865 436.5 792.5Q374 720 374 550Q374 361 437.5 283.0Q501 205 608 205Q688 205 739.0 250.5Q790 296 811 407L1087 360Q1044 170 922.0 73.0Q800 -24 595 -24Q362 -24 223.5 123.0Q85 270 85 530Q85 793 224.0 939.5Q363 1086 600 1086Q794 1086 908.5 1002.5Q1023 919 1073 748Z\"/><path transform=\"translate(9905 0)\" d=\"M762 338 1042 291Q988 137 871.5 56.5Q755 -24 580 -24Q303 -24 170 157Q65 302 65 523Q65 787 203.0 936.5Q341 1086 552 1086Q789 1086 926.0 929.5Q1063 773 1057 450H353Q356 325 421.0 255.5Q486 186 583 186Q649 186 694.0 222.0Q739 258 762 338ZM778 622Q775 744 715.0 807.5Q655 871 569 871Q477 871 417 804Q357 737 358 622Z\"/></g><g fill=\"#176DA8\" transform=\"translate(766.899 139.000) scale(0.0634766 -0.0634766)\"><path transform=\"translate(0 0)\" d=\"M147 0V281H428V0Z\"/><path transform=\"translate(569 0)\" d=\"M357 738 102 784Q145 938 250.0 1012.0Q355 1086 562 1086Q750 1086 842.0 1041.5Q934 997 971.5 928.5Q1009 860 1009 677L1006 349Q1006 209 1019.5 142.5Q1033 76 1070 0H792Q781 28 765 83Q758 108 755 116Q683 46 601.0 11.0Q519 -24 426 -24Q262 -24 167.5 65.0Q73 154 73 290Q73 380 116.0 450.5Q159 521 236.5 558.5Q314 596 460 624Q657 661 733 693V721Q733 802 693.0 836.5Q653 871 542 871Q467 871 425.0 841.5Q383 812 357 738ZM733 510Q679 492 562.0 467.0Q445 442 409 418Q354 379 354 319Q354 260 398.0 217.0Q442 174 510 174Q586 174 655 224Q706 262 722 317Q733 353 733 454Z\"/><path transform=\"translate(1708 0)\" d=\"M139 1062H401V906Q452 986 539.0 1036.0Q626 1086 732 1086Q917 1086 1046.0 941.0Q1175 796 1175 537Q1175 271 1045.0 123.5Q915 -24 730 -24Q642 -24 570.5 11.0Q499 46 420 131V-404H139ZM417 549Q417 370 488.0 284.5Q559 199 661 199Q759 199 824.0 277.5Q889 356 889 535Q889 702 822.0 783.0Q755 864 656 864Q553 864 485.0 784.5Q417 705 417 549Z\"/><path transform=\"translate(2959 0)\" d=\"M139 1062H401V906Q452 986 539.0 1036.0Q626 1086 732 1086Q917 1086 1046.0 941.0Q1175 796 1175 537Q1175 271 1045.0 123.5Q915 -24 730 -24Q642 -24 570.5 11.0Q499 46 420 131V-404H139ZM417 549Q417 370 488.0 284.5Q559 199 661 199Q759 199 824.0 277.5Q889 356 889 535Q889 702 822.0 783.0Q755 864 656 864Q553 864 485.0 784.5Q417 705 417 549Z\"/></g></g>\n</svg>";
}

// Frase padrão pré-preenchida para convite genérico do app.
window._flyerDefaultAppPhrase = function() {
  return 'Já conhece o scoreplace.app?\nJogue em outro nível!\nEscaneie o QR Code abaixo e descubra!';
};

// Resolve um torneio e abre o flyer já com url + nome + data/local + logo.
// Centraliza o contexto (o logo é base64 grande — não cabe num onclick inline).
window._openTournamentInvitePrint = function(tournamentId) {
  var t = (window.AppStore.tournaments || []).find(function(x) { return String(x.id) === String(tournamentId); });
  if (!t && Array.isArray(window.AppStore.publicDiscovery)) {
    t = window.AppStore.publicDiscovery.find(function(x) { return String(x.id) === String(tournamentId); });
  }
  if (!t) return;
  var cu = window.AppStore.currentUser;
  var ref = (cu && cu.uid) || '';
  var url = window._tournamentUrl(t.id) + (ref ? '?ref=' + encodeURIComponent(ref) : '');
  var subParts = [];
  var dline = _tournamentDateText(t);
  if (dline) subParts.push('📅 ' + dline);
  if (t.venue) subParts.push('📍 ' + t.venue);
  window._openInvitePrint({ kind: 'tournament', tournamentId: t.id, url: url, title: t.name || 'Torneio', subtitle: subParts.join('\n'), logo: window._tourLogoSrc(t) || '', logoRadius: window._tournamentLogoRadius(t) });
};

// Lê as preferências de impressão salvas no torneio (ou null). Só leitura —
// usado pra pré-preencher o diálogo com o que o organizador deixou da última vez.
window._flyerSavedPrefs = function(tournamentId) {
  if (!tournamentId) return null;
  var t = (window.AppStore.tournaments || []).find(function(x) { return String(x.id) === String(tournamentId); });
  if (!t && Array.isArray(window.AppStore.publicDiscovery)) {
    t = window.AppStore.publicDiscovery.find(function(x) { return String(x.id) === String(tournamentId); });
  }
  return (t && t.flyerPrintPrefs && typeof t.flyerPrintPrefs === 'object') ? t.flyerPrintPrefs : null;
};

// Grava (silenciosamente, sem botão) as definições atuais no torneio — só o
// organizador grava. Chamado ao FECHAR o diálogo e ao imprimir, então o
// snapshot do Firestore não atrapalha a edição em andamento. Pedido do usuário:
// "as definições escolhidas pelo organizador devem ficar gravadas no torneio…
//  é só lembrar, não precisa gravar com botões nem nada".
window._flyerPersistPrefs = function() {
  try {
    var opts = window._flyerPrintOpts || {};
    if (opts.kind !== 'tournament' || !opts.tournamentId) return;
    var t = (window.AppStore.tournaments || []).find(function(x) { return String(x.id) === String(opts.tournamentId); });
    if (!t) return;
    // Só o organizador/co-organizador grava (Firestore rules bloqueiam terceiros).
    if (!(window._souOrganizador(t))) return;
    if (!document.getElementById('flyer-content')) return; // diálogo já fechado
    var o = window._collectFlyerOpts();
    var prefs = { content: o.content, paper: o.paper, color: o.color, orient: o.orient, sizes: o.sizes, phrase: o.phrase || '' };
    if (JSON.stringify(t.flyerPrintPrefs || null) === JSON.stringify(prefs)) return; // nada mudou
    if (typeof window._callCF !== 'function') return;
    window._callCF('setTournamentFlyerPrefs', { tournamentId: String(opts.tournamentId), prefs: prefs }, 'Entre na sua conta para salvar as preferências.').catch(function() {});
  } catch (e) { /* nunca quebra o fluxo de impressão */ }
};

// Fecha o diálogo de impressão gravando as preferências antes (silencioso).
window._closeFlyerPrint = function() {
  window._flyerPersistPrefs();
  var ov = document.getElementById('flyer-print-overlay');
  if (ov) ov.remove();
};

// Abre o overlay de configuração do flyer. opts:
//   kind: 'app' | 'tournament' | 'casual'
//   url:  string (link que vira o QR)
//   title: string (nome do torneio / rótulo casual) — ignorado pra 'app'
//   subtitle: string opcional (ex: data/local do torneio, código da sala)
//   logo: string opcional (base64 do logo do torneio — só pra 'tournament')
window._openInvitePrint = function(opts) {
  opts = opts || {};
  var _safe = window._safeHtml || function(s) { return String(s == null ? '' : s); };
  window._flyerPrintOpts = opts;

  var prev = document.getElementById('flyer-print-overlay');
  if (prev) prev.remove();

  var isApp = opts.kind === 'app';
  var isTourn = opts.kind === 'tournament';
  var defaultPhrase = window._flyerDefaultAppPhrase();
  var _upd = ' oninput="window._updateFlyerPreview()" onchange="window._updateFlyerPreview()"';

  var overlay = document.createElement('div');
  overlay.id = 'flyer-print-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.72);z-index:100050;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;overflow-y:auto;';
  overlay.addEventListener('click', function(ev) { if (ev.target === overlay) window._closeFlyerPrint(); });

  var phraseBlock = isApp
    ? '<div style="text-align:left;margin-bottom:14px;">' +
        '<label style="display:block;font-size:0.78rem;font-weight:600;color:var(--text-bright,#fff);margin-bottom:6px;">✏️ Mensagem do convite</label>' +
        '<textarea id="flyer-phrase" rows="3"' + _upd + ' style="width:100%;box-sizing:border-box;min-width:0;background:var(--bg-dark,#0f1320);border:1px solid var(--border-color,#2a2f45);border-radius:10px;padding:10px 12px;color:var(--text-bright,#fff);font-size:0.85rem;font-family:inherit;resize:vertical;">' + _safe(defaultPhrase) + '</textarea>' +
      '</div>'
    : '';

  // Sliders de tamanho — canonizado (v3.0.85): app E torneio têm o mesmo bloco
  // rico de personalização. Pro app o slider "Logo" controla o logo do
  // scoreplace; pro torneio há ainda o logo do torneio + o nome.
  var _slider = function(id, label, min, max, val) {
    return '<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">' +
      '<span style="font-size:0.74rem;color:var(--text-muted,#94a3b8);width:90px;flex-shrink:0;">' + label + '</span>' +
      '<input type="range" id="' + id + '" min="' + min + '" max="' + max + '" value="' + val + '"' + _upd + ' style="flex:1;min-width:0;accent-color:#6366f1;">' +
    '</div>';
  };
  // Sliders percentuais (100 = padrão). O tamanho NA IMPRESSÃO é ajustável aqui;
  // a FORMA do logo (quadrado/círculo) é definida só no upload do logo.
  var sizeSliders = '';
  if (isTourn) {
    sizeSliders =
      _slider('flyer-logosize', 'Logo torneio', 0, 500, 100) +
      _slider('flyer-namesize', 'Nome', 30, 500, 100) +
      _slider('flyer-qrsize', 'QR Code', 40, 300, 100) +
      _slider('flyer-textsize', 'Textos', 50, 500, 100);
  } else if (isApp) {
    sizeSliders =
      _slider('flyer-logosize', 'Logo', 0, 250, 100) +
      _slider('flyer-qrsize', 'QR Code', 40, 300, 100) +
      _slider('flyer-textsize', 'Textos', 50, 500, 100);
  }
  var sizeBlock = sizeSliders
    ? '<div id="flyer-size-block" style="margin-bottom:14px;padding:12px;border:1px solid var(--border-color,#2a2f45);border-radius:10px;">' +
        '<div style="font-size:0.78rem;font-weight:600;color:var(--text-bright,#fff);margin-bottom:10px;">Tamanhos (arraste e veja na hora)</div>' +
        sizeSliders +
      '</div>'
    : '';

  var _sel = function(id, label, optsHtml) {
    return '<div style="margin-bottom:12px;">' +
      '<label style="display:block;font-size:0.75rem;font-weight:600;color:var(--text-bright,#fff);margin-bottom:5px;">' + label + '</label>' +
      '<select id="' + id + '"' + _upd + ' style="width:100%;box-sizing:border-box;background:var(--bg-dark,#0f1320);border:1px solid var(--border-color,#2a2f45);border-radius:10px;padding:9px 12px;color:var(--text-bright,#fff);font-size:0.84rem;">' + optsHtml + '</select>' +
    '</div>';
  };

  // Ordem (vertical): 1) configurações  2) pré-visualização  3) sliders.
  var configsBlock =
    phraseBlock +
    _sel('flyer-content', 'Conteúdo', '<option value="full">Flyer completo (logo + texto + QR)</option><option value="qr">Apenas o QR Code</option>') +
    _sel('flyer-paper', 'Tamanho do papel', '<option value="A4">A4 (210 × 297 mm)</option><option value="A5">A5 (148 × 210 mm)</option><option value="A6">A6 (105 × 148 mm)</option><option value="letter">Carta (216 × 279 mm)</option>') +
    _sel('flyer-color', 'Cor', '<option value="color">Colorido</option><option value="bw">Preto e branco</option>') +
    _sel('flyer-orient', 'Orientação', '<option value="portrait">Retrato (vertical)</option><option value="landscape">Paisagem (horizontal)</option>');

  var previewBlock =
    '<div id="flyer-preview-host" style="width:100%;height:min(50vh,460px);background:#0a0e1a;border-radius:12px;display:flex;align-items:center;justify-content:center;overflow:hidden;padding:10px;box-sizing:border-box;margin:4px 0 14px;">' +
      '<div id="flyer-preview-wrap" style="position:relative;box-shadow:0 6px 24px rgba(0,0,0,0.55);background:#fff;">' +
        '<iframe id="flyer-preview-frame" title="Pré-visualização" style="border:0;background:#fff;display:block;"></iframe>' +
      '</div>' +
    '</div>';

  overlay.innerHTML =
    '<div style="background:var(--bg-card,#1e2235);border-radius:18px;padding:18px;max-width:480px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,0.5);box-sizing:border-box;display:flex;flex-direction:column;max-height:92%;">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;gap:8px;flex-wrap:wrap;">' +
        '<div style="font-size:1.1rem;font-weight:800;color:var(--text-bright,#fff);">🖨️ Imprimir convite</div>' +
        '<div style="font-size:0.72rem;color:var(--text-muted,#94a3b8);">ajuste e veja na hora</div>' +
      '</div>' +
      '<div style="overflow-y:auto;flex:1;min-height:0;padding-right:2px;">' +
        configsBlock +   // 1. Configurações (em cima)
        previewBlock +   // 2. Pré-visualização (no meio)
        sizeBlock +      // 3. Sliders (embaixo)
      '</div>' +
      '<div style="display:flex;gap:8px;margin-top:12px;">' +
        '<button onclick="window._closeFlyerPrint()" class="btn btn-sm" style="flex:0 0 auto;background:rgba(148,163,184,0.15);color:var(--text-muted,#94a3b8);border:1px solid rgba(148,163,184,0.25);border-radius:10px;padding:10px 16px;font-size:0.85rem;font-weight:600;cursor:pointer;">Cancelar</button>' +
        '<button onclick="window._doInvitePrint()" class="btn btn-sm hover-lift" style="flex:1;background:linear-gradient(135deg,#6366f1,#4f46e5);color:#fff;border:none;border-radius:10px;padding:10px 16px;font-size:0.86rem;font-weight:700;cursor:pointer;">🖨️ Imprimir / PDF</button>' +
      '</div>' +
    '</div>';

  document.body.appendChild(overlay);

  // Restaura as definições que o organizador deixou da última vez (sem botão —
  // só lembra). Aplica aos selects + sliders + frase ANTES do 1º preview.
  (function() {
    var prefs = window._flyerSavedPrefs ? window._flyerSavedPrefs(opts.tournamentId) : null;
    if (!prefs) return;
    var setVal = function(id, v) { var el = document.getElementById(id); if (el && v != null && v !== '') el.value = v; };
    setVal('flyer-content', prefs.content);
    setVal('flyer-paper', prefs.paper);
    setVal('flyer-color', prefs.color);
    setVal('flyer-orient', prefs.orient);
    if (prefs.sizes) {
      setVal('flyer-logosize', prefs.sizes.logo);
      setVal('flyer-namesize', prefs.sizes.name);
      setVal('flyer-qrsize', prefs.sizes.qr);
      setVal('flyer-textsize', prefs.sizes.text);
    }
    if (isApp && prefs.phrase) setVal('flyer-phrase', prefs.phrase);
  })();

  // Primeira renderização do preview + re-escala em resize da janela.
  window._updateFlyerPreview();
  setTimeout(window._updateFlyerPreview, 60);
  if (!window._flyerPreviewResizeBound) {
    window._flyerPreviewResizeBound = true;
    window.addEventListener('resize', function() {
      if (document.getElementById('flyer-preview-frame')) window._updateFlyerPreview();
    });
  }
};

// Lê o estado atual de todos os controles + contexto e devolve as opções
// que alimentam _buildFlyerPrintHtml. Compartilhado entre preview e impressão.
window._collectFlyerOpts = function() {
  var opts = window._flyerPrintOpts || {};
  var val = function(id, d) { var e = document.getElementById(id); return e ? e.value : d; };
  var num = function(id, d) { var e = document.getElementById(id); var n = e ? Number(e.value) : NaN; return isNaN(n) ? d : n; };
  var phEl = document.getElementById('flyer-phrase');
  return {
    kind: opts.kind,
    url: opts.url || (window.SCOREPLACE_URL || 'https://scoreplace.app'),
    title: opts.title || '',
    subtitle: opts.subtitle || '',
    phrase: phEl ? phEl.value : '',
    content: val('flyer-content', 'full'),
    paper: val('flyer-paper', 'A4'),
    color: val('flyer-color', 'color'),
    orient: val('flyer-orient', 'portrait'),
    logo: opts.logo || '',
    logoRadius: opts.logoRadius || '14%',
    sizes: { logo: num('flyer-logosize', 100), name: num('flyer-namesize', 100), qr: num('flyer-qrsize', 100), text: num('flyer-textsize', 100) }
  };
};

// Renderiza o flyer dentro do iframe de preview, no tamanho real do papel,
// escalado pra caber no espaço disponível. O iframe reproduz fielmente o
// resultado impresso (vw/vh batem com as dimensões da página). rAF throttle.
window._updateFlyerPreview = function() {
  if (window._flyerPreviewRaf) return;
  window._flyerPreviewRaf = requestAnimationFrame(function() {
    window._flyerPreviewRaf = null;
    var frame = document.getElementById('flyer-preview-frame');
    var host = document.getElementById('flyer-preview-host');
    var wrap = document.getElementById('flyer-preview-wrap');
    if (!frame || !host || !wrap) return;
    var o = window._collectFlyerOpts();
    // Assinatura ESTRUTURAL (sem os tamanhos). Se só os sliders mudaram, atualiza
    // só o <style id="flyer-size-style"> dentro do iframe — sem recarregar o
    // documento, então o QR NÃO pisca/desaparece.
    var sig = [o.kind, o.content, o.paper, o.color, o.orient, o.phrase, o.logo ? '1' : '0'].join('|');
    var doc = frame.contentDocument;
    var sizeStyle = doc && doc.getElementById('flyer-size-style');
    if (frame.__flyerSig === sig && sizeStyle) {
      sizeStyle.textContent = _flyerSizeCss(o);
      // re-escala o conteúdo pra caber (o tamanho mudou) — sem recarregar o doc.
      try { if (frame.contentWindow && frame.contentWindow._flyerFit) frame.contentWindow._flyerFit(); } catch (e) {}
      return;
    }
    frame.__flyerSig = sig;
    frame.srcdoc = _buildFlyerPrintHtml(o);
    // Dimensões do papel em px @96dpi — MESMA fonte que o canvas .page do flyer.
    var _pp = _flyerPaperPx(o);
    var pw = _pp.pw, ph = _pp.ph;
    var availW = Math.max(host.clientWidth - 20, 40);
    var availH = Math.max(host.clientHeight - 20, 40);
    var scale = Math.min(availW / pw, availH / ph);
    frame.style.width = pw + 'px';
    frame.style.height = ph + 'px';
    frame.style.transformOrigin = 'top left';
    frame.style.transform = 'scale(' + scale + ')';
    wrap.style.width = (pw * scale) + 'px';
    wrap.style.height = (ph * scale) + 'px';
  });
};

// Imprime EXATAMENTE o que está na pré-visualização. O iframe já renderiza o
// flyer no tamanho real do papel (A4 px) com o @page certo — imprimir o próprio
// iframe garante que o impresso é idêntico ao previsto (WYSIWYG). A escala
// visual (transform) é só do elemento iframe; não afeta o print do documento.
// Fallback: janela nova com o mesmo HTML (caso o print do iframe não esteja
// disponível, ex.: alguns navegadores móveis).
window._doInvitePrint = function() {
  // Grava as definições atuais no torneio (silencioso) antes de imprimir.
  window._flyerPersistPrefs();
  var frame = document.getElementById('flyer-preview-frame');
  if (frame && frame.contentWindow && typeof frame.contentWindow.print === 'function') {
    try {
      if (frame.contentWindow._flyerFit) frame.contentWindow._flyerFit(); // garante o ajuste antes de imprimir
      frame.contentWindow.focus();
      frame.contentWindow.print();
      return;
    } catch (e) { /* cai no fallback */ }
  }
  var o = window._collectFlyerOpts();
  var html = _buildFlyerPrintHtml(o);
  var win = window.open('', '_blank');
  if (!win) {
    if (typeof showNotification === 'function') showNotification('Pop-up bloqueado', 'Permita pop-ups pra imprimir o convite.', 'warning');
    return;
  }
  win.document.write(html);
  win.document.close();
  win.onload = function() { try { win.focus(); win.print(); } catch (e) {} };
  setTimeout(function() { try { win.print(); } catch (e) {} }, 600);
};

// Dimensões do papel em px @96dpi (retrato). Paisagem inverte. Fonte ÚNICA
// usada tanto pela pré-visualização quanto pela montagem do HTML — assim o
// canvas do flyer tem SEMPRE o tamanho real do papel em px.
function _flyerPaperPx(o) {
  // Dimensões em px @96dpi com FLOOR pra ficar SEMPRE estritamente abaixo da
  // folha real — senão um arredondamento pra cima (ex: A4 = 1122.52px → 1123)
  // estoura a página por ~0,5px e o navegador cria uma 2ª página quase em branco.
  // A4 210×297mm → 793×1122; A5 148×210 → 559×793; A6 105×148 → 396×559;
  // Carta 8.5×11in → 816×1055 (altura -1 pra garantir < folha exata de 1056).
  var PAPER = { A4: [793, 1122], A5: [559, 793], A6: [396, 559], letter: [816, 1055] };
  var d = PAPER[(o && o.paper)] || PAPER.A4;
  var land = o && o.orient === 'landscape';
  return { pw: land ? d[1] : d[0], ph: land ? d[0] : d[1] };
}
// clamp(minPt, vw, maxPt) resolvido em PX absolutos contra a largura real do
// papel (PW). Em impressão WebKit resolve vw/vh contra a JANELA, não a página —
// por isso TUDO no flyer precisa ser px fixo pra preview == impressão.
function _flyerClampPx(minPt, vw, maxPt, PW) {
  var px = (vw / 100) * PW;
  var lo = minPt * 96 / 72, hi = maxPt * 96 / 72;
  return Math.round(Math.max(lo, Math.min(hi, px)) * 100) / 100;
}

function _buildFlyerPrintHtml(o) {
  var esc = function(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  };
  // QR sempre preto sobre branco (lê melhor impresso, em cor ou P&B).
  var qrUrl = window._qrCodeUrl(o.url, 700, false);

  var paperSize = ({ A4: 'A4', A5: 'A5', A6: 'A6', letter: 'letter' })[o.paper] || 'A4';
  var isBW = o.color === 'bw';
  var qrOnly = o.content === 'qr';

  var isLandscape = o.orient === 'landscape';
  var isTourn = o.kind === 'tournament';

  // Canvas em PX reais do papel — base de TODOS os tamanhos (sem vw/vh, que
  // quebram na impressão). PW = largura, PH = altura.
  var _pp = _flyerPaperPx(o);
  var PW = _pp.pw, PH = _pp.ph;
  var cpx = function(minPt, vw, maxPt) { return _flyerClampPx(minPt, vw, maxPt, PW); };

  // Tamanhos ajustáveis (só torneio) — os valores em si vivem em _flyerSizeCss,
  // que é injetado num <style> separado e atualizado in-place (sem recarregar
  // o QR). Aqui só decidimos se o logo do torneio aparece (slider 0 = oculto).
  var sz = o.sizes || {};
  var hasTLogo = !!o.logo && (sz.logo == null || Number(sz.logo) > 2);

  // Título principal por tipo de convite. Fontes em PX (resolvidas contra a
  // largura real do papel) → mesmas quebras de linha na tela e na impressão.
  var mpx = Math.round(PW * 0.015); // margem vertical equivalente a 1.5%
  var heading = '';
  var sub = '';
  if (o.kind === 'app') {
    // Frase configurável — cada linha vira um parágrafo com peso decrescente.
    // Tamanhos vão por CLASSE (app-line0/1/2) no <style> principal e são
    // escaláveis pelo size-style (slider "Textos") — por isso NÃO usar font-size
    // inline aqui (inline venceria o stylesheet e o slider não teria efeito).
    var lines = String(o.phrase || window._flyerDefaultAppPhrase()).split('\n').filter(function(l) { return l.trim() !== ''; });
    heading = lines.map(function(l, i) {
      var cls = i === 0 ? 'app-line0' : (i === 1 ? 'app-line1' : 'app-line2');
      return '<div class="app-line ' + cls + '">' + esc(l) + '</div>';
    }).join('');
  } else if (o.kind === 'casual') {
    heading = '<div style="font-size:' + cpx(10, 2.6, 15) + 'px;font-weight:700;color:var(--sp-c-0891b2,#0891b2);letter-spacing:1px;text-transform:uppercase;margin-bottom:' + mpx + 'px;">⚡ Partida Casual</div>' +
              (o.title ? '<div style="font-size:' + cpx(14, 4.6, 26) + 'px;font-weight:800;color:#0f172a;line-height:1.15;">' + esc(o.title) + '</div>' : '');
    sub = o.subtitle ? '<div style="font-size:' + cpx(9, 2.4, 13) + 'px;color:#475569;margin-top:' + Math.round(PW * 0.02) + 'px;white-space:pre-line;">' + esc(o.subtitle) + '</div>' : '';
  } else {
    // tournament — nome em destaque (fonte maior, mais respiro acima/abaixo).
    // Logo do torneio à esquerda do nome quando houver; o conjunto fica em
    // ~70% da largura da página. Nomes longos quebram em 2-3 linhas.
    var tLogo = hasTLogo ? '<img class="t-logo" src="' + esc(o.logo) + '" alt="" />' : '';
    heading = '<div class="t-label">🏆 Convite para o torneio</div>' +
              '<div class="name-block' + (hasTLogo ? ' has-logo' : '') + '">' + tLogo +
                '<div class="t-name">' + esc(o.title || 'Torneio') + '</div>' +
              '</div>';
    sub = o.subtitle ? '<div class="t-sub">' + esc(o.subtitle) + '</div>' : '';
  }

  var caption = o.kind === 'tournament' ? 'Escaneie para acessar o torneio'
    : (o.kind === 'casual' ? 'Escaneie para entrar na partida' : 'Escaneie o QR Code para acessar');

  // Corpo do flyer. O logo do scoreplace fica PINADO no topo (tamanho e posição
  // fixos) — aumentar o logo/nome do torneio NÃO o empurra. O conteúdo do
  // torneio (texto + QR) é centralizado no espaço abaixo do logo. Em paisagem
  // esse conteúdo vira 2 colunas (texto à esquerda, QR à direita).
  // ── v1.8.88: "baixe nas lojas" no convite IMPRESSO ──────────────────────────
  // Pedido do dono: "no convite do app impresso (e porque nao dos torneios tambem)
  // vamos colocar aquele anuncio de que esta nas lojas apple store e google play."
  // Fica aqui, no flyer COMPARTILHADO, então vale de uma vez pro convite do app e
  // pro do torneio — que era exatamente o "por que não dos torneios também".
  //
  // ⚠️ AS DUAS LOJAS ESTÃO NO AR (22/ago/2026) — e o impresso já saía com os dois selos
  // antes disso, porque aqui quem manda é `selo`, não `on` (ver adiante). O que mudou em
  // 22/ago foi o `on` da Play, que governa o BOTÃO dentro do app. Papel impresso não se
  // corrige depois: se uma ficha cair, é aqui que a conta chega primeiro.
  //
  // v1.8.91: essa "uma linha" saiu daqui e virou `window.SP_LOJAS` (store.js), porque o
  // botão "Baixar na loja" da tela inicial passou a precisar da MESMA informação. Duas
  // listas de "qual loja já está no ar" divergem na primeira mudança — e a mudança é
  // exatamente a que vai acontecer. O literal abaixo é só a rede pro caso de o flyer ser
  // montado sem o store.js carregado; ele NÃO é uma segunda verdade.
  var _LOJAS = window.SP_LOJAS || {
    apple: { on: true,  nome: 'App Store',   glifo: '' },
    play:  { on: true,  nome: 'Google Play', glifo: '▶' }
  };
  // ── O SELO DA LOJA É IMAGEM OFICIAL, NÃO TEXTO IMITANDO A MARCA (1.9.63) ────
  // Isto aqui desenhava "▶ Google Play" e " App Store" como TEXTO com glifo. O dono viu
  // o convite impresso: _"foi colocado algo ridículo que não era isso que eu tinha
  // pedido"_ — ele pediu os SELOS OFICIAIS das lojas, que existem exatamente pra isso.
  // Marca imitada em papel parece amadora, e papel não se corrige depois.
  //
  // ⚠️ URL ABSOLUTA de propósito: o flyer é montado em `srcdoc`/janela de impressão, onde
  // caminho relativo não resolve. O QR já vem de URL absoluta aqui — mesma natureza.
  // ⚠️ `onerror` devolve o texto: enquanto o arquivo do selo não existir, o convite sai
  // como saía hoje. NUNCA fica um buraco na folha (que é o defeito que a Raquel relatou
  // na herobox, e não vou repetir aqui).
  function _flyerSeloHtml(loja) {
    var txt = esc((loja.glifo ? loja.glifo + ' ' : '') + loja.nome);
    if (!loja.badge) return '<span class="loja">' + txt + '</span>';
    var base = (window.SCOREPLACE_URL || 'https://scoreplace.app').replace(/\/$/, '');
    // ⚠️ v2.0.39 — MESMA ALTURA DE TINTA, não de arquivo. A arte do Google traz a clear
    // space embutida (só 76,8% do arquivo é selo) e a da Apple é de borda a borda: com a
    // mesma altura no CSS, o selo do Google saía 23% MENOR no papel. A caixa dele cresce
    // na proporção de `tinta` (SP_LOJAS, medido) e os dois imprimem do mesmo tamanho.
    // Mesma correção do bloco da landing (`_storeBadgesHtml`) — a régua é uma só.
    var _esc2 = (loja.tinta && loja.tinta !== 1) ? ' style="height:calc(var(--loja-badge-h) / ' + loja.tinta + ');"' : '';
    return '<img class="loja-badge" src="' + esc(base + loja.badge) + '" alt="' + esc(loja.nome) + '"' + _esc2 + ' ' +
      'onerror="this.outerHTML=\'<span class=&quot;loja&quot;>' + txt + '</span>\'" />';
  }
  function _flyerLojasHtml() {
    var itens = [];
    // ⚠️ Só entra loja com o selo ligado — anunciar em papel uma loja onde não dá pra
    // instalar manda quem lê pra lugar nenhum, e papel não se corrige depois.
    // usa `selo`, NÃO `on`: `on` governa o botão "Baixar na loja" DENTRO do app, que não
    // pode apontar pra ficha em 404. No impresso o dono quis os dois (19/ago/2026).
    // Fallback pra `on` cobre loja cadastrada sem o campo novo.
    var _mostra = function (l) { return l && (l.selo !== undefined ? l.selo : l.on); };
    if (_mostra(_LOJAS.apple)) itens.push(_flyerSeloHtml(_LOJAS.apple));
    if (_mostra(_LOJAS.play))  itens.push(_flyerSeloHtml(_LOJAS.play));
    if (!itens.length) return '';
    return '<div class="lojas">' +
      '<span class="lojas-cta">Baixe o app</span>' +
      itens.join('') +
      '</div>';
  }

  var inner;
  if (qrOnly) {
    inner =
      '<div class="qr-wrap"><img class="qr" src="' + esc(qrUrl) + '" alt="QR Code" /></div>' +
      '<div class="caption">' + esc(caption) + '</div>';
  } else {
    inner =
      '<div class="logo">' + _flyerLogoSvg() + '</div>' +
      '<div class="flyer-body">' +
        '<div class="heading">' + heading + sub + '</div>' +
        '<div class="col-qr">' +
          '<div class="qr-wrap"><img class="qr" src="' + esc(qrUrl) + '" alt="QR Code" /></div>' +
          '<div class="caption">' + esc(caption) + '</div>' +
          _flyerLojasHtml() +
          '<div class="brand">scoreplace.app · Jogue em outro nível</div>' +
        '</div>' +
      '</div>';
  }

  // TODOS os tamanhos abaixo em PX absolutos derivados do canvas do papel (PW/PH).
  // Nada de vw/vh/% — assim a tela e a impressão usam exatamente os mesmos valores.
  var padPx = Math.round(PW * 0.05);
  var logoWpx = Math.round(PW * (qrOnly ? 0.78 : (isLandscape ? 0.64 : 0.78)));
  var logoMaxH = Math.round(PH * 0.26);
  var logoMb = Math.round(PW * 0.04);
  var qrBasePx = Math.round(qrOnly ? Math.min(PW * 0.80, PH * 0.80)
    : (isLandscape ? Math.min(PW * 0.40, PH * 0.60) : Math.min(PW * 0.56, PH * 0.42)));
  var bodyGapPx = (isLandscape && !qrOnly) ? Math.round(PW * 0.06) : Math.round(PH * 0.03);
  var bodyDir = (isLandscape && !qrOnly) ? 'row' : 'column';
  // Retrato: conteúdo ancorado no topo (logo do scoreplace acima) → o rótulo e
  // o nome NUNCA são cortados. Paisagem: centraliza a linha.
  var bodyJustify = (isLandscape && !qrOnly) ? 'center' : 'flex-start';
  // Largura/flex dos blocos dentro do corpo. Paisagem → 2 colunas; retrato →
  // empilhados em largura total.
  var colCss = (isLandscape && !qrOnly)
    ? '.heading { flex:1 1 0; min-width:0; } .col-qr { flex:0 0 auto; }'
    : '.heading, .col-qr { width:100%; }';

  return '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<title>Convite — scoreplace.app</title>' +
    '<style>' +
      '@page { size: ' + paperSize + ' ' + (isLandscape ? 'landscape' : 'portrait') + '; margin: 0; }' +
      '* { box-sizing:border-box; }' +
      'html,body { margin:0; padding:0; background:#fff; overflow:hidden; }' +
      'body { font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;' +
        (isBW ? ' filter:grayscale(100%);' : '') +
        ' -webkit-print-color-adjust:exact; print-color-adjust:exact; }' +
      // .page = canvas FIXO no tamanho real do papel em px. Impresso 1:1 (@page
      // margin:0) e, na tela, o próprio <iframe> é escalado pra caber no host.
      '.page { width:' + PW + 'px; height:' + PH + 'px; display:flex; flex-direction:column; align-items:center; justify-content:' + (qrOnly ? 'center' : 'flex-start') + ';' +
        ' gap:0; text-align:center; padding:' + padPx + 'px; }' +
      '.logo { width:100%; flex:0 0 auto; margin:0 0 ' + logoMb + 'px 0; display:flex; justify-content:center; }' +
      '.logo svg { width:' + logoWpx + 'px; height:auto; max-height:' + logoMaxH + 'px; }' +
      // flyer-body: altura NATURAL (não flex:1). Um script escala esse bloco pra
      // caber no espaço abaixo do logo → o QR nunca corta e o impresso (que é o
      // próprio iframe) bate com a pré-visualização.
      '.flyer-body { width:100%; display:flex; flex-direction:' + bodyDir + '; align-items:center; justify-content:' + bodyJustify + '; gap:' + bodyGapPx + 'px; transform-origin:top center; }' +
      '.col-qr { display:flex; flex-direction:column; align-items:center; justify-content:center; min-width:0; }' +
      colCss +
      '.heading { min-width:0; }' +
      '.qr-wrap { background:#fff; border:1px solid #e5e7eb; border-radius:5mm; padding:4mm; display:inline-block; }' +
      '.qr { width:' + qrBasePx + 'px; height:auto; display:block; }' +
      '.caption { margin-top:' + Math.round(PW * 0.03) + 'px; font-size:' + cpx(8, 2.2, 12) + 'px; color:#64748b; }' +
      '.brand { margin-top:' + Math.round(PW * 0.04) + 'px; font-size:' + cpx(7, 1.8, 9) + 'px; color:#94a3b8; letter-spacing:0.5px; }' +
      // Bloco de nome do torneio (estrutura estática; tamanhos vêm do size-style).
      '.t-label { font-size:' + cpx(10, 2.4, 14) + 'px; font-weight:700; color:#b45309; letter-spacing:1px; text-transform:uppercase; }' +
      '.name-block { width:80%; margin:' + Math.round(PH * 0.025) + 'px auto; display:flex; align-items:center; justify-content:center; gap:' + Math.round(PW * 0.05) + 'px; }' +
      '.name-block.has-logo { text-align:left; }' +
      '.t-logo { width:' + Math.round(PW * 0.20) + 'px; max-width:none; height:auto; flex:0 0 auto; border-radius:14%; }' +
      '.t-name { font-size:' + Math.round(PW * 0.06) + 'px; font-weight:800; color:#0f172a; line-height:1.12; word-break:break-word; flex:1 1 auto; min-width:0; }' +
      '.name-block.has-logo .t-name { text-align:left; }' +
      '.t-sub { font-size:' + cpx(9, 2.4, 13) + 'px; color:#475569; white-space:pre-line; }' +
      // Linhas da frase do convite do APP (tamanho base; o slider "Textos" escala
      // via size-style). Peso/cor decrescentes por linha.
      '.app-line { line-height:1.2; margin:' + mpx + 'px 0; }' +
      '.app-line0 { font-size:' + cpx(15, 5, 30) + 'px; font-weight:800; color:#0f172a; }' +
      '.app-line1 { font-size:' + cpx(12, 3.6, 22) + 'px; font-weight:700; color:#4f46e5; }' +
      '.app-line2 { font-size:' + cpx(9, 2.4, 15) + 'px; font-weight:500; color:#475569; }' +
      // v1.8.88: selo das lojas. Cores CRAVADAS (não tokens) de propósito — isto é
      // documento IMPRESSO em papel branco, não tela: não tem tema, e herdar token
      // faria o selo sair invisível quando o app estivesse no tema claro.
      '.lojas { margin-top:' + cpx(3, 0.8, 6) + 'px; display:flex; align-items:center; justify-content:center;' +
        ' gap:' + cpx(3, 0.9, 7) + 'px; flex-wrap:wrap; }' +
      '.lojas-cta { font-size:' + cpx(7, 1.9, 11) + 'px; font-weight:700; color:#475569; }' +
      '.loja { font-size:' + cpx(7, 1.9, 11) + 'px; font-weight:700; color:#1e293b;' +
        ' border:1px solid #cbd5e1; border-radius:' + cpx(3, 0.8, 6) + 'px;' +
        ' padding:' + cpx(2, 0.5, 4) + 'px ' + cpx(4, 1.1, 8) + 'px; white-space:nowrap; }' +
      // O selo oficial tem proporção fixa (~3,3:1): trava-se a ALTURA e a largura
      // acompanha, senão o logo distorce — distorcer marca de loja é pior que não usá-la.
      // Altura ~2,4x a linha de texto: menor que isso e o selo fica ilegível impresso.
      // a altura vive numa variável pra o selo que carrega margem própria poder crescer
      // a caixa dele sem inventar outro número (ver _flyerSeloHtml).
      ':root { --loja-badge-h: ' + cpx(17, 4.6, 26) + 'px; }' +
      '.loja-badge { height:var(--loja-badge-h); width:auto; display:block; }' +
    '</style>' +
    // size-style: separado pra ser atualizado IN-PLACE pelos sliders sem
    // recarregar o iframe (e portanto sem o QR piscar/desaparecer).
    '<style id="flyer-size-style">' + _flyerSizeCss(o) + '</style>' +
    '</head><body><div class="page">' + inner + '</div>' +
    // Escala o .flyer-body pra caber no espaço abaixo do logo — garante que o QR
    // nunca corta (e que o impresso = a pré-visualização, já que imprimimos este
    // mesmo iframe). Exposto como window._flyerFit pra ser chamado após mudanças.
    '<script>(function(){' +
      'function fit(){' +
        'var page=document.querySelector(".page"),logo=document.querySelector(".logo"),body=document.querySelector(".flyer-body");' +
        'if(!page||!body)return;' +
        'body.style.transform="none";' +
        'var cs=getComputedStyle(page);' +
        'var availH=page.clientHeight-parseFloat(cs.paddingTop||0)-parseFloat(cs.paddingBottom||0);' +
        'var availW=page.clientWidth-parseFloat(cs.paddingLeft||0)-parseFloat(cs.paddingRight||0);' +
        'if(logo){var ls=getComputedStyle(logo);availH-=(logo.offsetHeight+parseFloat(ls.marginBottom||0));}' +
        'availH*=0.99;' +
        'var bh=body.scrollHeight,bw=body.scrollWidth;' +
        'if(bh<=0||bw<=0)return;' +
        'var s=Math.min(1,availH/bh,availW/bw);' +
        'body.style.transform="scale("+s+")";' +
      '}' +
      'window._flyerFit=fit;' +
      'window.addEventListener("load",fit);' +
      'if(document.fonts&&document.fonts.ready){document.fonts.ready.then(fit).catch(function(){});}' +
      'var qr=document.querySelector(".qr");if(qr){if(qr.complete)fit();else{qr.addEventListener("load",fit);qr.addEventListener("error",fit);}}' +
      'setTimeout(fit,150);setTimeout(fit,500);' +
    '})();<\/script>' +
    '</body></html>';
}

// CSS que depende dos sliders de tamanho (só torneio, flyer completo). Fica
// num <style> separado pra atualização in-place. Sliders são PERCENTUAIS
// (100 = padrão). Tudo em PX absoluto derivado do canvas do papel (PW/PH) —
// sem vw/vh, pra que a impressão use exatamente os mesmos tamanhos da tela.
// QR limitado por largura E altura → nunca corta.
function _flyerSizeCss(o) {
  // qrOnly não tem textos/logo ajustáveis (só o QR, em tamanho fixo grande).
  if (o.content === 'qr') return '';
  if (o.kind !== 'tournament' && o.kind !== 'app') return '';
  var sz = o.sizes || {};
  var isLandscape = o.orient === 'landscape';
  var pp = _flyerPaperPx(o);
  var PW = pp.pw, PH = pp.ph;
  var cpx = function(minPt, vw, maxPt) { return _flyerClampPx(minPt, vw, maxPt, PW); };

  // ─── App: logo do scoreplace + frase + QR escaláveis ──────────────────────
  if (o.kind === 'app') {
    var aScale = (sz.text != null ? Number(sz.text) : 100) / 100;
    var aPQr = (sz.qr != null ? Number(sz.qr) : 100) / 100;
    var aPLogo = (sz.logo != null ? Number(sz.logo) : 100) / 100;
    // Base do QR igual ao main style (full content, não-landscape vs landscape).
    var aQrBase = isLandscape ? Math.min(PW * 0.40, PH * 0.60) : Math.min(PW * 0.56, PH * 0.42);
    // Clamp por largura E altura máximas (igual ao torneio) — QR nunca estoura a
    // página nem força o _flyerFit a encolher o resto demais.
    var aQrW = Math.round(Math.min(aQrBase * aPQr, 0.90 * PW, 0.86 * PH));
    // Logo do scoreplace: base = logoWpx do main (full content). Clamp à largura
    // útil da página pra não transbordar; max-height do main ainda limita.
    var aLogoBase = PW * (isLandscape ? 0.64 : 0.78);
    var aLogoW = Math.min(Math.round(aLogoBase * aPLogo), Math.round(PW * 0.92));
    return '.qr{width:' + aQrW + 'px;}' +
      '.logo svg{width:' + aLogoW + 'px;}' +
      '.app-line0{font-size:' + (aScale * cpx(15, 5, 30)).toFixed(1) + 'px;}' +
      '.app-line1{font-size:' + (aScale * cpx(12, 3.6, 22)).toFixed(1) + 'px;}' +
      '.app-line2{font-size:' + (aScale * cpx(9, 2.4, 15)).toFixed(1) + 'px;}' +
      '.caption{font-size:' + (aScale * cpx(8, 2.2, 12)).toFixed(1) + 'px;}' +
      '.brand{font-size:' + (aScale * cpx(7, 1.8, 9)).toFixed(1) + 'px;}';
  }
  var pLogo = (sz.logo != null ? Number(sz.logo) : 100) / 100;
  var pName = (sz.name != null ? Number(sz.name) : 100) / 100;
  var pQr = (sz.qr != null ? Number(sz.qr) : 100) / 100;
  var scale = (sz.text != null ? Number(sz.text) : 100) / 100;
  var radius = o.logoRadius || '14%';
  var logoBase = (isLandscape ? 0.13 : 0.20) * PW;   // px
  var nameBase = (isLandscape ? 0.04 : 0.06) * PW;   // px
  // QR limitado por largura (52% base · slider) E por altura/ largura máximas.
  var qrBase = 0.52 * PW * pQr;
  var qrW = isLandscape ? Math.min(qrBase, 0.46 * PW, 0.86 * PH) : Math.min(qrBase, 0.90 * PW, 0.86 * PH);
  var css =
    '.qr{width:' + Math.round(qrW) + 'px;}' +
    '.t-logo{width:' + Math.round(logoBase * pLogo) + 'px;border-radius:' + radius + ';max-width:none;}' +
    '.t-name{font-size:' + (nameBase * pName).toFixed(1) + 'px;}' +
    '.t-label{font-size:' + (scale * cpx(10, 2.4, 14)).toFixed(1) + 'px;}' +
    '.t-sub{font-size:' + (scale * cpx(9, 2.4, 13)).toFixed(1) + 'px;}' +
    '.caption{font-size:' + (scale * cpx(8, 2.2, 12)).toFixed(1) + 'px;}';
  if (isLandscape) css += '.name-block{width:92%;margin:' + Math.round(PH * 0.03) + 'px auto;gap:' + Math.round(PW * 0.04) + 'px;}';
  return css;
}

// Compat — print "cru" antigo agora abre o flyer configurável do app.
// (Mantido pra não quebrar call sites legados que não passam contexto.)
window._printQRCode = function() {
    window._openInvitePrint({ kind: 'app', url: (window.SCOREPLACE_URL || 'https://scoreplace.app') });
};

// ─── Helpers compartilhados (Print + CSV) ────────────────────────────────
// v1.3.27-beta: unifica extração de inscritos + matches + standings que
// tanto _printTournament quanto _exportTournamentCSV consomem. Antes
// CSV pegava só matches (sem lista de inscritos) e Print era window.print()
// no DOM atual (que em pre-iniciar é só o botão "Iniciar Torneio" → vazio).

function _resolveCompetitorRows(t) {
  // Lista de inscritos com categoria, gênero e habilidade — fonte primária
  // pra listagem impressa e CSV. Ordena alfabeticamente; trata duplas.
  var parts = Array.isArray(t.participants) ? t.participants : [];
  return parts.map(function(p) {
    if (typeof p === 'string') return { name: p, category: '', gender: '', skill: '', email: '' };
    var _rawName = p.displayName || p.name || '';
    // v4.5.68: nome vivo por uid (CSV é snapshot → _resolveSideLive cai no nome
    // gravado quando o perfil não está no cache, nunca em branco).
    var _uidHint = (p.p1Uid && p.p2Uid) ? [p.p1Uid, p.p2Uid] : (p.uid || '');
    var name = (typeof window._resolveSideLive === 'function') ? window._resolveSideLive(t, _rawName, _uidHint) : _rawName;
    var cats = Array.isArray(p.categories) ? p.categories.join(', ') : (p.category || '');
    return {
      name: name,
      category: cats,
      gender: (window._pGender ? window._pGender(p) : p.gender) || '',
      skill: (window._pDefaultCat ? window._pDefaultCat(p) : p.defaultCategory) || '',
      email: '',
    };
  }).sort(function(a, b) { return String(a.name).localeCompare(String(b.name), 'pt-BR'); });
}

function _resolveMatchRows(t) {
  // Mesma lógica do CSV antigo, extraída pra reuso. Retorna { rows: [],
  // hasMatches: bool } onde rows são linhas tabulares (não inclui header).
  // v1.3.27-beta: try/catch defensivo em volta de _getUnifiedRounds —
  // ele assume estruturas que torneios minimal/mock não têm e blows up.
  // Fallback pro scan legacy resolve isso.
  var allMatches = [];
  var _unified = null;
  try {
    if (typeof window._getUnifiedRounds === 'function') _unified = window._getUnifiedRounds(t);
  } catch (e) { _unified = null; }
  var _hasUnified = _unified && Array.isArray(_unified.columns) && _unified.columns.length > 0;
  if (_hasUnified) {
    _unified.columns.forEach(function(c) {
      if (!c || c.phase === 'swiss-past') return;
      if (c.phase === 'thirdplace') {
        (c.matches || []).forEach(function(m) { allMatches.push({ m: m, label: 'Disputa 3º lugar' }); });
        return;
      }
      if ((c.phase === 'groups' || c.phase === 'monarch') && Array.isArray(c.subgroups)) {
        c.subgroups.forEach(function(sg, gi) {
          var gname = window._groupDisplayName(sg, gi);
          (sg && sg.matches || []).forEach(function(m, mi) {
            allMatches.push({ m: m, label: gname + ' - Partida ' + (mi + 1) });
          });
        });
        return;
      }
      var lbl = c.label || ('Rodada ' + c.round);
      (c.matches || []).forEach(function(m) { allMatches.push({ m: m, label: lbl }); });
    });
  } else {
    if (Array.isArray(t.matches)) {
      t.matches.forEach(function(m, idx) { allMatches.push({ m: m, label: m.round || m.label || ('Partida ' + (idx + 1)) }); });
    }
    if (Array.isArray(t.rounds)) {
      t.rounds.forEach(function(r, ri) {
        (r.matches || []).forEach(function(m) { allMatches.push({ m: m, label: 'Rodada ' + (ri + 1) }); });
      });
    }
    if (Array.isArray(t.groups)) {
      t.groups.forEach(function(g, gi) {
        (g.matches || []).forEach(function(m, mi) { allMatches.push({ m: m, label: window._groupDisplayName(g, gi) + ' - Partida ' + (mi + 1) }); });
      });
    }
    if (Array.isArray(t.rodadas)) {
      t.rodadas.forEach(function(rd, ri) {
        (rd.matches || []).concat(rd.jogos || []).forEach(function(m) { allMatches.push({ m: m, label: 'Rodada ' + (ri + 1) }); });
      });
    }
    if (t.thirdPlaceMatch) allMatches.push({ m: t.thirdPlaceMatch, label: 'Disputa 3º lugar' });
  }
  var rows = [];
  var matchNum = 0;
  allMatches.forEach(function(item) {
    var m = item.m;
    if (!m.p1 && !m.p2) return;
    matchNum++;
    // v4.5.68: nome vivo por uid do slot (m.p1Uid/team1Uids); fallback nome gravado.
    var _rsl = (typeof window._resolveSideLive === 'function') ? window._resolveSideLive : function(_t, s) { return s; };
    var _u1 = (window._slotUids ? window._slotUids(m, 'p1') : (m.p1Uid || m.team1Uids));
    var _u2 = (window._slotUids ? window._slotUids(m, 'p2') : (m.p2Uid || m.team2Uids));
    var _wUid = m.winnerUid || m.winnerUids || ((m.winner && window._matchWinnerSide(m) === 1) ? _u1 : ((m.winner && window._matchWinnerSide(m) === 2) ? _u2 : null));
    rows.push({
      n: matchNum,
      p1: _rsl(t, m.p1 || 'TBD', _u1),
      p2: _rsl(t, m.p2 || 'TBD', _u2),
      score1: (m.scoreP1 != null) ? m.scoreP1 : '',
      score2: (m.scoreP2 != null) ? m.scoreP2 : '',
      winner: m.winner ? _rsl(t, m.winner, _wUid) : '',
      label: item.label,
    });
  });
  return { rows: rows, hasMatches: rows.length > 0 };
}

function _resolveStandingsRows(t) {
  // Padrão do CSV antigo, extraído. Retorna [{cat, rows: [{pos, name,...}]}].
  if (typeof window._computeStandings !== 'function') return [];
  var canonicalPhases = Array.isArray(t.phases) ? t.phases.filter(function(p) { return p && p.kind; }) : [];
  var hasClassification = canonicalPhases.length
    ? canonicalPhases.some(function(p) { return p.kind === 'classification'; })
    : ((window._isLigaFormat ? window._isLigaFormat(t) : false) || t.format === 'Suíço Clássico' || t.classifyFormat === 'swiss' || t.currentStage === 'swiss');
  if (!hasClassification) return [];
  var categories = (t.combinedCategories && t.combinedCategories.length) ? t.combinedCategories : ['default'];
  var out = [];
  categories.forEach(function(cat) {
    var computed = window._computeStandings(t, cat === 'default' ? undefined : cat) || [];
    if (computed.length === 0) return;
    out.push({
      cat: cat === 'default' ? '' : cat,
      rows: computed.map(function(s, i) {
        // v4.5.68: nome vivo por uid da linha de classificação (s.uid); fallback nome.
        var _sName = (typeof window._resolveSideLive === 'function') ? window._resolveSideLive(t, s.name, s.uid) : s.name;
        return { pos: i + 1, name: _sName, points: s.points, wins: s.wins, draws: s.draws || 0, losses: s.losses, pointsDiff: s.pointsDiff, played: s.played };
      }),
    });
  });
  return out;
}

// ─── Print: open dedicated printable page in a new window ────────────────
//
// v1.3.27-beta: window.print() no DOM atual era inútil em qualquer view
// que não fosse o bracket. Agora gera HTML auto-contido com header do
// torneio + inscritos + matches + standings, em paisagem retrato A4.
window._printTournament = function(tournamentId) {
  var t = window._findTournamentById(tournamentId);
  if (!t) {
    if (typeof showNotification === 'function') showNotification('Erro', 'Torneio não encontrado.', 'error');
    return;
  }

  var competitors = _resolveCompetitorRows(t);
  var matchData = _resolveMatchRows(t);
  var standingsData = _resolveStandingsRows(t);

  var esc = function(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  };
  var fmtDate = function(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  };
  var competitorsCount = competitors.length;
  var hasCategories = competitors.some(function(c) { return !!c.category; });

  var html = '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<title>' + esc(t.name || 'Torneio') + ' — scoreplace.app</title>' +
    '<style>' +
      '@page { size: A4 portrait; margin: 14mm; }' +
      'body { font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; color:#1a1a1a; margin:0; padding:0; font-size:10pt; line-height:1.4; }' +
      'h1 { margin:0 0 4px; font-size:18pt; color:#0f172a; }' +
      'h2 { margin:18px 0 8px; font-size:12pt; color:#0f172a; border-bottom:1.5px solid #e5e7eb; padding-bottom:4px; }' +
      '.brand { font-size:9pt; color:#64748b; margin-bottom:14px; }' +
      '.meta { background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; padding:10px 14px; margin-bottom:14px; }' +
      '.meta-row { display:flex; flex-wrap:wrap; gap:8px 24px; font-size:9.5pt; }' +
      '.meta-row b { color:#0f172a; }' +
      'table { width:100%; border-collapse:collapse; margin-bottom:14px; font-size:9.5pt; }' +
      'th, td { padding:6px 8px; border-bottom:1px solid #e5e7eb; text-align:left; }' +
      'th { background:#f1f5f9; color:#334155; font-weight:600; font-size:8.5pt; text-transform:uppercase; letter-spacing:0.3px; }' +
      'tr:nth-child(even) td { background:#fafbfc; }' +
      '.no { width:32px; color:#64748b; font-variant-numeric:tabular-nums; }' +
      '.center { text-align:center; }' +
      '.right { text-align:right; }' +
      '.cat { font-size:8.5pt; color:#475569; }' +
      '.score { font-variant-numeric:tabular-nums; font-weight:600; min-width:24px; }' +
      '.footer { margin-top:24px; padding-top:10px; border-top:1px solid #e5e7eb; font-size:8.5pt; color:#64748b; text-align:center; }' +
      '.section-empty { color:#64748b; font-style:italic; font-size:9.5pt; padding:8px 0; }' +
      '.subhead { font-size:10pt; font-weight:600; color:#0f172a; margin:12px 0 6px; }' +
    '</style>' +
    '</head><body>' +
    '<h1>' + esc(t.name || 'Torneio') + '</h1>' +
    '<div class="brand">scoreplace.app · gerado em ' + fmtDate(new Date().toISOString()) + '</div>' +
    '<div class="meta"><div class="meta-row">' +
      (t.sport ? '<span><b>Esporte:</b> ' + esc(t.sport) + '</span>' : '') +
      (t.format ? '<span><b>Formato:</b> ' + esc(t.format) + '</span>' : '') +
      (t.startDate ? '<span><b>Início:</b> ' + esc(fmtDate(t.startDate)) + '</span>' : '') +
      // v1.6.83: fim do TORNEIO (última fase) — t.endDate cru é só o fim da fase inicial.
      (_tEnd(t) ? '<span><b>Fim:</b> ' + esc(fmtDate(_tEnd(t))) + '</span>' : '') +
      (t.venue ? '<span><b>Local:</b> ' + esc(t.venue) + '</span>' : '') +
      (t.access ? '<span><b>Acesso:</b> ' + esc(t.access) + '</span>' : '') +
      '<span><b>Inscritos:</b> ' + competitorsCount + '</span>' +
    '</div></div>' +

    '<h2>Inscritos (' + competitorsCount + ')</h2>';
  if (competitorsCount === 0) {
    html += '<div class="section-empty">Sem inscritos.</div>';
  } else {
    html += '<table><thead><tr><th class="no">#</th><th>Nome</th>' +
      (hasCategories ? '<th>Categoria</th>' : '') +
      '<th>E-mail</th></tr></thead><tbody>';
    competitors.forEach(function(c, i) {
      html += '<tr><td class="no">' + (i + 1) + '</td>' +
        '<td>' + esc(c.name) + '</td>' +
        (hasCategories ? '<td class="cat">' + esc(c.category) + '</td>' : '') +
        '<td class="cat">' + esc(c.email) + '</td></tr>';
    });
    html += '</tbody></table>';
  }

  if (matchData.hasMatches) {
    html += '<h2>Partidas (' + matchData.rows.length + ')</h2>';
    var lastLabel = '';
    matchData.rows.forEach(function(r, idx) {
      if (r.label !== lastLabel) {
        if (idx > 0) html += '</tbody></table>';
        html += '<div class="subhead">' + esc(r.label) + '</div>';
        html += '<table><thead><tr><th class="no">Jogo</th><th>Jogador 1</th><th class="center">Placar</th><th>Jogador 2</th><th>Vencedor</th></tr></thead><tbody>';
        lastLabel = r.label;
      }
      html += '<tr>' +
        '<td class="no">' + r.n + '</td>' +
        '<td>' + esc(r.p1) + '</td>' +
        '<td class="center score">' + esc(r.score1) + ' × ' + esc(r.score2) + '</td>' +
        '<td>' + esc(r.p2) + '</td>' +
        '<td>' + esc(r.winner) + '</td>' +
      '</tr>';
    });
    html += '</tbody></table>';
  }

  if (standingsData.length > 0) {
    html += '<h2>Classificação</h2>';
    standingsData.forEach(function(catBlock) {
      if (catBlock.cat) html += '<div class="subhead">Categoria: ' + esc(catBlock.cat) + '</div>';
      html += '<table><thead><tr><th class="no">Pos</th><th>Participante</th><th class="right">Pts</th><th class="right">V</th><th class="right">E</th><th class="right">D</th><th class="right">Saldo</th><th class="right">Jogos</th></tr></thead><tbody>';
      catBlock.rows.forEach(function(s) {
        html += '<tr><td class="no">' + s.pos + '</td>' +
          '<td>' + esc(s.name) + '</td>' +
          '<td class="right score">' + s.points + '</td>' +
          '<td class="right">' + s.wins + '</td>' +
          '<td class="right">' + s.draws + '</td>' +
          '<td class="right">' + s.losses + '</td>' +
          '<td class="right">' + s.pointsDiff + '</td>' +
          '<td class="right">' + s.played + '</td></tr>';
      });
      html += '</tbody></table>';
    });
  }

  html += '<div class="footer">scoreplace.app · ' + esc(t.name || 'Torneio') + ' · ' + competitorsCount + ' inscrito' + (competitorsCount === 1 ? '' : 's') +
    (matchData.hasMatches ? ' · ' + matchData.rows.length + ' partida' + (matchData.rows.length === 1 ? '' : 's') : '') +
    '</div></body></html>';

  var win = window.open('', '_blank');
  if (!win) {
    if (typeof showNotification === 'function') showNotification('Pop-up bloqueado', 'Permita pop-ups pra imprimir o torneio.', 'warning');
    return;
  }
  win.document.write(html);
  win.document.close();
  // Espera carregar antes de chamar print() — alguns browsers (Safari) não
  // disparam onload em document.write se chamado muito rápido.
  win.onload = function() { try { win.focus(); win.print(); } catch (e) {} };
  // Fallback: dispara print após 600ms se onload não rolar
  setTimeout(function() { try { win.print(); } catch (e) {} }, 600);
};

// Compat — _printBracket continua funcionando, agora redireciona pro
// novo handler (precisa achar o tournament). Tenta resolver via hash.
window._printBracket = function() {
  var hash = window.location.hash || '';
  var m = hash.match(/#tournaments\/([^/?#]+)|#bracket\/([^/?#]+)|#pre-draw\/([^/?#]+)/);
  var tId = m ? (m[1] || m[2] || m[3]) : null;
  if (tId && typeof window._printTournament === 'function') {
    window._printTournament(tId);
    return;
  }
  // Último fallback — print do DOM atual
  window.print();
};

// Export tournament results as CSV file
//
// v1.3.27-beta: reescrito pra incluir lista de Inscritos sempre (antes
// só matches/standings — o que dava CSV vazio em torneios pré-iniciar).
// Estrutura: bloco Torneio (header + dados) + bloco Inscritos +
// bloco Partidas (se houver) + bloco Classificação (Liga/Suíço).
window._exportTournamentCSV = function(tournamentId) {
    var t = window._findTournamentById(tournamentId);
    if (!t) return;

    var rows = [];

    // ─ Bloco 1: Torneio (header + dados) ─────────────────────────────
    rows.push(['=== TORNEIO ===']);
    rows.push(['Nome', t.name || '']);
    if (t.sport) rows.push(['Esporte', t.sport]);
    if (t.format) rows.push(['Formato', t.format]);
    if (t.startDate) rows.push(['Início', t.startDate]);
    if (_tEnd(t)) rows.push(['Fim', _tEnd(t)]);   // v1.6.83: fim do TORNEIO (última fase)
    if (t.venue) rows.push(['Local', t.venue]);
    if (t.access) rows.push(['Acesso', t.access]);
    // ⛔ NOME, não endereço (LGPD, 25/set/2026): a planilha sai do app e circula por aí.
    var _organizerName = (t.creatorUid && typeof window._displayNameForUid === 'function')
      ? window._displayNameForUid(t.creatorUid, t.organizerName || '') : (t.organizerName || '');
    if (_organizerName) rows.push(['Organizador', _organizerName]);
    rows.push(['Exportado em', new Date().toLocaleString('pt-BR')]);
    rows.push([]);

    // ─ Bloco 2: Inscritos ────────────────────────────────────────────
    var competitors = _resolveCompetitorRows(t);
    rows.push(['=== INSCRITOS (' + competitors.length + ') ===']);
    if (competitors.length === 0) {
      rows.push(['Sem inscritos.']);
    } else {
      var hasCategories = competitors.some(function(c) { return !!c.category; });
      var inscHeader = ['#', 'Nome'];
      if (hasCategories) inscHeader.push('Categoria');
      inscHeader.push('Gênero', 'Habilidade', 'E-mail');
      rows.push(inscHeader);
      competitors.forEach(function(c, i) {
        var row = [i + 1, c.name];
        if (hasCategories) row.push(c.category);
        row.push(c.gender, c.skill, c.email);
        rows.push(row);
      });
    }
    rows.push([]);

    // ─ Bloco 3: Partidas (se houver) ─────────────────────────────────
    var matchData = _resolveMatchRows(t);
    if (matchData.hasMatches) {
      rows.push(['=== PARTIDAS (' + matchData.rows.length + ') ===']);
      rows.push(['Jogo', 'Jogador 1', 'Placar 1', 'Placar 2', 'Jogador 2', 'Vencedor', 'Rodada/Fase']);
      matchData.rows.forEach(function(r) {
        rows.push([r.n, r.p1, r.score1, r.score2, r.p2, r.winner, r.label]);
      });
      rows.push([]);
    }

    // ─ Bloco 4: Classificação (Liga/Suíço) ───────────────────────────
    var standingsData = _resolveStandingsRows(t);
    if (standingsData.length > 0) {
      rows.push(['=== CLASSIFICAÇÃO ===']);
      standingsData.forEach(function(catBlock) {
        if (catBlock.cat) rows.push(['--- Categoria: ' + catBlock.cat + ' ---']);
        rows.push(['Posição', 'Participante', 'Pontos', 'Vitórias', 'Empates', 'Derrotas', 'Saldo', 'Jogos']);
        catBlock.rows.forEach(function(s) {
          rows.push([s.pos, s.name, s.points, s.wins, s.draws, s.losses, s.pointsDiff, s.played]);
        });
        rows.push([]);
      });
    }

    if (competitors.length === 0 && !matchData.hasMatches && standingsData.length === 0) {
      if (typeof showNotification === 'function') showNotification(_t('share.noResults'), _t('share.noResultsMsg'), 'warning');
      return;
    }

    // Generate CSV
    var csvContent = rows.map(function(row) {
        return row.map(function(cell) {
            var str = String(cell === undefined || cell === null ? '' : cell);
            // Escape quotes and wrap in quotes if contains comma/quote/newline
            if (str.indexOf(',') !== -1 || str.indexOf('"') !== -1 || str.indexOf('\n') !== -1) {
                return '"' + str.replace(/"/g, '""') + '"';
            }
            return str;
        }).join(',');
    }).join('\n');

    // Add BOM for UTF-8 support in Excel
    var blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = (t.name || 'torneio').replace(/[^a-zA-Z0-9À-ü\s-]/g, '').replace(/\s+/g, '_') + '_resultados.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    if (typeof showNotification === 'function') showNotification(_t('share.exported'), _t('share.exportedMsg'), 'success');
};

// ─── Calendar export (Google Calendar URL + .ics download) ──────────────────
// Permite qualquer usuário (organizador, participante ou visitante logado)
// adicionar o torneio à agenda em 2 cliques. Evita que o usuário precise
// copiar data/hora/local manualmente — reduz fricção de "vou me esquecer".
//
// Estratégia: picker com 3 opções (Google Calendar, Apple/Outlook via .ics,
// Outlook Web). Evita o pior caso — browser sem detecção de default calendar.

// Formata Date como ICS UTC: YYYYMMDDTHHMMSSZ
function _icsFormatDate(d) {
  var pad = function(n) { return String(n).padStart(2, '0'); };
  return d.getUTCFullYear() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) + 'T' +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) + 'Z';
}

// Escapa caracteres especiais do formato iCalendar: vírgula, ponto-e-vírgula,
// barra invertida, quebra de linha. RFC 5545 §3.3.11.
function _icsEscape(s) {
  return String(s || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '');
}

function _tournamentCalendarPayload(t) {
  // Resolve start/end. Se endDate ausente, assume startDate + 4h (ball-park).
  // v1.6.83: o fim vem da ÚLTIMA fase — o evento na agenda tem que cobrir o torneio inteiro.
  var startRaw = t.startDate;
  var endRaw = _tEnd(t);
  if (!startRaw) return null;
  var start = new Date(startRaw);
  if (isNaN(start.getTime())) return null;
  var end = endRaw ? new Date(endRaw) : null;
  if (!end || isNaN(end.getTime())) {
    end = new Date(start.getTime() + 4 * 3600 * 1000);
  }
  // Se o usuário não deu hora explícita (só data), startRaw é "2026-04-25"
  // sem T; nesse caso o Date vira meia-noite UTC. Pra não virar evento
  // cruzando dias por fuso, setamos 09:00 local como default.
  if (startRaw && startRaw.indexOf('T') === -1) {
    start = new Date(startRaw + 'T09:00:00');
    end = new Date(start.getTime() + 4 * 3600 * 1000);
  }
  var title = '🏆 ' + (t.name || 'Torneio');
  var sport = t.sport ? window._safeHtml(t.sport) : '';
  var format = (window._formatLabel ? window._formatLabel(t) : t.format) || '';
  var venue = t.venue || t.venueName || '';
  var addr = t.venueAddress || '';
  var loc = venue && addr ? (venue + ' — ' + addr) : (venue || addr || '');
  var url = window._tournamentUrl ? window._tournamentUrl(t.id) : ('https://scoreplace.app/#tournaments/' + t.id);
  var desc = 'Torneio no scoreplace.app\n\n' +
             (sport ? 'Modalidade: ' + sport + '\n' : '') +
             (format ? 'Formato: ' + format + '\n' : '') +
             '\nAcompanhe e lance resultados em:\n' + url;
  return { title: title, start: start, end: end, location: loc, description: desc, url: url };
}

// Google Calendar URL — abre em nova aba, pré-preenche tudo.
function _googleCalendarUrl(payload) {
  var dates = _icsFormatDate(payload.start) + '/' + _icsFormatDate(payload.end);
  var params = new URLSearchParams({
    action: 'TEMPLATE',
    text: payload.title,
    dates: dates,
    details: payload.description,
    location: payload.location || ''
  });
  return 'https://calendar.google.com/calendar/render?' + params.toString();
}

// Outlook Web URL — similar à do Google, útil pra usuários de Microsoft.
function _outlookCalendarUrl(payload) {
  var params = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: payload.title,
    startdt: payload.start.toISOString(),
    enddt: payload.end.toISOString(),
    body: payload.description,
    location: payload.location || ''
  });
  return 'https://outlook.live.com/calendar/0/deeplink/compose?' + params.toString();
}

// ICS blob download — Apple Calendar (iOS/macOS), Outlook desktop, Thunderbird.
function _icsDownload(payload, filename) {
  var lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//scoreplace.app//Tournament//PT',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:tournament-' + Date.now() + '@scoreplace.app',
    'DTSTAMP:' + _icsFormatDate(new Date()),
    'DTSTART:' + _icsFormatDate(payload.start),
    'DTEND:' + _icsFormatDate(payload.end),
    'SUMMARY:' + _icsEscape(payload.title),
    'DESCRIPTION:' + _icsEscape(payload.description),
    'LOCATION:' + _icsEscape(payload.location),
    'URL:' + payload.url,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
  var blob = new Blob([lines], { type: 'text/calendar;charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Picker overlay — 3 opções. Se o torneio não tem startDate, avisa e sai.
window._tournamentAddToCalendar = function(tournamentId) {
  var t = window._findTournamentById(tournamentId); // já cobre tournaments + publicDiscovery
  if (!t) return;
  var payload = _tournamentCalendarPayload(t);
  if (!payload) {
    if (typeof showNotification === 'function') {
      showNotification('Sem data definida', 'Defina a data de início do torneio antes de adicionar à agenda.', 'warning');
    }
    return;
  }
  var _safe = window._safeHtml || function(s) { return String(s || ''); };
  var prev = document.getElementById('cal-picker-overlay');
  if (prev) prev.remove();
  var overlay = document.createElement('div');
  overlay.id = 'cal-picker-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:10020;display:flex;align-items:center;justify-content:center;padding:16px;';
  var safeFilename = (t.name || 'torneio').replace(/[^a-zA-Z0-9À-ü\s-]/g, '').replace(/\s+/g, '_') + '.ics';
  // Guardamos o payload numa var global temporária pra que os handlers do
  // overlay consigam acessar sem serializar tudo em onclick string.
  window._calPendingPayload = payload;
  window._calPendingFilename = safeFilename;
  overlay.innerHTML =
    '<div style="background:var(--bg-card);border:1px solid var(--border-color);border-radius:14px;padding:22px;max-width:440px;width:100%;text-align:center;">' +
      '<div style="font-size:2rem;margin-bottom:8px;">📅</div>' +
      '<div style="font-weight:800;color:var(--text-bright);font-size:1.05rem;margin-bottom:6px;">Adicionar à agenda</div>' +
      '<div style="color:var(--text-muted);font-size:0.82rem;margin-bottom:16px;">' + _safe(t.name || 'Torneio') + '</div>' +
      '<div style="display:flex;flex-direction:column;gap:8px;">' +
        '<button class="btn hover-lift" onclick="window._calPick(\'google\')" style="background:#4285f4;color:#fff;border:none;font-weight:700;padding:10px 16px;border-radius:10px;">🟦 Google Calendar</button>' +
        '<button class="btn hover-lift" onclick="window._calPick(\'outlook\')" style="background:#0078d4;color:#fff;border:none;font-weight:700;padding:10px 16px;border-radius:10px;">🔷 Outlook.com</button>' +
        '<button class="btn hover-lift" onclick="window._calPick(\'ics\')" style="background:#6366f1;color:#fff;border:none;font-weight:700;padding:10px 16px;border-radius:10px;">📄 Apple/Outlook (.ics)</button>' +
      '</div>' +
      '<button class="btn btn-secondary btn-sm" onclick="document.getElementById(\'cal-picker-overlay\').remove()" style="margin-top:14px;">Cancelar</button>' +
    '</div>';
  overlay.addEventListener('click', function(ev) { if (ev.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
};

window._calPick = function(kind) {
  var payload = window._calPendingPayload;
  var filename = window._calPendingFilename;
  if (!payload) return;
  var ov = document.getElementById('cal-picker-overlay');
  if (ov) ov.remove();
  if (kind === 'google') {
    window._openExternalUrl(_googleCalendarUrl(payload));
  } else if (kind === 'outlook') {
    window._openExternalUrl(_outlookCalendarUrl(payload));
  } else if (kind === 'ics') {
    _icsDownload(payload, filename || 'torneio.ics');
    if (typeof showNotification === 'function') showNotification('Arquivo gerado', 'Abra o .ics pra importar na sua agenda.', 'success');
  }
  window._calPendingPayload = null;
  window._calPendingFilename = null;
};
