const core = require('./casual-match-history-core.js');

let ok = 0, fail = 0;
function t(label, value) {
  if (value) { ok++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label); }
}

const canonical = {
  status: 'finished', finishedAt: '2026-09-21T15:00:00.000Z', sport: 'Beach Tennis', isDoubles: true,
  result: { winner: 2, summary: '4-6 6-3 10-8', sets: [
    { gamesP1: 4, gamesP2: 6 }, { gamesP1: 6, gamesP2: 3 }, { gamesP1: 10, gamesP2: 8 }
  ] },
  players: [
    { uid: 'a', team: 1, name: 'Nome que não entra' }, { uid: 'b', team: 1, photoURL: 'https://x' },
    { uid: 'c', team: 2, name: 'Outro nome' }, { uid: 'd', team: 2 }
  ],
  playerUids: ['a', 'b', 'c', 'd']
};

console.log('\n──── casual-match-history-core ────');
const out = core.buildCasualRecord('room_1', canonical);
t('gera ID determinístico', out && out.matchId === 'casual_room_1');
t('deriva todos os destinatários dos slots UID', out && out.recipients.join('|') === 'a|b|c|d');
t('não persiste nome ou foto do documento casual', out && out.record.players.every((p) =>
  Object.keys(p).join('|') === 'uid|team'));
t('preserva resultado e lados canônicos', out && out.record.winnerTeam === 2 && out.record.scoreSummary === '4-6 6-3 10-8');
t('recusa partida ainda não encerrada', core.buildCasualRecord('room_1', Object.assign({}, canonical, { status: 'active' })) === null);
t('recusa vencedor fora do contrato', core.buildCasualRecord('room_1', Object.assign({}, canonical, { result: { winner: 3, summary: 'x' } })) === null);
t('recusa UID presente nos dois lados', core.buildCasualRecord('room_1', Object.assign({}, canonical, {
  players: [{ uid: 'a', team: 1 }, { uid: 'a', team: 2 }]
})) === null);


const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const repeatedOnTeam = { ...canonical, players: [...canonical.players, { uid:'a', team:1 }] };
const repeatedAcrossTeams = { ...canonical, players: [...canonical.players, { uid:'a', team:2 }] };
const repeatedThreeTimes = { ...repeatedAcrossTeams, players: [...repeatedAcrossTeams.players, { uid:'a', team:1 }] };
t('recusa UID repetido na própria dupla, mesmo com adversários disponíveis', core.buildCasualRecord('room_1', repeatedOnTeam) === null);
const legacyDuplicate = { ...repeatedOnTeam, finishedAt:'2025-03-02T16:00:00.000Z' };
delete legacyDuplicate.playerUids;
t('recusa sala legada duplicada sem índice de participação', core.buildCasualRecord('room_1', legacyDuplicate) === null);
t('recusa UID repetido do outro lado com escalação completa', core.buildCasualRecord('room_1', repeatedAcrossTeams) === null);
t('três ocorrências são recusadas sem lançar exceção', core.buildCasualRecord('room_1', repeatedThreeTimes) === null);
t('um bot com o mesmo UID em dois slots também é recusado', core.buildCasualRecord('room_1', {
  ...canonical, players:[...canonical.players, { uid:'bot_x', team:1 }, { uid:'bot_x', team:2 }]
}) === null);
t('slot com time inválido ainda denuncia UID repetido', core.buildCasualRecord('room_1', {
  ...canonical, players:[...canonical.players, { uid:'a', team:3 }]
}) === null);
const distinct = { ...canonical, players:[null, { uid:'a', team:1, name:'Homônimo' }, { uid:'a ', team:2, name:'Homônimo' }] };
t('chaves distintas e homônimos mantêm os respectivos lados', core.buildCasualRecord('room_1', distinct)?.recipients.join('|') === 'a|a ');

(async () => {
  const source = readFileSync(require.resolve('./index.js'), 'utf8');
  const start = source.indexOf('exports.materializeOwnCasualMatchHistory = onCall(');
  const end = source.indexOf('exports.removeOwnCasualMatchHistory = onCall(', start);
  assert(start >= 0 && end > start);
  const writes = [];
  let stored = repeatedAcrossTeams;
  class HttpsError extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  }
  const ref = { doc: () => ref, collection: () => ref };
  const db = {
    collection: () => ref,
    runTransaction: (callback) => callback({
      get: async () => ({ exists:true, data:() => stored }),
      set: (_ref, record) => { writes.push(record); }
    })
  };
  const context = { exports:{}, onCall:(_options, callback) => callback, APP_ORIGINS:[],
    HttpsError, admin:{ firestore:() => db }, _casualMatchHistory:core };
  vm.runInNewContext(source.slice(start,end), context);
  await assert.rejects(context.exports.materializeOwnCasualMatchHistory({
    auth:{ uid:'a' }, data:{ casualMatchId:'room_1' }
  }), { code:'permission-denied', message:'Você não é participante confirmado desta partida.' });
  assert.equal(writes.length, 0);
  t('callable recusa documento corrompido antes de gravar a projeção', true);
  stored = { ...canonical, players:canonical.players.map(player => ({ ...player, name:'Homônimo' })) };
  const result = await context.exports.materializeOwnCasualMatchHistory({
    auth:{ uid:'a' }, data:{ casualMatchId:'room_1' }
  });
  assert.equal(result.ok, true);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].players.map(player => player.uid), ['a','b','c','d']);
  t('callable grava os lados dos homônimos com UIDs distintos', true);

  console.log(ok + ' asserts OK, ' + fail + ' falha(s)');
  if (fail) process.exitCode = 1;
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
