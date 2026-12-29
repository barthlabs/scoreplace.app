/* tabela de cor ausente (teste headless) => devolve a cor crua, como antes da 2.0.94 */
if (typeof window !== 'undefined' && !window._spCor) window._spCor = function (c) { return c; };
// scoreplace.app — Árbitros do Torneio
// v1.6.7-beta
// Página #arbitros/<tId>: gestão de árbitros do torneio pelo organizador.
// Três seções: Confirmados (teal) · Convidados (amber) · Disponíveis (indigo)
//
// Schema em Firestore:
//   t.arbitros = [{ uid, name, photoURL, status: 'confirmed'|'invited', invitedAt, confirmedAt }]
//   users.refereeSports = ['Beach Tennis', ...] (array-contains query)
//   users.canRefereeBySport = { 'Beach Tennis': true } (granular)
//
// Regras:
// - Organizador convida → status 'invited'
// - Árbitro aceita (via notificação/botão) → status 'confirmed'
// - Organizador remove → entry removida

(function() {
  'use strict';

  // ─── Avatar helper ───────────────────────────────────────────────────────────
  function _arbAvatar(name, photoURL, size) {
    size = size || 38;
    var isReal = photoURL && photoURL.indexOf('dicebear.com') === -1;
    if (isReal) {
      return '<img src="' + window._safeHtml(photoURL) + '" alt="" '
        + 'style="width:' + size + 'px;height:' + size + 'px;border-radius:50%;object-fit:cover;flex-shrink:0;" '
        + 'onerror="this.style.display=\'none\';this.nextSibling.style.display=\'flex\'">'
        + '<div style="display:none;width:' + size + 'px;height:' + size + 'px;border-radius:50%;'
        + 'background:linear-gradient(135deg,#0d9488,#0891b2);color:#fff;font-size:' + Math.floor(size * 0.38) + 'px;'
        + 'font-weight:700;align-items:center;justify-content:center;flex-shrink:0;">'
        + window._safeHtml(_initials2(name)) + '</div>';
    }
    return '<div style="width:' + size + 'px;height:' + size + 'px;border-radius:50%;'
      + 'background:linear-gradient(135deg,#0d9488,#0891b2);color:#fff;font-size:' + Math.floor(size * 0.38) + 'px;'
      + 'font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0;">'
      + window._safeHtml(_initials2(name)) + '</div>';
  }

  function _initials2(name) {
    if (!name) return '?';
    var parts = String(name).trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return String(name).trim().substring(0, 2).toUpperCase();
  }

  // ─── Person card ────────────────────────────────────────────────────────────
  // status: 'confirmed' | 'invited' | 'available'
  function _arbCard(person, tId, status) {
    var name = person.name || person.displayName || 'Árbitro';
    var uid  = person.uid || '';
    var safe = window._safeHtml;
    var safeUid = String(uid).replace(/'/g, "\\'");
    var safeTid = String(tId).replace(/'/g, "\\'");

    // Sport badges
    var sportBadges = '';
    if (Array.isArray(person.refereeSports) && person.refereeSports.length > 0) {
      sportBadges = person.refereeSports.map(function(s) {
        return '<span class="sp-referee-sport">' + safe(s) + '</span>';
      }).join('');
    }

    // City / location label
    var locLabel = '';
    if (person.city) {
      locLabel = '<span style="font-size:0.65rem;color:var(--text-muted);">📍 ' + safe(person.city) + '</span>';
    } else if (typeof person._distKm === 'number') {
      locLabel = '<span style="font-size:0.65rem;color:var(--text-muted);">~' + Math.round(person._distKm) + ' km</span>';
    }

    // Action button
    var actionBtn = '';
    if (status === 'confirmed') {
      actionBtn = '<button class="btn btn-sm" style="font-size:0.7rem;padding:5px 10px;background:rgba(239,68,68,0.1);'
        + 'color:var(--sp-c-f87171,#f87171);border:1px solid rgba(239,68,68,0.3);border-radius:8px;" '
        + 'onclick="event.stopPropagation();window._arbitrosRemove(\'' + safeUid + '\',\'' + safeTid + '\')" '
        + 'title="Remover árbitro">✕ Remover</button>';
    } else if (status === 'invited') {
      actionBtn = '<button class="btn btn-sm" style="font-size:0.7rem;padding:5px 10px;background:rgba(239,68,68,0.1);'
        + 'color:var(--sp-c-f87171,#f87171);border:1px solid rgba(239,68,68,0.3);border-radius:8px;" '
        + 'onclick="event.stopPropagation();window._arbitrosRemove(\'' + safeUid + '\',\'' + safeTid + '\')" '
        + 'title="Cancelar convite">✕ Cancelar</button>';
    } else if (status === 'available') {
      var isSelf = (window.AppStore && window.AppStore.currentUser && window.AppStore.currentUser.uid === uid);
      if (isSelf) {
        // Organizador se auto-confirma diretamente — sem fluxo de convite
        actionBtn = '<button class="btn btn-sm sp-referee-action" '
          + 'onclick="event.stopPropagation();window._arbitrosSelfConfirm(\'' + safeUid + '\',\'' + safeTid + '\')" '
          + 'title="Confirmar como árbitro deste torneio">✓ Arbitrarei</button>';
      } else {
        actionBtn = '<button class="btn btn-sm sp-referee-action sp-referee-action-invite" '
          + 'onclick="event.stopPropagation();window._arbitrosInvite(\'' + safeUid + '\',\'' + safeTid + '\')" '
          + 'title="Convidar para arbitrar">+ Convidar</button>';
      }
    }

    return '<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;'
      + 'background:var(--bg-card);border:1px solid var(--border-color);margin-bottom:6px;">'
      + _arbAvatar(name, person.photoURL, 38)
      + '<div style="flex:1;min-width:0;">'
        + '<div style="font-size:0.85rem;font-weight:600;color:var(--text-bright);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + safe(name) + '</div>'
        + '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:2px;">'
          + locLabel
          + sportBadges
        + '</div>'
      + '</div>'
      + '<div style="flex-shrink:0;">' + actionBtn + '</div>'
    + '</div>';
  }

  // ─── Section renderer ───────────────────────────────────────────────────────
  function _arbSection(title, icon, tone, cards) {
    if (cards.length === 0) {
      return '<div class="sp-referee-section sp-referee-section-' + tone + '">'
        + '<div class="sp-referee-section-title">' + icon + ' ' + window._safeHtml(title) + '</div>'
        + '<div style="font-size:0.8rem;color:var(--text-muted);padding:8px 0;">Nenhum árbitro aqui ainda.</div>'
      + '</div>';
    }
    return '<div class="sp-referee-section sp-referee-section-' + tone + '">'
      + '<div class="sp-referee-section-title">' + icon + ' ' + window._safeHtml(title) + ' <span>(' + cards.length + ')</span></div>'
      + cards.join('')
    + '</div>';
  }

  // ─── Render page ────────────────────────────────────────────────────────────
  window.renderArbitrosPage = function(container, tId) {
    var cu = window.AppStore && window.AppStore.currentUser;
    if (!cu) {
      container.innerHTML = window._renderBackHeader({ href: '#tournaments/' + tId }) +
        '<div class="card" style="padding:2rem;text-align:center;"><p style="color:var(--text-muted);">Faça login para acessar esta página.</p></div>';
      return;
    }

    // Skeleton while loading
    container.innerHTML =
      window._renderBackHeader({ href: '#tournaments/' + tId, label: 'Torneio' }) +
      '<div style="max-width:800px;margin:0 auto;padding:0 0 32px;">' +
        '<h2 style="font-size:1.3rem;font-weight:700;margin-bottom:4px;color:var(--text-bright);">🧑‍⚖️ Árbitros</h2>' +
        '<p style="font-size:0.78rem;color:var(--text-muted);margin-bottom:1.5rem;">Gerencie os árbitros do torneio — convide e confirme árbitros disponíveis.</p>' +
        '<div id="arbitros-content"><div style="text-align:center;padding:40px 0;color:var(--text-muted);font-size:0.85rem;">Carregando árbitros…</div></div>' +
      '</div>';

    var content = container.querySelector('#arbitros-content');
    var routeHash = window.location.hash;
    var routeEpoch = window._spRouteEpoch;
    var actorUid = cu.uid;
    function visitIsCurrent() {
      return window.location.hash === routeHash && window._spRouteEpoch === routeEpoch &&
        window.AppStore?.currentUser?.uid === actorUid &&
        container.querySelector('#arbitros-content') === content;
    }

    var db = window.FirestoreDB && window.FirestoreDB.db;
    if (!db) {
      content.innerHTML =
        '<div style="color:var(--sp-c-f87171,#f87171);font-size:0.85rem;">Banco de dados indisponível.</div>';
      return;
    }

    // Fetch tournament
    window.FirestoreDB._tRef(tId).get({ source: 'server' })
      .then(function(doc) {
        if (!visitIsCurrent()) return;
        if (!doc.exists) throw new Error('Torneio não encontrado');
        var t = Object.assign({ id: doc.id }, doc.data());

        // Check organizer
        /* ⛔ A QUEDA ESCRITA À MÃO SAIU (24/set/2026). Ela repetia, com MENOS verificação
         * (sem co-organizador, sem dono do sandbox), a regra que já existe — e só se
         * ativaria se o `store.js` não tivesse carregado, isto é, com o app quebrado.
         * Conceder poder de organizador com verificação reduzida justamente nesse estado é o
         * lado errado do erro. Sem a porta, o acesso a esta tela é NEGADO. */
        var isOrg = window._souOrganizador(t);
        if (!isOrg) {
          content.innerHTML =
            '<div style="color:var(--sp-c-f87171,#f87171);font-size:0.85rem;">Somente o organizador pode gerenciar árbitros.</div>';
          return;
        }

        var sport  = t.sport || '';
        // Current arbitros array
        var arbitros = Array.isArray(t.arbitros) ? t.arbitros : [];
        var confirmedUids = {};
        var invitedUids   = {};
        arbitros.forEach(function(a) {
          if (a.status === 'confirmed') confirmedUids[a.uid] = a;
          else invitedUids[a.uid] = a;
        });

        /* ⛔ SEM A MARCA DE ÁRBITRO, NINGUÉM É LISTADO — e isto conserta duas coisas de uma vez.
         * MEDIDO em 13/set/2026: **0 de 279 perfis** têm `refereeSports`. Com esporte, a
         * consulta já voltava vazia; SEM esporte ela caía no `.limit(80)` e listava **80
         * pessoas quaisquer** como "árbitros disponíveis" — uma lista FALSA — baixando a
         * ficha INTEIRA das 80, inclusive contato e localização precisa. A consulta agora usa
         * somente o espelho `usersPublic`, que contém a marca de arbitragem e a cidade.
         * ⭐ Exigir a marca sempre tira a lista falsa E o download no mesmo gesto. A tela
         * passa a dizer honestamente que não há árbitro cadastrado, que é o estado real.
         * ⚠️ Sem esporte definido o torneio não filtra por modalidade, mas ainda exige a
         * marca: `orderBy(refereeSports)` devolve só quem TEM o campo. */
        var refQuery = sport
          ? db.collection(window._COLECAO_PERFIL_PUBLICO || 'usersPublic').where('refereeSports', 'array-contains', sport)
          : db.collection(window._COLECAO_PERFIL_PUBLICO || 'usersPublic').orderBy('refereeSports');   // só quem TEM a marca
        return refQuery.limit(80).get({ source: 'server' }).then(function(snap) {
          if (!visitIsCurrent()) return;
          var available = [];
          snap.forEach(function(d) {
            var u = Object.assign({ uid: d.id }, d.data());
            var uid = u.uid || d.id;
            // Skip already confirmed/invited (but NOT self — organizer can arbitrate own tournament)
            if (confirmedUids[uid] || invitedUids[uid]) return;
            available.push(u);
          });

          // Sem coordenadas privadas: ordenação estável pelo nome público.
          available.sort(function(a, b) {
            return String(a.displayName || a.name || '').localeCompare(String(b.displayName || b.name || ''), 'pt-BR');
          });

          // Build confirmed/invited cards using t.arbitros data enriched by Firestore
          var confirmedList = arbitros.filter(function(a) { return a.status === 'confirmed'; });
          var invitedList   = arbitros.filter(function(a) { return a.status === 'invited'; });

          var confirmedCards = confirmedList.map(function(a) { return _arbCard(a, tId, 'confirmed'); });
          var invitedCards   = invitedList.map(function(a)   { return _arbCard(a, tId, 'invited');   });
          var availableCards = available.map(function(a)     { return _arbCard(a, tId, 'available'); });

          var html =
            _arbSection('Confirmados', '✅', 'confirmed', confirmedCards) +
            _arbSection('Convidados',  '⏳', 'invited', invitedCards)  +
            _arbSection('Disponíveis' + (sport ? ' em ' + sport : ''), '🔍', 'available', availableCards);

          content.innerHTML = html;
        });
      })
      .catch(function(err) {
        if (visitIsCurrent()) content.innerHTML = '<div style="color:var(--sp-c-f87171,#f87171);font-size:0.85rem;">Erro ao carregar: ' + window._safeHtml(String(err.message || err)) + '</div>';
      });
  };

  // ─── Intenções de arbitragem: a Function é a única escritora do torneio ───
  function _refreshArbitros(tId) {
    // Esta rotina também é chamada pelo convite na ficha do torneio. Não
    // substitua a ficha inteira pela página de arbitragem após o envio.
    var parts = String(window.location.hash || '').split('/');
    if (parts[0] !== '#arbitros' || (parts[1] || '').split('?')[0] !== String(tId)) return;
    if (typeof window.renderArbitrosPage !== 'function') return;
    var view = document.getElementById('view-container');
    if (view) window.renderArbitrosPage(view, tId);
  }

  function _callArbitro(action, uid, tId, title, message) {
    if (!uid || !tId) return;
    var db = window.FirestoreDB;
    if (!db || typeof db.manageTournamentReferee !== 'function') {
      if (typeof window.showNotification === 'function') {
        window.showNotification('Erro', 'Serviço de arbitragem indisponível.', 'error');
      }
      return;
    }
    var actorUid = window.AppStore?.currentUser?.uid;
    var routeHash = window.location.hash;
    var routeEpoch = window._spRouteEpoch;
    var fromNotifications = String(routeHash || '').split('/')[0] === '#notifications';
    return db.manageTournamentReferee(tId, action, uid)
      .then(function(result) {
        if (window.AppStore?.currentUser?.uid !== actorUid) return result;
        if (result && result.notFound) {
          if (typeof window.showNotification === 'function') window.showNotification('Convite indisponível', 'Este convite não está mais disponível.', 'error');
        } else if (result && result.changed === false) {
          if (typeof window.showNotification === 'function') window.showNotification('Sem alteração', 'Este convite já foi respondido.', 'info');
        } else if (typeof window.showNotification === 'function') {
          window.showNotification(title, message, 'success');
        }
        if (window.location.hash !== routeHash || window._spRouteEpoch !== routeEpoch) return result;
        if (fromNotifications && typeof window.renderNotifications === 'function') {
          var view = document.getElementById('view-container');
          if (view) window.renderNotifications(view);
        } else {
          _refreshArbitros(tId);
        }
        return result;
      })
      .catch(function(err) {
        if (window.AppStore?.currentUser?.uid === actorUid && typeof window.showNotification === 'function') {
          window.showNotification('Erro', String(err.message || err), 'error');
        }
        return { error: true };
      });
  }

  window._arbitrosInvite = function(uid, tId) {
    return _callArbitro('invite', uid, tId, 'Convite enviado', 'O convite de arbitragem foi enviado com sucesso.');
  };

  window._arbitrosSelfConfirm = function(uid, tId) {
    var current = window.AppStore && window.AppStore.currentUser;
    if (!current || !current.uid) return;
    // O UID exibido não é autoridade: a Function usa o UID autenticado para confirmar a si.
    return _callArbitro('self-confirm', current.uid, tId, 'Árbitro confirmado', 'Você está confirmado como árbitro deste torneio.');
  };

  window._arbitrosDecline = function(uid, tId) {
    var current = window.AppStore && window.AppStore.currentUser;
    if (!current || !current.uid) return;
    return _callArbitro('decline', current.uid, tId, 'Convite recusado', 'Você recusou o convite de arbitragem.');
  };

  window._arbitrosRemove = function(uid, tId) {
    _callArbitro('remove', uid, tId, 'Árbitro removido', 'Árbitro removido do torneio.');
  };

})();
