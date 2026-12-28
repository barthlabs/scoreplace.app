'use strict';
/* ⛔ "O ORGANIZADOR SUGERIU QUE CIÇA ERA VOCÊ" PARA QUEM JÁ JOGAVA A PARTIDA (18/set/2026)
 * Caso real (sala NABY4T): a Kelly já era jogadora e recebeu a sugestão de que a convidada
 * "Ciça Mange" era ela — e o banner ficou semanas na dashboard mesmo depois de a sugestão
 * sair da partida. Duas portas: (1) não sugerir quem já está na partida; (2) o banner só vive
 * enquanto a sugestão existir em `pendingLinkRequests`. */
const assert = require('assert/strict'); const fs = require('fs'); const path = require('path');
let ok = 0; const must = (c, m) => { assert.ok(c, m); ok++; console.log('  ✓ ' + m); };
console.log('\n──── sugestão casual não aponta para quem já joga ────\n');
const corpo = (src, ini, fim) => { const i = src.indexOf(ini); const f = i < 0 ? -1 : src.indexOf(fim, i); return i < 0 ? '' : src.slice(i, f > 0 ? f : src.length); };
const bui = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'bracket-ui.js'), 'utf8');
const core = require('../functions/casual-link-core');
const match = {
  status: 'finished',
  result: { winner: 1 },
  players: [{ slot: 1, team: 2, name: 'Convidada' }, { slot: 0, team: 1, name: 'Kelly', uid: 'kelly' }]
};
const offer = { uid: 'kelly', slot: 1, expectedGuest: 'Convidada', id: 'pedido', now: '2026-12-27T13:00:00Z' };
const refused = error => error.code === 'failed-precondition';
assert.throws(() => core.proposeLink(match, { ...offer, targetUid: 'kelly' }), refused);
assert.throws(() => core.proposeLink({ ...match, slotLinkedUid: ['outra'] }, { ...offer, targetUid: 'outra' }), refused);
must(core.proposeLink(match, { ...offer, targetUid: 'convidada' }).request.slotIndex === 1,
  '① aceita outra pessoa e mantém a chave da vaga após reordenar os jogadores');
const sug = corpo(bui, 'window._suggestCasualLink = async function', 'var _syncTimer');
must(sug.includes('db.casualLinkOperation') && !sug.includes('.update('),
  '① botão encaminha a chave da vaga para a função autenticada');
const accept = corpo(bui, 'window._confirmCasualLinkRequest = async function', '// ─── Friend matching');
must(accept.includes('requestId: notif.requestId') && !accept.includes('casualSlotIndex'),
  '① resposta usa o identificador da sugestão, sem mandar uma posição do elenco');
const dash = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'dashboard.js'), 'utf8');
const ban = corpo(dash, "where('type', '==', 'casual_link_request')", 'dashboard-casual-link-widget');
must(ban.length > 100, '② achei o carregamento do banner "Você jogou esta partida?"');
must(/pendingLinkRequests/.test(ban) && /suggestedUid\) === String\(cu\.uid\)/.test(ban), '② ⭐⭐ o banner confere na PARTIDA se a sugestão ainda existe para este uid');
must(ban.includes('r.id === n.requestId'), '② a referência da solicitação tem prioridade sobre o índice legado');
must(/read: true/.test(ban), '② sugestão que já saiu da partida: o aviso é marcado como lido e some');
async function testDecision() {
  const calls = [];
  let denied = false;
  const testWindow = {
    AppStore: { currentUser: { uid: 'pessoa' } },
    FirestoreDB: {
      casualLinkOperation: async payload => {
        calls.push(payload);
        if (denied) throw Object.assign(new Error('Recusado'), { code: 'functions/permission-denied' });
        return { outcome: 'accepted' };
      },
      markNotificationRead: async (...args) => calls.push(args)
    },
    _warn: () => {}
  };
  new Function('window', accept)(testWindow);
  const notice = { _id: 'aviso', requestId: 'pedido', casualMatchDocId: 'partida', casualSlotIndex: 9 };
  await testWindow._confirmCasualLinkRequest(notice, true);
  assert.deepEqual(calls, [
    { action: 'accept', matchId: 'partida', requestId: 'pedido', notificationId: 'aviso' },
    ['pessoa', 'aviso']
  ]);
  denied = true;
  await testWindow._confirmCasualLinkRequest({ ...notice, requestId: undefined }, false);
  assert.deepEqual(calls.at(-1), { action: 'reject', matchId: 'partida', requestId: null, notificationId: 'aviso' });
  must(calls.length === 3, '③ aviso só é marcado como lido depois da decisão aceita pelo servidor');
  console.log('\n✅ ' + ok + ' verificações');
}
testDecision().catch(error => { console.error(error); process.exitCode = 1; });
