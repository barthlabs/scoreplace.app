'use strict';
/* Testa functions/enroll-core.js — a lógica das CFs enroll/deenroll.
 * Rodar:  node functions/test-enroll-core.js
 * Reproduz os cenários reais: inscrever num torneio ABERTO, bloquear se sorteio
 * já rolou, dedup por slot de dupla (uid do p2), e desinscrever a dupla inteira
 * quando UM membro sai. */
const C = require('./enroll-core');
const fs = require('fs');
const NOW = new Date('2026-07-17T12:00:00Z').getTime();

let pass = 0, fail = 0;
function ok(name, cond) { if (cond) { pass++; } else { fail++; console.error('  ✗ ' + name); } }
function eq(name, a, b) { ok(name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')', JSON.stringify(a) === JSON.stringify(b)); }

// ── Inscrição num torneio aberto ─────────────────────────────────────────────
(() => {
  const data = { format: 'grupos_mata', status: 'open', creatorUid: 'org-uid-0001', participants: [] };
  const r = C.computeEnroll(data, { uid: 'nelson-uid-0001', displayName: 'Nelson Barth' }, null, NOW);
  eq('enroll aberto → outcome', r.outcome, 'enrolled');
  eq('enroll aberto → 1 participante', r.participants.length, 1);
  ok('enroll aberto → memberUids tem org+nelson',
    r.updateData.memberUids.indexOf('nelson-uid-0001') !== -1 && r.updateData.memberUids.indexOf('org-uid-0001') !== -1);
})();

(() => {
  const data = { format:'Liga', status:'open', participants:[], combinedCategories:['Geral'],
    categoryDefinitions:[{id:'legacy-general',label:'Geral'}],
    creationTemplate:{id:'super8_individual',version:1} };
  const r = C.computeEnroll(data,{uid:'super8-athlete',displayName:'Atleta'},null,NOW);
  eq('template Super 8 atribui a categoria única canônica',r.participants[0].categoryIds,['legacy-general']);
  eq('template Super 8 preserva o rótulo de exibição',r.participants[0].categories,['Geral']);
  const emptyFields = C.computeEnroll(data,{uid:'super8-empty-fields',displayName:'Atleta',
    categoryId:'',categoryIds:[],category:'',categories:[]},null,NOW);
  eq('template Super 8 preenche categoria quando campos vazios chegam do cliente',
    emptyFields.participants[0].categoryIds,['legacy-general']);
  const old = C.computeEnroll({...data,creationTemplate:undefined,participants:[]},
    {uid:'legacy-athlete',displayName:'Atleta'},null,NOW);
  ok('torneio sem marcador não recebe categoria por inferência',!old.participants[0].categoryIds);
})();

ok('extraUpdates aceita somente teamOrigins', JSON.stringify(C.normalizeExtraUpdates({ teamOrigins: { 'Ana / Bia': 'formada' } })) === JSON.stringify({ teamOrigins: { 'Ana / Bia': 'formada' } }));
try { C.normalizeExtraUpdates({ status: 'finished' }); ok('extraUpdates recusa patch arbitrário', false); } catch (_) { ok('extraUpdates recusa patch arbitrário', true); }

(() => {
  const index = fs.readFileSync(require.resolve('./index.js'), 'utf8');
  const start = index.indexOf('exports.enrollParticipant = onCall(');
  const end = index.indexOf('exports.deenrollParticipant = onCall(', start);
  const block = index.slice(start, end);
  /* ⛔ O espelho leva a entrada JÁ NUMERADA (24/set/2026). Antes esta trava exigia
   * literalmente `sanitizedParticipantObj`; a intenção dela era barrar o objeto CRU de
   * entrada, e isso continua valendo. O que mudou: quando a inscrição cai na lista de
   * espera, o core devolve a MESMA entrada sanitizada já com o número de inscrição, e é
   * ela que vai para o espelho — senão o espelho nasce divergente do elenco no mesmo
   * instante. [[project_numero_de_inscricao_conta_a_espera]] */
  ok('Function reutiliza inscrição sanitizada no roster, sandbox e espelho',
    /_enrollCore\.normalizeParticipantIntent\(participantObj, callerUid, new Date\(\)\.toISOString\(\)\)/.test(block) &&
    !/computeEnroll\([^\n]*participantObj/.test(block) &&
    /entry: _enrollCore\.cleanUndefined\(out\.entry \|\| sanitizedParticipantObj\)/.test(block));
  const enrollmentDecision = block.slice(0, block.indexOf('const withDuplicateSignal'));
  ok('Function mantém a decisão legada e usa núcleo tipado no roster materializado',
    !/accountDisplayName/.test(enrollmentDecision) &&
    /computeEnroll\(_dados, sanitizedParticipantObj, extraUpdates, nowMs,/.test(enrollmentDecision) &&
    /_canonicalEnrollment\.decide\(/.test(enrollmentDecision) &&
    /_writeCanonicalRosterCreates\(/.test(enrollmentDecision));
  ok('Function recusa inscrição durante fusão ou exclusão pela trava transacional do UID',
    /_amizadeLock\.exigirAtivos\(tx, db, \[callerUid, participantUid\], nowMs\)/.test(enrollmentDecision));
  const transactionAt = block.indexOf('const out = await db.runTransaction');
  const noticeAt = block.indexOf('await _avisarDuplicataSuspeita(db, participantUid');
  ok('aviso de duplicata só sai depois da transação confirmada',
    transactionAt >= 0 && noticeAt > transactionAt &&
    /if \(!sandbox && duplicateNotice &&/.test(block.slice(transactionAt, noticeAt)));
})();

(() => {
  try {
    C.normalizeParticipantIntent({ uid: 'ana-uid', email: 'forjada@example.test' }, 'ana-uid', '2026-07-17T12:00:00.000Z');
    ok('contrato recusa campo de perfil declarado pelo cliente', false);
  } catch (_) { ok('contrato recusa campo de perfil declarado pelo cliente', true); }
  try {
    C.normalizeParticipantIntent({ uid: 'ana-uid', addedByUid: 'forjado' }, 'ana-uid', '2026-07-17T12:00:00.000Z');
    ok('contrato recusa auditoria declarada pelo cliente', false);
  } catch (_) { ok('contrato recusa auditoria declarada pelo cliente', true); }
  const self = C.normalizeParticipantIntent({ uid: 'ana-uid', name: 'Ana declarada', ligaActive: true }, 'ana-uid', '2026-07-17T12:00:00.000Z');
  eq('conta persiste apenas uid e atributos da inscrição', self, {
    ligaActive: true, addedAt: '2026-07-17T12:00:00.000Z', uid: 'ana-uid', selfEnrolled: true
  });
  eq('vaga manual nova recebe identidade estável e autoria do organizador',
    C.normalizeParticipantIntent({ manualParticipantId: 'manual-convidada-01', name: 'Convidada' }, 'org-uid', '2026-07-17T12:00:00.000Z'),
    { name: 'Convidada', ligaActive: true, addedAt: '2026-07-17T12:00:00.000Z',
      manualParticipantId: 'manual-convidada-01', selfEnrolled: false, addedByUid: 'org-uid' });
  eq('intenção canônica conserva somente IDs tipados de categoria',
    C.normalizeParticipantIntent({ uid: 'ana-uid', categoryIds: ['fem-a', 'fem-a'] }, 'ana-uid', '2026-07-17T12:00:00.000Z'),
    { categoryIds: ['fem-a', 'fem-a'], ligaActive: true, addedAt: '2026-07-17T12:00:00.000Z', uid: 'ana-uid', selfEnrolled: true });
  try {
    C.normalizeParticipantIntent({ uid: 'ana-uid', categoryIds: ['Fem A'] }, 'ana-uid', '2026-07-17T12:00:00.000Z');
    ok('intenção canônica recusa rótulo no campo de ID', false);
  } catch (_) { ok('intenção canônica recusa rótulo no campo de ID', true); }
})();

(() => {
  const r = C.computeEnroll({ status: 'open', participants: [] }, {
    displayName: 'Dupla', p1Uid: 'u1', p1Name: 'Ana', p1Email: 'ana@example.test', p1Gender: 'feminino',
    p2Uid: 'u2', p2Name: 'Bia', p2Email: 'bia@example.test', p2PhotoURL: 'https://foto.test/b.jpg'
  }, null, NOW);
  const saved = r.updateData.participants[0];
  ok('slots com uid não carregam perfil para o torneio', !['p1Email', 'p1Gender', 'p2Email', 'p2PhotoURL'].some(function(k) { return Object.prototype.hasOwnProperty.call(saved, k); }));
})();

// ── Conta usa UID; atributos de perfil não vão ao torneio ──────────────────
(() => {
  const r = C.computeEnroll({ status: 'open', participants: [] }, {
    uid: 'perfil-uid', displayName: 'Nome legado', email: 'privado@example.test', phone: '+5511999999999',
    photoURL: 'https://foto.test/a.jpg', gender: 'feminino', birthDate: '1980-01-01',
    skillBySport: { 'Beach Tennis': 'A' }, defaultCategory: 'A'
  }, null, NOW);
  const saved = r.updateData.participants[0];
  ok('uid não carrega atributos de perfil para o torneio', !['email', 'phone', 'photoURL', 'gender', 'birthDate', 'skillBySport', 'defaultCategory'].some(function(k) { return Object.prototype.hasOwnProperty.call(saved, k); }));
  ok('uid não carrega nome duplicado de perfil para o torneio', !Object.prototype.hasOwnProperty.call(saved, 'displayName') && !Object.prototype.hasOwnProperty.call(saved, 'name'));
})();

// ── Já inscrito (solo, mesmo uid) ────────────────────────────────────────────
(() => {
  const data = { status: 'open', participants: [{ uid: 'nelson-uid-0001', displayName: 'Nelson' }] };
  const r = C.computeEnroll(data, { uid: 'nelson-uid-0001', displayName: 'Nelson' }, null, NOW);
  eq('já inscrito solo', r.outcome, 'already');
})();

// ── UID é a única identidade de conta: renomear não cria 2ª vaga ────────────
(() => {
  const data = { status: 'open', participants: [{ uid: 'nelson-uid-0001', displayName: 'Nome antigo', email: 'old@example.test' }] };
  const r = C.computeEnroll(data, { uid: 'nelson-uid-0001', displayName: 'Nome novo', email: 'new@example.test' }, null, NOW);
  eq('mesmo uid após alterar perfil → already', r.outcome, 'already');
})();

// ── Participante sem conta tem chave estável; homônimos são pessoas distintas ─
(() => {
  const data = { status: 'open', participants: [{ manualParticipantId: 'manual-a', displayName: 'Convidado' }] };
  eq('mesma vaga manual → already', C.computeEnroll(data, { manualParticipantId: 'manual-a', displayName: 'Outro nome' }, null, NOW).outcome, 'already');
  eq('manual distinto com mesmo nome → enrolled', C.computeEnroll(data, { manualParticipantId: 'manual-b', displayName: 'Convidado' }, null, NOW).outcome, 'enrolled');
  eq('manual distinto com outro nome → enrolled', C.computeEnroll(data, { manualParticipantId: 'manual-b', displayName: 'Outra pessoa' }, null, NOW).outcome, 'enrolled');
  const naEspera = { status: 'open', format: 'Liga', ligaOpenEnrollment: true, matches: [{ id: 'ja-sorteado' }], standbyParticipants: [{ manualParticipantId: 'manual-c', displayName: 'Convidada' }] };
  eq('manual homônimo na espera é uma nova pessoa', C.computeEnroll(naEspera, { manualParticipantId: 'manual-d', displayName: 'Convidada' }, null, NOW).outcome, 'waitlisted');
  const naWaitlistLegada = { status: 'open', participants: [], waitlist: [{ manualParticipantId: 'manual-e', displayName: 'Débora  Castello' }] };
  eq('manual homônimo na waitlist legada também entra', C.computeEnroll(naWaitlistLegada, { manualParticipantId: 'manual-f', displayName: 'debora castello' }, null, NOW).outcome, 'enrolled');
  eq('conta homônima não ocupa vaga manual', C.computeEnroll(data, { uid: 'uid-convidado' }, null, NOW).outcome, 'enrolled');
  const duplaManual = { status: 'open', participants: [{ p1Name: 'Ana Manual', p1ManualId: 'manual-p1', p2Name: 'Bia Manual', p2ManualId: 'manual-p2' }] };
  eq('conta homônima não ocupa membro manual de dupla', C.computeEnroll(duplaManual, { uid: 'uid-ana' }, null, NOW).outcome, 'enrolled');
  eq('conta com outro nome continua entrando', C.computeEnroll(data, { uid: 'uid-outra' }, null, NOW).outcome, 'enrolled');
  eq('manual já em p2 da dupla → already', C.computeEnroll(duplaManual, { manualParticipantId: 'manual-p2', displayName: 'Outro nome' }, null, NOW).outcome, 'already');
})();

// ── Já inscrito por SLOT de dupla (uid é o p2 de uma dupla) ───────────────────
(() => {
  const data = { status: 'open', participants: [
    { uid: 'kelly-uid', displayName: 'Kelly / Rodrigo', p1Uid: 'kelly-uid', p1Name: 'Kelly', p2Uid: 'rodrigo-uid', p2Name: 'Rodrigo' }
  ] };
  const r = C.computeEnroll(data, { uid: 'rodrigo-uid', displayName: 'Rodrigo' }, null, NOW);
  eq('já inscrito como p2 da dupla', r.outcome, 'already');
})();

// ── Depois do sorteio, o mesmo UID não reaparece na espera ──────────────────
(() => {
  const data = { format: 'Liga', status: 'active', ligaOpenEnrollment: true,
    participants: [{ uid: 'already-rostered' }], rounds: [{ id: 1 }] };
  const r = C.computeEnroll(data, { uid: 'already-rostered' }, null, NOW);
  eq('sorteado no elenco → already, não espera', r.outcome, 'already');
})();

// ── Espera e waitlist legado também são o mesmo destino lógico ───────────────
(() => {
  const data = { format: 'Liga', status: 'active', ligaOpenEnrollment: true, participants: [], rounds: [{ id: 1 }],
    waitlist: [{ uid: 'waiting-uid' }] };
  const r = C.computeEnroll(data, { uid: 'waiting-uid' }, null, NOW);
  eq('waitlist legado → alreadyWaitlisted', r.outcome, 'alreadyWaitlisted');
})();

// ── Inscrição bloqueada: sorteio já realizado (matches) ──────────────────────
(() => {
  const data = { status: 'active', participants: [], matches: [{ id: 1 }] };
  const r = C.computeEnroll(data, { uid: 'x-uid', displayName: 'X' }, null, NOW);
  eq('sorteio feito → closed', r.outcome, 'closed');
})();

// ── Chave montada antes do início ainda aceita inscrição no elenco ───────────
(() => {
  const data = { status: 'active', tournamentStarted: false, participants: [], matches: [{ id: 1 }] };
  const r = C.computeEnroll(data, { uid: 'prestart-uid', displayName: 'Reserva' }, null, NOW);
  eq('sorteio pré-início → enrolled', r.outcome, 'enrolled');
  eq('sorteio pré-início não cria espera', r.updateData.standbyParticipants, undefined);
  eq('sorteio pré-início preserva o elenco', r.updateData.participants.length, 1);
})();

// ── Liga com inscrição aberta ACEITA mesmo com sorteio — mas o destino é a ESPERA ──
// ASSERÇÃO REVISADA em v1.6.86 (de 'enrolled' pra 'waitlisted'), de propósito.
// O invariante que ela defendia CONTINUA travado: Liga com temporada aberta não recusa
// quem chega depois do sorteio (segue não sendo 'closed'). O que estava errado era o
// DESTINO — 'enrolled' empurrava a pessoa pra t.participants com os grupos já formados,
// criando um inscrito que não estava em jogo nenhum NEM na lista de espera. Foi assim que
// a inscrição de 02/ago/2026 no Confra caiu 57s depois do sorteio e desapareceu.
// Ver tests/inscricao-pos-sorteio-vai-pra-espera.test.js.
(() => {
  const data = { format: 'Liga', status: 'active', ligaOpenEnrollment: true, participants: [], rounds: [{ id: 1 }] };
  const r = C.computeEnroll(data, { uid: 'y-uid', displayName: 'Y' }, null, NOW);
  eq('liga aberta com sorteio → waitlisted (aceita, mas na espera)', r.outcome, 'waitlisted');
  eq('não entra no roster', r.updateData.participants, undefined);
  eq('entra na espera', r.updateData.standbyParticipants.length, 1);
  eq('e continua vendo o torneio (memberUids)', r.updateData.memberUids.indexOf('y-uid') !== -1, true);
})();

// ── Capacidade cheia (modo cap) rejeita ──────────────────────────────────────
(() => {
  const data = { status:'open', maxParticipants:2, waitlistCapacity:1,
    waitlistCallPolicy:'enrollment_order', participants:[{uid:'a-uid'}, {uid:'b-uid'}], standbyParticipants:[] };
  const first = C.computeEnroll(data, {uid:'c-uid'}, null, NOW);
  eq('primeiro excedente entra na espera configurada', first.outcome, 'waitlisted');
  eq('espera não fecha as inscrições ao completar vagas', first.updateData.standbyParticipants.length, 1);
  const full = C.computeEnroll(Object.assign({}, data, first.updateData), {uid:'d-uid'}, null, NOW);
  eq('limite da lista de espera é aplicado', full.outcome, 'capacityFull');
})();
(() => {
  const data = { status: 'open', maxParticipants: 2, participants: [{ uid: 'a-uid' }, { uid: 'b-uid' }] };
  const r = C.computeEnroll(data, { uid: 'c-uid', displayName: 'C' }, null, NOW);
  eq('lotado → capacityFull', r.outcome, 'capacityFull');
  const byOrganizer = C.computeEnroll(data, { uid: 'c-uid', displayName: 'C' }, null, NOW, { organizerManual: true });
  eq('organizador pode incluir acima das vagas', byOrganizer.outcome, 'enrolled');
  eq('inclusão acima das vagas preserva o elenco', byOrganizer.participants.length, 3);
  const sixtyThreePairs = Array.from({ length: 63 }, function (_, i) {
    return { p1Uid: 'pair-a-' + i, p2Uid: 'pair-b-' + i };
  });
  const mixed = { status: 'closed', maxParticipants: 128, participants: sixtyThreePairs.concat([{ uid: 'solo-127' }]) };
  const normalOpen = C.computeEnroll(Object.assign({}, mixed, { status: 'open' }),
    { p1Uid: 'pair-a-64', p2Uid: 'pair-b-64' }, null, NOW);
  eq('sem exceção, dupla de duas pessoas excede 128 vagas', normalOpen.outcome, 'capacityFull');
  const extraPair = C.computeEnroll(mixed, { p1Uid: 'pair-a-64', p2Uid: 'pair-b-64' }, null, NOW, { organizerManual: true });
  const peopleAfter = extraPair.participants.reduce(function (sum, entry) { return sum + (entry.p1Uid && entry.p2Uid ? 2 : 1); }, 0);
  eq('organizador mantém dupla excedente visível', extraPair.outcome, 'enrolled');
  eq('63 duplas, 1 solo e nova dupla contam 129 pessoas', peopleAfter, 129);
  eq('inclusão manual não altera capacidade de 128', extraPair.updateData.maxParticipants, undefined);
  const drawMode = C.computeEnroll({ status: 'open', enrollmentLimitMode: 'draw', maxParticipants: 2,
    participants: [{ uid: 'draw-a' }, { uid: 'draw-b' }] }, { uid: 'draw-c' }, null, NOW, { organizerManual: true });
  eq('excesso manual não dispara sorteio automático', drawMode.reachedDraw, false);
  eq('excesso manual não grava aviso de sorteio', drawMode.updateData.waitlistNoticeSent, undefined);
})();

// ── Inclusão manual da organização também atravessa o prazo, mas não o fim ──
(() => {
  const closed = { status: 'closed', participants: [] };
  eq('organizador inclui com inscrições fechadas',
    C.computeEnroll(closed, { uid: 'org-add-uid' }, null, NOW, { organizerManual: true }).outcome, 'enrolled');
  const finished = { status: 'finished', participants: [] };
  eq('torneio concluído continua bloqueado',
    C.computeEnroll(finished, { uid: 'org-add-uid' }, null, NOW, { organizerManual: true }).outcome, 'closed');
})();

// ── Auto-close ao atingir o máximo ───────────────────────────────────────────
(() => {
  const data = { status: 'open', maxParticipants: 4, maxParticipantsPerCategory: 1,
    maxParticipantsByCategory: { 'Fem Light': 2 }, combinedCategories: ['Fem Light', 'Masc Light'],
    participants: [{ uid: 'a-uid', category: 'Fem Light' }, { uid: 'b-uid', category: 'Fem Light' }] };
  eq('categoria Light cheia bloqueia mesmo com total livre',
    C.computeEnroll(data, { uid: 'c-uid', category: 'Fem Light' }, null, NOW).outcome, 'capacityFull');
  const mapOnly = Object.assign({}, data, { maxParticipantsPerCategory: null,
    maxParticipantsByCategory: { 'Fem Light': 2, 'Masc Light': 2 } });
  eq('mapa completo também bloqueia categoria cheia sem limite genérico',
    C.computeEnroll(mapOnly, { uid: 'c-uid', category: 'Fem Light' }, null, NOW).outcome, 'capacityFull');
  eq('mapa parcial legado ainda aplica categoria que tem limite',
    C.computeEnroll(Object.assign({}, mapOnly, { maxParticipantsByCategory: { 'Fem Light': 2 } }),
      { uid: 'c-uid', category: 'Fem Light' }, null, NOW).outcome, 'capacityFull');
  eq('outra categoria ainda recebe participante',
    C.computeEnroll(data, { uid: 'c-uid', category: 'Masc Light' }, null, NOW).outcome, 'enrolled');
  const pairs = Object.assign({}, data, { maxParticipantsByCategory: { 'Fem Light': 3 },
    participants: [{ p1Uid: 'a-uid', p2Uid: 'b-uid', category: 'Fem Light' }] });
  eq('dupla ocupa duas vagas, não uma',
    C.computeEnroll(pairs, { p1Uid: 'c-uid', p2Uid: 'd-uid', category: 'Fem Light' }, null, NOW).outcome, 'capacityFull');
  const totalPairs = { status: 'open', maxParticipants: 4,
    participants: [{ p1Uid: 'a-uid', p2Uid: 'b-uid' }] };
  const lastPair = C.computeEnroll(totalPairs, { p1Uid: 'c-uid', p2Uid: 'd-uid' }, null, NOW);
  eq('limite geral conta quatro pessoas em duas duplas', lastPair.outcome, 'enrolled');
  eq('limite geral fecha ao alcançar quatro pessoas', lastPair.autoClose, true);
  eq('limite geral rejeita dupla que ultrapassaria vagas',
    C.computeEnroll({ ...totalPairs, maxParticipants: 3 }, { p1Uid: 'c-uid', p2Uid: 'd-uid' }, null, NOW).outcome, 'capacityFull');
})();

// ── Auto-close ao atingir o máximo ───────────────────────────────────────────
(() => {
  const data = { status: 'open', maxParticipants: 2, participants: [{ uid: 'a-uid' }] };
  const r = C.computeEnroll(data, { uid: 'b-uid', displayName: 'B' }, null, NOW);
  eq('atinge máx → enrolled', r.outcome, 'enrolled');
  eq('atinge máx → autoClose', r.autoClose, true);
  eq('atinge máx → status closed', r.updateData.status, 'closed');
})();

// ── Prazo de inscrição vencido bloqueia + fecha ──────────────────────────────
(() => {
  const data = { status: 'open', participants: [], registrationLimit: '2026-07-16T00:00:00Z' };
  const r = C.computeEnroll(data, { uid: 'z-uid', displayName: 'Z' }, null, NOW);
  eq('prazo vencido → closed', r.outcome, 'closed');
  eq('prazo vencido → grava status closed', r.updateData && r.updateData.status, 'closed');
})();

// ── A porta canônica consulta esta mesma janela antes de criar o registro ────
(() => {
  eq('janela canônica: status closed bloqueia', C.enrollmentOpen({ status: 'closed' }, NOW).open, false);
  eq('janela canônica: status finished bloqueia', C.enrollmentOpen({ status: 'finished' }, NOW).open, false);
  const expired = C.enrollmentOpen({ status: 'open', registrationLimit: '2026-07-16T00:00:00Z' }, NOW);
  eq('janela canônica: prazo vencido bloqueia', expired.open, false);
  eq('janela canônica: prazo vencido é identificável', expired.deadlinePassed, true);
  const scheduled = C.enrollmentOpen({ status: 'open', registrationOpenAt: '2026-07-18T00:00:00Z' }, NOW);
  eq('janela canônica: abertura futura bloqueia', scheduled.open, false);
  eq('janela canônica: abertura futura é identificável', scheduled.notOpenYet, true);
  eq('janela canônica: após abertura aceita', C.enrollmentOpen({ status: 'open', registrationOpenAt: '2026-07-16T00:00:00Z' }, NOW).open, true);
  eq('janela canônica: torneio aberto aceita', C.enrollmentOpen({ status: 'open' }, NOW).open, true);
})();

// ── Desinscrição self (solo) ─────────────────────────────────────────────────
(() => {
  const data = { status: 'open', participants: [{ uid: 'nelson-uid' }, { uid: 'other-uid' }] };
  const r = C.computeDeenroll(data, 'nelson-uid');
  eq('deenroll solo → deenrolled', r.outcome, 'deenrolled');
  eq('deenroll solo → sobra 1', r.participants.length, 1);
  eq('deenroll solo → sobrou other', r.participants[0].uid, 'other-uid');
})();

// ── Desinscrição de UM membro DESFAZ a dupla e o PARCEIRO fica SOLO (v1.5.x) ──
// Regra do dono: quem tem dupla e a dupla se desinscreve → o parceiro vai pra
// "sem dupla" e CONTINUA aparecendo, nunca some. (Bug: sumia a dupla inteira.)
(() => {
  const data = { status: 'open', participants: [
    { uid: 'kelly-uid', displayName: 'Kelly / Rodrigo',
      p1Uid: 'kelly-uid', p1Name: 'Kelly', p1Seq: 3, p1Email: 'k@x.com',
      p2Uid: 'rodrigo-uid', p2Name: 'Rodrigo', p2Seq: 4, category: 'Misto' },
    { uid: 'solo-uid' }
  ] };
  const r = C.computeDeenroll(data, 'rodrigo-uid');
  eq('deenroll membro da dupla → deenrolled', r.outcome, 'deenrolled');
  eq('deenroll dupla → parceiro NÃO some (2 entradas)', r.participants.length, 2);
  const kelly = r.participants.find(p => p && p.uid === 'kelly-uid');
  eq('deenroll dupla → Kelly sobra como SOLO', !!kelly, true);
  eq('deenroll dupla → Kelly não é mais dupla', !!(kelly && (kelly.p1Uid || kelly.p2Uid)), false);
  eq('deenroll dupla → Kelly herda nº de inscrição', kelly && kelly.enrollSeq, 3);
  eq('deenroll dupla → Kelly herda categoria', kelly && kelly.category, 'Misto');
  ok('deenroll dupla → conta preserva somente uid, não o nome do perfil',
    kelly && !Object.prototype.hasOwnProperty.call(kelly, 'displayName') && !Object.prototype.hasOwnProperty.call(kelly, 'name'));
  // TRAP re-inscrição: o uid de quem saiu não pode sobrar em NENHUM slot, senão
  // _userMatchesParticipant ainda o vê inscrito e "Inscrever-se" vira no-op.
  const rodrigoAnywhere = r.participants.some(p =>
    p && typeof p === 'object' && ['uid','p1Uid','p2Uid'].some(k => p[k] === 'rodrigo-uid'));
  eq('deenroll dupla → uid de quem saiu some de TODO slot', rodrigoAnywhere, false);
  eq('deenroll dupla → solo intacto', r.participants.some(p => p && p.uid === 'solo-uid'), true);
})();

// ── Desinscrição LIMPA DUPLICATAS: mesmo uid em 2 entradas (dupla + solo) ─────
// (Raízes do "Raquel aparece 2×": um resíduo em dupla + solo. deenroll limpa os dois.)
(() => {
  const data = { status: 'open', participants: [
    { p1Uid: 'raquel-uid', p1Name: 'Raquel', p2Uid: 'luiza-uid', p2Name: 'Luiza' },
    { uid: 'raquel-uid', displayName: 'Raquel' }
  ] };
  const r = C.computeDeenroll(data, 'raquel-uid');
  const stillRaquel = r.participants.some(p =>
    p && typeof p === 'object' && ['uid','p1Uid','p2Uid'].some(k => p[k] === 'raquel-uid'));
  eq('deenroll com duplicata → Raquel some de TODAS as entradas', stillRaquel, false);
  eq('deenroll com duplicata → Luiza fica como solo', r.participants.some(p => p && p.uid === 'luiza-uid'), true);
  eq('deenroll com duplicata → só sobra a Luiza', r.participants.length, 1);
})();

// ── Parceiro FICTÍCIO (sem uid) volta como string do nome ─────────────────────
(() => {
  const data = { status: 'open', participants: [
    { p1Uid: 'me-uid', p1Name: 'Eu', p2Name: 'Convidado sem conta' }
  ] };
  const r = C.computeDeenroll(data, 'me-uid');
  eq('deenroll → parceiro fictício vira string do nome', r.participants[0], 'Convidado sem conta');
})();

// ── Parceiro MANUAL moderno não perde sua identidade ao virar solo ────────────
(() => {
  const data = { status: 'open', participants: [
    { p1Uid: 'me-uid', p1Name: 'Eu', p2Name: 'Convidado com vaga',
      p2ManualId: 'manual-convidado-42', p2Seq: 17, category: 'Misto' }
  ] };
  const r = C.computeDeenroll(data, 'me-uid');
  const guest = r.participants[0];
  eq('deenroll → parceiro manual vira objeto', typeof guest, 'object');
  eq('deenroll → parceiro manual preserva id estável', guest && guest.manualParticipantId, 'manual-convidado-42');
  eq('deenroll → parceiro manual preserva nº de inscrição', guest && guest.enrollSeq, 17);
  eq('deenroll → parceiro manual preserva o rótulo digitado', guest && guest.displayName, 'Convidado com vaga');
})();

// ── Desinscrição de quem não está → notFound ─────────────────────────────────
(() => {
  const data = { status: 'open', participants: [{ uid: 'a-uid' }] };
  const r = C.computeDeenroll(data, 'ghost-uid');
  eq('deenroll ausente → notFound', r.outcome, 'notFound');
  eq('deenroll ausente → participants intactos', r.participants.length, 1);
})();

// ── Guest string legada não quebra e não é removido por uid ──────────────────
(() => {
  const data = { status: 'open', participants: ['Fulano Guest', { uid: 'a-uid' }] };
  const r = C.computeDeenroll(data, 'a-uid');
  eq('deenroll mantém guest string', r.participants.length, 1);
  eq('deenroll mantém guest string (valor)', r.participants[0], 'Fulano Guest');
})();

// ── Saída da lista de espera é UID-only e recalcula membros ─────────────────
(() => {
  const data = {
    creatorUid: 'org-uid',
    standbyParticipants: [{ uid: 'waiting-uid' }, { uid: 'other-uid' }],
    waitlist: [{ uid: 'waiting-uid' }]
  };
  const r = C.computeLeaveStandby(data, 'waiting-uid');
  eq('leave standby → removed', r.outcome, 'removed');
  eq('leave standby → remove das duas filas', [r.standbyParticipants.length, r.waitlist.length], [1, 0]);
  eq('leave standby → mantém outro na fila', r.standbyParticipants[0].uid, 'other-uid');
  eq('leave standby → remove uid de memberUids', r.updateData.memberUids.indexOf('waiting-uid'), -1);
  eq('leave standby ausente → notFound', C.computeLeaveStandby(data, 'ghost-uid').outcome, 'notFound');
})();

console.log('\nenroll-core: ' + pass + ' passaram, ' + fail + ' falharam');
process.exit(fail ? 1 : 0);
