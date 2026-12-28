'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function readBetween(file, start, end) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, file);
  return source.slice(from, to);
}

const links = readBetween('js/views/tournaments.js', 'window._pairActionFromLink =',
  '// Card de autopresença do PRÓPRIO');
const pairResponse = readBetween('js/views/tournaments.js', 'window._acceptPairRequest =',
  '// v2.8.90: busca dinâmica');
const login = readBetween('js/views/auth.js', '  var pendingEnrollId =',
  '  // Redirect to pending invite tournament');
const routerMarker = readBetween('js/router.js', '    var _isLoggedInEarly =',
  '    // ── JÁ LOGADO CHEGANDO POR CONVITE');

function fixture() {
  const storage = new Map();
  const order = [];
  const response = [];
  const dialogs = [];
  const timers = [];
  const pairRequest = { id: 'convite', inviterUid: 'ana', inviteeUid: 'bia' };
  const tournament = { id: 'torneio', pairRequests: [pairRequest], participants: [] };
  const context = {
    AppStore: { currentUser: null, tournaments: [tournament] },
    location: { hash: '', search: '' },
    sessionStorage: {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    _teamFormation: require('../js/views/team-formation.js'),
    _formDuplaByUids: async (tId, _name, _uid, _peer, _peerUid, reqId) => {
      response.push(['dupla', 'accept', tId, reqId]);
      tournament.pairRequests = [];
      return true;
    },
    FirestoreDB: {
      _callFn: async (action, { tournamentId: tId, requestId }) => {
        response.push(['dupla', action, tId, requestId]);
      },
    },
    _pairErrorMsg: (reason) => reason,
    showConfirmDialog: (_title, _message, confirm) => dialogs.push(confirm),
    _acceptHostInvite: (tId, type) => response.push(['organização', 'accept', tId, type]),
    _rejectHostInvite: (tId, type) => response.push(['organização', 'reject', tId, type]),
    initRouter: () => order.push('router'),
    _autoEnrollFromInvite: () => order.push('inscrição'),
    setTimeout: (run) => { order.push('retomada'); timers.push(run); },
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(pairResponse + '\n' + links, context);
  return {
    context, storage, order, response, dialogs, tournament,
    routeLoggedOut() {
      const [view, cleanParam] = context.location.hash.slice(1).split('/');
      vm.runInContext(routerMarker, Object.assign(context, { view, cleanParam }));
    },
    login() {
      context.AppStore.currentUser = { uid: 'bia' };
      vm.runInContext('(function () {\n' + login + '\n})();', context);
      while (timers.length) timers.shift()();
    },
  };
}

(async () => {
  const accepted = fixture();
  await accepted.context._pairActionFromLink('accept', 'torneio', 'convite');
  assert.equal(accepted.context.location.hash, '#tournaments/torneio');
  accepted.routeLoggedOut();
  assert.equal(accepted.storage.get('_pendingEnrollTournamentId'), 'torneio');
  accepted.storage.set('_inviteRefUid', 'origem-fixture');
  accepted.login();
  assert.deepEqual(accepted.order, ['router', 'inscrição', 'retomada']);
  assert.equal(accepted.storage.has('sp_pendingPairAction'), false);
  assert.deepEqual(accepted.response, [], 'abrir ou cancelar o diálogo não aceita por si só');
  assert.equal(accepted.dialogs.length, 1);
  accepted.login();
  assert.equal(accepted.dialogs.length, 1, 'o segundo login não consome o mesmo convite');
  accepted.dialogs[0]();
  assert.deepEqual(accepted.response, [['dupla', 'accept', 'torneio', 'convite']]);
  await accepted.context._pairActionFromLink('accept', 'torneio', 'convite');
  assert.equal(accepted.dialogs.length, 1, 'convite já aceito não volta a oferecer confirmação');

  const expired = fixture();
  expired.context.AppStore.currentUser = { uid: 'bia' };
  await expired.context._pairActionFromLink('accept', 'torneio', 'convite');
  assert.equal(expired.dialogs.length, 1);
  expired.tournament.pairRequests = [];
  expired.dialogs[0]();
  assert.deepEqual(expired.response, [], 'convite resolvido antes da confirmação não grava');
  await expired.context._pairActionFromLink('accept', 'torneio', 'convite-expirado');
  assert.equal(expired.dialogs.length, 1);

  const malformed = fixture();
  await malformed.context._pairActionFromLink('desconhecido', 'torneio', 'convite');
  await malformed.context._coHostActionFromLink('desconhecido', 'torneio', 'cohost');
  assert.equal(malformed.storage.size, 0);
  malformed.storage.set('sp_pendingPairAction', JSON.stringify({ act: 'desconhecido', tId: 'torneio', reqId: 'convite' }));
  malformed.storage.set('sp_pendingCohostAction', JSON.stringify({ act: 'reject', tId: 'torneio', inviteType: 'desconhecido' }));
  malformed.routeLoggedOut();
  malformed.login();
  assert.equal(malformed.storage.size, 0);
  assert.deepEqual(malformed.response, []);
  await malformed.context._pairActionFromLink('desconhecido', 'torneio', 'convite');
  await malformed.context._coHostActionFromLink('desconhecido', 'torneio', 'cohost');
  assert.deepEqual(malformed.response, []);

  const stale = fixture();
  stale.storage.set('sp_pendingCohostAction', JSON.stringify({ act: 'reject', tId: 'outro', inviteType: 'cohost' }));
  stale.context.location.hash = '#tournaments/torneio';
  stale.routeLoggedOut();
  stale.login();
  assert.equal(stale.storage.has('sp_pendingCohostAction'), false);
  assert.deepEqual(stale.response, []);

  const rejected = fixture();
  await rejected.context._pairActionFromLink('reject', 'torneio', 'convite');
  rejected.routeLoggedOut();
  rejected.login();
  assert.deepEqual(rejected.response, [['dupla', 'cancelTournamentPairRequest', 'torneio', 'convite']]);
  await rejected.context._coHostActionFromLink('reject', 'torneio', 'transfer');
  assert.deepEqual(rejected.response.at(-1), ['organização', 'reject', 'torneio', 'transfer']);
  const cohost = fixture();
  await cohost.context._coHostActionFromLink('accept', 'torneio');
  cohost.routeLoggedOut();
  cohost.login();
  assert.deepEqual(cohost.response, [['organização', 'accept', 'torneio', 'cohost']]);
  assert.equal(cohost.storage.has('sp_pendingCohostAction'), false);
  console.log('✓ links de convite retomados uma vez após login, com confirmação e sem ações implícitas');
})().catch(error => { console.error(error); process.exitCode = 1; });
