window._syncDesignProfileBadge = function (user = window.AppStore?.currentUser) {
  const badge = document.querySelector('[data-ds-profile-avatar]');
  if (!badge) return;

  const name = user && (user.displayName || window._friendlyUserName?.(user));
  const initial = String(name || '').match(/\p{L}/u)?.[0]?.toLocaleUpperCase('pt-BR');
  badge.firstElementChild.textContent = initial || '?';

  let photo = '';
  const source = typeof user?.photoURL === 'string' ? user.photoURL.trim() : '';
  if (/^data:image\/(?:avif|gif|jpeg|png|webp);base64,/i.test(source)) {
    photo = source;
  } else if (source) {
    try {
      const url = new URL(source);
      const isGenerated = /(?:^|\.)dicebear\.com$/i.test(url.hostname) ||
        (user.hasGooglePhotoReal === false && /(?:^|\.)googleusercontent\.com$/i.test(url.hostname));
      if (url.protocol === 'https:' && !url.username && !url.password && !isGenerated) photo = url.href;
    } catch (_) { /* A inicial cobre fotos sem uma URL válida. */ }
  }

  const uid = user?.uid || '';
  const previous = badge.querySelector('img');
  if (!photo || badge.dataset.uid !== uid || previous?.getAttribute('src') !== photo) {
    previous?.remove();
    if (photo) {
      const image = document.createElement('img');
      image.alt = '';
      image.hidden = true;
      image.addEventListener('load', () => { image.hidden = false; }, { once: true });
      image.addEventListener('error', () => { image.hidden = true; }, { once: true });
      image.src = photo;
      badge.append(image);
    }
  }
  badge.dataset.uid = uid;
};

// Navegação principal conforme design-system-scoreplace/NAVIGATION.md.
window._syncDesignNavigation = function () {
  var nav = document.getElementById('sp-design-nav');
  if (!nav || !document.body) return;
  var view = (window.location.hash || '#dashboard').slice(1).split(/[/?]/)[0];
  var signedIn = !!(window.AppStore && window.AppStore.currentUser);
  nav.hidden = !signedIn;
  document.body.classList.toggle('sp-ds-navigation', signedIn);
  window._syncDesignProfileBadge();
  var section = ['explore','tournaments','todos-torneios','todas-pessoas','venues','my-venues','place'].indexOf(view) >= 0 ? 'explore' :
    view === 'help' ? 'help' : view === 'notifications' ? 'notifications' : view === 'profile' ? 'profile' : (view === 'dashboard' || view === 'meus-torneios') ? 'dashboard' : '';
  nav.querySelectorAll('[data-ds-route]').forEach(function (link) {
    if (link.dataset.dsRoute === section) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (signedIn && typeof window._closeHamburger === 'function' &&
      document.body.classList.contains('hamburger-open')) window._closeHamburger();
};
// Retomar o Início sem herdar a posição da rolagem anterior.
(() => {
  const portrait = window.matchMedia?.('(orientation: portrait)');
  const compact = window.matchMedia?.('(orientation: portrait) and (max-width: 767px), (orientation: landscape) and (max-height: 500px)');
  let frame;
  function restoreHomeTop() {
    const home = document.querySelector('#view-container > .sp-home-hero');
    const mobile = document.documentElement.matches('.sp-native, .sp-ios-pwa') ||
      window.matchMedia?.('(pointer: coarse)').matches;
    if (!home || !(compact?.matches || mobile) || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const route = (window.location.hash || '#dashboard').split(/[/?]/)[0];
      if (!['#', '#dashboard'].includes(route) || window.visualViewport?.scale > 1.01 ||
          document.querySelector('#casual-match-overlay, #live-scoring-overlay')) return;
      const view = document.getElementById('view-container');
      if (!view?.querySelector(':scope > .sp-home-hero')) return;
      window._reflowChrome?.();
      view.scrollTo({ top: 0, behavior: 'instant' });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  }
  portrait?.addEventListener?.('change', restoreHomeTop);
  window.addEventListener?.('pageshow', restoreHomeTop);
  document.addEventListener?.('visibilitychange', () => {
    if (document.visibilityState === 'visible') restoreHomeTop();
  });
})();

window._openTournamentRouteId = function (hash) {
  var parts = String(hash || '').replace(/^#/, '').split(/[/?]/);
  return ['tournament', 'tournaments', 'bracket', 'participants', 'rules', 'analise', 'categorias'].includes(parts[0])
    ? parts[1] || null : null;
};

function initRouter(initialDocumentBoot) {
  // Disable browser scroll restoration — we manage scroll ourselves. Without
  // this, bfcache + hashchange combinations let the browser repopulate scrollY
  // AFTER our jump-to-top runs, leaving Voltar looking broken.
  try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch(e) {}

  const links = document.querySelectorAll('.nav-link');
  // v1.0.42-beta: var (não const) pra permitir re-fetch defensivo no handleRoute
  // se elemento #view-container não existe no boot inicial (race rara em
  // iOS Chrome Mobile reportada via Sentry).
  var viewContainer = document.getElementById('view-container');

  // Restore invited IDs from sessionStorage (survives page reloads)
  try {
    var saved = sessionStorage.getItem('_invitedTournamentIds');
    if (saved && window.AppStore) {
      var ids = JSON.parse(saved);
      ids.forEach(function(id) {
        if (window.AppStore._invitedTournamentIds.indexOf(id) === -1) {
          window.AppStore._invitedTournamentIds.push(id);
        }
      });
    }
  } catch(e) {}

  // Detecta prerender estático no DOM (gerado por tools/prerender-landing.js).
  // Se presente E primeira rota for landing-eligible (logged-out, dashboard),
  // pulamos o re-render pra evitar flicker prerendered → blank → re-render.
  // Marcado como "consumido" após a primeira rota — qualquer navegação
  // subsequente segue o flow normal (innerHTML limpo + render).
  var _hasPrerender = false;
  try {
    var vcInit = document.getElementById('view-container');
    _hasPrerender = !!(vcInit && vcInit.innerHTML.indexOf('prerender:start') !== -1);
  } catch (e) {}
  var _firstRoute = true;

  // Camadas fixas da chave são criadas fora do trilho horizontal para acompanhar
  // a rolagem vertical. Antes de qualquer nova rota, removemos as anteriores:
  // assim uma navegação ou um re-render não deixa portal órfão sobre a tela nova.
  const cleanupBracketRoundHeadingPortals = () => {
    const portals = document.querySelectorAll('[data-bracket-round-heading-portal]');
    for (let i = portals.length - 1; i >= 0; i--) {
      if (portals[i].parentNode) portals[i].parentNode.removeChild(portals[i]);
    }
  };

  const handleRoute = () => {
    cleanupBracketRoundHeadingPortals();
    const hash = window.location.hash || '#dashboard';
    // Selo de diagnóstico do sorteio (SANDBOX) não pode sobreviver à troca de tela — ele só
    // se auto-removia no próximo _dtrace, então ficava por cima da dashboard. Ver store.js.
    try { if (typeof window._syncDrawTraceBadge === 'function') window._syncDrawTraceBadge(); } catch (e) {}
    const hashPath = hash.substring(1);
    const parts = hashPath.split('/');
    const view = parts[0];
    window._syncDesignNavigation();
    const param = parts[1] || null;

    // --- Preserve ?ref= invite referrer (hash OU query string) ---
    // O convite do APP gera `…/?ref=UID` (ref na query, sem hash); o convite de
    // TORNEIO gera `#tournaments/id?ref=UID` (ref no hash). Ler os DOIS — antes
    // só o hash era lido, então o convite do app nunca criava a amizade.
    var _refMatch = hash.match(/[?&]ref=([^&]+)/);
    if (!_refMatch && window.location.search) _refMatch = window.location.search.match(/[?&]ref=([^&]+)/);
    if (_refMatch) {
      try {
        var _refUidVal = decodeURIComponent(_refMatch[1]);
        var _cuRef = window.AppStore && window.AppStore.currentUser;
        if (_cuRef && _cuRef.uid && typeof window._autoFriendOnInvite === 'function') {
          // já logado: cria a amizade na hora (não passa pelo login pós-convite)
          try { window._autoFriendOnInvite(_refUidVal, _cuRef); } catch(e) {}
        } else {
          // ainda não logado: guarda pro consumo pós-login (auth.js)
          sessionStorage.setItem('_inviteRefUid', _refUidVal);
        }
      } catch(e) {}
    }
    // Clean param from query string if present
    var cleanParam = param ? param.split('?')[0] : null;

    // Cada abertura recebe uma época. Retornos assíncronos de uma tela que o
    // usuário já deixou não podem escrever por cima do destino atual, nem esconder
    // o loader pertencente ao destino novo.
    var _routeRequestKey = (view === 'claim-registration' ? '#claim-registration/' + (cleanParam || '') : hash) +
      '|' + ((window.AppStore && window.AppStore.currentUser) ? '1' : '0');
    if (window._spRouteRequestKey !== _routeRequestKey) {
      window._spRouteRequestKey = _routeRequestKey;
      window._spRouteEpoch = (window._spRouteEpoch || 0) + 1;
    }
    var _routeEpoch = window._spRouteEpoch || 0;
    var _routeIsCurrent = function () {
      return window._spRouteEpoch === _routeEpoch &&
        window._spRouteRequestKey === _routeRequestKey &&
        String(window.location.hash || '#dashboard') === String(hash);
    };

    // --- Track invited tournament IDs for visibility (memory + sessionStorage) ---
    if (view === 'tournaments' && cleanParam && window.AppStore) {
      if (window.AppStore._invitedTournamentIds.indexOf(cleanParam) === -1) {
        window.AppStore._invitedTournamentIds.push(cleanParam);
      }
      try {
        sessionStorage.setItem('_invitedTournamentIds', JSON.stringify(window.AppStore._invitedTournamentIds));
      } catch(e) {}
    }

    // --- Auth gate: salva o torneio só pra LEVAR o usuário até ele pós-login ---
    // Visitante deslogado abre #tournaments/<id> → guarda o id pra, depois do
    // login, NAVEGAR de volta à página do torneio. v2.3.88: NÃO inscreve mais
    // nada automaticamente — o consumo desse flag (auth.js) só faz navegar; a
    // inscrição SEMPRE exige clique em "Inscrever-se". Portanto guardar o id é
    // inofensivo (no máximo re-navega pra mesma página no cold start).
    var _isLoggedInEarly = !!(window.AppStore && window.AppStore.currentUser);
    if (!_isLoggedInEarly && view === 'tournaments' && cleanParam) {
      try { sessionStorage.setItem('_pendingEnrollTournamentId', cleanParam); } catch(e) {}
    }

    // ── JÁ LOGADO CHEGANDO POR CONVITE → JÁ INSCREVE (v1.8.33) ────────────────
    // Ordem do dono (12/ago/2026): _"mesmo que seja conta cadastrada. clicou em
    // convite de torneio já inscreve. sem precisar clicar no inscrever-se"_.
    // Este é o caminho que o auth.js NÃO alcança: quem já está logado não passa
    // por login nenhum, então `simulateLoginSuccess` nunca roda pra ele.
    // ⚠️ Exige `_refUidVal` — ou seja, um CONVITE de verdade. Abrir
    // `#tournaments/<id>` sem ref não inscreve ninguém, que é precisamente o
    // gatilho largo demais responsável pelo bug de jun/2026 (conta re-inscrita
    // todo dia). A trava de UM TIRO SÓ e o resto da decisão moram dentro de
    // `_autoEnrollFromInvite` — aqui só se informa que houve convite.
    if (_isLoggedInEarly && view === 'tournaments' && cleanParam && _refUidVal &&
        typeof window._autoEnrollFromInvite === 'function') {
      try { window._autoEnrollFromInvite(cleanParam, _refUidVal); } catch(e) {}
    }

    links.forEach(l => {
      l.classList.remove('active');
      if (l.getAttribute('href') === hash) l.classList.add('active');
    });

    // Prerender preservation: se primeira rota E HTML estático presente E
    // landing-eligible (logged-out, dashboard), NÃO limpa o innerHTML.
    // Detectado abaixo no landing gate; aqui só pula o clear.
    var _isLoggedInForPrerenderCheck = !!(window.AppStore && window.AppStore.currentUser);
    var _hasAuthCacheForPrerenderCheck = false;
    try { _hasAuthCacheForPrerenderCheck = !!localStorage.getItem('scoreplace_authCache'); } catch(e) {}
    var _shouldPreservePrerender = _firstRoute && _hasPrerender &&
      !_isLoggedInForPrerenderCheck && !_hasAuthCacheForPrerenderCheck &&
      (view === '' || view === 'dashboard');

    // v1.0.42-beta: defensive re-fetch pro viewContainer. Reportado via
    // Sentry: "TypeError: null is not an object (evaluating
    // 'viewContainer.innerHTML = '')" em iOS Chrome Mobile. Race rara onde
    // o elemento #view-container não existia no momento de initRouter.
    // Re-fetch defensivo aqui — se ainda null, bail silencioso pra não
    // quebrar a app.
    if (!viewContainer) viewContainer = document.getElementById('view-container');
    if (!viewContainer) {
      window._warn('[router] view-container missing on handleRoute — aborting');
      return;
    }
    // Uma versão anterior podia deixar este marcador preso enquanto aguardava a
    // carga assíncrona do destino. Ele não é uma trava de interação: o quadro
    // anterior continua legível e clicável até o novo quadro existir.
    try { viewContainer.classList.remove('sp-route-transitioning'); } catch (e) {}
    // ── RE-ENTRADA NA MESMA ROTA = SOFT-REFRESH (1.9.74) ─────────────────────
    // Relato do dono: _"carrega, mostra uns instantes, volta a carregar, mostra de
    // novo, volta a carregar. varias vezes. uma merda total."_
    // MEDIDO: initRouter() é chamado de ~19 lugares — só o fluxo de auth re-chama
    // ~10 vezes enquanto login/perfil/merge resolvem, e i18n mais uma. Cada chamada
    // caía aqui com a MESMA hash e era tratada como NAVEGAÇÃO nova: o container era
    // ESVAZIADO (flash preto), o overlay "Carregando…" subia POR CIMA da tela já
    // pintada, e a view renderizava do zero com scroll no topo. Era essa a
    // metralhadora de loading.
    // A decisão mora AQUI, ANTES do esvaziamento (medido: decidir depois nunca via
    // conteúdo — o próprio router já tinha apagado tudo). Se a rota (hash+uid+
    // idioma) é a MESMA da última pintura e a tela TEM conteúdo: (1) NÃO esvazia —
    // a view escreve o innerHTML inteiro por cima quando renderizar; (2) a passada
    // vira _isSoftRefresh (setado logo antes do try, onde o finally garante
    // restauração) e todos os gates "Só em NAVEGAÇÃO" que já existem passam a
    // valer (sem loader, sem scroll-pro-topo, sem recolher seções).
    // ⚠️ uid e idioma entram na chave de propósito: login/logout e troca de língua
    // na mesma hash são navegações DE VERDADE (a tela muda de natureza).
    /* ⛔ TROCAR DE UID NÃO É NAVEGAR — ENTRAR OU SAIR É. Relato do dono (12/set/2026):
     * _"carrega a página, daí você rola até o que está procurando, começa a analisar e o
     * carregando volta cortando a experiência… isso faz tempo e no programa todo"_.
     * A chave da re-entrada carregava o UID CRU. Qualquer passada em que o objeto do usuário
     * é reconstruído — perfil que chega, token que renova, fusão de conta, o elenco que
     * re-hidrata — mudava a chave sem a pessoa ter ido a lugar nenhum: a tela era ESVAZIADA,
     * o "Carregando" subia por cima do que ela estava lendo e o scroll voltava pro topo.
     * O que a chave precisa saber é se a tela MUDOU DE NATUREZA: entrar (anônimo → logado) e
     * sair (logado → anônimo) continuam sendo navegação de verdade; o mesmo usuário com outro
     * objeto, não. Idioma continua na chave — trocar de língua repinta a tela inteira. */
    var _temUser = (window.AppStore && window.AppStore.currentUser) ? '1' : '0';
    var _rotaKey = hash + '|' + _temUser + '|' + (window._lang || '');
    var _reentrada = (window._ultimaRotaPintada === _rotaKey) && !!viewContainer.firstElementChild;
    // ── TROCA DASHBOARD ↔ TORNEIO NÃO PODE APAGAR A TELA ANTERIOR ───────────
    // O detalhe pode precisar buscar o documento completo. Antes o router limpava
    // o container, agendava essa busca e caía logo abaixo na "rede de tela preta",
    // que desenhava o spinner pequeno visto na produção. Não era ausência de dados:
    // era uma transição normal tratada como conteúdo perdido.
    //
    // Mantemos o quadro já pronto até o destino poder substituir o DOM de uma vez.
    // A classe só corta cliques no quadro antigo; ela sai no exato render do destino.
    // Assim não há tela vazia, spinner bloqueante nem ação aplicada na página errada.
    var _viewAnterior = String(window._ultimaRotaPintada || '').split('|')[0]
      .replace(/^#/, '').split('/')[0];
    // `#tournament/:id` e `#tournaments/:id` são aliases públicos do mesmo
    // detalhe. O gate anterior só conhecia o plural: ao chegar por um link no
    // singular ele limpava o quadro pronto e a guarda abaixo desenhava o spinner
    // pequeno sem fim enquanto o documento completo ainda era buscado.
    var _origemPrincipal = (_viewAnterior === 'tournament' || _viewAnterior === 'tournaments')
      ? 'tournament' : ((_viewAnterior === 'dashboard' || _viewAnterior === 'meus-torneios') ? 'dashboard' : '');
    var _destinoPrincipal = (view === 'tournament' || view === 'tournaments')
      ? 'tournament' : ((view === '' || view === 'dashboard' || view === 'meus-torneios') ? 'dashboard' : '');
    var _trocaPrincipal = !!viewContainer.firstElementChild &&
      ((_origemPrincipal === 'dashboard' && _destinoPrincipal === 'tournament') ||
       (_origemPrincipal === 'tournament' && _destinoPrincipal === 'dashboard'));
    var _finalizarTrocaPrincipal = function () {
      if (!_trocaPrincipal) return;
      _trocaPrincipal = false;
      try { viewContainer.classList.remove('sp-route-transitioning'); } catch (e) {}
      // Só agora a nova rota passou a existir na tela. Carimbar antes fazia uma
      // reentrada durante a busca confundir o quadro antigo com o detalhe novo.
      window._ultimaRotaPintada = _rotaKey;
    };
    // A tela anterior permanece funcional enquanto o destino hidrata. Não use
    // pointer-events:none aqui: se a carga atrasar, isso transforma toda a página
    // em uma tela morta.
    /* ⭐ E QUANDO AINDA ASSIM FOR NAVEGAÇÃO POR CIMA DE CONTEÚDO, FICA O RASTRO.
     * Se um dia a tela de alguém for esvaziada sem a pessoa ter navegado, isto diz o que
     * mudou — sem custo: uma comparação de texto e um aviso, só quando acontece.
     * [[feedback_instrumentacao_nao_pode_cobrar_pedagio]] */
    if (!_reentrada && viewContainer.firstElementChild && window._ultimaRotaPintada &&
        String(window._ultimaRotaPintada).split('|')[0] === hash) {
      try {
        window._warn('[router] MESMA rota, tela com conteúdo, e ainda assim navegação: ' +
          window._ultimaRotaPintada + ' → ' + _rotaKey);
      } catch (e) {}
    }
    var _quadroSeguro = viewContainer.innerHTML;
    if (!_shouldPreservePrerender && !_reentrada && !_trocaPrincipal) {
      viewContainer.innerHTML = '';
    }
    const fixedBar = document.getElementById('bracket-fixed-scrollbar');
    if (fixedBar) fixedBar.remove();

    // v1.0.4-beta: NÃO fechar hamburger em soft-refresh.
    // Bug reproduzido via Chrome MCP: usuário abre menu → Firestore listener
    // dispara onSnapshot → _softRefreshView() → initRouter() → fechava menu.
    // Stack trace: handleRoute (router.js:84) ← initRouter ← _softRefreshView.
    // Sintoma reportado: "menu abre e fecha rapidamente na 1ª vez" (snapshots
    // iniciais chegam ~0.5-2s pós-load — janela do clique do usuário).
    // Soft-refresh re-renderiza a MESMA view; usuário não navegou; menu deve
    // permanecer aberto.
    if (typeof window._closeHamburger === 'function' && !window._isSoftRefresh) {
      window._closeHamburger();
    }

    // Dismiss any overlay that could survive navigation and mask the new view
    // (including Voltar) — TV mode, set-scoring, QR, player-stats and any
    // standard .modal-overlay.active are all handled by one helper.
    if (typeof window._dismissAllOverlays === 'function') {
      window._dismissAllOverlays();
    }

    // On soft refresh (remote data update), skip scroll reset and fade animation
    // to preserve user's current position and avoid visual disruption.
    // Também pulamos a animação se preservando prerender — caso contrário o
    // opacity:0 inicial faria o prerender "piscar" antes da animação de fade,
    // empurrando o LCP da paint estática (~200ms) pra fim da animação (~700ms+).
    if (!window._isSoftRefresh && !_shouldPreservePrerender) {
      // Jump to top (instant) ao navegar para nova view.
      // Um único scrollTo síncrono é suficiente — timeouts repetidos
      // brigavam com scrolls intencionais (ex: auto-scroll para pendentes).
      viewContainer.scrollTop = 0;
      try { window.scrollTo(0, 0); } catch(e) {}
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;

      // Fade-in animation
      viewContainer.style.opacity = '0';
      viewContainer.style.transition = 'opacity 0.25s ease-in';
      requestAnimationFrame(function() {
        requestAnimationFrame(function() {
          viewContainer.style.opacity = '1';
        });
      });
    }

    // Landing page gate — v1.3.39-beta: gate completo que nunca mostra a
    // landing prematuramente enquanto o Firebase ainda está rehydratando do
    // IndexedDB (~200-500ms). Lógica em camadas:
    //
    //  1. Logado → segue para a view normalmente (nenhuma landing)
    //  2. Não logado + authCache → spinner enquanto Firebase rehydrata
    //  3. Não logado + sem cache + Firebase NÃO resolveu → spinner +
    //     fallback de 3 s para o caso do Firebase nunca resolver
    //     (ex: offline total, script error)
    //  4. Não logado + sem cache + Firebase resolveu null → renderiza landing
    //
    // Este fluxo cobre o caso crítico de iOS Safari que limpa o localStorage
    // periodicamente: sem cache, mas o Firebase ainda tem sessão no IndexedDB.
    // O usuário NÃO deve ver a landing — apenas o spinner por ~300 ms até o
    // onAuthStateChanged resolver com o usuário de volta.
    var _isLoggedInNow = !!(window.AppStore && window.AppStore.currentUser);
    if (window._publicBootWithoutAuthSdk && (_isLoggedInNow || window._authStateResolved)) {
      window._publicBootWithoutAuthSdk = false;
    }
    var _hasAuthCacheNow = false;
    try { _hasAuthCacheNow = !!localStorage.getItem('scoreplace_authCache'); } catch(e) {}
    window._log('[scoreplace-router] route', (view === 'claim-registration' || view === 'tournament-claim' || view === 'role-invite') ? '#' + view : hash,
      'loggedIn:', _isLoggedInNow, 'authCache:', _hasAuthCacheNow, 'authResolved:', !!window._authStateResolved);

    // v2.1.94-beta: gate expandido para TODAS as rotas. Usuário não logado
    // nunca vê dados de torneio (evita confusão com dados desatualizados).
    // Exceções: #terms, #privacy e #delete-account (páginas legais sempre públicas).
    var _isLegalView = (view === 'privacy' || view === 'terms' || view === 'delete-account');
    // O convite individual precisa mostrar o CTA de login sem ler inscrição
    // enquanto deslogado. A Function continua exigindo autenticação.
    if (view === 'claim-registration' || view === 'tournament-claim' || view === 'role-invite') _isLegalView = true;
    if (!_isLoggedInNow && !_isLegalView && typeof renderLanding === 'function') {

      /* ⛔ QUEM ESTÁ ENTRANDO NÃO VOLTA PRA LANDING NEM PRO LOGIN (2.1.45).
       * Ordem do dono: _"quando a pessoa faz login a partir da landing page, não pode
       * voltar à landing page, nem à tela de login. isso causa confusão. a pessoa logou e
       * volta para a landing ou para a tela de login e ela se pergunta: não deu certo?
       * use o carregando em vez disso"_.
       *
       * Entre "o provedor autenticou" e "o app tem o usuário" existe uma janela em que
       * `currentUser` é null — e as regras abaixo concluem, corretamente pelo que elas
       * sabem, "não logado ⇒ landing". No REDIRECT a janela é maior: a página recarrega
       * inteira e volta com o `getRedirectResult` pendente. Para quem olha, voltar pra
       * tela de onde saiu quer dizer UMA coisa: falhou. E a pessoa tenta de novo no meio
       * de um login que estava dando certo.
       * ⭐ A marca é posta no início de cada caminho de login (auth.js) e apagada quando
       * a sessão resolve ou o login falha/é cancelado — e CADUCA em 20s, pra um erro não
       * tratado não trocar "parece que falhou" por "não sai mais do lugar".
       * ⚠️ Este ramo vem ANTES dos de authCache: a pergunta "estou entrando agora?" tem
       * precedência sobre "tenho cache?", senão o caminho sem cache — o de quem entra
       * pela primeira vez, justo o do relato — pintaria a landing assim mesmo. */
      if (typeof window._loginEmCurso === 'function' && window._loginEmCurso()) {
        window._log('[scoreplace-router] login em curso → Carregando (a landing fica fora do caminho)');
        viewContainer.innerHTML = window._bootInProgress
          ? ''
          : ((typeof window._renderBallLoader === 'function')
            ? window._renderBallLoader('Entrando…', { minHeight: '60vh', bar: true })
            : '<div style="text-align:center;padding:60vh 0 0;">Entrando…</div>');
        _firstRoute = false;
        return;
      }

      if (_hasAuthCacheNow) {
        if (window._authStateResolved) {
          // v1.3.81-beta: authCache existe mas Firebase confirmou null (sessão
          // expirada / stale cache). Limpar cache e cair para renderizar landing
          // — sem precisar chamar initRouter() de fora, o que fecharia o hamburger.
          try { localStorage.removeItem('scoreplace_authCache'); } catch(e) {}
          // Não retorna — cai no bloco de renderização da landing abaixo.
        } else {
          // Cache presente, Firebase ainda não resolveu (pode ser sessão real
          // no IndexedDB com localStorage limpo pelo iOS) → spinner.
          // onAuthStateChanged chamará initRouter() quando resolver.
          // v2.4.74: durante TODO o boot (window._bootInProgress), NÃO renderiza
          // o loader antigo — nem atrás do splash. Antes checávamos só o
          // elemento do splash no DOM; se o splash sumia cedo (janela do login
          // em que _authStateResolved já é true mas currentUser ainda não), o
          // loader antigo vazava e piscava. Com _bootInProgress o velho nunca
          // aparece na abertura, independente do timing do splash.
          viewContainer.innerHTML = window._bootInProgress
            ? ''
            : ((typeof window._renderBallLoader === 'function')
              ? window._renderBallLoader('Carregando…', { minHeight: '60vh', bar: true })
              : '<div style="text-align:center;padding:60vh 0 0;">Carregando…</div>');
          // ⛔ Este ramo era o ÚNICO sem vigia — se o onAuthStateChanged nunca
          // dispara (IndexedDB do WKWebView preso: "Attempt to get records
          // without an in-progress transaction", 94 eventos no Sentry), o
          // container ficava vazio PRA SEMPRE atrás do splash → tela preta até
          // matar o app (24/ago/2026). Mesmo timer do ramo sem cache (o
          // auth.js já o limpa quando a auth resolve); janela maior porque
          // aqui a sessão provavelmente existe — 8s ainda fica aquém do teto
          // de 12s do splash, então a saída é a landing, nunca o preto.
          clearTimeout(window._authNoCacheFallback);
          window._authNoCacheFallback = setTimeout(function() {
            window._authNoCacheFallback = null;
            if (!window.AppStore || !window.AppStore.currentUser) {
              window._authStateResolved = true;
              if (typeof initRouter === 'function') initRouter();
            }
          }, 8000);
          _firstRoute = false;
          return;
        }
      }

      if (!window._authStateResolved) {
        // main.js roda depois das tags defer do Firebase. Se a Auth não
        // carregou, preservar a página pública até em uma reentrada do router.
        if ((initialDocumentBoot === true || window._publicBootWithoutAuthSdk) &&
            _shouldPreservePrerender && !_hasAuthCacheNow && !window.location.hash &&
            !_refMatch && !window._prerendering && document.readyState !== 'loading') {
          let canRevealPublicPage = false;
          try {
            canRevealPublicPage = !window.Capacitor?.isNativePlatform?.() &&
              !(window.firebase && typeof window.firebase.auth === 'function') &&
              !window._pendingInviteHash && !window._pendingEnrollTournamentId &&
              !sessionStorage.getItem('_pendingInviteHash') &&
              !sessionStorage.getItem('_pendingEnrollTournamentId') &&
              !sessionStorage.getItem('_inviteRefUid');
          } catch (e) {}
          if (canRevealPublicPage) {
            clearTimeout(window._authNoCacheFallback);
            window._authNoCacheFallback = null;
            window._publicBootWithoutAuthSdk = true;
            _firstRoute = false;
            window._markBootReady('router-sem-sdk');
            return;
          }
        }

        // Sem cache mas Firebase ainda não respondeu — pode ser usuário
        // com sessão no IndexedDB mas localStorage limpo pelo iOS.
        // Mostra spinner e aguarda até 3 s pelo onAuthStateChanged.
        // v2.4.74: idem — durante o boot, o loader antigo nunca é desenhado.
        viewContainer.innerHTML = window._bootInProgress
          ? ''
          : ((typeof window._renderBallLoader === 'function')
            ? window._renderBallLoader('Carregando…', { minHeight: '60vh', bar: true })
            : '<div style="text-align:center;padding:60vh 0 0;">Carregando…</div>');
        clearTimeout(window._authNoCacheFallback);
        window._authNoCacheFallback = setTimeout(function() {
          window._authNoCacheFallback = null;
          // Se Firebase ainda não respondeu após 3 s, assume null e renderiza landing
          if (!window.AppStore || !window.AppStore.currentUser) {
            window._authStateResolved = true;
            if (typeof initRouter === 'function') initRouter();
          }
        }, 3000);
        _firstRoute = false;
        return;
      }

      // Firebase resolveu com null → renderizar landing
      // Prerender: se primeira rota E HTML estático já está visível, NÃO
      // limpa nem re-renderiza — evita flicker. Próxima navegação volta
      // ao flow normal.
      if (_firstRoute && _hasPrerender) {
        window._log('[scoreplace-router] → preserving prerendered LANDING (skip re-render)');
        _firstRoute = false;
        return;
      }
      window._log('[scoreplace-router] → rendering LANDING (not logged in, auth resolved null)');
      renderLanding(viewContainer);
      _firstRoute = false;
      return;
    }
    _firstRoute = false;

    // A re-entrada foi decidida LÁ EM CIMA (antes do esvaziamento do container);
    // aqui — onde o finally do try garante a restauração — a passada vira soft.
    var _prevSoftRefresh = window._isSoftRefresh;
    if (_reentrada) window._isSoftRefresh = true;

    // v2.8.82: marca render via NAVEGAÇÃO. Render functions checam isso pra NÃO
    // auto-preservar scroll aqui (o router já fez scrollTo(0,0) em navegação ou
    // preservou em soft-refresh). Limpa no próximo tick — fora do router (re-render
    // por ação) o flag fica false → as funções preservam o scroll do usuário.
    window._inRouterRender = true;
    setTimeout(function() { window._inRouterRender = false; }, 0);

    // ── v1.8.98: RENDER QUE FALHA NÃO PODE VIRAR TELA PRETA ─────────────────
    // Relato do dono (app nativo): "mostra a dash e tela preta. volta, ok. entra nas
    // notificacoes ok, sai e volta pra dash tela preta."
    //
    // A CAUSA ESTRUTURAL está logo acima: o router ESVAZIA o `#view-container` e SÓ
    // DEPOIS chama o render. Se o render lança, ninguém repõe nada — sobra o container
    // vazio, que no tema escuro é exatamente uma TELA PRETA. E como o erro morre sem
    // `catch`, não vai pro Sentry: fica sem rastro, e foi por isso que eu não achei o
    // defeito olhando log nenhum.
    //
    // O `try` aqui não conserta o bug que lança — ele garante que QUALQUER falha de
    // render vire uma tela que DIZ o que aconteceu, com o erro no Sentry e um caminho
    // de volta. Tela preta muda deixa de ser um desfecho possível.
    try {
    /* ⛔ SOLTA O OUVINTE DE JOGOS AO SAIR DO TORNEIO — em UM lugar, antes do despacho.
   * Espalhar `pararDeOuvirJogos()` por cada `case` seria garantir que uma rota nova
   * amanhã esqueça e deixe a assinatura viva pra sempre. A rota do torneio re-liga logo
   * abaixo; qualquer outra fica sem, que é o certo. */
  var openTournament = null;
  try {
    var tournamentRouteId = window._openTournamentRouteId(hash);
    window.ScoreplaceContingencyUI?.open(tournamentRouteId);
    if (window.AppStore) {
      if (tournamentRouteId) openTournament = window.AppStore.ouvirTorneioAberto?.(tournamentRouteId);
      else {
        window.AppStore.pararDeOuvirTorneioAberto?.();
        window.AppStore.pararDeOuvirJogos?.();
      }
      if (view !== '' && view !== 'dashboard') window.AppStore.pararDeOuvirResultadosDaDashboard?.();
    }
  } catch (_eSolta) {}

    if (openTournament && !openTournament.sandbox && view !== 'bracket' && openTournament.state !== 'ready' &&
        !window.ScoreplaceContingencyUI?.localActive(openTournament.id)) {
      _finalizarTrocaPrincipal();
      if (openTournament.state === 'error') {
        viewContainer.innerHTML = '<div class="card" style="padding:1.5rem;text-align:center;">' +
          '<p role="alert">' + window._t('tournament.loadError') + '</p>' +
          '<button type="button" class="btn btn-primary" data-open-tournament-retry>' +
          window._t('tournament.retry') + '</button></div>';
        viewContainer.querySelector('[data-open-tournament-retry]').onclick = function () {
          if (!_routeIsCurrent() || !window.AppStore._isOpenTournamentCurrent(openTournament)) return;
          window.AppStore.pararDeOuvirTorneioAberto();
          initRouter();
        };
      } else {
        viewContainer.innerHTML = '<div class="card" role="status" style="padding:1.5rem;text-align:center;">' +
          window._t('common.loading') + '</div>';
      }
      return;
    }

    if (!['escolher-preset', 'templates-torneio', 'novo-torneio'].includes(view)) {
      delete viewContainer.quickCreateContext;
    }
    if (view !== 'novo-torneio') window._quickCreateEditorSource = null;
    switch (view) {
      case '':
      case 'dashboard':
        // v1.8.78: "Novidades no seu torneio" e "Seus últimos resultados" voltam
        // RECOLHIDAS (só o jogo mais recente) sempre que se CHEGA na dashboard vindo
        // de outra tela — ordem do dono. A escolha de abrir vale só enquanto se está
        // aqui: apagando a chave, o default (fechada) volta a valer no próximo render.
        // ⚠️ Só em NAVEGAÇÃO: `_isSoftRefresh` marca o re-render disparado pelo
        // onSnapshot do Firestore, e recolher ali fecharia a seção embaixo do dedo de
        // quem está lendo, sem ninguém ter saído da tela.
        if (!window._isSoftRefresh) {
          try {
            localStorage.removeItem('scoreplace_collapse_novidades');
            localStorage.removeItem('scoreplace_collapse_myresults');
          } catch (e) {}
        }
        // ── A DASHBOARD TAMBÉM É ENTREGUE PRONTA (1.9.45) ──────────────────────
        // Ordem do dono: _"usa a merda do carregando para entregar a pagina pronto"_.
        // A tela pinta e DEPOIS quatro blocos assíncronos caem por cima dela — movimento
        // nos locais, banner de vínculo casual, presença ativa, "ao vivo agora" —, cada um
        // empurrando a lista pra baixo. É isso que faz o toque errar o card (o dedo mira,
        // a lista anda, o clique cai no vazio: o "triplo clique") e o que se vê como
        // piscada na abertura. Enquanto isso assenta, o CARREGANDO fica por cima.
        // ⚠️ TETO CURTO E DURO (1,2s): esta é a tela inicial do app; loader presa aqui é
        // pior que qualquer piscada. Se os blocos demorarem, a tela aparece do mesmo jeito.
        if (!window._isSoftRefresh && !_trocaPrincipal) {
          var _saiuDash = false;
          var _fecharDash = function () {
            if (_saiuDash) return; _saiuDash = true;
            if (typeof window._hideLoading === 'function') { try { window._hideLoading(); } catch (e) {} }
          };
          setTimeout(_fecharDash, 1200);
          try {
            if (window._medirTrecho) window._medirTrecho('rota-dash', function () { renderDashboard(viewContainer); }); else renderDashboard(viewContainer);
          } finally { _finalizarTrocaPrincipal(); }
          // sai quando o perfil chegou (é ele que destrava os blocos) + 2 quadros pra eles
          // pintarem; ou no teto acima, o que vier primeiro.
          var _apos = function () {
            requestAnimationFrame(function () { requestAnimationFrame(_fecharDash); });
          };
          if (window._profileLoaded) _apos();
          else document.addEventListener('scoreplace:profile-loaded', _apos, { once: true });
        } else {
          try {
            if (window._medirTrecho) window._medirTrecho('rota-dash', function () { renderDashboard(viewContainer); }); else renderDashboard(viewContainer);
          } finally { _finalizarTrocaPrincipal(); }
        }
        break;
      case 'meus-torneios':
        renderDashboard(viewContainer);
        break;
      case 'phase-preview':
        if (!cleanParam || !/^[^/]+$/.test(cleanParam) ||
            !window.FirestoreDB || typeof window.FirestoreDB.loadTournamentPhaseGames !== 'function' ||
            typeof window.renderTournamentPhasePreview !== 'function') {
          window.location.hash = '#dashboard';
          break;
        }
        var _previewUid = window.AppStore && window.AppStore.currentUser &&
          window.AppStore.currentUser.uid;
        var _previewCurrent = function () {
          return _routeIsCurrent() && !!(window.AppStore && window.AppStore.currentUser) &&
            window.AppStore.currentUser.uid === _previewUid;
        };
        viewContainer.innerHTML = '<div style="padding:2rem;">Carregando prévia da fase…</div>';
        window.FirestoreDB.loadTournamentPhaseGames(cleanParam, 'current',
          { skipFullFallback: true }).then(function (result) {
          if (!_previewCurrent()) return;
          if (result && result.mode === 'partial' &&
              window.renderTournamentPhasePreview(viewContainer, cleanParam, result, _previewCurrent)) return;
          window.location.hash = '#tournaments/' + encodeURIComponent(cleanParam);
        }).catch(function () {
          if (_previewCurrent()) window.location.hash = '#tournaments/' + encodeURIComponent(cleanParam);
        });
        break;
      case 'tournament':
      case 'tournaments':
        // Janela independente do placar ao vivo: a própria rota hidrata o jogo,
        // depois abre o controle com os perfis atuais dos quatro atletas.
        var _liveParam = hash.match(/[?&]live=([^&]+)/);
        if (cleanParam && _liveParam && typeof window._openLiveScoringFromRoute === 'function') {
          try { window._openLiveScoringFromRoute(cleanParam, decodeURIComponent(_liveParam[1])); } catch (_eLive) {}
        }
        /* ⭐ O OUVINTE DOS JOGOS SEGUE A TELA ABERTA (2.0.112).
         * É aqui que a divisão passa a VALER: com a chave aberta, um ponto de placar
         * entrega o jogo que mudou (~1 KB) em vez do torneio inteiro (214 KB) — e esse eco
         * é pago por TODA tela aberta na quadra, não só pela de quem lançou.
         * ⛔ SÓ O ABERTO: um ouvinte por torneio da lista seriam dezenas de assinaturas
         * vivas o tempo todo — trocar peso por custo é o erro que este trabalho já cometeu
         * duas vezes. E `ouvirJogosDoTorneio` sai sozinho se o torneio não estiver dividido.
         * ⛔ E soltar ao sair: assinatura esquecida continua baixando delta de um torneio
         * que ninguém olha, e não dá erro nenhum pra denunciar. */
        try {
          if (window.AppStore && typeof window.AppStore.ouvirJogosDoTorneio === 'function') {
            if (cleanParam) window.AppStore.ouvirJogosDoTorneio(String(cleanParam));
            else window.AppStore.pararDeOuvirJogos();
          }
        } catch (_eOuv) {}
        if (cleanParam) {
          // Scroll-pro-meu-jogo (CANÔNICO): captura a NAVEGAÇÃO aqui — síncrono, no momento
          // do route, onde _isSoftRefresh é confiável. Token DURÁVEL (não é resetado em
          // setTimeout como _inRouterRender): renderBracket roda async depois de carregar o
          // torneio e consome quando os cards existem — timing-independente (antes só rolava
          // com cache; sem cache o render vinha depois do reset e não rolava). Soft-refresh
          // (onSnapshot → initRouter) NÃO seta → re-render não re-scrolla.
          if (!window._isSoftRefresh) window._navScrollTid = String(cleanParam);
          // ── A TELA DO TORNEIO TAMBÉM É ENTREGUE PRONTA (1.9.49) ────────────────
          // Até aqui esta rota era a ÚNICA sem loader: a dashboard (acima) segura o
          // "Carregando" enquanto monta, e o torneio — que é a tela CARA — entrava
          // direto no render síncrono. Daí o relato do dono: _"clica e fica parado
          // sem feedback"_.
          // ⚠️ DOIS QUADROS ANTES DO RENDER, e isto é o ponto: mostrar o loader e
          // chamar o render no MESMO quadro não mostra nada — o navegador só pinta
          // quando a thread devolve o controle, e o render pesado não devolve. O
          // loader existia e nunca chegava à tela. Ceder 2 quadros custa ~32ms e é
          // a diferença entre "travou" e "está abrindo".
          // Só em NAVEGAÇÃO: soft-refresh (onSnapshot) segue síncrono, senão a tela
          // de quem está lendo pisca a cada placar alheio.
          if (!window._isSoftRefresh && !_trocaPrincipal) {
            window._spLoadingOwnedByNav = false; // a rota assumiu; a marca já serviu
            // zera a promessa da navegação ANTERIOR: se ESTE torneio não tiver
            // chave, o loader não pode esperar a hidratação de outro
            window._bracketNamesPromise = null;
            var _saiuTour = false;
            var _tourRenderedForDrawResult = false;
            var _abrirResultadoSorteio = function () {
              var pending = window.__drawResultAfterPublish;
              if (!_saiuTour || !_tourRenderedForDrawResult || !_routeIsCurrent() || !pending ||
                  String(pending.id) !== String(cleanParam)) return;
              if (Date.now() - Number(pending.at || 0) > 30000) {
                delete window.__drawResultAfterPublish;
                return;
              }
              var latest = window._findTournamentById && window._findTournamentById(cleanParam);
              if (!latest || !window._publishedInitialDrawData || !window._publishedInitialDrawData(latest) ||
                  typeof window._openPublishedInitialDrawResult !== 'function') return;
              delete window.__drawResultAfterPublish;
              window._openPublishedInitialDrawResult(cleanParam);
              if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(cleanParam);
              return true;
            };
            var _fecharTour = function () {
              if (_saiuTour || !_routeIsCurrent()) return; _saiuTour = true;
              if (typeof window._hideLoading === 'function') { try { window._hideLoading(); } catch (e) {} }
              var resultIntent = window.__drawResultAfterPublish;
              var resultOpened = _abrirResultadoSorteio();
              if (!resultOpened && typeof window._phaseGridDrawFinished === 'function') {
                var waitingForResult = resultIntent && String(resultIntent.id) === String(cleanParam);
                window._phaseGridDrawFinished(cleanParam, waitingForResult
                  ? 'Sorteio salvo, mas a chave ainda não carregou. Atualize o torneio para conferir.' : null);
                if (waitingForResult && window.showNotification) window.showNotification('Sorteio salvo',
                  'A chave ainda não carregou. Atualize o torneio para conferir o resultado.', 'warning');
              }
            };
            // A leitura tem teto próprio em _ensureTournamentLoaded. Este backstop só
            // protege o loader depois que a rota ainda é a atual; ele nunca derruba o
            // loader de uma navegação posterior.
            setTimeout(_fecharTour, 9000);
            var _pintaTorneio = function () {
              if (!_routeIsCurrent()) return;
              try {
                if (window._medirTrecho) window._medirTrecho('rota-torneio', function () { renderTournaments(viewContainer, cleanParam); });
                else renderTournaments(viewContainer, cleanParam);
                _tourRenderedForDrawResult = true;
              }
              finally {
                _finalizarTrocaPrincipal();
                // ── O LOADER SÓ SAI COM OS NOMES NOS LUGARES (2.0.41) ─────────
                // Ordem do dono (24/ago, Confra): a classificação vinha com nomes
                // e a chave ainda pipocava os dela depois. Se o render publicou a
                // promessa "nomes prontos" (bracket.js — hidratação + fit), o
                // loader espera por ela; sem chave, sai como antes (2 quadros).
                // O teto de 6s acima segue mandando: loader preso é pior.
                requestAnimationFrame(function () { requestAnimationFrame(function () {
                  var _pNomes = window._bracketNamesPromise;
                  if (_pNomes && typeof _pNomes.then === 'function') {
                    _pNomes.then(_fecharTour, _fecharTour);
                  } else {
                    _fecharTour();
                  }
                }); });
                _abrirResultadoSorteio();
              }
            };
            // 1.9.75 — CORRIDA rAF × timeout (com trava de uma vez): rAF não dispara em
            // aba de fundo nem quando o compositor está ocupado — a tela ficava no
            // loader até o teto de 6s. O timeout garante a pintura em ≤120ms.
            var _pintouTorneio = false;
            var _pintaUmaVez = function () {
              if (_pintouTorneio) return; _pintouTorneio = true;
              // ⭐ 2.0.90 — O DOCUMENTO COMPLETO ANTES DE PINTAR.
              // A LISTA passou a receber o resumo (`_resumo: true`, ~11 KB no Confra
              // contra 236 KB) — o suficiente pro CARTÃO e insuficiente pra tela de
              // detalhe, que precisa de jogos, inscritos e histórico.
              // `_ensureTournamentLoaded` devolve na hora quando o completo já está em
              // memória (caso comum: os torneios do usuário), e só vai ao banco quando
              // o que há é resumo. ⛔ Sem isto, abrir um torneio da vitrine mostraria
              // chave e inscritos vazios.
              if (openTournament?.state === 'ready' && !openTournament.sandbox) {
                if (_routeIsCurrent() && window.AppStore._isOpenTournamentCurrent(openTournament)) _pintaTorneio();
                return;
              }
              if (typeof window._ensureTournamentLoaded === 'function' && cleanParam) {
                // A navegação explícita precisa do documento e do elenco atuais do
                // servidor. Um objeto em memória pode parecer completo e ainda ser
                // a fotografia anterior à atribuição de categorias (96/48 no Neon).
                window._ensureTournamentLoaded(cleanParam, function (loaded) {
                  if (!_routeIsCurrent()) return;
                  if (loaded) {
                    if (window.AppStore && typeof window.AppStore.ouvirPartesDoTorneio === 'function')
                      window.AppStore.ouvirPartesDoTorneio(String(cleanParam));
                    _pintaTorneio(); return;
                  }
                  viewContainer.innerHTML = '<div style="padding:2rem;color:var(--sp-c-f87171,#f87171);">Não foi possível carregar o torneio atualizado do servidor. Tente abrir novamente.</div>';
                  _fecharTour();
                }, true);
                return;
              }
              _pintaTorneio();
            };
            // ── ⭐ O TIMEOUT DE 120ms ROUBAVA A PINTURA QUE ELE DEVIA PROTEGER (2.0.62)
            // MEDIDO no aparelho do dono: `tap: 289/2658ms · quem: rota-torneio=925ms |
            // timeout:_pintaUmaVez=925ms`. Ou seja: quem chamou o render de 925ms foi o
            // TIMEOUT, e ele venceu a corrida — o "Abrindo o torneio…" só virou pixel
            // 2,6s depois do toque. O timeout nasceu na 1.9.75 pra cobrir aba de fundo
            // (onde rAF não dispara), mas com a thread ocupada ele dispara ANTES do
            // primeiro quadro e o render pesado come a pintura do loader.
            // Agora: rAF → setTimeout(0). O callback do rAF roda ANTES da pintura; um
            // timeout agendado DENTRO dele roda DEPOIS — é o único jeito de saber que o
            // loader virou PIXEL antes de gastar 925ms montando a tela. A aba de fundo
            // (o cenário real do timeout) é atendida pelo ramo `hidden`, e sobra um
            // backstop LONGO pra thread jamais ficar presa no loader.
            var _oculto = (typeof document !== 'undefined' && document.visibilityState === 'hidden');
            if (typeof requestAnimationFrame === 'function' && !_oculto) {
              requestAnimationFrame(function () { setTimeout(_pintaUmaVez, 0); });
              setTimeout(_pintaUmaVez, 1200);   // backstop: era 120 e ROUBAVA o quadro
            } else {
              setTimeout(_pintaUmaVez, 32);     // sem rAF / aba de fundo: segue no timer
            }
          } else {
            try {
              renderTournaments(viewContainer, cleanParam);
            } finally {
              // Na troca dashboard → torneio este é o caminho normal. Sem esta
              // finalização o marcador de transição ficava preso e bloqueava todos
              // os controles da página.
              _finalizarTrocaPrincipal();
              var pendingResult = window.__drawResultAfterPublish;
              if ((!pendingResult || String(pendingResult.id) !== String(cleanParam)) &&
                  typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(cleanParam);
            }
          }
        } else {
          window.location.replace('#dashboard');
        }
        break;
      case 'pair':
        // v2.7.94: deep-link dos botões Aceitar/Recusar (email/WhatsApp).
        // #pair/<accept|reject>/<tId>/<reqId> → executa a ação e pula pro card.
        if (typeof window._pairActionFromLink === 'function') {
          window._pairActionFromLink(parts[1], parts[2], parts[3]);
        } else {
          window.location.hash = '#tournaments/' + (parts[2] || '');
        }
        break;
      case 'cohost':
        // v2.8.52: deep-link dos botões Aceitar/Recusar do convite de co-organização.
        // #cohost/<accept|reject>/<tId>/<type> → executa a ação e abre o torneio.
        if (typeof window._coHostActionFromLink === 'function') {
          window._coHostActionFromLink(parts[1], parts[2], parts[3]);
        } else {
          window.location.hash = '#tournaments/' + (parts[2] || '');
        }
        break;
      case 'role-invite':
        if (typeof window.renderTeamEmailInvitePage === 'function') {
          window.renderTeamEmailInvitePage(viewContainer, param, parts[2]);
        } else {
          window.location.replace('#dashboard');
        }
        break;
      case 'bracket':
        // v2.0.8: a página de chaveamento standalone foi removida. Toda
        // referência a #bracket/:id redireciona pro DETALHE do torneio
        // (#tournaments/:id) e rola até a seção de chaveamento, que já existe
        // inline lá. renderBracket continua existindo (usado inline no detalhe).
        if (cleanParam) {
          try {
            // O link da dashboard já pode ter preparado jogo + aba. O redirecionamento
            // #bracket → detalhe não pode apagar essa intenção e voltar à aba padrão.
            var _priorBracketTarget = JSON.parse(sessionStorage.getItem('sp_bracketScroll') || 'null');
            var _target = _priorBracketTarget && String(_priorBracketTarget.tId) === String(cleanParam)
              ? _priorBracketTarget : { tId: String(cleanParam), matchId: null };
            sessionStorage.setItem('sp_bracketScroll', JSON.stringify(_target));
          } catch (e) {}
          window.location.hash = '#tournaments/' + cleanParam;
        } else {
          window.location.hash = '#dashboard';
        }
        break;
      case 'match':
        // FASE B (project_match_result_docs): #match/:tId/:matchId → tela leve de
        // UM jogo, lendo só o subdoc results/{matchId} (sem carregar o torneio).
        if (cleanParam && typeof window.renderMatchPage === 'function') {
          var _mMatchId = (parts[2] || '').split('?')[0];
          window.renderMatchPage(viewContainer, cleanParam, _mMatchId);
        } else {
          window.location.hash = '#dashboard';
        }
        break;
      case 'formato':
        // Link antigo: o formato faz parte da mesma tela de criação/edição.
        if (cleanParam) {
          window._legacyFormatLinkTarget = String(cleanParam);
          window.location.replace('#novo-torneio/' + cleanParam);
        } else {
          window.location.hash = '#dashboard';
        }
        return;
      case 'participants':
        // A chamada direta precisa do MESMO elenco canônico que o detalhe. Sem
        // esta carga, um refresh em #participants mostrava o espelho antigo ou
        // ficava indefinidamente em "Inscritos em atualização". Re-render do
        // listener com recibo válido não faz nova consulta nem perde o scroll.
        if (cleanParam && typeof window._ensureTournamentLoaded === 'function') {
          var _localParticipants = typeof window._findTournamentById === 'function'
            ? window._findTournamentById(cleanParam) : null;
          var _readyParticipants = _localParticipants && _localParticipants._resumo !== true &&
            _localParticipants._doCache !== true && _localParticipants._faltamPesados !== true &&
            (!_localParticipants.canonicalRegistrationMigration ||
              (typeof window._elencoCanonicoAtual === 'function' && window._elencoCanonicoAtual(_localParticipants)));
          if (window._isSoftRefresh && _readyParticipants) {
            renderParticipants(viewContainer, cleanParam);
            break;
          }
          if (window._participantsLoadPending && window._participantsLoadPending.id === String(cleanParam) &&
              window._participantsLoadPending.epoch === _routeEpoch) break;
          var _participantsRequest = { id: String(cleanParam), epoch: _routeEpoch };
          window._participantsLoadPending = _participantsRequest;
          viewContainer.innerHTML = '<div class="card" role="status" style="padding:1.5rem;text-align:center;">Carregando…</div>';
          window._ensureTournamentLoaded(cleanParam, function (loaded) {
            if (window._participantsLoadPending === _participantsRequest) window._participantsLoadPending = null;
            if (!_routeIsCurrent()) return;
            if (loaded) { renderParticipants(viewContainer, cleanParam); return; }
            viewContainer.innerHTML = '<div class="card" role="alert" style="padding:1.5rem;text-align:center;">' +
              '<h3>Não foi possível carregar os inscritos</h3><p>Nenhum dado foi alterado. Tente abrir esta tela novamente.</p>' +
              '<a class="btn btn-primary" href="#tournaments/' + encodeURIComponent(cleanParam) + '">Voltar ao torneio</a></div>';
          }, !window._isSoftRefresh && !(window.AppStore?._tournamentOpenSub?.id === String(cleanParam) &&
            window.AppStore._tournamentOpenSub.state === 'ready'));
        } else {
          renderParticipants(viewContainer, cleanParam);
        }
        break;
      case 'rules':
        renderRules(viewContainer, cleanParam);
        break;
      case 'explore':
        renderExplore(viewContainer);
        break;
      // #todos-torneios — a plataforma inteira, só dados básicos (2.1.10). É o destino do
      // botão "Explorar" da dashboard, que antes só trocava o filtro da própria lista.
      case 'todos-torneios':
        if (typeof window.renderAllTournamentsPage === 'function') window.renderAllTournamentsPage(viewContainer);
        break;
      // #todas-pessoas — a irmã de #todos-torneios pro lado das pessoas (2.1.14).
      case 'todas-pessoas':
        if (typeof window.renderAllPeoplePage === 'function') window.renderAllPeoplePage(viewContainer);
        break;
      case 'notifications':
        // ⭐ 2.0.5: ENTRAR na tela é o único gesto que reclassifica as notificações lidas.
        // Antes, "visita nova" era deduzida da AUSÊNCIA da bandeira de "Carregar mais" — e o
        // ouvinte em tempo real re-renderiza a tela a cada mudança de documento, INCLUSIVE a
        // que os 5s de permanência fazem ao marcar como lida. Aquele re-render passava por
        // visita nova, zerava a sessão e derrubava pro fim justamente o aviso que a pessoa
        // acabava de ler. Ver project_notificacao_lida_fica_no_topo.
        window._notifNovaVisita = true;
        renderNotifications(viewContainer);
        break;
      // 🔴 #live/<id> — assistir um placar ao vivo (modo espectador). Rota própria pra
      // que o convite do sininho e o e-mail levem direto ao jogo, sem passar pela lista.
      case 'live':
        if (cleanParam && typeof window._openLiveSpectator === 'function') {
          var _liveViewerUid = window.AppStore?.currentUser?.uid;
          window.location.replace('#dashboard');
          setTimeout(function () {
            if (window.location.hash === '#dashboard' && window._spRouteEpoch === _routeEpoch + 1 &&
                window.AppStore?.currentUser?.uid === _liveViewerUid) {
              window._openLiveSpectator(cleanParam);
            }
          }, 60);
          return;
        }
        window.location.replace('#dashboard');
        return;

      case 'casual':
        if (cleanParam && typeof window._renderCasualJoin === 'function') {
          window._renderCasualJoin(viewContainer, cleanParam);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'presence':
        if (typeof window.renderPresence === 'function') {
          window.renderPresence(viewContainer);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'venues':
      case 'place':
        // `#place` é o alias oficial do botão "Place" do dashboard (v0.16.3+).
        // `#venues` continua funcionando para deep-links antigos.
        if (typeof window.renderVenues === 'function') {
          window.renderVenues(viewContainer, cleanParam);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'my-venues':
        if (typeof window.renderMyVenues === 'function') {
          window.renderMyVenues(viewContainer);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'profile':
        if (typeof window.renderProfilePage === 'function') {
          window.renderProfilePage(viewContainer);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'analise':
        // v1.3.9-beta: Análise de Inscritos como page-route. Param é o tId.
        if (typeof window.renderEnrollmentReportPage === 'function' && cleanParam) {
          window.renderEnrollmentReportPage(viewContainer, cleanParam);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'categorias':
        // v1.3.12-beta: Category Manager como page-route. Param é o tId.
        if (typeof window.renderCategoryManagerPage === 'function' && cleanParam) {
          window.renderCategoryManagerPage(viewContainer, cleanParam);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'comunicados':
        // v4.0.90: "Comunicar Inscritos" + "Comunicados" consolidados. Param é o tId.
        if (typeof window.renderComunicadosPage === 'function' && cleanParam) {
          window.renderComunicadosPage(viewContainer, cleanParam);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'participantes':
        // v4.0.90: "+ Participante" + "Placeholders" consolidados. Param é o tId.
        if (typeof window.renderAddParticipantPage === 'function' && cleanParam) {
          window.renderAddParticipantPage(viewContainer, cleanParam);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'help':
        // v1.3.11-beta: ajuda como page-route. Antes era modal-overlay.
        if (typeof window.renderHelpPage === 'function') {
          window.renderHelpPage(viewContainer);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'escolher-preset':
      case 'templates-torneio':
        if (typeof window.renderQuickCreatePage === 'function') {
          window.renderQuickCreatePage(viewContainer, window.location.hash === '#templates-torneio');
        } else {
          window.location.replace('#meus-torneios');
          return;
        }
        break;
      case 'novo-torneio':
        // v1.3.13-beta: criar/editar torneio como page-route. Pre-population
        // dos campos (form.reset, sport, prefill) já aconteceu antes da
        // navegação — renderCreateTournamentPage move .modal pro container
        // preservando valores.
        if (typeof window.renderCreateTournamentPage === 'function') {
          window.renderCreateTournamentPage(viewContainer, param);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'support':
        if (typeof window.renderSupportPage === 'function') {
          window.renderSupportPage(viewContainer);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'invite':
        if (typeof window.renderInvitePage === 'function') {
          window.renderInvitePage(viewContainer);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'claim-registration':
        if (typeof window.renderClaimRegistrationPage === 'function') {
          window.renderClaimRegistrationPage(viewContainer, param, parts[2], parts[3]);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'tournament-claim':
        if (typeof window.renderTournamentClaimPage === 'function') {
          window.renderTournamentClaimPage(viewContainer, param, parts[2], parts[3]);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'privacy':
        if (typeof window.renderPrivacy === 'function') {
          window.renderPrivacy(viewContainer);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'terms':
        if (typeof window.renderTerms === 'function') {
          window.renderTerms(viewContainer);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'delete-account':
        if (typeof window.renderDeleteAccount === 'function') {
          window.renderDeleteAccount(viewContainer);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'trofeus':
        if (typeof window.renderTrophiesPage === 'function') {
          window.renderTrophiesPage(viewContainer);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'arbitros':
        // v1.6.1-beta: página de árbitros do torneio. Param é o tId.
        if (typeof window.renderArbitrosPage === 'function' && cleanParam) {
          window.renderArbitrosPage(viewContainer, cleanParam);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'historico':
        // Histórico de jogos unificado (LetzPlay importado + Scoreplace), cronológico + filtros.
        if (typeof window._renderHistoricoPage === 'function') {
          window._renderHistoricoPage(viewContainer);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'importar-letzplay':
        // Fluxo guiado de importação do letzplay (detecção da extensão + passo a passo).
        if (typeof window._renderImportarLetzplayPage === 'function') {
          window._renderImportarLetzplayPage(viewContainer);
        } else {
          window.location.replace('#dashboard');
          return;
        }
        break;
      case 'fase-final':
        // v2.6.31: playoff de Liga removido (módulo tournaments-playoff.js deletado —
        // nenhum torneio no banco usava). A fase final agora é uma fase do construtor
        // de fases. Deep-links antigos de #fase-final caem no dashboard.
        window.location.replace('#dashboard');
        return;
      default:
        // Rota desconhecida — redireciona para dashboard
        window.location.replace('#dashboard');
        return;
    }
    } catch (_erroRender) {
      _finalizarTrocaPrincipal();
      // Reporta ANTES de desenhar: se o próprio desenho de erro falhar, o Sentry
      // já tem o original — que é o que interessa pra consertar.
      try {
        if (typeof window._captureException === 'function') {
          window._captureException(_erroRender, { tags: { view: String(view || 'dashboard') } });
        }
        window._warn('[router] render de "' + view + '" falhou:', _erroRender);
        /* ⛔ A REDE DE ERRO NÃO PODE ENGOLIR O QUE TEM CURA. MEDIDO no Android: o
         * `INTERNAL ASSERTION FAILED … Failed to read large IndexedDB value` do Firestore
         * estourou DENTRO do render, foi parar aqui e a recuperação automática (que limpa o
         * cache e recarrega) nunca soube. A pessoa ficava na tela de erro, apertava "tentar de
         * novo" e caía nela outra vez. Quem captura mostra ao detector; ele decide. */
        if (typeof window._recuperarFirestoreSePreciso === 'function') {
          window._recuperarFirestoreSePreciso((_erroRender && _erroRender.message) || String(_erroRender));
        }
      } catch (_e2) {}
      try {
        var _msg = (_erroRender && _erroRender.message) ? String(_erroRender.message) : 'erro desconhecido';
        if (_quadroSeguro && _quadroSeguro.trim()) {
          // A pessoa continua na última tela íntegra e pode seguir navegando. O erro
          // já foi enviado ao Sentry; trocar tudo por uma parede sem contexto era o
          // que transformava uma falha pontual em app inutilizável.
          viewContainer.innerHTML = _quadroSeguro;
          if (typeof window.showNotification === 'function') {
            window.showNotification('Não consegui abrir esta tela agora', 'Sua tela anterior foi mantida. Tente novamente em instantes.', 'warning');
          }
        } else {
          viewContainer.innerHTML =
            '<div style="max-width:520px;margin:2.5rem auto;padding:1.25rem;text-align:center;background:var(--bg-card,#1e2235);border:1px solid var(--border-color,#333);border-radius:14px;">' +
              '<div style="font-size:1rem;font-weight:800;color:var(--text-bright,#fff);margin-bottom:6px;">Não consegui abrir esta tela agora</div>' +
              '<div style="font-size:0.86rem;color:var(--text-muted,#94a3b8);line-height:1.5;margin-bottom:14px;">Tente de novo ou volte ao início.</div>' +
              '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">' +
                '<button class="btn" style="background:var(--primary-color,#007aff);color:#fff;border:none;padding:10px 20px;border-radius:10px;font-weight:700;cursor:pointer;" onclick="if(window.initRouter)window.initRouter()">Tentar de novo</button>' +
                '<button class="btn" style="background:transparent;color:var(--text-main,#ddd);border:1px solid var(--border-color,#444);padding:10px 20px;border-radius:10px;font-weight:600;cursor:pointer;" onclick="window.location.hash=\'#dashboard\'">Início</button>' +
              '</div>' +
            '</div>';
        }
      } catch (_e3) {}
    } finally {
      // Carimba a rota pintada e devolve o flag — inclusive nos `return` do meio do
      // switch e no erro de render (a próxima re-entrada da MESMA rota reconcilia
      // por cima, o que é exatamente o desejado).
      if (!_trocaPrincipal) window._ultimaRotaPintada = _rotaKey;
      window._isSoftRefresh = _prevSoftRefresh;
    }

    // Não há fallback genérico de "Carregando…" aqui. Uma rota assíncrona tem
    // carregador próprio e término com retry; transformar qualquer intervalo vazio em
    // spinner escondia a causa e podia permanecer para sempre quando a Promise travava.
    // O guard de 5s no fim do initRouter continua como última proteção para tela realmente vazia.
  };

  if (window._routerHandler) {
    window.removeEventListener('hashchange', window._routerHandler);
  }
  window._routerHandler = handleRoute;
  // ── UM listener de hashchange, SEMPRE (1.9.74) ─────────────────────────────
  // initRouter() é chamado de ~19 lugares (auth re-chama ~10x no login) e CADA
  // chamada registrava MAIS UM listener — eles acumulavam, e toda navegação
  // passava a rodar handleRoute N vezes (a tela do torneio leva ~2,5s pra pintar;
  // ×N é o "demora e recarrega várias vezes" no aparelho). Registro único: o
  // listener velho sai e entra o closure NOVO (que enxerga o viewContainer e o
  // estado mais recentes).
  if (window._spHashRouteListener) {
    try { window.removeEventListener('hashchange', window._spHashRouteListener); } catch (e) {}
  }
  window._spHashRouteListener = handleRoute;
  window.addEventListener('hashchange', handleRoute);
  handleRoute();

  // v2.4.7b: o boot splash só é finalizado AQUI quando chegamos num estado
  // TERMINAL de DESLOGADO — o Firebase já resolveu (_authStateResolved) E não
  // há usuário (a landing / view legal é a tela final). NÃO finaliza:
  //   • enquanto esperamos o login (authCache rehidratando, auth não resolvido)
  //     — senão o splash some cedo demais e o loader antigo pisca;
  //   • quando logado — nesse caso quem finaliza é o startRealtimeListener,
  //     após PERFIL + 1º snapshot + settle (senão a dashboard aparece antes do
  //     perfil carregar).
  // Antes, o setter genérico disparava no 1º route (antes do auth resolver,
  // quando _waitingForFirstSnapshot ainda não existe), causando exatamente
  // esses dois sintomas (flicker novo↔antigo + dashboard sem perfil).
  // v2.4.74: RECHECK contra a janela do login. onAuthStateChanged seta
  // _authStateResolved=true no TOPO, antes do simulateLoginSuccess setar o
  // currentUser. Logo, durante o boot logado existe um intervalo em que
  // (_authStateResolved && !currentUser) é true — e o setter escondia o splash
  // cedo demais. Agora esperamos ~600ms e só finalizamos se, passada a janela,
  // AINDA não há usuário (deslogado real). Logado → currentUser aparece nesse
  // meio-tempo e quem finaliza é o startRealtimeListener (após perfil + dados).
  // v2.4.92: NÃO revelar como deslogado quando há sessão logada. Sinal
  // AUTORITATIVO = firebase.auth().currentUser (não depende do localStorage,
  // que o iOS pode limpar — por isso a v2.4.91, que olhava só o authCache, não
  // pegava). Esse era o BUG do "continua rápido / abre em ~1,5s": num usuário
  // LOGADO, durante o boot há a janela (_authStateResolved && !AppStore.user)
  // enquanto o login termina; este caminho 'deslogado' escondia o splash cedo.
  // Só finaliza pra DESLOGADO DE VERDADE: sem fb user, sem authCache, sem
  // AppStore.user. Logado → quem revela é o poller do dashboard, no tempo mínimo.
  var _fbUser = function() {
    try { return !!(typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser); } catch (e) { return false; }
  };
  var _hasCache = function() {
    try { return !!localStorage.getItem('scoreplace_authCache'); } catch (e) { return false; }
  };
  var _appUser = function() { return !!(window.AppStore && window.AppStore.currentUser); };
  if (window._authStateResolved && !_fbUser() && !_hasCache() && !_appUser()) {
    setTimeout(function() {
      if (!_fbUser() && !_hasCache() && !_appUser() && !window._waitingForFirstSnapshot) {
        if (typeof window._markBootReady === 'function') window._markBootReady('router-logged-out');
        else window._bootReady = true;
      }
    }, 900);
  }

  // Safety net: never leave a blank screen — if view-container is empty after 5s, go to dashboard.
  //
  // Duas correções (bug "Análise joga pra dashboard na 1ª vez"):
  //  (1) UM timer só. initRouter() roda a cada soft-refresh (onSnapshot), então os
  //      timeouts EMPILHAVAM — um deles vencia no meio de uma navegação posterior e
  //      chutava pra dashboard uma tela que só estava CARREGANDO.
  //  (2) Tela vazia COM loader na frente é carregamento em curso, não tela branca.
  //      Enquanto o loader global (ou o splash de boot) estiver no ar, o guard espera.
  //      Sem isso, qualquer view que busca da rede em >5s na 1ª abertura (Análise:
  //      um doc de perfil por inscrito, sem cache) era abortada.
  try { clearTimeout(window._blankScreenGuard); } catch (e) {}
  window._blankScreenGuard = setTimeout(function() {
    window._blankScreenGuard = null;
    var vc = document.getElementById('view-container');
    if (!vc || vc.innerHTML.trim() !== '') return;
    if (window.location.hash === '#dashboard') return;
    if (document.getElementById('sp-global-loading')) return;
    if (document.getElementById('scoreplace-boot-loader') || document.getElementById('sp-js-boot-overlay')) return;
    window._warn('[router] view-container vazio após 5s — voltando pra dashboard');
    window.location.hash = '#dashboard';
  }, 5000);
}

// O sorteio manual normalmente termina no próprio detalhe do torneio. Nesse
// caso a hash não muda, portanto não existe hashchange para repintar a lista
// nem abrir o resultado. Releia primeiro o torneio dividido (jogos/inscritos
// fora do documento raiz), depois atualize a rota e só então abra a grade.
window._refreshDrawnTournamentHere = function (tId, showResult) {
  var target = '#tournaments/' + encodeURIComponent(String(tId));
  if (typeof window._ensureTournamentLoaded !== 'function') {
    if (typeof window._hideLoading === 'function') window._hideLoading();
    if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
    if (window.showNotification) window.showNotification('Sorteio salvo', 'Atualize o torneio para conferir os jogos.', 'warning');
    return;
  }
  var request = {};
  window._drawResultRefreshRequest = request;
  window._ensureTournamentLoaded(tId, function (loaded) {
    if (window._drawResultRefreshRequest !== request || window.location.hash.split('?')[0] !== target) return;
    window._drawResultRefreshRequest = null;
    if (!loaded) {
      if (typeof window._hideLoading === 'function') window._hideLoading();
      if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
      if (window.showNotification) window.showNotification('Sorteio salvo', 'Os jogos foram registrados, mas a tela não conseguiu recarregá-los. Atualize o torneio para conferir o resultado.', 'warning');
      if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId, 'Sorteio salvo, mas o resultado ainda não carregou. Atualize o torneio para conferir.');
      return;
    }
    if (typeof window.initRouter === 'function') window.initRouter();
    if (typeof window._hideLoading === 'function') window._hideLoading();
    if (typeof window._drawBtnDone === 'function') window._drawBtnDone();
    if (showResult) {
      var current = window._findTournamentById && window._findTournamentById(tId);
      if (current && window._publishedInitialDrawData && window._publishedInitialDrawData(current) &&
          typeof window._openPublishedInitialDrawResult === 'function') {
        window._openPublishedInitialDrawResult(tId);
      } else if (window.showNotification) {
        window.showNotification('Sorteio salvo', 'Os jogos foram registrados, mas o resultado não pôde ser exibido. Abra “Resultado do sorteio” no torneio.', 'warning');
      }
    }
    if (typeof window._phaseGridDrawFinished === 'function') window._phaseGridDrawFinished(tId);
  }, true);
};
