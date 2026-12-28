/* O OUVINTE DOS JOGOS SEGUE A TELA ABERTA — E SÓ ELA (2.0.112)
 * node tests/ouvinte-de-jogos-segue-a-tela-aberta.test.js
 *
 * ⭐ É AQUI QUE A DIVISÃO PASSA A VALER. Sem este ouvinte, tirar os jogos do documento só
 * troca de lugar: quem está com a chave aberta continua recebendo o eco do DOCUMENTO a
 * cada mudança. Com ele, um ponto de placar entrega **o jogo que mudou** (~1 KB) em vez do
 * torneio inteiro (214 KB) — e esse eco é pago por TODA tela aberta na quadra, não só pela
 * de quem lançou.
 *
 * ⛔ E ele é o terceiro de três peças que precisam existir JUNTAS:
 *   ① a rede (enxerta o que está em memória) — cobre o re-render;
 *   ② a BUSCA (traz o todo uma vez) — cobre o primeiro carregamento; foi ela que faltou e
 *     quebrou produção em 26/ago;
 *   ③ este ouvinte (traz o delta) — é o ganho.
 * Uma sem a outra deixa a tela ou vazia, ou parada, ou cara.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.error('  ✗', m); } }

const store = fs.readFileSync(path.join(ROOT, 'js', 'store.js'), 'utf8');
const router = fs.readFileSync(path.join(ROOT, 'js', 'router.js'), 'utf8');

// ── roda o ouvinte de verdade ───────────────────────────────────────────────
const i = store.indexOf('  ouvirJogosDoTorneio(tournamentId) {');
ok(i > 0, 'o ouvinte existe');
const j = store.indexOf('  pararDeOuvirJogos() {');
const corpo = store.slice(i, store.indexOf('\n  },', j) + 4);

let soltas = 0, assinou = null, opcoesDoOuvinte = null;
const fakeDb = { collection: () => ({ doc: () => ({ collection: () => ({
  onSnapshot: (opts, f, e) => { opcoesDoOuvinte = opts; assinou = f; return function () { soltas++; }; } }) }) }) };
/* ⚠️ 2.1.87: o ouvinte passou a pedir a subcoleção por `FirestoreDB._tSub(id, parte)` — a
 * porta única que decide entre `tournaments` e `sandboxes`. O harness dá a MESMA porta (o
 * roteamento em si é provado em sandbox-cliente-roteia-e-nao-fabrica). */
const _tSub = () => fakeDb.collection().doc().collection();
const ctx = {
  window: { FirestoreDB: { db: fakeDb, _tSub: _tSub,
      _resultFromPhysicalMatch: () => null }, _tSplit: {
      remontar: (p) => Object.assign({}, p.config, { _montado: p.matches.length }),
      partesDe: (t) => (Array.isArray(t && t._semPesados) && t._semPesados.length
        ? t._semPesados : ['matches']) },
    _softRefreshView: () => {}, _error: () => {}, _warn: () => {}, _noteFsReads: () => {},
    _findTournamentById: id => API.tournaments.find(t => t.id === id),
    _isRemoteFirestoreSnapshot: (snap) => !(snap && snap.metadata && snap.metadata.fromCache === true) },
  JSON: JSON
};
vm.createContext(ctx);
vm.runInContext('var API = {' + corpo + '};\nthis.API = API;', ctx);
const API = ctx.API;

// ── ① sem marcador ainda é ouvido pelas partes canônicas ────────────────────
const alvo = { id: 't1', _semPesados: ['matches'], rounds: [{ matches: [] }] };
API.tournaments = [{ id: 'inteiro', rounds: [] }];
API.ouvirJogosDoTorneio('inteiro');
ok(API._jogosSub && API._jogosSub.id === 'inteiro', '⛔ sem marcador ainda abre assinatura canônica');
API.pararDeOuvirJogos(); soltas = 0; // preparação não entra no teste de troca abaixo

// ── ② torneio dividido é ouvido ─────────────────────────────────────────────
API.tournaments = [alvo];
API.ouvirJogosDoTorneio('t1');
ok(API._jogosSub && API._jogosSub.id === 't1', '⭐ torneio dividido abre a assinatura');
ok(JSON.stringify(API._partesQueMudamAoVivo(['matches', 'participants', 'opponentHistory'])) ===
   JSON.stringify(['matches', 'participants', 'opponentHistory']),
  'toda parte declarada no torneio recebe atualização remota; não existe lista manual incompleta');

// ── ③ ouvir o MESMO não reabre; ouvir OUTRO solta o anterior ───────────────
API.ouvirJogosDoTorneio('t1');
ok(soltas === 0, '⛔ ouvir o mesmo torneio de novo NÃO reabre (re-render não vira assinatura nova)');
API.tournaments = [alvo, { id: 't2', _semPesados: ['matches'] }];
API.ouvirJogosDoTorneio('t2');
ok(soltas === 1 && API._jogosSub.id === 't2',
  '⭐ abrir outro SOLTA o anterior — uma assinatura viva por vez, nunca duas');

// ── ④ o delta chega e é escrito NO LUGAR ────────────────────────────────────
const vivo = API.tournaments[0];
API.tournaments = [vivo]; API._jogosSub = null;
API.ouvirJogosDoTorneio('t1');
const snap = { forEach: (f) => { f({ data: () => ({ _chave: 'm1' }) }); },
               docChanges: () => [{}], metadata: { fromCache: false } };
assinou(snap);
ok(vivo._montado === 1, '⭐ o delta é remontado e escrito NO LUGAR (mesma referência que as telas guardam)');
ok(!vivo._faltamPesados, '   e a marca de incompleto sai');
ok(opcoesDoOuvinte && opcoesDoOuvinte.includeMetadataChanges === true,
  'o ouvinte recebe a confirmação remota mesmo quando ela só muda metadata');

let avisoTorneio = null;
API._notifyInvalidPhysicalMatch = function (id) { avisoTorneio = id; };
ctx.window.FirestoreDB._resultFromPhysicalMatch = function (doc) {
  if (doc._chave === 'bad') throw new Error('Jogo canônico inválido');
  return null;
};
const antesInvalido = vivo._montado;
assinou({ forEach: function (f) {
  f({ id: 'good', data: function () { return { _chave: 'good' }; } });
  f({ id: 'bad', data: function () { return { _chave: 'bad' }; } });
}, docChanges: function () { return [{}, {}]; }, metadata: { fromCache: false } });
ok(vivo._montado === antesInvalido, 'jogo físico inválido não publica snapshot parcial');
ok(avisoTorneio === 't1', 'aviso identifica o torneio-pai da parte inválida');

// nada mudou → não repinta
let antes = vivo._montado;
assinou({ forEach: () => {}, docChanges: () => [], metadata: { fromCache: false } });
ok(vivo._montado === antes, '⛔ entrega sem mudança nenhuma não repinta — o eco do próprio save não pode custar render');

// Cache nunca pode reverter uma chave já confirmada pelo servidor.
const antesCache = vivo._montado;
assinou({ forEach: (f) => { f({ data: () => ({ _chave: 'velho' }) }); }, docChanges: () => [{}], metadata: { fromCache: true } });
ok(vivo._montado === antesCache, '⛔ snapshot do cache não altera a chave nem a lista de W.O.');

// ── ⑤ soltar ao sair ────────────────────────────────────────────────────────
soltas = 0; API.pararDeOuvirJogos();
ok(soltas === 1 && !API._jogosSub,
  '⛔ soltar de verdade: assinatura esquecida baixa delta de torneio que ninguém olha e não dá erro nenhum');

// ── ⑥ o roteador liga e desliga, num lugar só ───────────────────────────────
ok(/ouvirJogosDoTorneio\(String\(cleanParam\)\)/.test(router),
  '⭐ a rota do torneio LIGA o ouvinte');
const iS = router.indexOf('pararDeOuvirJogos');
ok(iS > 0 && iS < router.indexOf("case 'tournaments':"),
  '⭐ e o SOLTA antes do despacho — num lugar só, senão uma rota nova amanhã esquece');
/* ⚠️ A CHAVE ENTROU NA CONTA (27/set/2026). Esta asserção exigia que TODA rota diferente de
 * `tournaments` soltasse o ouvinte — e `bracket` é uma delas, embora desenhe a MESMA chave. Quem
 * abrisse por ali ficava sem atualização ao vivo pela sessão inteira. A intenção não mudou: fora
 * das telas de torneio, nada de assinatura. Mudou o que conta como tela de torneio.
 * [[feedback_enumerar_todos_os_caminhos_antes_de_dar_por_pronto]] */
const routeStart = router.indexOf('window._openTournamentRouteId =');
const routeEnd = router.indexOf('function initRouter(', routeStart);
ok(routeStart >= 0 && routeEnd > routeStart, 'delimita o resolvedor da rota aberta');
const routes = {};
new Function('window', router.slice(routeStart, routeEnd))(routes);
ok(routes._openTournamentRouteId('#tournaments/aberto') === 'aberto' &&
  routes._openTournamentRouteId('#bracket/aberto') === 'aberto',
  'a ficha e a chave conservam a mesma assinatura de torneio');
ok(routes._openTournamentRouteId('#dashboard') === null &&
  /else \{\s*window\.AppStore\.pararDeOuvirTorneioAberto\?\.\(\);\s*window\.AppStore\.pararDeOuvirJogos\?\.\(\);/.test(router),
  'fora das rotas de torneio, a raiz e as partes são liberadas');

console.log((fail ? '✗' : '✓') + ' ouvinte-de-jogos-segue-a-tela-aberta: ' + pass + ' ok, ' + fail + ' falhas');
process.exit(fail ? 1 : 0);
