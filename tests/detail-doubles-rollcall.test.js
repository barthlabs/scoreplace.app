/* CHAMADA (roll-call) de DUPLAS aparece DIRETO no detalhe do torneio (dono, 19-jul). A seção
 * canônica _buildDoublesInscritosSection (tournaments.js) só mostra os toggles Presente/Ausente +
 * W.O. quando o CALLER passa ctx.cardPresence/ctx.memberPresence. O #participants passava; o
 * DETALHE não → duplas sem chamada no detalhe. Agora o detalhe passa o factory canônico
 * window._rollCallPresenceCtx (participants.js), reusado nas duas telas (DRY).
 *
 * FALHA que este teste reproduz: sem o ctx, o HTML da seção NÃO tem _toggleCheckIn (o que o
 * detalhe fazia). Com o factory, o toggle + W.O. + filtro por presença aparecem.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
// ⏱️ Presença tem CARIMBO DE HORA e caduca em 24h ([[project_presenca_caduca_em_24h]]).
// Produção grava sempre Date.now() (medido: 317/317 valores). O `1`/`1000` que estava
// aqui era atalho de teste, e atalho que não existe no dado real vira teste que mente.
const _AGORA = Date.now();
const { sandbox } = require('./render-harness');

// _rollCallPresenceCtx vive em participants.js (não carregado pela render-harness). Carrega por cima.
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'participants.js'), 'utf8'),
  sandbox, { filename: 'participants.js' });
const W = sandbox;
W._displayName = W._displayName || function (uid, guest) { return String(guest || uid || ''); };

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('  ✗', m); } };

console.log('──── detail-doubles-rollcall ────');

function mkT() {
  return {
    id: 'DUP', teamSize: 2, enrollmentMode: 'teams', status: 'open', woScope: 'individual',
    participants: [
      { p1Uid: 'uA', p1Name: 'Ana', p2Uid: 'uB', p2Name: 'Bia' }, // dupla formada
      { uid: 'uC', displayName: 'Carla', name: 'Carla' },          // solo (sem dupla)
      { uid: 'uD', displayName: 'Duda', name: 'Duda' }             // solo (sem dupla)
    ],
    checkedIn: {}, absent: {}
  };
}
var t = mkT();
W.AppStore.tournaments = [t];
W._checkInFilter = 'all';

ok(typeof W._buildDoublesInscritosSection === 'function', '_buildDoublesInscritosSection existe');
ok(typeof W._rollCallPresenceCtx === 'function', '_rollCallPresenceCtx (factory) existe');

// (1) SEM ctx de presença (o detalhe ANTIGO): a seção de duplas renderiza mas NÃO tem toggle.
var dNo = W._buildDoublesInscritosSection(t, { isOrg: true, drawDone: false, chrome: true });
ok(dNo && dNo.isDoubles, 'seção de duplas renderiza (pré-sorteio)');
ok(dNo.html.indexOf('_toggleCheckIn') === -1, 'SEM ctx: nenhum toggle de presença — a falha do detalhe');

// (2) COM o factory: toggle Presente/Ausente + W.O. aparecem (chamada no detalhe).
var ctx = W._rollCallPresenceCtx(t, { isOrg: true, active: true, woScope: 'individual' });
var dYes = W._buildDoublesInscritosSection(t, { isOrg: true, drawDone: false, chrome: true, cardPresence: ctx.cardPresence, memberPresence: ctx.memberPresence });
ok(dYes.html.indexOf('_toggleCheckIn') !== -1, 'COM factory: toggle de presença aparece');
ok(dYes.html.indexOf('_markAbsent') !== -1, 'COM factory: botão W.O. aparece');
for (const player of ['Ana', 'Bia', 'Carla', 'Duda']) {
  ok(dYes.html.includes('aria-label="Presença de ' + player + '"'), 'nome acessível para marcar presença de ' + player);
}
const escapedLabel = W._participantAttendanceName('A & B "C" $&');
ok(escapedLabel === 'Presença de A &amp; B &quot;C&quot; $&amp;', 'o rótulo escapa o nome uma vez e preserva o texto');
ok(W._participantAttendanceName('') === 'Presença', 'rótulo genérico enquanto o nome não está disponível');

ok(dYes.html.indexOf("_toggleCheckIn(&quot;DUP&quot;,&quot;Carla&quot;,&quot;uC&quot;,&quot;&quot;)") !== -1, 'toggle do solo Carla leva o uid (uC)');

// (3) filtro 'present' com ninguém presente → esconde os solos não-presentes.
t = mkT(); W.AppStore.tournaments = [t]; W._checkInFilter = 'present';
var ctxP = W._rollCallPresenceCtx(t, { isOrg: true, active: true });
var dP = W._buildDoublesInscritosSection(t, { isOrg: true, drawDone: false, chrome: true, cardPresence: ctxP.cardPresence, memberPresence: ctxP.memberPresence });
ok(dP.html.indexOf('Carla') === -1, "filtro 'present' esconde solo não-presente (Carla)");

// (4) marca Carla presente por UID → filtro 'present' passa a mostrá-la.
W._idMapSet(t, t.checkedIn, { uid: 'uC', displayName: 'Carla' }, _AGORA);
var ctxP2 = W._rollCallPresenceCtx(t, { isOrg: true, active: true });
var dP2 = W._buildDoublesInscritosSection(t, { isOrg: true, drawDone: false, chrome: true, cardPresence: ctxP2.cardPresence, memberPresence: ctxP2.memberPresence });
ok(dP2.html.indexOf('Carla') !== -1, "Carla presente (uid uC) aparece no filtro 'present'");
W._checkInFilter = 'all';

console.log('  ' + pass + ' asserts OK, ' + fail + ' falhas');
if (fail > 0) { console.error('❌ detail-doubles-rollcall FALHOU'); process.exit(1); }
console.log('✅ detail-doubles-rollcall: OK');

// IDs manuais com caracteres de código permanecem argumentos de dados.
const attack = "x\\');alert(1);//\"";
const encoded = W._presenceHtmlArgs([attack]);
if (/[<>"]/.test(encoded)) throw Error('atributo HTML não escapado');
const hostile = mkT();
hostile.participants.push({manualParticipantId:attack, displayName:'Manual', name:'Manual'});
const hostileCtx = W._rollCallPresenceCtx(hostile, {isOrg:true, active:true, woScope:'individual'});
const hostileHtml = hostileCtx.memberPresence({manualParticipantId:attack, guest:'Manual'}, false).html;
const handler = hostileHtml.match(/onclick="event.stopPropagation\(\); window._toggleCheckIn\(([^"]*)\);"/);
if (!handler) throw Error('handler ausente');
const args = handler[1].replace(/&quot;/g,'"').replace(/&#039;/g,"'").replace(/&amp;/g,'&');
const parsed = JSON.parse('[' + args + ']');
if (parsed[3] !== attack) throw Error('identidade manual corrompida');

const soloHtml = hostileCtx.cardPresence({manualParticipantId:attack, displayName:'Manual', name:'Manual'}).rowHtml;
const soloHandler = soloHtml.match(/onclick="event.stopPropagation\(\); window._toggleCheckIn\(([^"]*)\);"/);
if (!soloHandler) throw Error('handler individual ausente');
const soloArgs = soloHandler[1].replace(/&quot;/g,'"').replace(/&#039;/g,"'").replace(/&amp;/g,'&');
if (JSON.parse('[' + soloArgs + ']')[3] !== attack) throw Error('identidade individual corrompida');
const teamCtx = W._rollCallPresenceCtx(hostile, {isOrg:true, active:true, woScope:'team'});
const teamHtml = teamCtx.cardPresence({p1ManualId:attack,p1Name:'Manual',p2Uid:'uB',p2Name:'Bia'}).rowHtml;
const teamHandler = teamHtml.match(/onclick="event.stopPropagation\(\); window._markAbsent\(([^"]*)\);"/);
if (!teamHandler) throw Error('W.O. de dupla ausente');
const decodeArgs = s => JSON.parse('[' + s.replace(/&quot;/g,'"').replace(/&#039;/g,"'").replace(/&amp;/g,'&') + ']');
if (decodeArgs(teamHandler[1])[2] !== 'm:' + attack + '|u:uB') throw Error('W.O. de dupla corrompido');
