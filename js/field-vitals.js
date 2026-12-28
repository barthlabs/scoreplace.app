/* Medição opcional, consentida por conta e dispositivo. */
(function (root) {
  'use strict';

  // A disponibilidade depende da configuração versionada, sem overrides locais.
  const flags = root.SP_FLAGS;
  const available = flags !== null && typeof flags === 'object' &&
    flags['field-vitals']?.on === true;
  const routes = ['dashboard', 'tournaments', 'notifications', 'profile', 'explore', 'presence', 'casual'];
  const supportedMetrics = ['LCP', 'INP', 'CLS'];
  const auth = root.firebase?.apps?.length ? root.firebase.auth() : null;
  const storageKey = id => 'sp_field_vitals_consent_v1:' + id;
  const entryRoute = route(root.location.hash);
  const entryWidth = width(root.innerWidth);
  const sent = new Set();
  let uid = null;
  let documentUid = null;
  let stopped = false;
  let queue = {};

  function route(hash) {
    const first = String(hash || '').replace(/^#/, '').split(/[/?]/)[0];
    if (!first) return 'dashboard';
    if (first === 'meus-torneios' || first === 'tournament') return 'tournaments';
    return routes.includes(first) ? first : null;
  }

  function width(size) {
    return size < 600 ? 'small' : size < 1024 ? 'medium' : 'large';
  }

  function hasConsent(id = uid) {
    if (!available || !id) return false;
    try {
      return root.localStorage.getItem(storageKey(id)) === 'yes';
    } catch (_) {
      return false;
    }
  }

  function stop() {
    queue = {};
    stopped = true;
  }

  function canSend(id) {
    return !stopped && Boolean(id) && uid === id && documentUid === id &&
      auth?.currentUser?.uid === id && hasConsent(id);
  }

  function reportDeliveryFailure() {
    root.console?.warn('A amostra das métricas de desempenho não foi enviada.');
  }

  function flush() {
    const owner = documentUid;
    if (!canSend(owner)) {
      queue = {};
      return;
    }
    const metrics = Object.values(queue).filter(metric => !sent.has(metric.name));
    queue = {};
    if (!metrics.length) return;
    metrics.forEach(metric => sent.add(metric.name));
    // Entrega de melhor esforço. A resposta nunca altera o estado da fila.
    try {
      const submission = root.FirestoreDB?._callFn('recordFieldVitals',
        { route: entryRoute, width: entryWidth, metrics },
        { canSend: () => canSend(owner) });
      submission?.catch(reportDeliveryFailure);
    } catch (_) {
      reportDeliveryFailure();
    }
  }

  function receive(metric) {
    if (!canSend(documentUid) || !supportedMetrics.includes(metric.name) ||
        sent.has(metric.name) || !Number.isFinite(metric.value)) return;
    queue[metric.name] = { name: metric.name, value: metric.value };
    if (root.document.visibilityState === 'hidden') root.setTimeout(flush, 0);
  }

  function syncConsentControl(consented) {
    const checkbox = root.document.getElementById('profile-field-vitals');
    if (checkbox) checkbox.checked = consented;
  }

  function authChanged(user) {
    uid = user?.uid || null;
    if (documentUid && uid !== documentUid) stop();
    const consented = hasConsent();
    syncConsentControl(consented);
    if (!entryRoute || documentUid || stopped || !consented) return;

    const vitals = root.webVitals;
    if (!vitals?.onLCP || !vitals.onINP || !vitals.onCLS) return;
    documentUid = uid;
    vitals.onLCP(receive);
    vitals.onINP(receive);
    vitals.onCLS(receive);
  }

  function setConsent(enabled) {
    if (!available || !uid || auth?.currentUser?.uid !== uid) return false;
    if (!enabled) stop();
    try {
      if (enabled) root.localStorage.setItem(storageKey(uid), 'yes');
      else root.localStorage.removeItem(storageKey(uid));
      return true;
    } catch (_) {
      stop();
      return false;
    }
  }

  root.FieldVitals = { isAvailable: () => available, hasConsent, setConsent, route, width };
  if (!available || !auth) return;
  root.document.addEventListener('visibilitychange', () => {
    if (root.document.visibilityState === 'hidden') root.setTimeout(flush, 0);
  });
  root.addEventListener('pagehide', flush);
  root.addEventListener('storage', event => {
    if (!uid || (event.key !== null && event.key !== storageKey(uid)) ||
        event.storageArea !== root.localStorage) return;
    const consented = hasConsent();
    if (!consented || (event.key !== null && event.newValue !== 'yes')) stop();
    syncConsentControl(consented);
  });
  auth.onAuthStateChanged(authChanged);
})(window);
