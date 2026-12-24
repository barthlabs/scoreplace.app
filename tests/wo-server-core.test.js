'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { applyTournamentWO, setPresenceWithWOSubstitution, resolveWOSubstitutionChoice } = require('../functions-autodraw/draw-core.js');
const Split = require('../functions-autodraw/vendor/tournament-split-core.js');
const WritePlan = require('../functions-autodraw/write-plan.js');

function tournament(extra) {
  return Object.assign({
    id: 'wo-cf-test', format: 'Eliminatória Simples', woScope: 'individual',
    participants: [
      { uid: 'ana', displayName: 'Ana', name: 'Ana' },
      { uid: 'bia', displayName: 'Bia', name: 'Bia' }
    ],
    checkedIn: {}, absent: {},
    matches: [{ id: 'm1', p1: 'Ana', p2: 'Bia', p1Uid: 'ana', p2Uid: 'bia' }]
  }, extra || {});
}

// A ponte que a callable usa deve preservar o W.O. do motor compartilhado e
// propagar a chave no mesmo objeto fresco que o write-plan receberá.
{
  const t = tournament();
  const r = applyTournamentWO(t, { absentName: 'Ana', absentUids: ['ana'], scope: 'match', noSubBehavior: 'wait', woScope: 'individual' });
  assert.equal(r.ok, true);
  assert.equal(r.outcome, 'woApplied');
  assert.equal(t.absent.ana > 0, true);
  assert.equal(t.matches[0].winner, 'Bia');
}

// Se há suplente presente, o mesmo motor troca a identidade do slot e não dá
// W.O. ao adversário. Isso prova que a CF não contém uma regra simplificada.
{
  const t = tournament({
    standbyParticipants: [{ uid: 'clara', displayName: 'Clara', name: 'Clara' }],
    waitlist: [{ uid: 'clara', displayName: 'Clara', name: 'Clara' }],
    monarchWaitlist: { Power: [{ uid: 'clara', displayName: 'Clara', name: 'Clara' }] },
    checkedIn: { clara: Date.now() }
  });
  const r = applyTournamentWO(t, { absentName: 'Ana', absentUids: ['ana'], scope: 'match', noSubBehavior: 'wait', woScope: 'individual' });
  assert.equal(r.ok, true);
  assert.equal(r.outcome, 'subbed');
  assert.equal(t.matches[0].p1Uid, 'clara');
  assert.equal(t.matches[0].winner, undefined);
  assert.equal(r.subDetails[0].matchId, 'm1', 'o recibo aponta o jogo persistido');
  assert.equal(r.subDetails[0].absentUid, 'ana', 'o recibo não usa o nome como identidade');
  assert.equal(r.subDetails[0].subUid, 'clara', 'o recibo informa o UID que ocupou a vaga');
  assert.equal(t.standbyParticipants.length, 0, 'a substituta não fica no standby');
  assert.equal(t.waitlist.length, 0, 'a substituta não fica na waitlist legada');
  assert.equal(t.monarchWaitlist.Power.length, 0, 'a substituta não fica na espera por categoria');
}

// REGRESSÃO — Confra Prata, 29/set/2026: "Jogador X" é uma vaga provisória sem
// perfil de inscrição, mas o slot ainda tem um UID técnico. Ao entrar a primeira
// pessoa da espera, a única resposta aceitável é trocar aquele UID na dupla e
// programar a escrita da subcoleção; toast sem esse write-plan não é sucesso.
{
  const t = tournament({
    participants: [
      { uid: 'vanessa', displayName: 'Vanessa Kaufmann', name: 'Vanessa Kaufmann' },
      { uid: 'carol', displayName: 'Carol Capucho', name: 'Carol Capucho' },
      { uid: 'daniela', displayName: 'Daniela Simão', name: 'Daniela Simão' }
    ],
    standbyParticipants: [{ uid: 'suplente-1', displayName: 'Primeira da Espera', name: 'Primeira da Espera' }],
    checkedIn: {},
    matches: [{
      id: 'jogo-vanessa', p1: 'Vanessa Kaufmann / Jogador X', p2: 'Carol Capucho / Daniela Simão',
      team1Uids: ['vanessa', 'ghost-jogador-x'], team2Uids: ['carol', 'daniela'],
      team1Obj: {
        displayName: 'Vanessa Kaufmann / Jogador X', p1Uid: 'vanessa', p2Uid: 'ghost-jogador-x',
        participants: [{ uid: 'vanessa', name: 'Vanessa Kaufmann' }, { uid: 'ghost-jogador-x', name: 'Jogador X', isGhost: true }]
      }
    }]
  });
  const before = JSON.parse(JSON.stringify(t));
  const r = applyTournamentWO(t, {
    absentName: 'Jogador X', absentUids: ['ghost-jogador-x'], scope: 'match',
    noSubBehavior: 'escalate', woScope: 'individual', forceWaitlistSub: true,
    onlyAbsentUids: ['ghost-jogador-x']
  });
  assert.equal(r.outcome, 'subbed');
  assert.deepEqual(t.matches[0].team1Uids, ['vanessa', 'suplente-1']);
  assert.equal(t.matches[0].p1, 'Vanessa Kaufmann / Primeira da Espera');
  assert.equal(t.matches[0].team1Obj.p2Uid, 'suplente-1');
  assert.equal(r.subDetails[0].matchId, 'jogo-vanessa');
  const plan = WritePlan.planWrites(before, t, {
    split: Split,
    boundary: (data) => ({ persist: data, clean: data }),
    agoraIso: '2026-09-29T08:36:56.000Z'
  });
  assert.ok(plan.ops.some((op) => op.colecao === 'matches' && op.chave === 'jogo-vanessa'),
    'a troca UID da vaga precisa chegar na subcoleção matches');
}

console.log('wo-server-core: OK');

const callableSource = fs.readFileSync(path.join(__dirname, '..', 'functions-autodraw', 'index.js'), 'utf8');
assert.ok(callableSource.includes('regression_confra_paula_promovida_nao_fica_na_espera') &&
  callableSource.includes('drawWindow._removeFromWaitlistByKey(t, promotedUid)'),
  'a callable precisa reaplicar no limite transacional a remoção do UID promovido');


// Presença posterior a um W.O. percorre o mesmo motor e substitui sem que o
// navegador tenha de editar partida, fila ou mapa de ausência.
{
  const t = tournament({
    standbyParticipants: [{ uid: 'clara', displayName: 'Clara', name: 'Clara' }],
    absent: { ana: Date.now() },
    checkedIn: {}
  });
  const at = Date.now();
  const r = setPresenceWithWOSubstitution(t, { uid: 'clara', name: 'Clara', action: 'present', at });
  assert.equal(r.ok, true);
  assert.equal(t.checkedIn.clara >= at, true);
  assert.equal(r.substitutions.ok, true);
  assert.equal(r.substitutions.subCount, 1);
  assert.equal(t.matches[0].p1Uid, 'clara');
  assert.equal(t.matches[0].winner, undefined);
}

// Retirar presença é uma intenção absoluta: em retry, não reinverte o estado e
// jamais desfaz uma substituição já decidida.
{
  const t = tournament({ checkedIn: { ana: 99 } });
  const r = setPresenceWithWOSubstitution(t, { uid: 'ana', name: 'Ana', action: 'clear' });
  assert.equal(r.ok, true);
  assert.equal(t.checkedIn.ana, undefined);
  assert.equal(r.substitutions.subCount, 0);
}


// A escolha explícita só aceita uma opção registrada na pendência e aplica a
// substituição pelo mesmo motor que a declaração inicial usa.
{
  const t = tournament({
    standbyParticipants: [{ uid: 'clara', displayName: 'Clara', name: 'Clara' }],
    absent: { ana: Date.now() },
    checkedIn: {},
    woSubChoices: [{ absentUid: 'ana', absentName: 'Ana', options: [{ uid: 'clara', name: 'Clara' }] }]
  });
  const r = resolveWOSubstitutionChoice(t, 'ana', 'clara');
  assert.equal(r.ok, true);
  assert.equal(r.subCount, 1);
  assert.equal(t.matches[0].p1Uid, 'clara');
  assert.equal(t.woSubChoices[0].resolved, true);
}

// Um UID fora das opções nunca vira uma substituição, mesmo se a tela tentar
// chamá-lo diretamente.
{
  const t = tournament({
    standbyParticipants: [{ uid: 'clara', displayName: 'Clara', name: 'Clara' }],
    absent: { ana: Date.now() },
    woSubChoices: [{ absentUid: 'ana', absentName: 'Ana', options: [{ uid: 'clara', name: 'Clara' }] }]
  });
  const r = resolveWOSubstitutionChoice(t, 'ana', 'intruso');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'sub-not-offered');
  assert.equal(t.woSubChoices[0].resolved, undefined);
}

// Declarar e reverter ausência no servidor é idempotente e preserva a chave UID.
{
  const { setTournamentWOAbsence } = require('../functions-autodraw/draw-core.js');
  const t = tournament({ checkedIn: { ana: Date.now() }, absent: {} });
  const declared = setTournamentWOAbsence(t, [{ uid: 'ana', displayName: 'Ana' }], true);
  assert.equal(declared.ok, true);
  assert.equal(t.absent.ana > 0, true);
  assert.equal(t.checkedIn.ana, undefined);
  const reverted = setTournamentWOAbsence(t, [{ uid: 'ana', displayName: 'Ana' }], false);
  assert.equal(reverted.ok, true);
  assert.equal(t.absent.ana, undefined);
}

// A decisão expressa da organização promove a primeira pessoa da fila sem exigir
// check-in e troca também a identidade do elenco ativo (não só o nome do card).
{
  const t = tournament({
    standbyParticipants: [{ uid: 'clara', displayName: 'Clara', name: 'Clara' }],
    checkedIn: {}
  });
  const r = applyTournamentWO(t, {
    absentName: 'Ana', absentUids: ['ana'], scope: 'match', noSubBehavior: 'escalate',
    woScope: 'individual', forceWaitlistSub: true
  });
  assert.equal(r.ok, true);
  assert.equal(r.outcome, 'subbed');
  assert.equal(t.matches[0].p1Uid, 'clara');
  assert.equal(t.participants.some(p => p.uid === 'ana'), false);
  assert.equal(t.participants.some(p => p.uid === 'clara'), true);
  assert.equal(t.standbyParticipants.some(p => p.uid === 'clara'), false);
}

// A desclassificação explícita da dupla usa os dois UIDs do lado, não consulta
// a espera e concede o jogo por W.O. ao adversário.
{
  const t = tournament({
    participants: [
      { uid: 'ana', displayName: 'Ana', name: 'Ana' },
      { uid: 'bia', displayName: 'Bia', name: 'Bia' },
      { uid: 'clara', displayName: 'Clara', name: 'Clara' },
      { uid: 'dora', displayName: 'Dora', name: 'Dora' }
    ],
    standbyParticipants: [{ uid: 'eva', displayName: 'Eva', name: 'Eva' }],
    checkedIn: { eva: Date.now() },
    matches: [{
      id: 'dupla-1', p1: 'Ana / Bia', p2: 'Clara / Dora',
      team1Uids: ['ana', 'bia'], team2Uids: ['clara', 'dora']
    }]
  });
  const r = applyTournamentWO(t, {
    absentName: 'Ana / Bia', absentUids: ['ana', 'bia'], scope: 'match',
    matches: [t.matches[0]], noSubBehavior: 'escalate', woScope: 'team',
    _forceNoSub: true, forceWaitlistSub: false
  });
  assert.equal(r.ok, true);
  assert.equal(r.outcome, 'woApplied');
  assert.equal(t.matches[0].winner, 'Clara / Dora');
  assert.equal(t.matches[0].scoreP1, 'W.O.');
  assert.equal(t.absent.ana > 0 && t.absent.bia > 0, true);
  assert.equal(t.standbyParticipants.some(p => p.uid === 'eva'), true, 'W.O. do time não consome suplente');
  assert.equal(t.matches[0].team1Uids.join(','), 'ana,bia', 'o slot perdedor não é substituído');
}

{
  const t = tournament({ participants:[
    {manualParticipantId:'a', displayName:'Kelly'}, {manualParticipantId:'b', displayName:'Kelly'}
  ], absent:{third:123}, checkedIn:{} });
  const result = setPresenceWithWOSubstitution(t, {manualParticipantId:'a', name:'Kelly', action:'present', at:456});
  assert.equal(result.ok,true);
  assert.equal(t.checkedIn['manual:a'],456);
  assert.equal(t.checkedIn['manual:b'],undefined);
  assert.equal(t.checkedIn.Kelly,undefined);
  assert.equal(t.absent.third,123);
}
