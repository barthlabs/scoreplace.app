'use strict';
/* O PWA ABRE SEM TELA BRANCA — node tests/sw-abre-sem-tela-branca.test.js
 *
 * ╔══════════════════════════════════════════════════════════════════════════╗
 * ║  LEIA ISTO ANTES DE MEXER EM sw.js, index.html <head> OU _applyUpdate.    ║
 * ╚══════════════════════════════════════════════════════════════════════════╝
 *
 * ESTE ARQUIVO GUARDA UM INVARIANTE, NÃO UM BUG:
 *
 *     O APP TEM QUE CONSEGUIR PINTAR SEM ESPERAR A REDE — EM TODO CARREGAMENTO,
 *     INCLUSIVE O PRIMEIRO DEPOIS DE CADA DEPLOY.
 *
 * A "tela branca na abertura" já voltou TRÊS VEZES, por TRÊS mecanismos
 * diferentes, todos com o MESMO sintoma para o dono:
 *
 *   1) v1.8.35 — o TOPO do sw.js fazia `importScripts()` de outra origem. O spec
 *      não despacha nenhum `fetch` antes de o topo terminar → nem o pedido do
 *      index.html começava.
 *   2) v1.8.49 — o `install` precacheava a PÁGINA INTEIRA (90 arquivos), em
 *      paralelo, disputando banda com a página que estava tentando pintar.
 *   3) v1.8.50 — `_applyUpdate` (store.js) fazia `unregister()` do SW antes do
 *      reload → a página recarregava SEM CONTROLLER (medido: `controller`
 *      null, `navigation.workerStart` 0) e baixava os 103 recursos da rede,
 *      com o cache ali do lado, intacto e inalcançável.
 *
 * ⚠️ POR QUE PARECIA QUE "O FIX REGREDIU" (e não tinha regredido): 1 e 2
 * consertaram o caminho SERVIDO PELO SW; 3 garantia que, na primeira abertura
 * depois de CADA deploy, não houvesse SW servindo. Como todo deploy bumpa a
 * versão e se publica várias vezes por dia, o dono caía SEMPRE na carga
 * descontrolada — os consertos existiam e não eram alcançados.
 *
 * ⚠️ REGRA DE MANUTENÇÃO: se aparecer uma QUARTA forma de tela branca, a
 * asserção nova vem PARA CÁ. Cada teste anterior travou só o próprio mecanismo,
 * e foi exatamente por isso que o sintoma voltou por outro caminho. O que se
 * guarda aqui é o invariante lá em cima — não a implementação da vez.
 *
 * Relato do dono (12/ago/2026, v1.8.34): "abre o PWA → tela branca por ~7 segundos →
 * daí entra na tela de carregamento normal. Na segunda abertura o tempo é menor."
 *
 * CAUSA MEDIDA (não deduzida): o sw.js fazia, NO TOPO do arquivo, dois
 * `importScripts('https://www.gstatic.com/firebasejs/…')` SÍNCRONOS + initializeApp()
 * + messaging(). O service worker morre junto com o app, então TODA abertura fria o
 * reavalia do zero — e o spec não despacha NENHUM evento `fetch` antes de o topo
 * terminar. Ou seja: antes de o pedido do próprio index.html começar a ser
 * respondido, era preciso DNS + TLS + baixar ~20KB gzip de OUTRO domínio. Atrás
 * disso vinham os 7 CSS e os 3 scripts de <head>, todos render-blocking — e todos
 * em rede-primeiro, então cada um pagava um round-trip. Enquanto isso a tela fica
 * branca: o splash inline do index.html nem chegou a ser parseado. A 2ª abertura era
 * mais rápida porque o gstatic já estava no cache HTTP.
 *
 * Estas asserções RODAM O sw.js DE VERDADE contra Cache API / fetch falsos. As duas
 * que mais importam provam comportamento, não texto:
 *   - com o shell no cache, a resposta sai mesmo que a REDE NUNCA RESPONDA;
 *   - o push continua exibindo a notificação com o payload EXATO que a CF manda.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.error('  ✗ ' + n); } };

const ROOT = path.join(__dirname, '..');
const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const shell = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

console.log('\n📋 O PWA abre sem tela branca (service worker)');

// ─────────────────────────────────────────────────────────────────────────────
// Harness: um service worker de mentira, com Cache API e fetch controlados.
// ─────────────────────────────────────────────────────────────────────────────
function makeSW(opts) {
  opts = opts || {};
  const listeners = {};
  const netCalls = [];
  const notifications = [];
  const importCalls = [];

  class FakeResponse {
    constructor(body, init) {
      init = init || {};
      this.body = body;
      this.status = init.status === undefined ? 200 : init.status;
      this._tag = init._tag || null;
    }
    clone() { return new FakeResponse(this.body, { status: this.status, _tag: this._tag }); }
    text() { return Promise.resolve(this.body); }
    get ok() { return this.status >= 200 && this.status < 300; }
  }
  class FakeRequest {
    constructor(url, init) {
      init = init || {};
      this.url = typeof url === 'string' ? url : url.url;
      this.method = init.method || 'GET';
      this.destination = init.destination || '';
      this.mode = init.mode || (typeof url === 'object' ? url.mode : 'no-cors');
      this.cache = init.cache;
    }
  }

  // Cache API mínima, com a semântica que importa: match por URL EXATA por
  // padrão, e por URL-sem-query quando ignoreSearch:true.
  const store = new Map(Object.entries(opts.cached || {}));
  const strip = (u) => String(u).split('?')[0];
  // `caches.match('/index.html')` no SW real resolve relativo ao escopo — o
  // harness precisa fazer o mesmo, senão a chave não casa com o cache.
  const keyOf = (req) => new URL(typeof req === 'string' ? req : req.url, 'https://scoreplace.app').href;
  const cacheObj = {
    match(req, o) {
      const k = keyOf(req);
      if (store.has(k)) return Promise.resolve(new FakeResponse(store.get(k), { _tag: 'cache' }));
      if (o && o.ignoreSearch) {
        for (const [sk, sv] of store) {
          if (strip(sk) === strip(k)) return Promise.resolve(new FakeResponse(sv, { _tag: 'cache' }));
        }
      }
      return Promise.resolve(undefined);
    },
    put(req, res) { store.set(keyOf(req), res.body); return Promise.resolve(); },
    add(u) { store.set(String(u), 'added'); return Promise.resolve(); },
    addAll() { return Promise.resolve(); },
    keys() { return Promise.resolve([...store.keys()]); }
  };

  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    URL, Promise, Map, Set, Date, JSON,
    // ⚠️ O sw.js passou a ARMAR UM PRAZO na navegação (2.1.70). Sem `setTimeout` no
    // sandbox ele estoura no primeiro fetch de navegação — e o teste acusaria o
    // harness, não o arquivo.
    setTimeout, clearTimeout,
    Request: FakeRequest,
    Response: FakeResponse,
    caches: {
      open: () => Promise.resolve(cacheObj),
      match: (r, o) => cacheObj.match(r, o),
      keys: () => Promise.resolve(['scoreplace-antigo']),
      delete: () => Promise.resolve(true)
    },
    fetch(req) {
      const url = typeof req === 'string' ? req : req.url;
      netCalls.push(url);
      if (opts.netHangs) return new Promise(() => {});     // rede que NUNCA responde
      if (opts.netFails) return Promise.reject(new Error('offline'));
      return Promise.resolve(new FakeResponse('DA-REDE:' + url, { _tag: 'net' }));
    },
    clients: {
      matchAll: () => Promise.resolve(opts.clientes || []),
      openWindow: () => Promise.resolve(),
      claim: () => Promise.resolve()
    },
    // REGISTRA em vez de lançar: assim o sw.js ANTIGO (o que tem a tela branca)
    // roda até o fim e o teste LISTA todas as falhas, em vez de morrer na
    // primeira com um stack trace.
    importScripts(...urls) { importCalls.push(...urls); },
    // Stub do SDK, pelo mesmo motivo — o código antigo chamava estes no topo.
    firebase: {
      initializeApp() {},
      messaging: () => ({ onBackgroundMessage(fn) { (listeners['push'] = listeners['push'] || []).push(
        // adapta a assinatura do SDK pra do handler nativo, pra que as asserções
        // de push abaixo avaliem os DOIS desenhos pelo mesmo caminho.
        (ev) => { let p = {}; try { p = ev.data.json(); } catch (e) { p = {}; } fn(p.data || p.notification ? p : {}); }
      ); } })
    }
  };
  sandbox.self = sandbox;
  sandbox.self.location = { origin: 'https://scoreplace.app' };
  sandbox.self.registration = {
    showNotification(title, o) { notifications.push({ title, options: o }); return Promise.resolve(); }
  };
  sandbox.self.skipWaiting = () => Promise.resolve();
  sandbox.self.addEventListener = (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); };

  vm.createContext(sandbox);
  /* O PRAZO da navegação é constante no arquivo. Encurtá-lo aqui mantém a suíte
   * rápida SEM inventar um segundo caminho: o código executado é o mesmo. */
  const fonte = (typeof opts.prazoNav === 'number')
    ? swSrc.replace(/var PRAZO_NAVEGACAO_MS = \d+;/, 'var PRAZO_NAVEGACAO_MS = ' + opts.prazoNav + ';')
    : swSrc;
  vm.runInContext(fonte, sandbox, { filename: 'sw.js' });

  return { listeners, netCalls, notifications, importCalls, store, FakeRequest, FakeResponse };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1) O TOPO DO ARQUIVO NÃO PODE DEPENDER DA REDE — é o defeito, virado teste.
//    O harness lança se `importScripts` for chamado: se voltar, morre aqui.
// ─────────────────────────────────────────────────────────────────────────────
let checaPush = Promise.resolve();
let sw = null, bootErr = null;
try { sw = makeSW(); } catch (e) { bootErr = e; }
ok('o sw.js avalia o topo sem estourar', !bootErr);
if (bootErr) console.error('     →', bootErr.message);
ok('o topo NÃO baixa script de outra origem (era a tela branca de ~7s)',
  !!sw && sw.importCalls.length === 0);
if (sw && sw.importCalls.length) console.error('     → importScripts:', sw.importCalls.join(' , '));
ok('  → e o topo não faz nenhum fetch antes de registrar os handlers',
  !!sw && sw.netCalls.length === 0);
ok('  → o motivo fica escrito no lugar onde o defeito morava',
  /NUNCA voltar a fazer `importScripts\(\)` do Firebase aqui/.test(swSrc));
// Varre só CÓDIGO (linhas de comentário ficam de fora — o aviso de "nunca voltar
// a fazer isto" cita `importScripts(` de propósito e não pode reprovar o teste).
const swCodigo = swSrc.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
ok('  → e nenhum SDK do Firebase sobrou no CÓDIGO do arquivo',
  !/importScripts\s*\(/.test(swCodigo) && !/firebase\.(initializeApp|messaging)\s*\(/.test(swCodigo));

// ─────────────────────────────────────────────────────────────────────────────
// 2) A NOTIFICAÇÃO DE PUSH CONTINUA FUNCIONANDO — com o payload EXATO que a CF
//    `sendPushNotification` (functions-autodraw/index.js) manda pra web: DATA-ONLY.
//    Tirar o SDK do SW não pode custar a notificação de quem está com o app fechado.
// ─────────────────────────────────────────────────────────────────────────────
if (sw) {
  const pushHandlers = sw.listeners['push'] || [];
  ok('existe um handler de `push` registrado no topo', pushHandlers.length === 1);

  const payloadDaCF = {
    data: {
      title: 'Confra BT Alta da Clínica 2026',
      body: 'Sorteio realizado! Veja o seu confronto.',
      link: 'https://scoreplace.app/#tournaments/tour_1780009816637',
      type: 'draw',
      tournamentId: 'tour_1780009816637',
      tag: 'scoreplace|draw|tour_1780009816637|notif_abc'
    },
    from: '382268772878',
    fcmMessageId: 'msg-1'
  };
  const waits = [];
  if (pushHandlers[0]) {
    pushHandlers[0]({ data: { json: () => payloadDaCF }, waitUntil: (p) => waits.push(p) });
  }
  ok('  → o handler segura o evento com waitUntil (senão o SW morre antes de exibir)',
    waits.length === 1);

  // Payload malformado não pode derrubar o handler nem exibir lixo.
  const sw2 = makeSW();
  const waits2 = [];
  (sw2.listeners['push'] || [])[0]({ data: { json: () => { throw new Error('json inválido'); } }, waitUntil: (p) => waits2.push(p) });

  checaPush = Promise.all([...waits, ...waits2]).then(() => {
    const n = sw.notifications[0];
    ok('  → exibe UMA notificação (nunca duas: o contrato data-only depende disso)',
      sw.notifications.length === 1);
    ok('  → título vem de data.title', !!n && n.title === payloadDaCF.data.title);
    ok('  → corpo vem de data.body', !!n && n.options.body === payloadDaCF.data.body);
    ok('  → o toque abre o link do torneio', !!n && n.options.data.url === payloadDaCF.data.link);
    ok('  → `tag` estável preservada (entrega repetida colapsa em vez de empilhar)',
      !!n && n.options.tag === payloadDaCF.data.tag);
    ok('  → payload ilegível não estoura: cai no título padrão do app',
      sw2.notifications.length === 1 && sw2.notifications[0].title === 'scoreplace.app');
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 2b) COM O APP ABERTO NA FRENTE: TOAST, NUNCA OS DOIS.
//     Quem fazia esta separação era o SDK do Firebase dentro do SW (com aba
//     visível ele não disparava o onBackgroundMessage e repassava pra página).
//     O SDK saiu — se o SW passar a exibir incondicionalmente, o usuário com o
//     app aberto vê a notificação do sistema E o toast: a duplicata que a
//     v2.1.92 já teve de consertar uma vez. Ver [[project_notification_dedup]].
// ─────────────────────────────────────────────────────────────────────────────
let checaForeground = Promise.resolve();
{
  const payload = { data: { title: 'T', body: 'B', link: '/x', tag: 'tg' } };
  const disparar = (swx) => {
    const waits = [];
    (swx.listeners['push'] || [])[0]({ data: { json: () => payload }, waitUntil: (p) => waits.push(p) });
    return Promise.all(waits);
  };

  const paraFrente = [];
  const swVisivel = makeSW({ clientes: [{ visibilityState: 'visible', postMessage: (m) => paraFrente.push(m) }] });
  const swOculto = makeSW({ clientes: [{ visibilityState: 'hidden', postMessage: () => {} }] });

  checaForeground = Promise.all([disparar(swVisivel), disparar(swOculto)]).then(() => {
    ok('app ABERTO na frente: manda pra página (toast) e NÃO exibe notificação do sistema',
      paraFrente.length === 1 && swVisivel.notifications.length === 0);
    ok('  → e o que chega na página tem o conteúdo do push',
      paraFrente[0] && paraFrente[0].type === 'SP_PUSH' && paraFrente[0].data.body === 'B');
    ok('app em SEGUNDO PLANO: exibe a notificação do sistema',
      swOculto.notifications.length === 1 && swOculto.notifications[0].options.body === 'B');
    // O outro lado da ponte tem que existir, senão o toast some em vez de duplicar.
    const notif = fs.readFileSync(path.join(ROOT, 'js', 'notifications.js'), 'utf8');
    ok('  → a página escuta o SP_PUSH que o SW manda (senão o toast simplesmente some)',
      /addEventListener\(\s*['"]message['"]/.test(notif) && /SP_PUSH/.test(notif));
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 3) O SHELL SAI DO CACHE — A ASSERÇÃO QUE REPRODUZ A TELA BRANCA.
//    A rede aqui NUNCA responde. Se a resposta ainda assim chega, o usuário
//    pinta na hora; se travar, é exatamente a tela branca do relato.
// ─────────────────────────────────────────────────────────────────────────────
function fetchVia(swx, req) {
  const h = (swx.listeners['fetch'] || [])[0];
  let resp = null;
  h({ request: req, respondWith: (p) => { resp = p; } });
  return resp;
}

const CACHE_QUENTE = {
  'https://scoreplace.app/': '<html>SHELL</html>',
  'https://scoreplace.app/index.html': '<html>SHELL</html>',
  'https://scoreplace.app/css/style.css?v=1.2.28': 'CSS',
  'https://scoreplace.app/js/store.js?v=1.8.34': 'JS'
};

(async () => {
  await checaPush;
  await checaForeground;


  {
    const localAdapter = 'https://scoreplace.app/js/firebase-db.js';
    const swOffline = makeSW({ cached: { [localAdapter]: 'ADAPTADOR' }, netFails: true });
    const adapterUrl = localAdapter + '?v=10.0.1';
    const result = await fetchVia(swOffline, new swOffline.FakeRequest(adapterUrl, { destination: 'script' }));
    ok('o adaptador Firebase do aplicativo responde do precache sob a URL versionada',
      result && result.body === 'ADAPTADOR');

    const outside = [
      [adapterUrl, { destination: '' }],
      [adapterUrl, { destination: 'image' }],
      [adapterUrl, { destination: 'script', method: 'POST' }],
      [localAdapter + '.map', { destination: 'script' }],
      ['https://outside.firebaseapp.com/js/firebase-db.js?v=10.0.1', { destination: 'script' }],
      ['https://firestore.googleapis.com/v1/projects/example', { destination: '' }]
    ];
    for (const [url, options] of outside) {
      const response = fetchVia(swOffline, new swOffline.FakeRequest(url, options));
      ok('a exceção do adaptador não interfere em ' + url + ' ' +
        (options.method || 'GET') + '/' + (options.destination || 'fetch'), response === null);
    }
  }

  // 3a) Navegação com a rede PENDURADA → não pode ficar esperando pra sempre.
  //
  // ⚠️ MUDOU O MECANISMO, NÃO O INVARIANTE (2.1.70 · R1.0). Até a 2.1.69 a navegação
  // saía do cache SEM sequer tentar a rede — e era exatamente isso que fazia o app abrir
  // com o shell de uma build e o JS de outra (medido em produção em 31/ago: documento
  // 2.1.63 executando JS 2.1.69, com "0 inscritos" e Novidades vazia na tela). Ordem do
  // dono na R1.0: navegação ONLINE busca a rede ANTES do cache.
  // O invariante desta suíte continua de pé, e é o que se afirma aqui: **rede pendurada
  // não deixa a tela em branco**. O sw.js arma um PRAZO de parede (`PRAZO_NAVEGACAO_MS`)
  // e, estourado o prazo, serve o shell do cache. `prazoNav` só encurta esse mesmo prazo
  // pra a suíte não esperar 1,8s — o código executado é o do arquivo.
  const swNav = makeSW({ cached: CACHE_QUENTE, netHangs: true, prazoNav: 30 });
  const navReq = new swNav.FakeRequest('https://scoreplace.app/', { mode: 'navigate' });
  const corrida = await Promise.race([
    fetchVia(swNav, navReq).then((r) => ({ quem: 'cache', body: r && r.body })),
    new Promise((r) => setTimeout(() => r({ quem: 'TRAVOU' }), 300))
  ]);
  ok('rede pendurada NÃO deixa a navegação em branco — estourado o prazo, vem o shell do cache',
    corrida.quem === 'cache' && corrida.body === '<html>SHELL</html>');

  // 3a-bis) ⭐ E O CONTRÁRIO TAMBÉM: com a rede RESPONDENDO, a navegação NÃO pode sair
  // do cache. Sem esta asserção, "3a passou" também passaria com o cache-first de volta —
  // que é o defeito que a R1.0 fechou.
  {
    const swOk = makeSW({ cached: CACHE_QUENTE });
    const r = await fetchVia(swOk, new swOk.FakeRequest('https://scoreplace.app/', { mode: 'navigate' }));
    ok('  → com rede boa, a navegação vem da REDE, não do cache (invariante R1.0)',
      !!r && /^DA-REDE:/.test(String(r.body)));
  }

  // 3b) CSS/JS render-blocking do <head>: idem.
  const swCss = makeSW({ cached: CACHE_QUENTE, netHangs: true });
  const cssReq = new swCss.FakeRequest('https://scoreplace.app/css/style.css?v=1.2.28', { mode: 'no-cors' });
  const cssRace = await Promise.race([
    fetchVia(swCss, cssReq).then((r) => ({ quem: 'cache', body: r && r.body })),
    new Promise((r) => setTimeout(() => r({ quem: 'TRAVOU' }), 300))
  ]);
  ok('  → CSS do <head> também sai do cache sem esperar a rede', cssRace.quem === 'cache');

  // 3c) Navegação para uma rota que o cache não tem sob a URL exata cai no
  //     /index.html precacheado (o app é SPA: toda rota é o mesmo shell).
  const swDeep = makeSW({ cached: CACHE_QUENTE, netHangs: true, prazoNav: 30 });
  const deepReq = new swDeep.FakeRequest('https://scoreplace.app/invite/abc', { mode: 'navigate' });
  const deepRace = await Promise.race([
    fetchVia(swDeep, deepReq).then((r) => ({ quem: 'cache', body: r && r.body })),
    new Promise((r) => setTimeout(() => r({ quem: 'TRAVOU' }), 300))
  ]);
  ok('  → rota profunda cai no /index.html precacheado', deepRace.quem === 'cache');

  // 3d) ⚠️ VERSÃO NOVA NUNCA É SERVIDA DA ANTIGA. O cache-first casa a URL
  //     EXATA (com `?v=`) de propósito — se usasse ignoreSearch (como o
  //     fallback offline usa), um index.html novo receberia o js da versão
  //     anterior e o carregamento sairia com versões MISTURADAS.
  const swVer = makeSW({ cached: CACHE_QUENTE });
  const novoReq = new swVer.FakeRequest('https://scoreplace.app/js/store.js?v=1.8.35', { mode: 'no-cors' });
  const novoResp = await fetchVia(swVer, novoReq);
  ok('`?v=` novo NÃO é servido da cópia antiga do cache — vai à rede',
    novoResp && novoResp.body === 'DA-REDE:https://scoreplace.app/js/store.js?v=1.8.35');
  ok('  → e a resposta nova é gravada no cache pra próxima abertura fria',
    swVer.store.get('https://scoreplace.app/js/store.js?v=1.8.35') !== undefined);

  // 3e) Offline sem a URL exata: aí SIM o ignoreSearch entra (v1.7.94 — evita a
  //     landing em chaves cruas). Só quando a rede JÁ falhou.
  const swOff = makeSW({ cached: CACHE_QUENTE, netFails: true });
  const offReq = new swOff.FakeRequest('https://scoreplace.app/js/store.js?v=1.8.35', { mode: 'no-cors' });
  const offResp = await fetchVia(swOff, offReq);
  ok('offline com `?v=` novo cai na última cópia boa (ignoreSearch preservado)',
    offResp && offResp.body === 'JS');

  // ───────────────────────────────────────────────────────────────────────────
  // 4) version.txt É O ÁRBITRO DO AUTO-UPDATE — nunca pode sair do cache, senão
  //    o app responde "estou atualizado" com a cópia velha e fica preso.
  // ───────────────────────────────────────────────────────────────────────────
  const swVtxt = makeSW({ cached: { 'https://scoreplace.app/version.txt': '1.0.0-velha' } });
  const vReq = new swVtxt.FakeRequest('https://scoreplace.app/version.txt', { mode: 'no-cors' });
  ok('version.txt não é interceptado pelo SW (vai sempre à rede)',
    fetchVia(swVtxt, vReq) === null);
  const swPing = makeSW({ cached: {} });
  const pingReq = new swPing.FakeRequest('https://scoreplace.app/version.txt?_swcheck=123', { mode: 'no-cors' });
  ok('  → e o ping `_swcheck` continua fora do cache (não incha a cada checagem)',
    fetchVia(swPing, pingReq) === null);

  // ───────────────────────────────────────────────────────────────────────────
  // 5) O install precacheia as URLs VERSIONADAS que a página realmente pede —
  //    senão a 1ª abertura depois de cada deploy voltaria a ser 100% rede.
  // ───────────────────────────────────────────────────────────────────────────
  ok('o install lê o index.html e precacheia as URLs com `?v=`',
    /_versionedShellUrls/.test(swSrc) && /cache\.add\(u\)/.test(swSrc));

  // ───────────────────────────────────────────────────────────────────────────
  // 6) O <head> não pode ter folha de OUTRA ORIGEM bloqueando a pintura — o SW
  //    não consegue cachear resposta opaque, então ela iria à rede TODA vez.
  // ───────────────────────────────────────────────────────────────────────────
  // O <noscript> não conta: ele só é ativado quando não há JS pra promover a
  // folha, e aí bloquear a pintura é o comportamento certo (é o fallback).
  const shellSemNoscript = shell.replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
  const linksExternos = (shellSemNoscript.match(/<link[^>]+rel=["']stylesheet["'][^>]*>/g) || [])
    .filter((l) => /https?:\/\//.test(l) && !/scoreplace\.app/.test(l));
  const bloqueantes = linksExternos.filter((l) => !/media\s*=\s*["']print["']/.test(l));
  ok('nenhuma folha de estilo de outra origem bloqueia a pintura ('
    + linksExternos.length + ' externa(s), ' + bloqueantes.length + ' bloqueante(s))',
    bloqueantes.length === 0);
  if (bloqueantes.length) console.error('     →', bloqueantes.join('\n       '));
  ok('  → e ela é promovida pra `all` no onload', /this\.media\s*=\s*['"]all['"]/.test(shell));

  // ───────────────────────────────────────────────────────────────────────────
  // 7) TRAVA DO PRECACHE (13/ago/2026) — o precache do `install` NÃO PODE puxar a
  //    página inteira. Pedido do dono depois da 3ª reincidência da tela branca:
  //    "como vc está cagando isso com frequência, faça uma trava pra não voltar".
  //
  //    POR QUE ESTA É A TRAVA CERTA: o `CACHE_NAME` muda a CADA versão, então toda
  //    primeira abertura depois de um deploy re-baixa o que o install listar. Com a
  //    lista = página inteira (90 arquivos, buscados com Promise.all) isso disputa
  //    banda com a própria página. MEDIDO em produção, 4G a 10Mbps: first-paint
  //    15.880ms na 1ª abertura × 22ms na 2ª — e a folha de fontes levando 11.111ms
  //    VINDA DO CACHE, ou seja a espera era FILA, não rede. A 1.8.35 fechou a tela
  //    branca pelo topo do sw.js; esta é a mesma tela branca por outro caminho.
  //
  //    A regra: o install só pré-carrega o que BLOQUEIA A PINTURA (o <head>). Os
  //    scripts `defer` do <body> entram no cache sozinhos, pelo runtime.
  // ───────────────────────────────────────────────────────────────────────────
  const swFonte = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const contaVersionados = (txt) => {
    const re = /(?:src|href)\s*=\s*["']([^"']+\.(?:js|css)\?v=[^"']+)["']/g;
    let m, n = 0; while ((m = re.exec(txt)) !== null) n++; return n;
  };
  const naPagina = contaVersionados(html);
  const noHead = contaVersionados(html.split(/<\/head>/i)[0] || '');

  ok('o precache do install recorta o <head> (não varre a página inteira)',
    /_versionedShellUrls[\s\S]{0,600}?split\(\/<\\?\/head>\/i\)/.test(swFonte));
  ok('  → e isso é o que o corta de ' + naPagina + ' pra ' + noHead + ' arquivos',
    noHead < naPagina && noHead > 0);
  // teto ABSOLUTO: mesmo que o <head> cresça, o precache não pode virar a página toda.
  ok('  → o <head> tem no máximo 20 arquivos versionados (tem ' + noHead + ')', noHead <= 20);
  ok('  → e é MUITO menor que a página (no máximo 1/3 dos ' + naPagina + ')',
    noHead <= Math.ceil(naPagina / 3));
  ok('o precache busca em SÉRIE — Promise.all aqui saturava a banda da página',
    /_cacheEmSerie/.test(swFonte) &&
    !/Promise\.all\(\s*_versionedShellUrls/.test(swFonte));
  // o motivo tem que ficar escrito onde o defeito morava, senão alguém "otimiza" de volta
  ok('  → o motivo está escrito no sw.js (pra ninguém reverter achando que é lentidão)',
    /first-paint/i.test(swFonte) && /COMPETINDO POR BANDA|competindo por banda/i.test(swFonte));

  // ───────────────────────────────────────────────────────────────────────────
  // MECANISMO 3 (v1.8.50) — ATUALIZAR NÃO PODE DESTRUIR O SW QUE VAI SERVIR O
  // PRÓXIMO CARREGAMENTO.
  //
  // `_applyUpdate` fazia `caches.delete()` em tudo + `unregister()` em todos os
  // SWs + reload. MEDIDO no navegador: o reload caía com `controller === null`
  // e `navigation.workerStart === 0` — página SEM service worker servindo, 103
  // recursos pela rede, 9 render-blocking no <head>, e o cache intacto do lado
  // sem poder ser usado (um SW recém-registrado não controla a página que o
  // registrou).
  //
  // Aqui roda o `_applyUpdate` REAL extraído do store.js — não uma réplica.
  // ───────────────────────────────────────────────────────────────────────────
  const storeSrc = fs.readFileSync(path.join(ROOT, 'js', 'store.js'), 'utf8');

  // Extrai a função pelo casamento de chaves (regex não fecha bloco aninhado).
  function extrairFuncao(src, assinatura) {
    const i = src.indexOf(assinatura);
    if (i < 0) return null;
    let j = src.indexOf('{', i), prof = 0;
    for (let k = j; k < src.length; k++) {
      if (src[k] === '{') prof++;
      else if (src[k] === '}') { prof--; if (prof === 0) return src.slice(i, k + 1); }
    }
    return null;
  }
  const fonteApply = extrairFuncao(storeSrc, 'window._applyUpdate = function');
  ok('dá pra extrair o _applyUpdate real do store.js', !!fonteApply);
  const iRevalidar = fonteApply ? fonteApply.indexOf('var _revalidarHtml = function()') : -1;
  const iFallbackSeguro = fonteApply ? fonteApply.indexOf('var _recarregarSemDestruirHandoff') : -1;
  ok('a revalidação do HTML existe dentro do _applyUpdate real, antes de todo fallback',
    iRevalidar >= 0 && iFallbackSeguro > iRevalidar);

  // Monta um navegador de mentira e roda o _applyUpdate de verdade dentro dele.
  function rodarApplyUpdate(cenario) {
    const atos = [];
    const timers = [];
    const worker = {
      state: cenario.estadoInicial || 'installing',
      _handlers: {},
      addEventListener(t, fn) { (this._handlers[t] = this._handlers[t] || []).push(fn); },
      postMessage(m) { atos.push({ ato: 'postMessage', tipo: m && m.type }); },
      _virar(estado) {
        this.state = estado;
        (this._handlers.statechange || []).forEach((fn) => fn());
      }
    };
    const reg = {
      installing: cenario.temInstalling === false ? null : worker,
      waiting: null,
      _handlers: {},
      addEventListener(t, fn) { (this._handlers[t] = this._handlers[t] || []).push(fn); },
      update() {
        atos.push({ ato: 'reg.update' });
        if (cenario.updateFalha) {
          atos.push({ ato: 'reg.update.falhou' });
          return Promise.reject(new Error('update indisponível'));
        }
        return Promise.resolve();
      }
    };
    const win = {
      _isSafeToReload: () => true,
      _log: () => {}, _warn: () => {}, _showUpdatePill: () => {},
      _pendingUpdateReload: false, _swReloading: false,
      location: { pathname: '/', reload() { atos.push({ ato: 'location.reload' }); } }
    };
    const sandbox = {
      window: win, Promise, Date, Error, JSON,
      setTimeout: (fn, ms) => {
        const timer = { _fn: fn, ms };
        atos.push({ ato: 'timeout', ms }); timers.push(timer);
        return timer;
      },
      clearTimeout: () => { atos.push({ ato: 'clearTimeout' }); },
      caches: { keys: () => { atos.push({ ato: 'caches.keys' }); return Promise.resolve(['c1']); },
                delete: (k) => { atos.push({ ato: 'CACHES.DELETE', alvo: k }); return Promise.resolve(true); } },
      fetch: (u, o) => { atos.push({ ato: 'fetch', url: u, cache: o && o.cache }); return Promise.resolve({}); },
      navigator: {
        serviceWorker: cenario.semSW ? undefined : {
          getRegistration: () => cenario.getRegFalha
            ? Promise.reject(new Error('consulta indisponível'))
            : Promise.resolve(cenario.semReg ? null : reg),
          getRegistrations: () => { atos.push({ ato: 'getRegistrations' }); return Promise.resolve([{ unregister() { atos.push({ ato: 'SW.UNREGISTER' }); return Promise.resolve(true); } }]); }
        }
      }
    };
    if (cenario.semSW) delete sandbox.navigator.serviceWorker;
    sandbox.window.caches = sandbox.caches;
    vm.createContext(sandbox);
    vm.runInContext(fonteApply, sandbox, { filename: 'store.js#_applyUpdate' });
    win._applyUpdate(true);
    return { atos, worker, reg, timers };
  }

  // 3a) CAMINHO NORMAL: espera o SW novo ativar; NUNCA apaga cache nem desregistra.
  {
    const r = rodarApplyUpdate({});
    await new Promise((res) => setTimeout(res, 30));
    const antes = r.atos.slice();
    ok('atualizar NÃO desregistra o service worker (era a tela branca de 1.8.50)',
      !antes.some((a) => a.ato === 'SW.UNREGISTER'));
    ok('atualizar NÃO apaga os caches no caminho normal',
      !antes.some((a) => a.ato === 'CACHES.DELETE'));
    ok('  → e NÃO recarrega antes de o SW novo ficar `activated`',
      !antes.some((a) => a.ato === 'location.reload'));
    // agora o SW novo termina de instalar e ativa
    r.worker._virar('installed');
    r.worker._virar('activated');
    await new Promise((res) => setTimeout(res, 30));
    ok('  → recarrega DEPOIS que o SW novo ativa (reload nasce CONTROLADO)',
      r.atos.some((a) => a.ato === 'location.reload'));
    ok('  → e revalida o HTML com cache:"reload" antes (cache-busters novos)',
      r.atos.some((a) => a.ato === 'fetch' && a.cache === 'reload'));
    ok('  → mesmo no fim, nada de unregister/nuke',
      !r.atos.some((a) => a.ato === 'SW.UNREGISTER' || a.ato === 'CACHES.DELETE'));
  }

  // 3b) FALHA NO HANDOFF: o fallback também preserva o controlador. Antes esta
  //     porta apagava os caches e desregistrava o SW, justamente antes do reload que
  //     precisava deles. Rede instável não pode fabricar um carregamento sem shell.
  for (const [nome, cenario] of [
    ['sem suporte a SW', { semSW: true }],
    ['sem SW registrado', { semReg: true }],
    ['consulta do registro falhando', { getRegFalha: true }],
    ['reg.update() falhando', { updateFalha: true }]
  ]) {
    const r = rodarApplyUpdate(cenario);
    await new Promise((res) => setTimeout(res, 30));
    ok(nome + ': revalida o HTML antes de recarregar',
      r.atos.some((a) => a.ato === 'fetch' && a.cache === 'reload'));
    ok(nome + ': não desregistra o worker durante a recuperação',
      !r.atos.some((a) => a.ato === 'SW.UNREGISTER'));
    ok(nome + ': não apaga caches durante a recuperação',
      !r.atos.some((a) => a.ato === 'CACHES.DELETE'));
    ok(nome + ': recarrega pela rota rede-primeiro',
      r.atos.some((a) => a.ato === 'location.reload'));
    if (cenario.updateFalha) {
      ok(nome + ': a rejeição simulada de reg.update alcança a recuperação',
        r.atos.some((a) => a.ato === 'reg.update.falhou'));
    }
  }
  {
    // Prazo: SW que nunca ativa não pode prender ninguém.
    const r = rodarApplyUpdate({});
    const prazo = r.timers.find((t) => t.ms === 8000);
    ok('existe prazo pro SW ativar (SW travado não prende o usuário)',
      !!prazo && prazo.ms > 0 && prazo.ms <= 15000);
    if (prazo) prazo._fn();
    await new Promise((res) => setTimeout(res, 30));
    ok('prazo do handoff: preserva cache e worker antes de recarregar',
      !r.atos.some((a) => a.ato === 'SW.UNREGISTER' || a.ato === 'CACHES.DELETE'));
    ok('prazo do handoff: revalida e recarrega pela rota rede-primeiro',
      r.atos.some((a) => a.ato === 'fetch' && a.cache === 'reload') &&
      r.atos.some((a) => a.ato === 'location.reload'));
  }

  // 3c) O MOTIVO FICA ESCRITO ONDE O DEFEITO MORAVA — senão alguém "simplifica"
  //     de volta pro nuke, que é o caminho mais óbvio e o errado.
  ok('o store.js explica por que atualizar não pode destruir o SW',
    /NÃO TROQUE ISTO POR/.test(storeSrc) &&
    /workerStart/.test(storeSrc) &&
    /ATUALIZAR NUNCA PODE DESTRUIR O SW/.test(storeSrc));

  // ───────────────────────────────────────────────────────────────────────────
  // 4ª ENCARNAÇÃO (24/ago/2026) — TELA PRETA SEM SER BRANCA. Duas formas novas,
  // medidas no iPhone do dono:
  //   (i)  `respondWith(undefined)`: o catch do _networkFirst devolvia o
  //        caches.match direto — cache vazio + rede falhando = resposta nula =
  //        "FetchEvent.respondWith received an error" = página morta, PRETA no
  //        PWA standalone (sem barra de erro nenhuma). Reproduzido no simulador.
  //   (ii) o splash saindo de cima de um #view-container que o router esvaziou
  //        no boot (authCache + auth pendurada no IndexedDB) — o teto de 12s
  //        revelava o fundo escuro puro.
  // ───────────────────────────────────────────────────────────────────────────
  {
    ok('o catch do _networkFirst NUNCA resolve com undefined (nav ganha página de retry)',
      /Tentar de novo/.test(swSrc) && /Response\.error\(\)/.test(swSrc) &&
      /NUNCA resolver com undefined/.test(swSrc));
    ok('o activate MIGRA o cache velho em vez de só apagar (deploy não vira load 100% rede)',
      /novo\.put\(req, resp\)/.test(swSrc) && !/keys\.filter\(function\(k\) \{ return k !== CACHE_NAME; \}\)\s*\.map\(function\(k\) \{ return caches\.delete\(k\); \}\)/.test(swSrc));
    ok('o splash permanece com a barra até a view ter conteúdo, sem aviso prematuro',
      /hidden \|\| !hasRenderableView\(\)/.test(shell) &&
      /_bootReady === true\) && hasRenderableView\(\)/.test(shell) &&
      !/O carregamento demorou mais que o esperado/.test(shell));
    const routerSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'router.js'), 'utf8');
    ok('o ramo do authCache no router tem VIGIA (auth pendurada não deixa o container vazio pra sempre)',
      /_authNoCacheFallback = setTimeout[\s\S]{0,900}8000\)/.test(routerSrc));
  }

  // ───────────────────────────────────────────────────────────────────────────
  // ORÇAMENTO ESTRUTURAL — o <head> é o caminho crítico de pintura. Cada arquivo
  // aqui é um round-trip que o splash espera quando o cache está frio (e ele
  // FICA frio a cada deploy, porque CACHE_NAME carrega a versão).
  // ───────────────────────────────────────────────────────────────────────────
  {
    const head = shell.split(/<\/head>/i)[0] || '';
    const css = (head.match(/<link[^>]+rel=["']stylesheet["'][^>]*>/g) || [])
      .filter((l) => !/media\s*=\s*["']print["']/.test(l));
    const js = (head.match(/<script[^>]+src=/g) || []);
    const total = css.length + js.length;
    ok('o <head> tem no máximo 12 recursos bloqueando a pintura (tem ' + total + ')', total <= 12);
    if (total > 12) console.error('     → css:', css.length, 'js:', js.length);
  }

  console.log('\n' + (fail === 0 ? '✅' : '❌') + ' ' + pass + ' asserções ok, ' + fail + ' falha(s)');
  process.exit(fail === 0 ? 0 : 1);
})();
