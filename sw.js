// scoreplace.app — Service Worker
// Shell precacheado servido do cache (paint instantâneo), rede em segundo plano.
// Também exibe as notificações de push (FCM) quando o app está fechado.

// ⛔ NUNCA voltar a fazer `importScripts()` do Firebase aqui — nem em qualquer
// outro lugar do topo deste arquivo. FOI A CAUSA DA TELA BRANCA DE ~7s no cold
// start do PWA (relato 12/ago/2026, v1.8.34):
//
//   O SW é MORTO junto com o app. Em toda abertura fria ele é reavaliado do
//   zero, e NENHUM evento `fetch` é despachado antes de o topo do arquivo
//   terminar de rodar. Com os dois `importScripts('https://www.gstatic.com/…')`
//   síncronos aqui em cima, o topo dependia de DNS + TLS + download de dois
//   scripts de OUTRO domínio (≈20KB gzip, ~300ms cada em fibra; segundos no
//   4G com rádio dormindo) mais `initializeApp()` + `messaging()`. Só DEPOIS
//   disso o pedido do próprio index.html começava a ser respondido — e atrás
//   dele os 7 CSS e os 3 scripts de <head>, todos render-blocking. Enquanto
//   isso a tela fica BRANCA: nem o splash inline do index.html tinha chegado a
//   pintar. A 2ª abertura era mais rápida porque o gstatic já estava no cache
//   HTTP e o processo do SW às vezes ainda vivia.
//
// O SDK não é necessário: `sendPushNotification` (functions-autodraw/index.js)
// manda DATA-ONLY para a web, então o `push` chega como Web Push padrão e o
// payload é lido direto de `event.data.json()`. Sem SDK, o topo deste arquivo
// roda em ~1ms e o fetch da navegação sai na hora.

// Exibe a notificação de push. Handler NATIVO (registrado no topo, como o spec
// exige) — sem SDK, sem rede, sem I/O antes de poder responder fetch.
self.addEventListener('push', function(event) {
  // ⚠️ CONTRATO DATA-ONLY (espelha o comentário da CF `sendPushNotification`):
  // a mensagem web NÃO pode conter payload `notification` — se contiver, o
  // navegador exibe uma cópia automática ALÉM desta → notificação DUPLICADA.
  // Tudo (title/body/link/type/tournamentId/tag) viaja em `data`. O fallback
  // pra `notification` fica só por compat com mensagens antigas.
  var raw = {};
  try { raw = (event.data && event.data.json()) || {}; } catch (e) { raw = {}; }
  // O FCM entrega `{ data: {...}, from, fcmMessageId, ... }`. Algumas versões
  // aninham sob `firebase-messaging-msg-data`; os dois formatos são aceitos.
  var env = raw['firebase-messaging-msg-data'] || raw;
  var data = env.data || {};
  var note = env.notification || {};
  var title = data.title || note.title || 'scoreplace.app';
  var body = data.body || note.body || '';
  var link = data.link || (env.fcmOptions && env.fcmOptions.link) || '/';
  // `tag` estável: entregas repetidas (retry, multi-aba, race) substituem a
  // notificação anterior em vez de empilhar — só uma aparece na tela.
  var tag = data.tag || ('scoreplace|' + (data.type || '') + '|' + (data.tournamentId || ''));

  // ⚠️ APP ABERTO NA FRENTE = TOAST, NÃO NOTIFICAÇÃO DO SISTEMA.
  // Era o SDK do Firebase que fazia esta separação sozinho: com uma aba visível
  // ele NÃO disparava o `onBackgroundMessage`, e em vez disso entregava a
  // mensagem à página, onde o `messaging.onMessage` mostra o toast in-app. Sem
  // o SDK aqui, um `showNotification` incondicional passaria a somar
  // notificação do sistema AO toast — a mesma coisa aparecendo duas vezes, que
  // é exatamente o defeito que a v2.1.92 corrigiu. Ver [[project_notification_dedup]].
  // Então o SW refaz a separação: cliente visível → manda pra página (toast);
  // ninguém olhando → notificação do sistema.
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(list) {
      var visivel = list.filter(function(c) { return c.visibilityState === 'visible'; });
      if (visivel.length) {
        visivel.forEach(function(c) {
          c.postMessage({ type: 'SP_PUSH', data: data, notification: note });
        });
        return;
      }
      return self.registration.showNotification(title, {
        body: body,
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag: tag,
        renotify: false,
        data: { url: link },
        vibrate: [200, 100, 200]
      });
    })
  );
});

// Handle notification click — open the app at the relevant tournament
self.addEventListener('notificationclick', function(event) {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clientList) {
      // If app is already open, focus it and navigate
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i];
        if (client.url.indexOf(self.location.origin) === 0 && 'focus' in client) {
          client.focus();
          if (url !== '/') client.navigate(url);
          return;
        }
      }
      // Otherwise open a new window
      return clients.openWindow(url);
    })
  );
});

var CACHE_NAME = 'scoreplace-v3.1.13';
// NOTE: js/release-notes.js NÃO entra aqui de propósito — é lazy-loaded só
// quando o usuário abre "Notas de versões" no Help. Adicioná-lo ao precache
// faria cache.addAll baixar 1MB durante o SW install, anulando o ganho do
// lazy-load. O fetch handler runtime (network-first p/ same-origin) cacheia
// na primeira solicitação de quem realmente abre o changelog.
var STATIC_ASSETS = [
  '/',
  '/index.html',
  '/open.html',
  '/tv-live.html',
  '/css/style.css',
  '/css/components.css',
  '/css/layout.css',
  '/css/bracket.css',
  '/css/responsive.css',
  '/css/trophies.css',
  '/js/theme.js',
  // v1.7.94: os DICIONÁRIOS entram no precache. Todo o TEXTO da interface sai daqui —
  // se `i18n-pt.js` não executa, `_t()` devolve a chave e a tela inteira vira
  // "landing.tagline"/"landing.feat1Title". Era o único bloco do caminho crítico fora
  // do precache, e o `ignoreSearch` do fallback (ver o fetch handler) é o que faz estas
  // entradas, gravadas sem `?v=`, casarem com a requisição versionada.
  '/js/i18n.js',
  '/js/i18n-pt.js',
  '/js/i18n-en.js',
  '/js/sentry-init.js',
  '/js/logger.js',
  '/js/analytics.js',
  '/js/notification-catalog.js',
  '/js/views/identity-core.js',
  '/js/views/persist-core.js',
  '/js/store.js',
  '/js/lojas-config.js',
  '/js/domain/next-match.js',
  '/js/domain/participant-slot-core.js',
  '/js/domain/phase-call-order.js',
  '/js/domain/phase-advance-options.js',
  '/js/domain/referee-roster.js',
  '/js/domain/regulation-upload-policy.js',
  '/js/casual-stats-core.js',
  '/js/firebase-db.js',
  '/js/notifications.js',
  '/js/ui.js',
  '/js/router.js',
  '/js/main.js',
  '/js/deep-link.js',
  '/js/pwa-migrate-banner.js',
  '/js/views/dashboard.js',
  '/js/views/tournament-date-card.js',
  '/js/domain/match-day.js',
  '/js/domain/monarch-series-group.js',
  '/js/domain/monarch-court-series.js',
  '/js/views/tournaments-utils.js',
  '/js/views/weather.js',
  '/js/views/tournaments-sharing.js',
  '/js/views/tournament-sumula.js',
  '/js/views/tournaments-analytics.js',
  '/js/views/tournaments-organizer.js',
  '/js/views/tournaments.js',
  '/js/views/sport-rules.js',
  '/js/views/create-tournament.js',
  '/js/views/bracket-logic.js',
  '/js/views/bracket-model.js',
  '/js/views/bracket.js',
  '/js/views/bracket-ui.js',
  '/js/views/live-score-layout.js',
  '/js/domain/match-timing.js',
  '/js/domain/court-occupancy.js',
  '/js/views/tv-live.js',
  '/js/domain/tournament-contingency-db.js',
  '/js/domain/tournament-contingency-sync.js',
  '/js/domain/tournament-contingency-web.js',
  '/js/views/tournament-contingency-protocol.js',
  '/js/views/tournament-contingency-ui.js',
  '/js/domain/tv-result-visibility.js',
  '/js/views/phases-engine.js',
  '/js/views/team-formation.js',
  '/js/views/liga-substitution.js',
  '/js/views/wo-claim.js',
  '/js/views/wo-core.js',
  '/js/views/participants.js',
  '/js/views/rules.js',
  '/js/views/explore.js',
  '/js/domain/notification-score.js',
  '/js/views/notifications-view.js',
  '/js/views/auth.js',
  '/js/vendor/web-vitals-4.2.4.iife.js',
  '/js/field-vitals.js',
  '/js/views/host-transfer.js',
  '/js/views/tournaments-categories.js',
  '/js/views/tournaments-enrollment.js',
  '/js/views/tournaments-enrollment-report.js',
  '/js/views/tournaments-draw-prep.js',
  '/js/views/draw-decisions.js',
  '/js/views/tournaments-draw.js',
  '/js/views/landing.js',
  '/js/views/privacy.js',
  '/js/views/terms.js',
  '/js/views/delete-account.js',
  '/js/views/terms-acceptance.js',
  '/js/trophy-catalog.js',
  '/js/trophies.js',
  '/js/views/trophies-view.js',
  '/js/views/arbitros.js',

  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/icons/icon-180.png',
  '/icons/icon-16.png',
  '/icons/icon-32.png',
  '/icons/icon-192.svg',
  '/icons/icon-512.svg',
  '/icons/icon-maskable.svg',
  '/icons/logo-podium.svg',
  '/icons/logo-podium-header.svg',
  '/icons/logo-wordmark.svg',
  '/icons/favicon.svg',
  '/icons/scoreplace-lockup-inverse.svg',
  '/icons/scoreplace-lockup.svg',
  '/icons/scoreplace-wordmark-inverse.svg'
];

// Domains that should NEVER be cached (APIs, auth, real-time data)
var NO_CACHE_PATTERNS = [
  'firestore.googleapis.com',
  'firebase',
  'identitytoolkit',
  'securetoken',
  'googleapis.com/identitytoolkit',
  'maps.googleapis.com',
  'openweathermap.org'
];

function _firebaseShellScript(url) {
  return url.origin === 'https://www.gstatic.com' && !url.search &&
    /^\/firebasejs\/\d+\.\d+\.\d+\/firebase-(?:app|auth|firestore|app-check|messaging|functions|analytics)-compat\.js$/.test(url.pathname);
}

function _firebaseShellUrls(html) {
  var sources = Array.from(html.matchAll(/src\s*=\s*"(https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+)"/g));
  return sources.map(function(item) { return item[1]; })
    .filter(function(url) { return _firebaseShellScript(new URL(url)); });
}

// Listen for skip waiting message from the page
self.addEventListener('message', function(event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Lê o index.html recém-baixado e devolve as URLs VERSIONADAS (com `?v=`) dos
// css/js de mesma origem que ele referencia.
//
// POR QUE ISTO EXISTE: a lista STATIC_ASSETS acima é gravada SEM query
// (`/js/store.js`), mas a página sempre pede COM (`/js/store.js?v=1.8.34`).
// Sem esta etapa, o cache-first por URL exata nunca casaria na PRIMEIRA
// abertura depois de um deploy — justo a que o usuário faz logo em seguida —
// e ela voltaria a ser uma abertura 100% dependente da rede. Com ela, o SW
// novo já instala com as URLs exatas que a página vai pedir.
// (As entradas sem query continuam existindo: são elas que o fallback offline
// alcança via `ignoreSearch` — ver o comentário no fetch handler.)
// ⚠️ SÓ O QUE BLOQUEIA A PINTURA — o `<head>`. Isto já pegou TODO js/css com `?v=` da
// página (~90 arquivos) e os buscava de UMA VEZ (Promise.all). Como o `CACHE_NAME` muda a
// cada versão, TODA primeira abertura depois de um deploy disparava esse download inteiro
// COMPETINDO POR BANDA com a própria página — MEDIDO em produção (13/ago, 4G a 10Mbps):
// first-paint em 15.880ms na 1ª abertura contra 22ms na 2ª, com a folha de fontes levando
// 11.111ms *vinda do cache* (ou seja: a espera era fila, não rede). É a tela branca de
// volta, por um caminho diferente do que a 1.8.35 fechou.
// Os ~80 scripts `defer` do <body> NÃO precisam estar aqui: eles não seguram o primeiro
// pixel e entram no cache sozinhos, pelo runtime, na primeira vez que a página os pede.
function _versionedShellUrls(html) {
  var out = [];
  var head = html.split(/<\/head>/i)[0] || '';   // recorta o <head>: o resto é defer
  var re = /(?:src|href)\s*=\s*["']([^"']+\.(?:js|css)\?v=[^"']+)["']/g;
  var m;
  while ((m = re.exec(head)) !== null) {
    var u = m[1];
    if (u.indexOf('http') === 0 && u.indexOf(self.location.origin) !== 0) continue; // outra origem
    try { out.push(new URL(u, self.location.origin).href); } catch (e) {}
  }
  return out;
}
// Busca em SÉRIE (não Promise.all): mesmo curta, a lista não pode disputar banda com a
// página que está pintando. Um arquivo que falhe não derruba os outros.
function _cacheEmSerie(cache, urls) {
  return urls.reduce(function (p, u) {
    return p.then(function () { return cache.add(u).catch(function () {}); });
  }, Promise.resolve());
}

// Install: pre-cache static assets
self.addEventListener('install', function(event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      // Em SÉRIE, como a 2ª passada: o install roda enquanto o SW velho ainda
      // serve a página — `addAll` em paralelo disputava banda com o load dela.
      return _cacheEmSerie(cache, STATIC_ASSETS).then(function() {
        // Segunda passada: as MESMAS coisas, sob a URL versionada que a página pede.
        // `cache.add` uma a uma (nunca addAll) pra que um arquivo que falhe não
        // derrube o precache inteiro.
        return fetch('/index.html', { cache: 'reload' }).then(function(r) {
          return r.ok ? r.text() : '';
        }).then(function(html) {
          if (!html) return;
          return _cacheEmSerie(cache, _versionedShellUrls(html).concat(_firebaseShellUrls(html)));
        }).catch(function() {});
      });
    }).then(function() {
      return self.skipWaiting();
    })
  );
});

// Activate: MIGRA o cache antigo antes de apagá-lo.
// ⛔ Apagar direto era o agravante da tela preta de 24/ago/2026: cada deploy
// (e o dono publica várias vezes por dia) jogava fora TODO o runtime-cache —
// inclusive os ~80 scripts defer cujo `?v=` NÃO mudou naquele deploy (o
// cache-buster é por arquivo). O primeiro load pós-deploy virava carga 100%
// pela rede: boot de segundos no celular, atrás do splash. Copiar as entradas
// pro cache novo preserva tudo que continua válido — o cache-first casa URL
// EXATA com `?v=`, então arquivo que MUDOU tem URL nova, dá miss e vai à rede:
// zero risco de versão misturada. O que sobrar de entrada morta some no
// próximo ciclo (o cache antigo inteiro é apagado ao fim).
self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys().then(function(keys) {
      var old = keys.filter(function(k) { return k !== CACHE_NAME; });
      return caches.open(CACHE_NAME).then(function(novo) {
        return Promise.all(old.map(function(k) {
          return caches.open(k).then(function(velho) {
            return velho.keys().then(function(reqs) {
              return Promise.all(reqs.map(function(req) {
                return novo.match(req).then(function(ja) {
                  if (ja) return;
                  return velho.match(req).then(function(resp) {
                    if (resp) return novo.put(req, resp);
                  });
                }).catch(function() {});
              }));
            });
          }).catch(function() {});
        }));
      }).then(function() {
        return Promise.all(old.map(function(k) { return caches.delete(k); }));
      });
    }).then(function() {
      return self.clients.claim();
    })
  );
});

// Same-origin que AINDA NÃO ESTÁ no cache sob a URL exata: rede primeiro,
// cache como rede de segurança. É o caminho da primeira vez que cada arquivo é
// pedido (e de tudo que não faz parte do shell).
function _networkFirst(event) {
  // v1.3.64: requisição de NAVEGAÇÃO (documento HTML) força bypass do cache HTTP via
  // cache:'reload'. O index.html vem com max-age e SEM cache-buster no próprio HTML
  // → sem isto o SW podia servir HTML velho (JS travado na versão anterior).
  // Assets estáticos têm ?v= único, então não precisam. Ver [[project_pwa_auto_update]].
  var _isNav = (event.request.mode === 'navigate');
  var _fetchReq = _isNav
    ? new Request(event.request.url, { cache: 'reload', credentials: 'same-origin', redirect: 'follow' })
    : event.request;
  return fetch(_fetchReq).then(function(response) {
    if (response && response.status === 200) {
      var clone = response.clone();
      caches.open(CACHE_NAME).then(function(cache) {
        cache.put(event.request, clone);
      });
    }
    return response;
  }).catch(function() {
    // Network failed — fallback to cache (offline support).
    //
    // v1.7.94 · `ignoreSearch` — POR QUE ISTO É O CONSERTO DA LANDING EM CHAVES CRUAS.
    // Todo asset carrega `?v=<versão>`, e o cache de runtime guarda a URL COM a query.
    // Então, no primeiro load DEPOIS de um deploy, as URLs são todas novas e
    // `caches.match(request)` (que casa a URL INTEIRA) não acha NADA — a versão
    // anterior está no cache sob outro `?v=`. Ou seja: exatamente na janela em que a
    // rede mais tropeça (troca de arquivos no servidor + SW novo purgando o cache
    // antigo), o fallback offline não existia e o script simplesmente não executava.
    // Quando quem não executa é `i18n-pt.js`, `_t()` devolve a CHAVE e a tela mostra
    // "landing.tagline"/"LANDING.CTA" — que é o print do dono em 10/ago, minutos
    // depois do deploy da 1.7.93 (o HTML servido estava correto, os arquivos vinham
    // 200, e um load limpo renderizava certo: era a janela de troca).
    // Com `ignoreSearch`, um fetch que falhou cai na ÚLTIMA cópia boa do mesmo
    // arquivo, mesmo que gravada sob outra versão. Servir um dicionário de uma versão
    // atrás é incomparavelmente melhor que servir a tela em chaves cruas — e isto só
    // roda quando a rede JÁ falhou; no caminho normal a rede manda.
    return caches.match(event.request, { ignoreSearch: true }).then(function(cached) {
      if (cached) return cached;
      // ⛔ NUNCA resolver com undefined: `respondWith(undefined)` mata a página
      // inteira com "Returned response is null" — no PWA standalone isso é TELA
      // PRETA sem mensagem nenhuma (medido no simulador, 24/ago/2026). Acontece
      // no pior momento possível: primeira visita (cache vazio) com a rede
      // tropeçando, ou depois de o iOS expulsar o cache. Navegação ganha uma
      // página mínima com botão de tentar de novo; asset ganha um erro de rede
      // honesto (o script falha como falharia sem SW, sem derrubar o resto).
      if (_isNav) return _paginaSemRede();   // FONTE ÚNICA da página de "sem conexão"
      return Response.error();
    });
  });
}

/* ══ R1.0 · NAVEGAÇÃO ONLINE NUNCA COMEÇA COM SHELL DE OUTRA VERSÃO ═════════════
 *
 * ⛔ O QUE ESTAVA ERRADO, e por que era invisível. A navegação caía no mesmo
 * cache-first dos assets. O request de navegação é `/` — SEM `?v=` —, e o precache
 * guarda `/` e `/index.html` desde o install de QUALQUER versão anterior. Então a
 * navegação dava HIT quase sempre e o SW respondia com o index.html VELHO,
 * revalidando só em segundo plano.
 *
 * ⛔ E o `?v=` NÃO salvava, ao contrário do que o comentário antigo aqui prometia.
 * O cache-buster é só QUERY: `/js/store.js?v=2.1.63` e `/js/store.js?v=2.1.69` são o
 * MESMO arquivo no Hosting. Quando o shell velho pedia `?v=2.1.63` e o cache não
 * tinha mais aquela entrada, a requisição ia à rede — e a rede devolvia o conteúdo
 * ATUAL. Resultado medido em produção (31/ago/2026): shell 2.1.63 executando JS
 * 2.1.67–2.1.69. Execução híbrida, com o `_checkForUpdate` calado, porque ele compara
 * version.txt com o JS RODANDO — e o JS rodando estava certo. Quem estava velho era o
 * documento, e ninguém perguntava a versão dele.
 * Nessa mistura, `inscritos`, Novidades e "Seus últimos resultados" aparecem vazios
 * com o dado canônico intacto no banco.
 *
 * ⭐ AGORA: navegação vai à REDE primeiro (`cache:'reload'`, que também pula o cache
 * HTTP do navegador). O cache só entra quando a rede REALMENTE falhou.
 *
 * ⚠️ O CUSTO É UM ROUND-TRIP, e só do DOCUMENTO. Os 7 CSS e os scripts de <head> —
 * que são o que segura o primeiro pixel, e a razão do cache-first ter nascido em
 * 1.8.35 — continuam vindo do cache por URL exata. A tela branca que aquela versão
 * fechou não volta por aqui: o que passou a esperar a rede é uma resposta de ~30 KB,
 * não a fila de 90 arquivos.
 */
function _paginaSemRede() {
  // ⛔ NUNCA resolver navegação com undefined nem com Response.error():
  // `respondWith(undefined)` mata a página com "Returned response is null" — no PWA
  // standalone isso é TELA PRETA sem mensagem nenhuma (medido no simulador,
  // 24/ago/2026). Uma página mínima com botão é o piso.
  return new Response(
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>scoreplace.app</title></head>' +
    '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f172a;color:#e2e8f0;font-family:-apple-system,sans-serif;text-align:center">' +
    '<div><p style="font-size:1.05rem;margin:0 0 16px">Sem conexão com o servidor.</p>' +
    '<button onclick="location.reload()" style="font-size:1rem;font-weight:700;padding:12px 28px;border-radius:10px;border:0;background:#16a34a;color:#fff">Tentar de novo</button></div>' +
    '</body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

/* O shell do cache SÓ pode ser servido se este cache consegue entregar, sob a URL
 * EXATA que ele pede, todo o <head> render-blocking dele.
 *
 * ⛔ POR QUE CONFERIR EM VEZ DE SÓ DEVOLVER: offline, um asset que não está sob a URL
 * exata cai no `ignoreSearch` de `_networkFirst` e recebe a cópia de OUTRA versão —
 * que é exatamente a mistura que esta leva existe pra proibir. Conferindo antes, ou o
 * shell velho é servido COERENTE (ele e todo o <head> dele, da mesma build — que é o
 * que a regra permite offline), ou não é servido shell nenhum e a pessoa vê a página
 * de "sem conexão", que é honesta. ⚠️ O `ignoreSearch` continua existindo pros scripts
 * `defer`, que não seguram a pintura — tirá-lo de lá é o que trouxe a landing em
 * chaves cruas em 10/ago (ver o comentário em `_networkFirst`).
 */
function _shellCoerenteDoCache(event) {
  return caches.open(CACHE_NAME).then(function(cache) {
    return cache.match(event.request).then(function(hit) {
      return hit || cache.match('/index.html') || null;
    }).then(function(shell) {
      if (!shell) return null;
      return shell.clone().text().then(function(html) {
        var urls = _versionedShellUrls(html);
        if (!urls.length) return shell;   // shell sem <head> versionado: nada a misturar
        return Promise.all(urls.map(function(u) { return cache.match(u); }))
          .then(function(hits) {
            var faltam = hits.filter(function(h) { return !h; }).length;
            if (faltam) return null;      // ⛔ serviria MISTURADO — melhor não servir
            return shell;
          });
      }).catch(function() { return null; });
    });
  }).catch(function() { return null; });
}

/* ⚠️ O PRAZO EXISTE PORQUE "REDE PENDURADA" NÃO É "REDE QUE FALHOU".
 * `fetch` numa conexão que aceita a conexão e nunca responde não rejeita NUNCA — e
 * navegação rede-primeiro sem prazo é a tela branca de 1.8.35 de volta, por um caminho
 * novo. É a mesma lição do conferidor da R0.4.2: prazo é RELÓGIO DE PAREDE armado por
 * nós, nunca a promessa de um timeout de biblioteca.
 * ⭐ E estourar o prazo NÃO reabre a mistura: o que se serve no lugar é o shell
 * COERENTE do cache (ele e todo o <head> dele, da mesma build), então o carregamento
 * inteiro é de uma versão só. O `_checkForUpdate`, que agora enxerga o
 * `<meta sp-shell>`, percebe que aquela versão não é a atual e atualiza. */
var PRAZO_NAVEGACAO_MS = 1800;

function _respostaTv(event) {
  var req = new Request(event.request.url, { cache: 'reload', credentials: 'same-origin', redirect: 'follow' });
  var rede = fetch(req).then(function(resp) {
    if (resp && resp.status === 200) {
      var copia = resp.clone();
      caches.open(CACHE_NAME).then(function(cache) { return cache.put(event.request, copia); }).catch(function() {});
    }
    return resp;
  });
  var prazo = new Promise(function(resolve) {
    setTimeout(function() { resolve(null); }, PRAZO_NAVEGACAO_MS);
  });
  function fallback() {
    return caches.open(CACHE_NAME).then(function(cache) {
      return cache.match('/tv-live.html', { ignoreSearch: true });
    }).then(function(cached) {
      return cached || new Response('Tela No Ar indisponível sem conexão.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    });
  }
  return Promise.race([rede, prazo]).then(function(resp) {
    return resp && resp.status === 200 ? resp : fallback();
  }).catch(fallback);
}

function _navegacaoRedePrimeiro(event) {
  // `cache:'reload'` pula o cache HTTP do navegador — sem isto o `max-age` do Hosting
  // devolveria um index velho DE DENTRO do navegador, com o SW inocente.
  var req = new Request(event.request.url, { cache: 'reload', credentials: 'same-origin', redirect: 'follow' });
  if (new URL(event.request.url).pathname === '/tv-live.html') return _respostaTv(event);
  var _estourou = false;
  var _prazo = new Promise(function(resolve) {
    setTimeout(function() { _estourou = true; resolve('__PRAZO__'); }, PRAZO_NAVEGACAO_MS);
  });
  var _daRede = fetch(req).then(function(resp) {
    // ⚠️ Guarda no cache MESMO se o prazo já estourou: esta resposta é a versão nova, e
    // é ela que a próxima navegação vai encontrar.
    if (resp && resp.status === 200) {
      var _c = resp.clone();
      caches.open(CACHE_NAME).then(function(cache) { cache.put(event.request, _c); }).catch(function() {});
    }
    return resp;
  });
  return Promise.race([_daRede, _prazo]).then(function(qual) {
    if (qual === '__PRAZO__' || _estourou) {
      return _shellCoerenteDoCache(event).then(function(cached) {
        return cached || _daRede.catch(function() { return _paginaSemRede(); });
      });
    }
    return _naRespostaDaRede(event, qual);
  }).catch(function() {
    return _shellCoerenteDoCache(event).then(function(cached) { return cached || _paginaSemRede(); });
  });
}

function _naRespostaDaRede(event, resp) {
  return Promise.resolve().then(function() {
    if (resp && resp.status === 200) return resp;   // já foi pro cache lá em cima
    // Rede respondeu, mas com shell inutilizável (5xx/404). Não é "offline", e mesmo
    // assim servir a página quebrada não ajuda ninguém: tenta o cache coerente.
    return _shellCoerenteDoCache(event).then(function(cached) { return cached || resp; });
  });
}

// Fetch: navegação pela REDE (coerência de versão), assets do cache por URL exata
self.addEventListener('fetch', function(event) {
  var url = event.request.url;

  // Skip non-GET requests
  if (event.request.method !== 'GET') return;

  // Skip chrome-extension and other non-http
  if (url.indexOf('http') !== 0) return;

  // The local Firebase adapter is a static script, not an API response.
  var scriptUrl = event.request.destination === 'script' ? new URL(url) : null;
  var localFirebaseAdapter = scriptUrl && scriptUrl.origin === self.location.origin &&
    scriptUrl.pathname === '/js/firebase-db.js';
  if (!localFirebaseAdapter && !(scriptUrl && _firebaseShellScript(scriptUrl))) {
    for (var i = 0; i < NO_CACHE_PATTERNS.length; i++) {
      if (url.indexOf(NO_CACHE_PATTERNS[i]) !== -1) return;
    }
  }

  // v4.5.96: pings de checagem de versão (_checkForUpdate) NÃO passam pelo SW — vão
  // direto à rede (fresh) e NÃO entram no cache. Sem isso, cada ping com `?_swcheck=<now>`
  // (URL única) virava uma entrada nova no cache → inchaço até o próximo bump.
  if (url.indexOf('_swcheck') !== -1) return;

  // `version.txt` é o ÁRBITRO do auto-update (`_checkForUpdate` compara com o
  // SCOREPLACE_VERSION rodando e, se diferir, nuke + reload). Servir isso do
  // cache seria o SW respondendo "você está atualizado" com a cópia velha — o
  // app nunca mais sairia da versão presa. Vai SEMPRE à rede, mesmo sem
  // `_swcheck` (chamadas diretas/curl também).
  if (url.indexOf('/version.txt') !== -1) return;
  if (url.indexOf('/release.json') !== -1) return;
  // A eleição regional precisa sempre do manifesto corrente, inclusive sob SW antigo.
  if (url.indexOf('/operation-regions') !== -1) return;

  // ── SHELL: CACHE PRIMEIRO, REDE ATRÁS ──────────────────────────────────
  // Se a URL EXATA (com `?v=`) já está no cache, responde na hora e revalida em
  // segundo plano. É isto que mata a tela branca: numa abertura fria o pedido
  // do index.html e o dos 7 CSS + scripts de <head> (todos render-blocking) não
  // esperam mais um round-trip cada.
  //
  // ⚠️ A comparação é por URL EXATA, COM a query, DE PROPÓSITO — o contrário do
  // fallback offline logo abaixo, que usa `ignoreSearch`. Aqui `ignoreSearch`
  // seria um BUG: um index.html novo (`?v=N+1`) receberia os js/css do cache
  // gravados sob `?v=N` — versões misturadas no mesmo carregamento. Com a URL
  // exata, `?v=` novo = miss = vai à rede; só serve do cache o que é exatamente
  // aquele arquivo naquela versão. Ver [[project_pwa_auto_update]].
  if (url.indexOf(self.location.origin) === 0) {
    // ── ⭐ R1.0 · NAVEGAÇÃO É REDE PRIMEIRO. Sai do caminho cache-first. ────────
    // Ver `_navegacaoRedePrimeiro` logo acima do fetch handler pro porquê inteiro.
    if (event.request.mode === 'navigate') {
      event.respondWith(_navegacaoRedePrimeiro(event));
      return;
    }
    event.respondWith(
      caches.match(event.request).then(function(cached) {
        if (!cached) return null;
        // Revalida em segundo plano — o usuário já recebeu a resposta. Como a
        // chave é a URL EXATA com `?v=`, o que volta da rede é o MESMO arquivo:
        // isto atualiza bytes, nunca troca de versão.
        fetch(event.request).then(function(fresh) {
          if (fresh && fresh.status === 200) {
            var c = fresh.clone();
            caches.open(CACHE_NAME).then(function(cache) { cache.put(event.request, c); });
          }
        }).catch(function() {});
        return cached;
      }).then(function(cached) {
        if (cached) return cached;
        return _networkFirst(event);
      })
    );
    return;
  }

  // For third-party assets: cache-first with network fallback
  if (url.indexOf('http') === 0) {
    event.respondWith(
      caches.match(event.request).then(function(cached) {
        if (cached) return cached;
        return fetch(event.request).then(function(response) {
          if (response && response.status === 200) {
            var clone = response.clone();
            caches.open(CACHE_NAME).then(function(cache) {
              cache.put(event.request, clone);
            });
          }
          return response;
        });
      })
    );
    return;
  }

  // External resources (fonts, CDN): cache-first
  event.respondWith(
    caches.match(event.request).then(function(cached) {
      return cached || fetch(event.request).then(function(response) {
        if (response && response.status === 200 && response.type !== 'opaque') {
          var clone = response.clone();
          caches.open(CACHE_NAME).then(function(cache) {
            cache.put(event.request, clone);
          });
        }
        return response;
      });
    })
  );
});
