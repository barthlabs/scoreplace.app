/* RESET completo do torneio — bug do dono: "resetei mas voltou pra fase 2".
 * _clearTournamentDraw deve zerar TODO estado de sorteio/fase/presença/W.O. e voltar
 * aos inscritos, como se nenhum sorteio tivesse sido feito. node tests/reset-tournament.test.js
 *
 * Causa: t.phaseRounds (rodadas da fase 2) NÃO era limpo → _collectAllMatches ainda via
 * os jogos → torneio "voltava" pra fase 2. Também faltavam presença e W.O.
 */
const fs = require('fs');
const path = require('path');
const { window: W, load } = require('./headless.js');

W.AppStore = W.AppStore || {};
W.AppStore.tournaments = [];
load('tournaments-draw.js');

let pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.error('  ✗', m); } }

// torneio multi-fase JÁ na fase 2, com presença, W.O., ghosts, folgas, datas de sorteio.
function mkPlayed() {
  return {
    id: 'R', format: 'Liga', status: 'active',
    participants: [
      { displayName: 'A', name: 'A', uid: 'ua' }, { displayName: 'B', name: 'B', uid: 'ub' },
      { displayName: 'C', name: 'C', uid: 'uc' }, { displayName: 'D', name: 'D', uid: 'ud' }
    ],
    phases: [{ name: 'F1', formatCode: 'liga' }, { name: 'F2', formatCode: 'elim_simples', bracketResolution: 'playin' }],
    currentPhaseIndex: 1, currentStage: 'phase1', _phaseMaterialized: 1, _canonicalDraw: true,
    matches: [{ id: 'm1', phaseIndex: 1, p1: 'A', p2: 'B', winner: 'A' }],
    rounds: [{ round: 1, matches: [{ id: 'r1', p1: 'A', p2: 'C', winner: 'A' }] }],
    // fase 2 posterior (Liga incremental) em t.phaseRounds — o que ficava grudado
    phaseRounds: { 1: { rounds: [{ round: 1, matches: [{ id: 'pr1', p1: 'A', p2: 'D', winner: 'A' }] }], pool: [{ displayName: 'A' }] } },
    standings: [{ name: 'A', points: 3 }],
    // presença + W.O.
    checkedIn: { ua: 123, ub: 456 }, absent: { uc: true },
    ligaSubInvites: [{ id: 'sub1', status: 'pending' }],
    woClaims: [{ id: 'wo1', status: 'pending' }],
    ligaGhosts: ['Jogador X'],
    monarchWaitlist: { _default_: ['E'] },
    woHistory: { A: { matchNum: 1 } },
    sobraUnicaDecisoesV1: { 'fase-1': { recipientSourceId: 'seed:1' } },
    opponentHistory: { _default_: { A: ['B'] } },
    // datas/estado de sorteio
    lastAutoDrawAt: 999, nextDrawAt: 888, tournamentStarted: 777, finishedAt: 555,
    teamOrigins: {}
  };
}

// stubs mínimos que _clearTournamentDraw/_clearDrawRuntimeFlags usam
W._countCompetitors = W._countCompetitors || function (t) { return { people: (t.participants || []).length }; };

(function () {
  var t = mkPlayed();
  W._clearTournamentDraw(t);

  // ── ESTADO DE JOGO/FASE ZERADO ──
  ok((t.matches || []).length === 0, 'matches zerado');
  ok((t.rounds || []).length === 0, 'rounds zerado');
  ok(!t.phaseRounds || Object.keys(t.phaseRounds).length === 0, 'phaseRounds LIMPO (não volta mais pra fase 2) [' + JSON.stringify(t.phaseRounds) + ']');
  ok(t.currentPhaseIndex === 0, 'currentPhaseIndex volta a 0');
  ok(t._phaseMaterialized === 0, '_phaseMaterialized zerado');
  ok(!t._canonicalDraw, '_canonicalDraw desligado');
  ok(!t.standings, 'standings limpo');
  // _collectAllMatches NÃO deve mais achar jogo nenhum
  var _all = (typeof W._collectAllMatches === 'function') ? W._collectAllMatches(t) : [];
  ok(_all.length === 0, '_collectAllMatches vê ZERO jogos após reset [' + _all.length + ']');

  // ── PRESENÇA ZERADA ──
  ok(Object.keys(t.checkedIn || {}).length === 0, 'checkedIn (presença) zerado');
  ok(Object.keys(t.absent || {}).length === 0, 'absent zerado');

  // ── W.O. ZERADO ──
  ok(!t.ligaSubInvites || t.ligaSubInvites.length === 0, 'ligaSubInvites (convites W.O.) zerado');
  ok(!t.woClaims || t.woClaims.length === 0, 'woClaims (apontamentos) zerado');
  ok(!t.ligaGhosts || t.ligaGhosts.length === 0 || t.ligaGhosts === null, 'ligaGhosts (Jogador X) zerado');
  ok(!t.monarchWaitlist || Object.keys(t.monarchWaitlist).length === 0, 'monarchWaitlist (folgas) zerado');
  ok(!t.woHistory, 'woHistory zerado');
  ok(t.sobraUnicaDecisoesV1 === null, 'recibo da sobra da chave anterior é limpo de modo merge-safe');

  // ── DATAS/ESTADO DE SORTEIO ──
  ok(!t.lastAutoDrawAt, 'lastAutoDrawAt zerado');
  ok(!t.tournamentStarted, 'tournamentStarted zerado');

  // ── INSCRITOS PRESERVADOS ──
  // v1.4.12: o reset DEVOLVE a lista de espera pros inscritos (comportamento documentado em
  // _clearTournamentDraw: "devolve os suplentes da lista de espera pros inscritos"). A fixture
  // tem 4 inscritos + 'E' em monarchWaitlist → 5 depois do reset.
  // ⚠️ Este assert dizia 4 e passava PELO MOTIVO ERRADO: _getWaitlist morava no store.js, que o
  // harness não carrega, então a devolução nunca rodava (guard `typeof === 'function'` falso —
  // a MESMA classe de bug que prendia o tardio na espera no servidor). Com waitlist-core.js
  // vendorado/carregado, a função existe e o comportamento real aparece.
  var _names = (t.participants || []).map(function (p) { return (p && (p.displayName || p.name)) || String(p || ''); });
  ok(_names.length === 5, 'inscritos + suplente devolvido = 5 [' + _names.length + ': ' + _names.join(',') + ']');
  ['A', 'B', 'C', 'D'].forEach(function (n) { ok(_names.indexOf(n) !== -1, 'inscrito ' + n + ' MANTIDO'); });
  ok(_names.indexOf('E') !== -1, "suplente 'E' (monarchWaitlist) DEVOLVIDO ao pool");

  // ── bracketResolution da fase limpo (re-avanço reabre o painel) ──
  ok(!t.phases[1].bracketResolution, 'bracketResolution da fase 2 limpo (painel reabre no re-avanço)');
})();

// A opção administrativa é intencionalmente opt-in por torneio. Este teste amarra
// UI, transporte e callable para a revisão não aceitar um campo sem efeito real.
(function () {
  var root = path.join(__dirname, '..');
  var tournaments = fs.readFileSync(path.join(root, 'js', 'views', 'tournaments.js'), 'utf8');
  var draw = fs.readFileSync(path.join(root, 'js', 'views', 'tournaments-draw.js'), 'utf8');
  var db = fs.readFileSync(path.join(root, 'js', 'firebase-db.js'), 'utf8');
  var server = fs.readFileSync(path.join(root, 'functions-autodraw', 'index.js'), 'utf8');
  var configStart = server.indexOf('exports.updateTournamentConfiguration = onCall');
  var configEnd = server.indexOf('exports.', configStart + 12);
  var configServer = server.slice(configStart, configEnd);
  var resetStart = server.indexOf('exports.resetTournamentToEnrollment = onCall');
  var resetEnd = server.indexOf('// ─── Rodada extra manual', resetStart);
  var resetServer = server.slice(resetStart, resetEnd);
  ok(/t\.testModeEnabled === true/.test(tournaments) && /_isDeveloperIdentity/.test(tournaments) && /org\.resetTest/.test(tournaments) && /_restoreTournamentPrePublication/.test(tournaments),
    'as Ferramentas oferecem reset somente no modo de teste do desenvolvedor');
  ok(/var preserveDraw = t\.preserveDrawOnTestReset === true/.test(draw) &&
    /var restoreMode = preserveDraw \? 'testModePostDraw' : 'testModePreDraw'/.test(draw) &&
    /restoreMode: restoreMode/.test(draw),
    'o reset escolhe o ponto de retorno pré ou pós-sorteio conforme o controle do torneio');
  ok(/result\.ok !== true \|\| !result\.tournament[\s\S]*?_applyRestoredTournamentState\(tId, result\.tournament\)/.test(draw) &&
    /function _applyRestoredTournamentState\(tId, tournament\)[\s\S]*?window\._applyCFTournament\(id, tournament\)/.test(draw),
    'a UI só confirma o reset com recibo canônico e troca imediatamente o torneio local pela fotografia limpa (não reexibe a chave obsoleta)');
  ok(/const boundary = _gravaTorneio\(tx, ref, t, before, \{ agoraIso \}\);[\s\S]*?return \{ ok: true, changed: true, tournament: boundary\.clean \};/.test(resetServer),
    'a callable do codebase functions-autodraw devolve a fotografia pós-transação efetivamente persistida para a UI refletir');
  ok(/async _callFn\(name, payload, msgs\)/.test(db) && resetStart >= 0,
    'o transporte canônico e a callable de restauração existem');
  ok(/const turningTestOff = t\.testModeEnabled === true && patch\.testModeEnabled === false;[\s\S]*?const hasPreserveDrawPatch = Object\.prototype\.hasOwnProperty\.call\(patch, 'preserveDrawOnTestReset'\);[\s\S]*?const preserveDraw = hasPreserveDrawPatch[\s\S]*?turningTestOff \? false[\s\S]*?if \(turningTestOff && !hasPreserveDrawPatch\) patch\.preserveDrawOnTestReset = false;[\s\S]*?if \(preserveDraw && !testEnabledAfter\)/.test(configServer),
    'desligar teste limpa a preferência preservada antes de validar a configuração final');
  ok(/isSandboxRestore/.test(server) && /isPrePublicationRestore/.test(server) && /!isSandboxRestore && !mayRestorePrePublication/.test(server),
    'o servidor só aceita restauração de Sandbox ou a pré-publicação explicitamente habilitada');
  ok(/const mayRestorePrePublication = [\s\S]*?!t\.tournamentStarted[\s\S]*?!drawWindow\._hasAnyMatchResult\(t\)/.test(resetServer),
    'a permissão de pré-publicação não apaga um torneio que já começou ou tem resultado');
  ok(/const mayRestoreTestMode = [\s\S]*?uid === TEST_DEVELOPER_UID && t\.testModeEnabled === true[\s\S]*?hasDrawnBracket\(t\)/.test(resetServer) &&
    /t\.status = \(isSandboxRestore \|\| mayRestoreTestMode\) \? 'closed' : 'open'/.test(resetServer),
    'reset genérico exige modo de teste e desenvolvedor; mantém inscrições fechadas');
})();

// ── v1.2.45: RESETAR desfaz a dupla SORTEADA mesmo com entrada só-uid ────────
// Bug real ("Duplas Mistas Sorteadas", staging): o reset lia o rótulo da dupla de
// `p.displayName || p.name` — campos que o strip do ITEM 3 APAGA de quem tem perfil.
// Sem rótulo, `teamOrigins[nm]` (chaveado por NOME) nunca casava e as duplas do sorteio
// SOBREVIVIAM ao reset. E o split não devolvia o nº de inscrição de cada um.
// FALHA no código anterior; passa neste.
(function () {
  W._displayNameForUid = function (u, fb) { return ({ uA: 'Ana', uB: 'Bia' })[u] || fb || ''; };
  W._nameForUid = function (u) { return ({ uA: 'Ana', uB: 'Bia' })[u] || ''; };
  // _pName real (store.js) não carrega aqui; espelha o essencial: rótulo pelos uids.
  W._pName = function (p, fb) {
    if (!p || typeof p !== 'object') return fb || '';
    if (p.p1Uid || p.p2Uid) return [W._nameForUid(p.p1Uid), W._nameForUid(p.p2Uid)].filter(Boolean).join(' / ');
    return W._nameForUid(p.uid) || p.displayName || p.name || fb || '';
  };
  var t = {
    id: 'T2', status: 'active', participants: [
      // ☠️ dupla SÓ-UID: sem name/displayName (é o que o banco guarda hoje)
      { p1Uid: 'uA', p2Uid: 'uB', p1Seq: 3, p2Seq: 1 },
    ],
    teamOrigins: { 'Ana / Bia': 'sorteada' },
    matches: [], rounds: [], groups: [], phases: [{}],
  };
  W._clearTournamentDraw(t);
  var solos = (t.participants || []).filter(function (p) { return p && !p.p1Uid && !p.p2Uid; });
  ok(solos.length === 2, 'Resetar DESFAZ a dupla sorteada mesmo sem nome gravado (só uid) [' + JSON.stringify(t.participants) + ']');
  var ana = solos.find(function (p) { return p.uid === 'uA'; });
  var bia = solos.find(function (p) { return p.uid === 'uB'; });
  ok(!!ana && ana.enrollSeq === 3, 'Ana volta com o SEU nº de inscrição (3) [' + (ana && ana.enrollSeq) + ']');
  ok(!!bia && bia.enrollSeq === 1, 'Bia volta com o SEU nº de inscrição (1) [' + (bia && bia.enrollSeq) + ']');
  ok(!t.teamOrigins || t.teamOrigins['Ana / Bia'] === undefined, 'teamOrigins da dupla sorteada é limpo');
})();

// Um e-mail nunca pode decidir a deduplicação do reset. Duas convidadas manuais
// podem inclusive compartilhar contato do casal: o ID manual, e não o e-mail nem
// o rótulo, é que mantém as duas inscrições distintas ao desfazer a dupla sorteada.
(function () {
  W._displayNameForUid = function (_u, fallback) { return fallback || ''; };
  W._pName = function (p, fallback) {
    if (!p || typeof p !== 'object') return fallback || '';
    if (p.p1Name || p.p2Name) return [p.p1Name, p.p2Name].filter(Boolean).join(' / ');
    return p.displayName || p.name || fallback || '';
  };
  var t = {
    id: 'T-manual', status: 'active', participants: [{
      p1ManualId: 'manual-ana', p1Name: 'Ana', p1Email: 'casa@test',
      p2ManualId: 'manual-bia', p2Name: 'Ana', p2Email: 'casa@test'
    }],
    teamOrigins: { 'Ana / Ana': 'sorteada' }, matches: [], rounds: [], groups: [], phases: [{}]
  };
  W._clearTournamentDraw(t);
  var manualIds = (t.participants || []).map(function (p) { return p.manualParticipantId; }).sort();
  ok(manualIds.join(',') === 'manual-ana,manual-bia', 'reset preserva os dois IDs manuais mesmo com mesmo nome/e-mail');
  ok(!(t.participants || []).some(function (p) { return Object.prototype.hasOwnProperty.call(p, 'email'); }), 'reset não copia e-mail como identidade de participante');
})();

// Restaurar pré-publicação apaga a chave, mas uma dupla formada manualmente é
// inscrição, não artefato do sorteio. Ela precisa sobreviver ao novo teste.
(function () {
  var duplaManual = { p1Uid:'uC', p2Uid:'uD', p1Seq:4, p2Seq:5, category:'Fem Light' };
  var t = {
    id:'T3', status:'active', participants:[duplaManual],
    teamOrigins:{ 'Caio / Duda':'manual' },
    matches:[{ id:'m', p1:'Caio / Duda', p2:'Outro', winner:'Caio / Duda' }],
    rounds:[{ round:1, matches:[{ id:'m', winner:'Caio / Duda' }] }], groups:[], phases:[{}],
    allowPrePublicationRestore:true,
    categorySchedule:{ version:1, confirmed:true, slots:[{ category:'Fem Light', day:'2026-10-22', order:1 }] },
    scheduleWindow:{ version:1, days:[{ day:'2026-10-22', startTime:'18:00', endTime:'23:59' }] }
  };
  W._clearTournamentDraw(t);
  ok(t.participants.length === 1 && t.participants[0].p1Uid === 'uC' && t.participants[0].p2Uid === 'uD',
    'restaurar pré-publicação preserva a dupla formada manualmente');
  ok(t.categorySchedule && t.categorySchedule.confirmed === true && t.scheduleWindow && t.scheduleWindow.days.length === 1,
    'restaurar pré-publicação preserva os ajustes confirmados antes do sorteio');
  ok(t.allowPrePublicationRestore === true,
    'restaurar pré-publicação mantém a permissão operacional do organizador');
})();

console.log('\n' + (fail === 0 ? '✅' : '❌') + ' reset-tournament: ' + pass + ' asserts ok, ' + fail + ' falharam');
process.exit(fail ? 1 : 0);
