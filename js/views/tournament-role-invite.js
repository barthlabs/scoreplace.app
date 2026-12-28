(function () {
  'use strict';
  var pending = null;

  function viewerUid() { return window.AppStore?.currentUser?.uid || ''; }
  function safe(value) { try { return decodeURIComponent(String(value || '')); } catch (_) { return ''; } }
  function status(container, value) {
    var node = container.querySelector('#sp-role-invite-page [data-role-status]');
    if (node) node.textContent = value;
  }
  function showClaimed(container, tournamentId) {
    status(container, 'Acesso ativado.');
    var target = container.querySelector('#sp-role-invite-page [data-role-result]');
    if (!target) return;
    var link = document.createElement('a');
    link.className = 'btn btn-primary';
    link.textContent = 'Abrir torneio';
    link.href = '#tournaments/' + encodeURIComponent(tournamentId);
    target.replaceChildren(link);
  }

  window.addEventListener('hashchange', function () {
    if (String(location.hash || '').indexOf('#role-invite/') !== 0) pending = null;
  });
  window.renderTeamEmailInvitePage = function (container, rawId, rawToken) {
    var inviteId = safe(rawId), token = safe(rawToken), uid = viewerUid();
    var current = pending && pending.inviteId === inviteId &&
      (!pending.uid || !uid || pending.uid === uid) ? pending : null;
    if (/^[a-f0-9]{64}$/.test(token) &&
        (!current || (!current.tournamentId && current.token !== token))) {
      current = pending = { inviteId: inviteId, token: token, busy: false };
    }
    container.innerHTML = '<main id="sp-role-invite-page" class="sp-claim-page">' +
      '<h1>Convite para a equipe do torneio</h1>' +
      (!uid
        ? '<p>Entre ou crie sua conta com o e-mail ou telefone que recebeu o convite. Confirme esse contato para ativar o acesso.</p>' +
          '<button type="button" class="btn btn-primary" data-role-login>Entrar ou criar conta</button>'
        : '<p data-role-status>' + (current ? 'Conferindo convite…' : 'Reabra o link recebido por e-mail.') + '</p>' +
          '<div data-role-result></div>') + '</main>';
    if (typeof window._reflowChrome === 'function') window._reflowChrome();
    var login = container.querySelector('[data-role-login]');
    if (login) login.addEventListener('click', function () { if (typeof openModal === 'function') openModal('modal-login'); });
    if (!uid || !current || current.busy) return;
    if (current.tournamentId) {
      showClaimed(container, current.tournamentId);
      return;
    }
    if (typeof window._callCF !== 'function') { status(container, 'Servidor indisponível.'); return; }
    current.uid = uid;
    current.busy = true;
    function isCurrent() {
      return pending === current && viewerUid() === uid && !!container.querySelector('#sp-role-invite-page');
    }
    window._callCF('claimTeamInvite', { inviteId: current.inviteId, token: current.token }, 'Entre para abrir o convite.')
      .then(function (response) {
        if (!isCurrent()) return;
        var result = response && response.data;
        if (!result || !result.ok || !result.tournamentId) throw new Error('Convite indisponível.');
        current.tournamentId = result.tournamentId;
        current.token = '';
        history.replaceState(null, '', location.pathname + location.search + '#role-invite/' + encodeURIComponent(inviteId));
        showClaimed(container, current.tournamentId);
      }).catch(function (error) {
        if (isCurrent()) status(container, error && error.message ? error.message : 'Não foi possível abrir o convite.');
      }).finally(function () { current.busy = false; });
  };
})();
