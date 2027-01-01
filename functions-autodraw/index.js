const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onDocumentCreated, onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue, FieldPath } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { getStorage } = require('firebase-admin/storage');
const { randomUUID, randomInt, createHash } = require('crypto');
const _operationReceipt = require('./operation-receipt-core');
const _tvContentDensity = require('./tv-content-density-core');
const _rehearsal = require('./tournament-rehearsal');
const _drawCheckpoint = require('./tournament-draw-checkpoint');
const _operationDay = require('./operation-day');
const _phaseTieCore = require('./phase-tie-core');
// O desempate é operacional mesmo se o shim do sorteio carregar sem os
// aliases globais do navegador; use o contrato vendorizado como reserva.
const _standingsAdapter = require('./vendor/standings-core.js');
const _phasePendingDecision = require('./phase-pending-decision-core');
const _drawSeed = require('./draw-seed-core');
const _operationProbeReply = () => ({
  ok: true,
  region: String(process.env.SP_OPERATION_REGION || ''),
  revision: String(process.env.K_REVISION || ''),
  sourceDigest: String((process.env.SP_OPERATION_REGION && process.env.SP_OPERATION_COMPAT_DIGEST) || process.env.SP_SOURCE_DIGEST || ''),
  ...(process.env.SP_OPERATION_REGION && process.env.SP_OPERATION_COMPAT_DIGEST
    ? {writerSourceDigest:String(process.env.SP_SOURCE_DIGEST || '')} : {})
});
async function _operationProtocolGuard(tx, parentRef, operationId) {
  const snap = await tx.get(parentRef.collection('operationControl').doc('_protocol'));
  if (snap.exists && snap.data().protocolVersion === 2 && !_operationReceipt.UUID_V4_RE.test(String(operationId || ''))) {
    throw new HttpsError('failed-precondition', 'Atualize o aplicativo antes de operar este torneio.');
  }
}
// v1.7.35: rebase do sorteio (o servidor não sobrescreve o que aconteceu na quadra
// enquanto pensava). Módulo PURO e testável — o index não é require-ável em teste.
const { rebaseRounds } = require('./rebase-core.js');
const _tourSummary = require('./tournament-summary-core.js');
const _wp = require('./write-plan.js');
const _externalOfficialDraw = require('./external-official-draw-core.js');
const _woClaimCore = require('./wo-claim-core.js');
const _rosterState = require('./roster-state-core.js');
const _tSplit = require('./vendor/tournament-split-core.js');   // fonte única: js/views/ (copy-vendor)
const _phaseCert = require('./vendor/phase-index-certificate-core.js');
const _phaseReadProofs = new WeakMap();
const _registrationRoster = require('./vendor/registration-roster.js');
const _placeholderFill = require('./placeholder-fill-core.js');
const _manualRegistrationNameKey = require('./vendor/manual-name-key-core.js').nameKey;
const _tournamentBilling = require('./vendor/tournament-billing-core.js');
const _billingSnapshots = new WeakMap();
const _editorDraftReads = new WeakMap();
const _offlineOrganizerReads = new WeakMap();
const _offlineLocks = require('./offline-organizer-locks');
const _contingency = require('./tournament-contingency-session');
const _contingencyPackage = require('./tournament-contingency-package');
const _tournamentFeeStripeKey = defineSecret('STRIPE_SECRET_KEY');
const _matchTiming = require('./vendor/match-timing.js');
const _courtOccupancy = require('./vendor/court-occupancy.js');
const _phaseCallOrder = require('./vendor/phase-call-order.js');
const _phaseGridPlan = require('./vendor/phase-grid-plan.js');
const _monarchCourtSeries = require('./monarch-court-series.js');
const _monarchSeriesGroup = require('./vendor/monarch-series-group.js');
const _courtCapabilityDigest = require('./court-capability-digest.js');
const _courtReadinessDigests = require('./court-readiness-digests');
const ScoreplaceRefereeRoster = require('./vendor/referee-roster.js');
const _tvResultVisibility = require('./vendor/tv-result-visibility.js');
const _isConfirmedTournamentReferee = (t, uid) =>
  ScoreplaceRefereeRoster.sanitizeAll(t && t.arbitros).some(e => e.uid === uid && e.status === 'confirmed');
const _competitionAssignments = require('./competition-assignment-core.js');
/* ⚰️ O reconciliador da marca SAIU daqui em 23/set/2026: esta codebase não grava mais
 * `skillBySport` em perfil de terceiro (a categoria do organizador vive no torneio), então não há
 * marca de procedência a reconciliar. Ele continua vivo em `functions/`, onde as portas de perfil
 * ainda existem. ⛔ Deixar o require morto manteria a cópia vendorizada e o gate dela de pé para
 * nada. */

// v2.3.91: lógica de sorteio REAL do cliente (Rei/Rainha, duplas, equilíbrio,
// categorias, folgas, desempate) carregada via shim Node. Substitui o stub 1×1
// antigo. vendor/ é sincronizado de js/views/* no predeploy (copy-vendor.js).
// Require defensivo: se draw-core falhar ao carregar, NÃO derruba o módulo
// (sendPushNotification continua funcionando); autoDraw apenas pula.
let generateLigaRound = null;
let applyWoFn = null;
let setPresenceWithWOSubstitutionFn = null;
let resolveWOSubstitutionChoiceFn = null;
let setTournamentWOAbsenceFn = null;
let acceptLigaSubstitutionFn = null;
let runLigaActionFn = null;
let drawInitial = null;   // v1.2.25: motor do SORTEIO INICIAL (Etapa 3 · fase A) — usado pela drawRound
let hasSoleByeAdvancement = null;
let integrateLateFn = null; // v1.2.57: integração de tardios no servidor — usado pela integrateLateEntries
let decidirTardioNaFolgaFn = null; // regra da decisão do tardio em chave de folga (motor)
let formLatePairFn = null;  // formar dupla na espera + integrar, atômico — usado pela formLatePair
let splitLatePairFn = null; // desfazer dupla da espera, atômico — usado pela splitLatePair
let closeRoundFn = null;
let materializePhaseFn = null;
let phaseStandingsFn = null;
let phaseCompleteFn = null;
let groupTeamStandingsFn = null;    // fecho de rodada no servidor (Suíço-pow2 Opção B) — usado pela closeRound
let canRecompile = null;
let hasDrawnBracket = null;  // régua de 'já tem chave' — a MESMA do cliente (matches/rounds/groups)
let drawWindow = null; // window do shim Node — expõe _calcNextDrawDate (prazo p/ lançar resultado)
let reconcileSurplusDecisionsFn = null;
let assertSurplusMatchMayStartFn = null;
let assertNoPrematureLaterPlayFn = null;

/* ⛔ L16.P2 — HIDRATAÇÃO QUE FALHA CALADA NÃO É "BEST-EFFORT".
 * MEDIDO: `_hydrateMonarchGroups` era chamada em OITO lugares deste arquivo e TODOS os oito
 * engoliam a exceção — cinco com o comentário "best-effort" e três com `catch (e) {}` seco
 * (inventariados pela L16.P0 como risco 🟠 "sorteio sem hidratar").
 * O rótulo era otimista demais. A função não é enfeite de leitura: ela religa `group.matches`
 * como REFERÊNCIA ao plano `round.matches` e MIGRA documento legado — inclusive FUNDINDO
 * placar que só existe na cópia do grupo (ver js/views/bracket-model.js:474). Falhar no meio,
 * dentro da transação de sorteio, pode gravar grupo sem religar jogo, e ninguém fica sabendo.
 * ⛔ O QUE ESTA PORTA NÃO FAZ: não aborta nem propaga. Interromper um sorteio é decisão de
 * produto, do dono, e não se toma dentro de uma leva de observabilidade. O que ela faz é
 * acabar com o silêncio — falhou, o log diz ONDE e com QUAL torneio.
 * [[feedback_init_que_morre_no_meio_e_silencioso]] */
function _hidrataGrupos(t, onde, tId) {
  try {
    if (drawWindow && typeof drawWindow._hydrateMonarchGroups === 'function') {
      drawWindow._hydrateMonarchGroups(t);
    }
    return true;
  } catch (e) {
    console.error('[hidratacao] FALHOU em ' + onde + ' (torneio ' + (tId || (t && t.id) || '?') + '):', (e && e.message) || e);
    return false;
  }
}
function _recordSeededDraw(t, details) {
  if (!t || !(t.rulesContractVersion >= 2)) return;
  if (!details || !details.seed || !details.operationId) {
    throw new Error('Sorteio sem semente ou operação identificada.');
  }
  const keys = (t.participants || []).map(p => {
    if (!p) return '';
    if (p.uid) return 'uid:' + p.uid;
    if (p.manualParticipantId) return 'manual:' + p.manualParticipantId;
    const sides = [p.p1Uid, p.p2Uid, p.p1ManualId, p.p2ManualId].filter(Boolean).map(String).sort();
    return sides.length ? 'team:' + sides.join('|') : '';
  }).filter(Boolean).sort();
  const ruleHash = createHash('sha256').update(JSON.stringify({ fmt2: t.fmt2 || null,
    tiebreakers: t.tiebreakers || null, phase: t.currentPhaseIndex || 0 })).digest('hex');
  t.drawOperationsV2 = Array.isArray(t.drawOperationsV2) ? t.drawOperationsV2 : [];
  t.drawOperationsV2.push({ phaseIndex: t.currentPhaseIndex || 0,
    roundIndex: Math.max(0, (t.rounds || []).length - 1), seed: String(details.seed),
    operationId: String(details.operationId || ''), algorithm: 'fnv1a-xorshift32-fisher-yates-v1',
    eligibleCount: keys.length,
    eligibleKeysHash: createHash('sha256').update(JSON.stringify(keys)).digest('hex'),
    ruleHash, decisionsHash: details.decisionsHash || null,
    at: String(details.at || '') });
}
// L6.R1 (2.1.80): a agenda do sorteio no FUSO DO EVENTO — janela de 1 minuto, calendário
// em dias civis e a trava de slot. Puro e testado à parte (test-agenda-core.js).
const _agenda = require('./agenda-core.js');
const _matchReadyNotifications = require('./match-ready-notifications-core.js');
const _leagueSeasonCore = require('./league-season-core.js');
/* A mesma decisão de projeção usada pelo backfill administrativo. Mantê-la pura
 * impede que uma escrita normal e a migração interpretem legado de formas distintas. */
// O codebase do autoDraw é enviado como artefato isolado. Este núcleo é
// sincronizado por copy-vendor.js para que o container nunca dependa de
// ../functions, diretório que não existe em produção.
const _legacyPhaseProjection = require('./vendor/legacy-phase-projection-core.js');
/* Quais campos de `fmt2` um torneio JÁ SORTEADO ainda aceita mudar (os prazos).
 * ⛔ O require mora AQUI EM CIMA, com os outros: o bloco de configuração lá embaixo é
 * recortado e avaliado por `tests/l7-creation-replay-behavior.test.js` num escopo sem
 * `require` — um require lá dentro derruba aquele teste com ReferenceError. */
const _configAtiva = require('./config-ativa-core.js');
const _advanceDet = require('./advance-core.js');
try {
  const _dc = require('./draw-core.js');
  generateLigaRound = _dc.generateLigaRound;
  applyWoFn = _dc.applyTournamentWO;
  setPresenceWithWOSubstitutionFn = _dc.setPresenceWithWOSubstitution;
  resolveWOSubstitutionChoiceFn = _dc.resolveWOSubstitutionChoice;
  setTournamentWOAbsenceFn = _dc.setTournamentWOAbsence;
  acceptLigaSubstitutionFn = _dc.acceptLigaSubstitution;
  runLigaActionFn = _dc.runLigaAction;
  drawInitial = _dc.drawInitial;
  hasSoleByeAdvancement = _dc.hasSoleByeAdvancement;
  integrateLateFn = _dc.integrateLateEntries;
  /* a decisão do tardio em chave de folga é função PURA do motor — a callable é só a casca */
  decidirTardioNaFolgaFn = _dc.decidirTardioNaFolga;
  formLatePairFn = _dc.formLatePairCore;
  splitLatePairFn = _dc.splitLatePairCore;
  closeRoundFn = _dc.closeRoundCore;
  materializePhaseFn = _dc.materializeNextPhase;
  phaseStandingsFn = _dc.standingsDaFaseAnterior;
  phaseCompleteFn = _dc.phaseComplete;
  groupTeamStandingsFn = _dc.groupTeamStandings;
  canRecompile = _dc.canRecompile;
  hasDrawnBracket = _dc.hasDrawnBracket;
  drawWindow = _dc._window;
  const surplusCore = require('./surplus-reconcile-core.js');
  reconcileSurplusDecisionsFn = surplusCore.reconcileSurplusDecisions;
  assertSurplusMatchMayStartFn = surplusCore.assertSurplusMatchMayStart;
  assertNoPrematureLaterPlayFn = surplusCore.assertNoPrematureLaterPlay;
} catch (e) {
  console.error('[autoDraw] draw-core indisponível — autoDraw vai pular:', e && e.message);
}

function _reconcileSurplusBeforeWrite(t, tId, before) {
  const _hasPending = drawWindow && typeof drawWindow._collectAllMatches === 'function' &&
    drawWindow._collectAllMatches(t).some(m => m && m.sobraAguardaDecisao != null);
  if (!_hasPending && !Object.keys((t && t.sobraUnicaDecisoesV1) || {}).length) return { changed: false };
  if (typeof reconcileSurplusDecisionsFn !== 'function') {
    throw _drawFail('internal', 'Motor da decisão de folga indisponível.', { tId });
  }
  try {
    if (typeof assertNoPrematureLaterPlayFn !== 'function') throw new Error('Trava da folga indisponível.');
    assertNoPrematureLaterPlayFn(before, t);
    return reconcileSurplusDecisionsFn(t);
  }
  catch (e) {
    throw _drawFail('failed-precondition', (e && e.message) || 'Não foi possível reconciliar a folga.', { tId });
  }
}

// v1.7: AUTORIZAÇÃO + aplicação do RESULTADO no servidor (result-core.js). Require
// separado e defensivo pelo mesmo motivo do draw-core: se falhar, a applyMatchResult
// recusa com erro claro e o cliente cai no caminho antigo — nunca improvisa a regra.
let applyResultFn = null;
try {
  applyResultFn = require('./result-core.js').applyResult;
} catch (e) {
  console.error('[applyMatchResult] result-core indisponível:', e && e.message);
}

// Versão DESTE código de function. Sobe junto com a do app a cada deploy — é o que prova,
// no log, qual build atendeu a chamada. Ver [[feedback_indicate_version_on_deploy]].
const CF_VERSION = '2.2.74';
const TEST_DEVELOPER_UID = 'B17n7JCXYOfqahlcLZ0fKxGGyUu1';
const TEST_AUDIENCE_PREVIEW_UID = 'OkQJOEkLMchgKYFZb8nLJm7nLPH2'; // Kelly Barth

initializeApp();
const db = getFirestore();

// v4.5.73: identidade do slot = uid (espelha window._slotUids de bracket-logic.js).
// O slot carrega SEMPRE o(s) uid(s) — team*Uids (dupla/monarch) ou p*Uid (1v1); o
// nome (m.p1) é só cache de display, que pode envelhecer. Usado pra resolver o nome
// VIVO do perfil no texto das notificações, em vez do nome gravado no slot.
function _slotUidsOf(m, side) {
  if (!m) return [];
  const arr = side === 'p1' ? m.team1Uids : m.team2Uids;
  if (Array.isArray(arr) && arr.length) return arr.filter(Boolean).map(String);
  const single = side === 'p1' ? m.p1Uid : m.p2Uid;
  if (single) return [String(single)];
  return [];
}

/* A estrutura histórica ainda chama os dois slots de p1/p2, mas nenhuma decisão de
 * negócio pode usar esse detalhe como identidade. W.O., substituição e repescagem
 * recebem UID(s); estes adaptadores só localizam o slot físico que já contém aquela
 * identidade. Assim trocar a apresentação, o nome ou a ordem da dupla não muda quem
 * será afetado. [[regression_wo_and_repechage_are_uid_only]] */
function _matchTeamsByUid(m) {
  return ['p1', 'p2'].map(slot => ({
    slot,
    uids: _slotUidsOf(m, slot).filter(Boolean).map(String),
    legacyLabel: String((m && m[slot]) || '').trim()
  })).filter(team => team.uids.length);
}
function _sameUidSet(a, b) {
  const left = Array.from(new Set((a || []).filter(Boolean).map(String))).sort();
  const right = Array.from(new Set((b || []).filter(Boolean).map(String))).sort();
  return left.length === right.length && left.every((uid, index) => uid === right[index]);
}
function _matchMemberByUid(m, uid) {
  const requested = String(uid || '').trim();
  if (!requested) return null;
  const team = _matchTeamsByUid(m).find(candidate => candidate.uids.includes(requested));
  return team ? { uid: requested, teamUids: team.uids } : null;
}

// Busca em lote os nomes VIVOS (users/{uid}.displayName) de um conjunto de uids.
// Retorna { profByUid, nameByUid }. Reaproveitado pra checar notifyPlatform sem
// re-ler o mesmo doc. Nome ausente → não entra no mapa (o caller cai no fallback).
async function _loadLiveNames(uidSet, tx = null) {
  const list = Array.from(uidSet);
  const profByUid = {};
  for (let i = 0; i < list.length; i += 100) {
    const refs = list.slice(i, i + 100).map(u => db.collection('users').doc(u));
    const docs = tx ? await Promise.all(refs.map(ref => tx.get(ref))) : await db.getAll(...refs);
    docs.forEach(d => { if (d.exists) profByUid[d.id] = d.data() || {}; });
  }
  const nameByUid = {};
  Object.keys(profByUid).forEach(u => {
    const dn = String(profByUid[u].displayName || profByUid[u].name || '').trim();
    if (dn) nameByUid[u] = dn;
  });
  return { profByUid, nameByUid };
}

// ─── E-MAIL DO SORTEIO (v1.6.88) ────────────────────────────────────────────
// Sorteio automático de 02/ago/2026 (Confra, 110 inscritos): as notificações
// IN-APP saíram (11+ docs em users/{uid}/notifications às 22:00Z) e NENHUM
// e-mail — `mail` não teve doc nenhum depois das 13:36Z e `notif_email_queue`
// estava VAZIA. Causa medida: esta CF só escrevia o canal in-app. No cliente,
// `_sendUserNotification` despacha DOIS canais (in-app + e-mail via digest);
// o servidor nunca espelhou o segundo. Quem sorteia é a CF → ninguém recebia
// e-mail de sorteio automático. [[feedback_functions_must_mirror_app]]
//
// O e-mail NÃO é enviado daqui: entra na MESMA fila do cliente
// (`notif_email_queue`), que a CF `flushNotifEmailDigest` consolida num e-mail
// por pessoa. Assim o comportamento (janela por importância, agrupamento,
// tema do destinatário, assunto) é UM só, não dois parecidos.
const _NOTIF_EMAIL_WINDOW_MIN = { fundamental: 5, important: 15, all: 30 };

// Filtro de nível: usa o helper VENDORADO (mesma função do app, sem cópia).
// Sem vendor carregado, o padrão é DEIXAR PASSAR — sorteio é 'fundamental',
// que todos os níveis de preferência recebem.
function _notifLevelOk(userLevel, notifLevel) {
  if (drawWindow && typeof drawWindow._notifLevelAllowed === 'function') {
    return drawWindow._notifLevelAllowed(userLevel, notifLevel);
  }
  return true;
}

// E-mails de um perfil: o principal + os vinculados por união de contas
// (`linkedEmails[]`), respeitando o opt-out `notifyEmail` — espelha o bloco de
// e-mail de `_sendUserNotification` (tournaments-organizer.js).
function _profileEmails(profile) {
  if (!profile || profile.notifyEmail === false) return [];
  const out = [], seen = {};
  const push = (e) => {
    const k = String(e == null ? '' : e).trim().toLowerCase();
    if (k && !seen[k]) { seen[k] = true; out.push(k); }
  };
  push(profile.email);
  if (Array.isArray(profile.linkedEmails)) profile.linkedEmails.forEach(push);
  return out;
}

// Enfileira o e-mail de notificação de UMA pessoa. `sentTo` é o dedup da
// RODADA inteira (a mesma pessoa pode aparecer por 2 uids — dupla —, e dois
// itens idênticos apareceriam duplicados no digest).
async function _queueDrawEmail(profile, opts, sentTo) {
  const level = opts.level || 'fundamental';
  if (!_notifLevelOk(profile && profile.notifyLevel, level)) return 0;
  // Backstop de SANDBOX na ÚLTIMA porta antes do e-mail (espelha queueNotifEmail):
  // o killswitch principal é o _sbMuteAuto, este é a rede embaixo dele. E-mail de SB
  // chega em gente que nem sabe que o SB existe. [[project_sandbox_tournament]]
  if (/^\(SB\)/.test(String(opts.tournamentName || '')) || /_sb(\b|$)/.test(String(opts.tournamentUrl || ''))) return 0;
  if (opts.tournamentId) {
    const current = await db.collection('tournaments').doc(String(opts.tournamentId)).get();
    if (!current.exists || (current.data() || {}).testModeEnabled === true) return 0;
  }
  const emails = _profileEmails(profile);
  if (!emails.length) return 0;
  const now = Date.now();
  const mins = (_NOTIF_EMAIL_WINDOW_MIN[level] != null) ? _NOTIF_EMAIL_WINDOW_MIN[level] : 30;
  let n = 0;
  for (const email of emails) {
    if (sentTo.has(email)) continue;
    sentTo.add(email);
    try {
      await db.collection('notif_email_queue').add({
        email: email,
        level: level,
        message: opts.message || '',
        tournamentName: opts.tournamentName || '',
        tournamentId: opts.tournamentId || '',
        tournamentUrl: opts.tournamentUrl || '',
        ctaLabel: opts.ctaLabel || '',
        ctaUrl: opts.ctaUrl || '',
        createdAt: now,
        flushAtMs: now + mins * 60 * 1000
      });
      n++;
    } catch (e) {
      console.warn('[autoDraw] falha ao enfileirar e-mail pra', email, e && e.message);
    }
  }
  return n;
}

// CTA do e-mail de sorteio = "Ver chave" (mesmo destino do _notifCta do app).
function _drawEmailOpts(t, tId, message) {
  const base = 'https://scoreplace.app';
  return {
    level: 'fundamental',                 // NOTIF_CATALOG.draw.level
    message: message,
    tournamentName: t.name || '',
    tournamentId: tId,
    tournamentUrl: base + '/#tournaments/' + tId,
    ctaLabel: 'Ver chave',
    ctaUrl: base + '/#bracket/' + tId
  };
}

// v4.5.85 (ITEM 3 · Fase 4): injeta os nomes VIVOS por uid no draw-core ANTES do sorteio.
// Storage é só-uid → sem isto o motor (pool por nome) descarta entrada só-uid → 0 rodadas.
// Best-effort: falha silenciosa cai no nome gravado (legado). Também rehidrata as entradas
// (o generateLigaRound já rehidrata no topo; para o caminho de fase, chamamos explícito).
async function _preloadDrawNames(t, tx = null) {
  const empty = { nameByUid: {}, profByUid: {} };
  try {
    if (!drawWindow) return empty;
    const uids = new Set();
    // v1.5.10: a ESPERA entra aqui também. Quem entra tarde vem de standby/waitlist, e o
    // inscrito grava SÓ uid (o nome vem do perfil vivo) — sem carregar esses uids, o motor
    // não tinha nome nenhum pra carimbar e o slot da dupla tardia virava "#10" na chave
    // (caso real tour_1785038880593_sb). Mesma leitura em lote, sem custo relevante.
    const _walk = (arr) => (Array.isArray(arr) ? arr : []).forEach(p => {
      if (!p || typeof p !== 'object') return;
      [p.uid, p.p1Uid, p.p2Uid].forEach(u => { if (u) uids.add(String(u)); });
      if (Array.isArray(p.participants)) p.participants.forEach(sp => { if (sp && sp.uid) uids.add(String(sp.uid)); });
    });
    _walk(t.participants); _walk(t.standbyParticipants); _walk(t.waitlist);
    if (t.monarchWaitlist && typeof t.monarchWaitlist === 'object') {
      Object.keys(t.monarchWaitlist).forEach(k => _walk(t.monarchWaitlist[k]));
    }
    if (!uids.size) {
      if (!tx) {
        drawWindow._profileNameByUid = {};
        drawWindow._profByUid = {};
      }
      return empty;
    }
    const { profByUid, nameByUid } = await _loadLiveNames(uids, tx);
    const names = { nameByUid: nameByUid || {}, profByUid: profByUid || {} };
    // A transação usa o contexto por invocação; nunca exporta seus perfis ao global.
    if (!tx) {
      drawWindow._profileNameByUid = names.nameByUid;
      drawWindow._profByUid = names.profByUid;
    }
    return names;
  } catch (e) {
    if (tx) throw e; // leitura do read-set falhou: a transação inteira deve abortar
    if (drawWindow) {
      drawWindow._profileNameByUid = {};
      drawWindow._profByUid = {};
    }
    console.warn('[draw-names] preload opcional falhou:', e && e.code || 'erro');
    return empty;
  }
}

function _withDrawNames(names, fn) {
  return names && drawWindow && typeof drawWindow._spRodaComNomes === 'function'
    ? drawWindow._spRodaComNomes(names.nameByUid, names.profByUid, fn)
    : fn();
}

// v1.3.52: resolve o perfil POR UID e ESCREVE nos participantes em memória (gênero/skill/idade/
// defaultCategory) ANTES do motor. Contato não transita pelo torneio: notificações o resolvem
// diretamente do perfil. Assim o inscrito grava SÓ uid.
// Idempotente. Usa drawWindow._profByUid populado por _preloadDrawNames. Ver [[project_autodraw_server_parity]].
function _enrichParticipantsFromProfiles(t) {
  try {
    /* 2.2: lê pelo CONTEXTO da invocação quando há um aberto (advancePhase abre); fora
     * dele, cai no global de sempre — comportamento idêntico ao de antes. */
    const prof = (drawWindow && typeof drawWindow._spMapaDePerfis === 'function')
      ? drawWindow._spMapaDePerfis() : ((drawWindow && drawWindow._profByUid) || {});
    if (!Object.keys(prof).length) return;
    const _one = (p) => {
      if (!p || typeof p !== 'object') return;
      /* ⛔ A DECISÃO DO ORGANIZADOR NÃO É SOBRESCRITA PELO PERFIL (23/set/2026). As portas pararam
       * de empurrar gênero para o perfil de terceiro; a decisão vive no inscrito, marcada. Sem esta
       * guarda, a hidratação a apagaria aqui e o SORTEIO usaria o gênero do perfil — regressão
       * silenciosa, no pior lugar. ⛔ `misto` nunca é gênero de pessoa. */
      const _GEN_OK = { feminino: 1, masculino: 1, outro: 1 };
      const _doOrg = (o, campo, fonte) => !!(o && o[fonte] === 'organizador' && _GEN_OK[o[campo]] === 1);
      const d = p.uid && prof[p.uid];
      if (d) {
        if (d.gender && !_doOrg(p, 'gender', 'genderSource')) p.gender = d.gender;
        if (d.skillBySport && typeof d.skillBySport === 'object') p.skillBySport = d.skillBySport;
        if (d.birthDate) p.birthDate = d.birthDate;
        if (d.defaultCategory) p.defaultCategory = d.defaultCategory;
      }
      const d1 = p.p1Uid && prof[p.p1Uid];
      if (d1 && d1.gender && !_doOrg(p, 'p1Gender', 'p1GenderSource')) p.p1Gender = d1.gender;
      const d2 = p.p2Uid && prof[p.p2Uid];
      if (d2 && d2.gender && !_doOrg(p, 'p2Gender', 'p2GenderSource')) p.p2Gender = d2.gender;
    };
    ['participants', 'standbyParticipants', 'waitlist'].forEach((k) => { if (Array.isArray(t[k])) t[k].forEach(_one); });
  } catch (e) { /* best-effort */ }
}

// Nome exibido de um lado da partida: nomes VIVOS dos uids do slot (dupla junta com
// " / "); só cai no nome gravado (storedStr) quando o slot não tem uid — guest sem
// conta, cuja string É a identidade legítima. Nunca devolve vazio.
function _sideDisplayName(uids, nameByUid, storedStr) {
  const ns = (uids || []).map(u => nameByUid[u]).filter(Boolean);
  if (ns.length) return ns.join(' / ');
  return storedStr || '?';
}

// v2.4.12: temporada encerrada? Espelha o cliente (tournaments.js season auto-
// closure + bracket-logic poller endDate check). Sem isto, o autoDraw gerava
// rodadas — e disparava notificações — PRA SEMPRE após o fim da temporada, se
// nenhum cliente abrisse o torneio pra marcar status='finished' (que é lazy, só
// no render). Horários em BRT (UTC-3), igual ao resto do autoDraw.
/* A agenda é da FASE atual. `format` no topo só é ponte para documentos sem
 * `phases[]`, e essa distinção já está codificada no helper vendorizado que o
 * cliente usa. Centralizar a leitura aqui impede os três caminhos do servidor
 * (cron, reconciliação e fronteira de escrita) de cada um escolher uma fonte
 * diferente e ressuscitar a agenda de uma classificatória durante a chave. */
function _agendaDaFaseAtual(t) {
  if (!t || !drawWindow || typeof drawWindow._autoDrawScheduleForCurrentPhase !== 'function') return null;
  const out = drawWindow._autoDrawScheduleForCurrentPhase(t);
  return out && out.schedule ? out : null;
}

function _ligaSeasonEnded(t, now, agenda) {
  const source = agenda || t || {};
  // Date-only ('2026-06-11') → fim do dia BRT (23:59:59). Com 'T' → hora exata
  // informada, também em BRT. v2.4.75: antes, quando endDate já tinha 'T' o
  // offset -03:00 NÃO era anexado e o servidor (UTC) lia como UTC → 3h de skew
  // (endDate '2026-06-13T19:59' virava 16:59 BRT). Espelha _ligaSeasonEndMs do
  // cliente (tournaments-utils.js).
  function _parseBrt(s, dfltTime) {
    s = String(s);
    if (s.indexOf('T') === -1) s = s + 'T' + dfltTime;
    if (!/[+-]\d\d:?\d\d$/.test(s) && s.indexOf('Z') === -1) s = s + '-03:00';
    return new Date(s);
  }
  // 1) endDate explícita
  const endDate = source.endDate || (source !== t && t && t.endDate);
  if (endDate) {
    const endD = _parseBrt(endDate, '23:59:59');
    if (!isNaN(endD.getTime()) && endD < now) return true;
  }
  // 2) ligaSeasonMonths a partir de startDate
  const months = parseInt(source.ligaSeasonMonths != null ? source.ligaSeasonMonths : (t && t.ligaSeasonMonths));
  const startDate = source.startDate || (source !== t && t && t.startDate);
  if (months && startDate) {
    const start = _parseBrt(startDate, '00:00:00');
    if (!isNaN(start.getTime())) {
      const end = new Date(start);
      end.setMonth(end.getMonth() + months);
      if (now >= end) return true;
    }
  }
  return false;
}

function _seasonRecipientUids(t) {
  const out = new Set();
  (Array.isArray(t && t.memberUids) ? t.memberUids : []).forEach(uid => { if (uid) out.add(String(uid)); });
  ['participants', 'standbyParticipants', 'waitlist'].forEach(key => {
    (Array.isArray(t && t[key]) ? t[key] : []).forEach(p => {
      if (!p || typeof p !== 'object') return;
      [p.uid, p.p1Uid, p.p2Uid].forEach(uid => { if (uid) out.add(String(uid)); });
      (Array.isArray(p.participants) ? p.participants : []).forEach(member => {
        if (member && member.uid) out.add(String(member.uid));
      });
    });
  });
  return Array.from(out);
}

/* Estas operações reorganizam o espelho histórico `participants`. Depois que
 * o recibo canônico existe, a fonte é `registrations`: deixar uma callable
 * legada seguir adiante produziria uma fotografia visual diferente do banco.
 * Não há fallback silencioso; a operação precisa ganhar uma transição canônica
 * própria antes de ser liberada. */
function _assertLegacyRosterMutationAllowed(t, operation) {
  const migration = t && t.canonicalRegistrationMigration;
  if (migration && migration.fingerprint) {
    throw new HttpsError('failed-precondition', String(operation || 'esta operação') + ' ainda não possui transição canônica de elenco.');
  }
}

async function _assertCategoryConfigBeforeDraw(tx, ref, t, options = {}) {
  if (typeof hasDrawnBracket !== 'function') {
    throw new HttpsError('failed-precondition', 'Motor do sorteio indisponível para alterar categorias.');
  }
  const phaseRounds = t && t.phaseRounds;
  const hasPhaseRounds = Array.isArray(phaseRounds) ? phaseRounds.length > 0
    : !!(phaseRounds && typeof phaseRounds === 'object' && Object.keys(phaseRounds).length);
  const parts = t && t._nPartes || {};
  const hasSplitDraw = Number(t && t._nJogos || 0) > 0 || Number(t && t._nGrupos || 0) > 0 ||
    ['matches', 'grupos', 'woClaims'].some((part) => Number(parts[part] || 0) > 0) ||
    ['matches', 'grupos', 'woClaims'].some((part) => Array.isArray(t && t[part]) && t[part].length > 0);
  if (hasSplitDraw || hasDrawnBracket(t) || Number(t && t._phaseMaterialized || 0) > 0 ||
      Number(t && t.currentPhaseIndex || 0) > 0 || !!(t && t.phaseStartedAt) || hasPhaseRounds ||
      (Array.isArray(t && t.woClaims) && t.woClaims.length > 0)) {
    throw new HttpsError('failed-precondition', options.message || 'Categorias só podem mudar antes do primeiro sorteio.');
  }
  // `matches` é hidratado por _leTorneio, mas `grupos` e `woClaims` podem existir
  // fora das partes canônicas. Contadores de documentos antigos também podem
  // faltar: a leitura física em transação é a última trava, antes de escrever.
  for (const part of ['matches', 'grupos', 'woClaims']) {
    const snap = await tx.get(ref.collection(_tSplit.colecaoDaParte(part)).limit(1));
    if (snap.empty === false || (Array.isArray(snap.docs) && snap.docs.length > 0)) {
      throw new HttpsError('failed-precondition', options.message || 'Categorias só podem mudar antes do primeiro sorteio.');
    }
  }
}

// Uma lista de rótulos não carrega a identidade de uma renomeação. Reusar o ID
// pelo rótulo estável; a ficha pode pedir recusa antes de planejar qualquer
// mudança em inscrições ligadas às categorias removidas.
async function _categoryDefinitionsForLabels(tx, ref, t, combinedCategories, options) {
  const legacy = require('./vendor/legacy-category-definition-core.js');
  let labels, projected;
  try {
    labels = legacy.legacyLabels({ combinedCategories }, []);
    projected = labels.length ? legacy.projectedDefinitions({ combinedCategories: labels }, []).definitions : [];
  } catch (error) { throw new HttpsError('invalid-argument', error.message); }
  const previous = Array.isArray(t.categoryDefinitions) ? t.categoryDefinitions : [];
  let definitions;
  try {
    definitions = legacy.preserveExistingByLabel(previous, projected);
    // Valida a projeção compatível, mas persiste abaixo os objetos crus de
    // `definitions`: completar `dimension` em memória não migra o documento.
    legacy.normalizePersistedDefinitions(definitions);
  }
  catch (error) { throw new HttpsError('failed-precondition', error.message); }
  const nextIds = new Set(definitions.map((def) => def.id));
  const removed = new Set(previous.map((def) => def && def.id).filter((id) => id && !nextIds.has(id)));
  let removal = null;
  if (removed.size && t.canonicalRegistrationMigration?.fingerprint) {
    const snap = await tx.get(ref.collection('registrations'));
    const expected = Number(t.canonicalRegistrationMigration.registrationCount);
    if (!Number.isSafeInteger(expected) || snap.docs.length !== expected) {
      throw new HttpsError('failed-precondition', 'Inscrições canônicas divergentes; categoria não alterada.');
    }
    const registrations = snap.docs.map(doc => {
      const item = doc.data() || {};
      if (doc.id !== item.registrationId) throw new HttpsError('failed-precondition', 'Inscrição canônica sem ID estrutural.');
      return item;
    });
    if (options && options.rejectAssignedRemoval && registrations.some(item => removed.has(String(item.categoryId || '')))) {
      throw new HttpsError('failed-precondition', 'Não é possível retirar uma categoria com inscrições vinculadas.');
    }
    try {
      removal = require('./vendor/category-removal-core').plan(ref.id, registrations, [...removed]);
      _registrationRoster.rosterFromRegistrations(removal.nextRegistrations);
    } catch (error) { throw new HttpsError('failed-precondition', error.message); }
  }
  const reservations = removed.size && Array.isArray(t.placeholderReservations)
    ? t.placeholderReservations.map(item => item && removed.has(item.categoryId)
      ? { ...item, categoryId:'__uncategorized__' } : item)
    : null;
  return { definitions, removal, reservations };
}

function _writeCategoryRemoval(tx, ref, t, removal, reservations) {
  if (reservations) t.placeholderReservations = reservations;
  if (!removal || (!removal.updates.length && !removal.creates.length)) return;
  removal.updates.forEach(item => {
    const update = { status:item.status, fixedPairId:null,
      withdrawnReason:item.withdrawnReason || null, updatedAt:FieldValue.serverTimestamp() };
    if (item.validationState !== undefined) update.validationState = item.validationState;
    if (item.originCategoryId !== undefined) update.originCategoryId = item.originCategoryId;
    tx.update(ref.collection('registrations').doc(item.registrationId), update);
  });
  removal.creates.forEach(item => tx.create(ref.collection('registrations').doc(item.registrationId), {
    ...item,
    ...(item.participantKind === 'manual' ? { manualNameKey: _manualRegistrationNameKey(item.manualDisplayName) } : {}),
    createdAt:FieldValue.serverTimestamp(), updatedAt:FieldValue.serverTimestamp(),
  }));
  t.canonicalRegistrationMigration = {
    ...t.canonicalRegistrationMigration,
    registrationCount:Number(t.canonicalRegistrationMigration.registrationCount) + removal.creates.length,
  };
}

/* Depois da migração, `participants`/esperas que o motor recebe são somente uma
 * projeção de trabalho dos documentos `registrations`. O sorteio ainda pode
 * agrupá-la em duplas, limpar presença e consultar nomes para montar partidas,
 * mas nenhuma dessas transformações pode voltar pelo planejador como uma nova
 * fonte de elenco. Sem esta fronteira, uma callable futura que esquecesse a
 * barreira acima poderia ressuscitar o espelho legado sem alterar a fonte
 * canônica — o próximo carregamento mostraria outra fotografia.
 *
 * A cópia vem de `tAntes`, já reidratado pela própria `_leTorneio`: não há
 * leitura extra, nem fallback ao documento pai. `pairRequests` não entra aqui,
 * porque é intenção operacional, não composição do elenco. */
function _preserveCanonicalRosterProjection(tDepois, tAntes) {
  const migration = tDepois && tDepois.canonicalRegistrationMigration;
  if (!migration || !migration.fingerprint || !tAntes) return false;
  const lateSource = tDepois._canonicalLateSource;
  const keys = lateSource ? ['participants', 'standbyParticipants', 'waitlist', 'monarchWaitlist']
    : ['participants', 'standbyParticipants', 'waitlist'];
  keys.forEach((key) => {
    const original = lateSource && lateSource[key];
    if (key !== 'participants' && original) {
      tDepois[key] = JSON.parse(JSON.stringify(original));
      return;
    }
    if (Object.prototype.hasOwnProperty.call(tAntes, key)) {
      tDepois[key] = JSON.parse(JSON.stringify(tAntes[key]));
    } else {
      delete tDepois[key];
    }
  });
  // Placeholders são reservas administrativas, não registros canônicos. A projeção
  // anterior continua sendo a fonte dos inscritos reais, mas as reservas novas da
  // operação precisam sobreviver à fronteira; antes elas eram descartadas aqui e a
  // Function respondia sucesso sem que o lote aparecesse na tela ou na próxima leitura.
  if (Array.isArray(tDepois.placeholderReservations) && tDepois.placeholderReservations.length) {
    tDepois.participants = _appendPlaceholderReservations(tDepois.participants, tDepois);
  }
  return true;
}

// A espera canônica é projetada apenas para esta leitura transacional. A mesma
// função de roster valida identidade, categoria e par tanto para confirmados
// quanto para quem aguarda vaga; a troca de status abaixo nunca é persistida.
function _canonicalLateCandidates(registrations, tournament) {
  const waiting = registrations.filter(item => item && item.status === 'waitlisted');
  const fingerprint = String(tournament.canonicalRegistrationMigration?.fingerprint || '');
  if (waiting.some(item => !item.registrationId || !item.participantKey
    || String(item.migrationFingerprint || '') !== fingerprint)) {
    throw new HttpsError('failed-precondition', 'Lista de espera canônica incompleta; nenhuma chave foi alterada.');
  }
  const labels = new Map((tournament.categoryDefinitions || []).filter(def => def && def.id && def.label)
    .map(def => [String(def.id), String(def.label)]));
  const pricing = tournament.registrationSettings?.source === 'scoreplace'
    ? tournament.registrationSettings.pricing : null;
  const blocked = [];
  const byPerson = new Map();
  registrations.filter(item => item && item.status !== 'withdrawn').forEach(item => {
    const key = String(item.participantKey || '');
    byPerson.set(key, (byPerson.get(key) || 0) + 1);
  });
  let eligible = waiting.filter(item => {
    if (!item.participantKey || byPerson.get(String(item.participantKey)) !== 1) {
      blocked.push({ registrationId:item.registrationId, motivo:'categoria-tardia-ambigua' });
      return false;
    }
    const price = pricing?.mode === 'single' ? Number(pricing.cents)
      : pricing?.mode === 'category' ? Number(pricing.centsByCategory?.[labels.get(String(item.categoryId))])
        : pricing ? NaN : 0;
    if (tournament.registrationSettings?.passServiceFeeToParticipant === true
      || item.paymentState != null
      || (pricing && (!Number.isSafeInteger(price) || price < 0 || price > 0))) {
      blocked.push({ registrationId:item.registrationId, motivo:'pagamento-tardio-indisponivel' });
      return false;
    }
    return true;
  });
  const pairMembers = new Map();
  waiting.forEach(item => {
    if (!item.fixedPairId) return;
    const id = String(item.fixedPairId);
    const members = pairMembers.get(id) || [];
    members.push(item);
    pairMembers.set(id, members);
  });
  const eligibleIds = new Set(eligible.map(item => item.registrationId));
  const excludedPairs = new Set();
  for (const [id, members] of pairMembers) {
    if (members.length !== 2 || members.some(item => !eligibleIds.has(item.registrationId))) {
      excludedPairs.add(id);
      members.filter(item => eligibleIds.has(item.registrationId)).forEach(item =>
        blocked.push({ registrationId:item.registrationId, motivo:'dupla-tardia-incompleta' }));
    }
  }
  eligible = eligible.filter(item => !item.fixedPairId || !excludedPairs.has(String(item.fixedPairId)));
  const entries = _registrationRoster.rosterFromRegistrations(eligible.map(item => ({ ...item, status:'confirmed' })))
    .map(entry => {
      const label = labels.get(String(entry.categoryId || ''));
      return { ...entry, category:label || entry.category,
        categories:[label || entry.category], _lateJoin:true };
    });
  return { entries, eligible, blocked };
}

function _latePlacementKeys(t) {
  const keys = new Set();
  const uid = value => { if (value) keys.add('uid:' + String(value)); };
  const manual = value => { if (value) keys.add('manual:' + String(value)); };
  const entry = value => {
    if (!value || typeof value !== 'object') return;
    uid(value.uid); manual(value.manualParticipantId);
    uid(value.p1Uid); uid(value.p2Uid);
    manual(value.p1ManualId); manual(value.p2ManualId);
  };
  const matches = drawWindow && typeof drawWindow._collectAllMatches === 'function'
    ? drawWindow._collectAllMatches(t) || [] : t.matches || [];
  matches.forEach(match => {
    if (!match) return;
    [match.p1Uid, match.p2Uid].forEach(uid);
    [match.team1Uids, match.team2Uids].forEach(arr => (arr || []).forEach(uid));
    entry(match.team1Obj); entry(match.team2Obj);
  });
  const group = g => {
    if (!g) return;
    (g.playersUids || []).forEach(uid);
    // playersSlotIds são posições administrativas, não manualParticipantId.
    (g.participants || []).forEach(entry);
  };
  (t.groups || []).forEach(group);
  (t.rounds || []).forEach(round => (round?.monarchGroups || []).forEach(group));
  return keys;
}

function _promoteCanonicalLateEntries(tx, ref, tBefore, tAfter, nowIso) {
  const source = tAfter._canonicalLateSource;
  if (!source) return [];
  const before = _latePlacementKeys(tBefore), after = _latePlacementKeys(tAfter);
  const placedKeys = new Set(source.eligible.map(item => String(item.participantKey || ''))
    .filter(key => key && !before.has(key) && after.has(key)));
  const pairs = new Map();
  source.eligible.forEach(item => {
    if (!item.fixedPairId) return;
    const id = String(item.fixedPairId);
    const members = pairs.get(id) || [];
    members.push(String(item.participantKey || ''));
    pairs.set(id, members);
  });
  const together = keys => {
    const entryKeys = entry => {
      if (!entry || typeof entry !== 'object') return [];
      return [entry.uid && 'uid:' + entry.uid, entry.manualParticipantId && 'manual:' + entry.manualParticipantId,
        entry.p1Uid && 'uid:' + entry.p1Uid, entry.p2Uid && 'uid:' + entry.p2Uid,
        entry.p1ManualId && 'manual:' + entry.p1ManualId, entry.p2ManualId && 'manual:' + entry.p2ManualId].filter(Boolean);
    };
    const matches = drawWindow && typeof drawWindow._collectAllMatches === 'function'
      ? drawWindow._collectAllMatches(tAfter) || [] : tAfter.matches || [];
    const teams = [];
    matches.forEach(match => {
      if (!match) return;
      [1,2].forEach(side => {
        const uids = match['team' + side + 'Uids'] || [];
        teams.push(uids.map(uid => 'uid:' + uid).concat(entryKeys(match['team' + side + 'Obj'])));
      });
    });
    (tAfter.groups || []).forEach(group => (group.participants || []).forEach(entry => teams.push(entryKeys(entry))));
    return teams.some(team => keys.every(key => team.includes(key)));
  };
  for (const [pairId, keys] of pairs) {
    const count = keys.filter(key => placedKeys.has(key)).length;
    if (keys.length !== 2 || (count !== 0 && (count !== 2 || !together(keys)))) {
      throw new HttpsError('failed-precondition', 'Dupla tardia sem vaga conjunta comprovada: ' + pairId);
    }
  }
  const promoted = [];
  for (const registration of source.eligible) {
    const key = String(registration.participantKey || '');
    if (!placedKeys.has(key)) continue;
    const id = String(registration.registrationId || '');
    const snap = source.registrations.find(doc => doc.id === id);
    if (!snap || !snap.exists || snap.data().status !== 'waitlisted'
      || String(snap.data().migrationFingerprint || '') !== source.fingerprint) {
      throw new HttpsError('aborted', 'Inscrição tardia mudou; tente integrar novamente.');
    }
    tx.update(ref.collection('registrations').doc(id), { status:'confirmed', updatedAt:nowIso });
    promoted.push(id);
  }
  // A guarda financeira precisa enxergar o elenco que esta mesma transação
  // gravará, inclusive inscrições promovidas depois da leitura canônica.
  if (promoted.length && tAfter.billingContract?.schema === 1 && !tAfter.isSandbox) {
    const promotedIds = new Set(promoted);
    const finalRegistrations = source.registrations.map(doc => {
      const data = doc.data() || {};
      return promotedIds.has(String(data.registrationId || ''))
        ? { ...data, status:'confirmed' } : data;
    });
    const finalSnapshot = _tournamentBilling.rosterSnapshot(finalRegistrations, tBefore.placeholderReservations);
    const byPath = _billingSnapshots.get(tx);
    if (!byPath || !byPath.has(ref.path)) {
      throw new Error('[tournament-billing] promoção sem snapshot canônico');
    }
    byPath.set(ref.path, { fingerprint:createHash('sha256').update(finalSnapshot.canonicalJson).digest('hex'),
      participantCount:finalSnapshot.participantCount,
      unreviewedProofCount:finalSnapshot.unreviewedProofCount,
      unsettledPaymentCount:finalSnapshot.unsettledPaymentCount });
  }
  return promoted;
}

function _canonicalLateResponseRoster(t, promotedIds) {
  const source = t._canonicalLateSource;
  if (!source) return null;
  const promoted = new Set(promotedIds);
  const registrations = source.registrations.map(doc => {
    const item = doc.data() || {};
    return promoted.has(doc.id) ? { ...item, status:'confirmed' } : item;
  });
  const labels = new Map((t.categoryDefinitions || []).filter(def => def && def.id && def.label)
    .map(def => [String(def.id), String(def.label)]));
  const decorate = entries => entries.map(entry => {
    const label = labels.get(String(entry.categoryId || ''));
    return label ? { ...entry, category:label, categories:[label] } : entry;
  });
  const participants = _appendPlaceholderReservations(_competitionAssignments.overlay(
    decorate(_registrationRoster.rosterFromRegistrations(registrations)),
    t.competitionPairAssignments), t);
  const standbyParticipants = decorate(_registrationRoster.rosterFromRegistrations(registrations
    .filter(item => item.status === 'waitlisted').map(item => ({ ...item, status:'confirmed' }))));
  return { participants, standbyParticipants, waitlist:[], monarchWaitlist:{} };
}

/* Placeholder não é inscrição. Em torneio com `registrations` canônicas ele
 * mora no documento do torneio, fora da coleção de inscrições, e volta a ser
 * apresentado junto do elenco apenas para análise/organização. Isso permite
 * reservar vagas antes de decidir sua categoria sem fabricar uma inscrição
 * incompleta que o motor poderia sortear como válida. */
function _placeholderReservations(t) {
  // Mantém a projeção de addTournamentPlaceholders para os comandos da organização.
  // A leitura canônica para o cliente vive exclusivamente em functions/index.js.
  const seen = new Set();
  const categories = new Map((Array.isArray(t && t.categoryDefinitions) ? t.categoryDefinitions : [])
    .filter(def => def && def.id && def.label).map(def => [String(def.id), String(def.label)]));
  return (Array.isArray(t && t.placeholderReservations) ? t.placeholderReservations : [])
    .filter((entry) => entry && entry.isPlaceholder === true)
    .map((entry) => {
      const categoryId = String(entry.categoryId || '').trim();
      const label = categories.get(categoryId);
      if (categoryId && !label) throw new HttpsError('failed-precondition', 'Reserva vinculada a categoria inexistente.');
      return {
        name: String(entry.name || entry.displayName || '').trim(),
        displayName: String(entry.displayName || entry.name || '').trim(),
        manualParticipantId: String(entry.manualParticipantId || '').trim(),
        isPlaceholder: true,
        genericPlaceholderReservation: !categoryId,
        ...(categoryId ? { categoryId, category:label, categories:[label] } : {})
      };
    })
    .filter((entry) => entry.name && entry.manualParticipantId && !seen.has(entry.manualParticipantId) && !!seen.add(entry.manualParticipantId));
}

function _rawPlaceholderReservations(t) {
  const seen = new Set();
  return (Array.isArray(t && t.placeholderReservations) ? t.placeholderReservations : [])
    .filter(entry => entry && entry.isPlaceholder === true)
    .filter(entry => {
      const id = String(entry.manualParticipantId || '').trim();
      if (!id) return true; // duas reservas legadas incompletas não são a mesma pessoa pelo nome
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
}

function _appendPlaceholderReservations(participants, t) {
  const out = Array.isArray(participants) ? participants.slice() : [];
  const identities = new Set(out.map((entry) => String(entry && entry.manualParticipantId || '').trim()).filter(Boolean));
  _placeholderReservations(t).forEach((entry) => {
    if (identities.has(entry.manualParticipantId)) return;
    identities.add(entry.manualParticipantId);
    out.push(entry);
  });
  return out;
}

// O resumo publicado no documento pai é usado pelo cartão antes da hidratação
// das subcoleções. Ao incluir reservas, ele precisa acompanhar o elenco real;
// manter o número antigo fazia a tela voltar de 160 para 96 após a resposta da
// callable, embora as reservas já estivessem gravadas.
function _projectedPeopleCount(participants) {
  return (Array.isArray(participants) ? participants : []).reduce((total, entry) => {
    if (!entry || typeof entry !== 'object') return total + 1;
    if (Array.isArray(entry.participants) && entry.participants.length) return total + entry.participants.length;
    if (entry.p1Uid || entry.p1ManualId || entry.p1Name || entry.p2Uid || entry.p2ManualId || entry.p2Name) {
      return total + (entry.p1Uid || entry.p1ManualId || entry.p1Name ? 1 : 0) + (entry.p2Uid || entry.p2ManualId || entry.p2Name ? 1 : 0);
    }
    return total + 1;
  }, 0);
}

// Uma única porta para a temporada acabar. A tela a solicita para obter a
// resposta imediatamente; a decisão e a escrita seguem sendo do servidor.
async function _closeExpiredLeagueSeason(ref, tId, nowIso) {
  const now = new Date(nowIso);
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    const before = _antesDoMotor(t);
    const result = _leagueSeasonCore.closeExpiredLeagueSeason(t, {
      expired: _ligaSeasonEnded(t, now), nowIso,
      computeStandings: drawWindow && drawWindow._computeStandings
    });
    if (!result.changed) return { ok: true, changed: false, reason: result.reason };
    const recipients = _seasonRecipientUids(t);
    const boundary = _gravaTorneio(tx, ref, t, before, { agoraIso: nowIso });
    if (recipients.length && !t.isSandbox && !t.notificationsMuted && !t.organizerOnly) {
      tx.set(ref.collection('notificationOutbox').doc('season-finished'), {
        schema: 1, kind: 'score-notification', type: 'tournament_finished',
        title: '🏁 Torneio encerrado',
        message: 'A temporada de ' + String(t.name || 'seu torneio') + ' foi encerrada.',
        tournamentId: String(tId), tournamentName: String(t.name || ''), matchId: '',
        fromUid: 'system', fromName: 'scoreplace.app', level: 'important',
        recipients, ctaLabel: 'Ver torneio', ctaUrl: 'https://scoreplace.app/#tournaments/' + String(tId),
        createdAt: nowIso, createdAtMs: Date.parse(nowIso), dispatchStatus: 'pending'
      }, { merge: true });
    }
    return { ok: true, changed: true, tournament: boundary.clean };
  });
}

// ─── SORTEIO INICIAL SOB DEMANDA (Etapa 3 · fase B) ─────────────────────────
// "Os cânones rodam em CF, disparados pelo app — assim evita cada usuário rodar uma
// função diferente com app desatualizado" (dono, jul/2026). O app PEDE, o servidor
// SORTEIA e GRAVA. Binário de loja velho deixa de sortear com motor velho.
//
// SPLIT CANÔNICO — painel ESCOLHE, servidor APLICA: os gates de re-sorteio e os painéis
// de resolução (pow2/resto/sem-dupla) são UI e FICAM no cliente. A ESCOLHA viaja no
// `request.data.decisions` e é aplicada AQUI, sobre o doc fresco, com as MESMAS funções do
// cliente (draw-decisions.js, vendorado).
//
// ⚠️ v1.2.29 — a versão anterior deste comentário dizia que "os painéis já gravam a decisão
// no doc, aqui só lê e executa". ERA FALSO e foi a causa da quebra revertida na v1.2.28: o
// que os painéis gravavam era o MODO; o ELENCO (quem foi pra espera / quem saiu) era mutado
// só em memória e ia pro banco de carona no delta do _commitInitialDraw do cliente. Sem esse
// commit, o delta some e o servidor lê o elenco VELHO — 35 inscritos viraram chave de 32 com
// 14 BYEs. Ver docs/sorteio-ciclo-decisoes.md.

// Espelha isTournamentAdmin() das firestore.rules:20. As rules protegem o WRITE; esta
// função protege o RPC — a CF grava com Admin SDK (bypassa rules), então sem isto
// qualquer autenticado sortearia o torneio de qualquer um. Os 4 caminhos são os mesmos,
// na mesma ordem. Se mudar lá, muda aqui.
/* ⛔ SÓ UID. Ordem do dono (26/ago): _"nada por nome ou email, sempre por uid a menos que
 * seja digitado por organizador e nao tenha uid. organizador sempre por uid."_
 *
 * Aqui existiam mais dois caminhos: (3) `adminEmails` e (4) recuperação por
 * `organizerEmail`. Os dois davam poder de ORGANIZADOR a quem apresentasse uma string de
 * e-mail igual — e e-mail não identifica ninguém: muda, se repete, e a pessoa que perde o
 * acesso ao e-mail não perde a conta (e vice-versa).
 *
 * ⭐ MEDIDO ANTES DE TIRAR (scripts/conferir-admin-por-uid.js): 39 e-mails de admin na base
 * inteira, **39 cobertos por uid**, e **ZERO** torneios sem `creatorUid`. Ou seja os dois
 * caminhos não salvavam ninguém — só abriam porta. As `firestore.rules` já eram uid puro
 * desde jul/2026; a CF é que tinha ficado para trás, e ficar para trás aqui é pior:
 * a CF roda com admin SDK e NÃO passa por regra nenhuma.
 * ⚠️ Se um dia um admin legítimo só existir por e-mail, o conserto é dar uid a ele
 * (`adminUids`), NUNCA reabrir a porta. */
function _isTournamentAdmin(t, uid) {
  if (!t || !uid) return false;
  // (1) creatorUid — o dono, imutável.
  if (typeof t.creatorUid === 'string' && t.creatorUid === uid) return true;
  // (2) adminUids — co-hosts ativos por UID (cobre co-host com email '' / conta por telefone).
  if (Array.isArray(t.adminUids) && t.adminUids.length > 0 && t.adminUids.indexOf(uid) !== -1) return true;
  return false;
}

exports.saveTvContentDensity = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const input = request.data || {};
  const id = String(input.tournamentId || '');
  if (id.startsWith('sb_') || !/^tour_[0-9]{13}_[a-f0-9]{32}$/.test(id))
    throw new HttpsError('invalid-argument', 'Identificador de torneio inválido.');
  if (Object.keys(input).some(key => key !== 'tournamentId' && key !== 'density'))
    throw new HttpsError('invalid-argument', 'Pedido de densidade inválido.');
  if (!input.density || typeof input.density !== 'object' || Array.isArray(input.density))
    throw new HttpsError('invalid-argument', 'Densidade da TV ausente.');
  let density;
  try { density = _tvContentDensity.normalize(input.density); }
  catch (error) { throw new HttpsError('invalid-argument', error.message); }
  const ref = db.collection('tournaments').doc(id);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(snap.data(), uid))
      throw new HttpsError('permission-denied', 'Só a organização pode ajustar a TV.');
    tx.set(ref.collection('tvPresentation').doc('current'), density);
  });
  return {density};
});

/* Concluir o sorteio e divulgá-lo são decisões separadas. Um torneio privado
 * materializa chave e agenda somente para a organização, sem anúncio ou aviso.
 * `drawVisibility` é consequência desta regra, nunca o seu critério. Falha fechada:
 * documento sem `isPublic: true` permanece privado até escolha explícita do organizador. */
function _drawCanBePublishedPublicly(t) {
  return !!(t && t.isPublic === true && t.isSandbox !== true);
}

// Espelha isTournamentParticipant das firestore.rules: memberUids primeiro (uid é a identidade
// primária), memberEmails só como FALLBACK quando memberUids está vazio (docs legados). Usado
// só pela closeRound — o fecho de rodada é disparado por quem salva o ÚLTIMO placar, que num
// resultEntry='players' é um PARTICIPANTE, não só admin. Seguro pq a CF computa o passo
// DETERMINÍSTICO do doc fresco (o caller só dispara o passo canônico). Ver project_uid_primary_identity.
/* ⛔ SÓ UID, pelo mesmo cânone. O fallback por `memberEmails` (quando `memberUids` estava
 * vazio) existia pra doc legado — e hoje `memberUids` é recomputado em TODO save, no
 * cliente e aqui (`_applyWriteBoundary`). Um doc sem `memberUids` e com `memberEmails` não
 * existe mais na base; e se aparecesse, deixar entrar por e-mail seria deixar entrar quem
 * tem a string, não quem é a pessoa. */
function _isTournamentParticipant(t, uid) {
  if (!t || !uid) return false;
  return Array.isArray(t.memberUids) && t.memberUids.indexOf(uid) !== -1;
}

function _canManageLigaGroup(t, group, uid) {
  if (_isTournamentAdmin(t, uid)) return true;
  return !!(group && Array.isArray(group.playersUids) && group.playersUids.map(String).indexOf(String(uid)) !== -1);
}

function _canManageMonarchGroup(t, groupName, phaseIndex, uid) {
  if (_isTournamentAdmin(t, uid)) return true;
  return (t.matches || []).some(m => m && m.bracket === 'monarch' && m.groupName === groupName && Number(m.phaseIndex || 0) === Number(phaseIndex || 0) && ([]).concat(m.team1Uids || [], m.team2Uids || [], m.p1Uid || [], m.p2Uid || []).filter(Boolean).map(String).indexOf(String(uid)) !== -1);
}

// Espelha o LIMITE DE PERSISTÊNCIA de FirestoreDB.mutateTournament (firebase-db.js:297) —
// os passos entre o mutator e o `set`. Sem isto o doc do servidor sai diferente do doc do
// cliente, que é exatamente o bug de duas versões que esta Etapa existe pra matar.
// Todos os helpers vêm do MESMO arquivo que o app carrega (vendor/ via copy-vendor):
// persist-core (clean/compute*), bracket-model (fold), identity-core (strip),
// tournaments-utils (_nextOwedDrawMs). Ver [[feedback_functions_must_mirror_app]].
// Devolve { persist, clean } — a MESMA assimetria do cliente: PERSISTE a cópia sanitizada
// (sem nome pra quem tem uid) mas DEVOLVE `clean` COM nome e re-hidratado, pro caller
// sincronizar estado/exibir sem depender de um render. Nunca gravar `clean`, nunca devolver
// `persist`: trocar os dois re-introduz nome gravado no Firestore (fura o storage só-uid) ou
// entrega ao cliente entradas sem nome (some da tela).
/* ── LER E GRAVAR TORNEIO QUE TEVE OS JOGOS TIRADOS DO DOCUMENTO ───────────────────
 *
 * O doc do torneio tem teto de 1 MB e `rounds` é 45% do Confra. Tirar os jogos é o que
 * remove o teto — e o marcador `_semPesados` é o que diz, POR TORNEIO, que já saíram.
 * ⛔ O gatilho é o MARCADOR, nunca a ausência: torneio recém-criado também não tem jogo.
 *
 * ⚠️ CUSTO ASSUMIDO, dito antes de ligar: aplicar um placar passa a custar ~115 leituras
 * (a subcoleção inteira) em vez de 1. O motor precisa do torneio TODO pra avançar chave e
 * classificação — não dá pra aplicar placar lendo um jogo só. O que se ganha é do outro
 * lado e é maior: a ESCRITA cai de 214 KB pra ~1 KB, e o ECO pra cada tela aberta cai
 * junto. Leitura é barata; eco de 214 KB por ponto é pago por todo mundo na quadra.
 */
/* O estado ANTES do motor mexer — é contra ele que `jogosQueMudaram` compara pra saber
 * quais jogos gravar. Só clona quando vale: torneio inteiro no documento não precisa. */
function _antesDoMotor(t) {
  /* ⛔⛔ "torneio inteiro no documento não precisa" deixou de existir: todo torneio nasce dividido
   * (2.3.113) e os 37 que faltavam foram migrados (2.3.114) — 78 de 78, medido. Documento sem o
   * campo é de versão anterior, não torneio inteiro, e devolver `null` aqui fazia a comparação de
   * "quais jogos mudaram" não ter contra o que comparar: nenhum jogo era gravado, em silêncio.
   * [[project_torneio_nasce_dividido]] */
  if (!t) return null;
  return JSON.parse(JSON.stringify(t));
}

function _tournamentOrganizerUids(tournament) {
  return [tournament.creatorUid, tournament.organizerUid].filter(Boolean);
}

async function _leTorneio(tx, ref, tId, readCounter = null, projectLateCandidates = false) {
  // O SDK pode reutilizar o objeto da transação num retry. Uma leitura nova
  // nunca herda prova da tentativa anterior.
  const oldProofs = _phaseReadProofs.get(tx);
  if (oldProofs) oldProofs.delete(ref.path);
  const snap = await tx.get(ref);
  if (readCounter) readCounter.documents = 1;
  if (!snap.exists) return null;
  const t = snap.data(); t.id = tId;
  if (tx !== _TX_LEITURA) {
    const reads = _editorDraftReads.get(tx) || new Map();
    reads.set(ref.path, Object.prototype.hasOwnProperty.call(t, 'editorDraftV1') ? t.editorDraftV1 : null);
    _editorDraftReads.set(tx, reads);
    if (ref.parent.id === 'tournaments') {
      const uids = _tournamentOrganizerUids(t);
      const locks = await _offlineLocks.readOrganizerLocks(tx, db, uids);
      const byPath = _offlineOrganizerReads.get(tx) || new Map();
      byPath.set(ref.path, locks);
      _offlineOrganizerReads.set(tx, byPath);
    }
  }
  // ⭐ UM CAMINHO SÓ (ver montarDoBanco no split-core). O que é daqui: ler coleção DENTRO
  // da transação — e transação exige todas as leituras antes de qualquer escrita, que é
  // por isso que esta função existe separada do gravador.
  const lidas = {};
  const montado = await _tSplit.montarDoBanco(t, async (colecao, parte) => {
    const s = await tx.get(ref.collection(colecao));
    if (readCounter) readCounter.documents += s.docs.length;
    const docs = s.docs.map((d) => d.data());
    lidas[parte || colecao] = docs;
    return docs;
  });
  /* ⛔ MIGRAÇÃO DE FOTOGRAFIA HISTÓRICA, NÃO "DIVISÃO EM VOO".
   * Todo torneio novo já nasce com as partes canônicas em subcoleção. Há documentos
   * anteriores, porém, nos quais `matches` ainda mora no pai enquanto outra parte já
   * estava externa. Ao executar uma ação administrativa inócua (como arquivar uma
   * pendência), o plano esvaziava o pai por ser canônico, mas o diff via os mesmos
   * jogos antes/depois e não criava os subdocs: a chave desaparecia.
   *
   * Marcamos somente a leitura em que o documento-pai CONTÉM registros e a coleção
   * correspondente está realmente vazia. O planejador então trata a origem como vazia
   * uma única vez e copia os registros na mesma transação que limpa o pai. Coleção com
   * qualquer registro continua soberana — não duplicamos nem ressuscitamos espelho velho.
   * [[project_torneio_nasce_dividido]] */
  const legadoNoPai = {};
  _tSplit.partesDe(t).forEach((parte) => {
    const noPai = (_tSplit.dividir(JSON.parse(JSON.stringify(t)), [parte]) || {})[parte] || [];
    if (noPai.length && !(lidas[parte] || []).length) legadoNoPai[parte] = true;
  });
  if (Object.keys(legadoNoPai).length) montado._partesLegadasNoDocumento = legadoNoPai;
  const phaseReadComplete = tx !== _TX_LEITURA && !legadoNoPai.matches && !montado.isSandbox &&
      Array.isArray(lidas.matches) &&
      Number.isSafeInteger(t._nPartes && t._nPartes.matches) &&
      t._nPartes.matches === lidas.matches.length &&
      !!_phaseCert.build(lidas.matches, _tSplit);
  /*
   * Depois da migração de inscrições, o sorteio lê a fonte canônica. Não há
   * fallback para o elenco legado: se o marcador diz que o corte foi aplicado
   * mas falta algum documento, sortear com a fotografia antiga seria esconder
   * uma migração incompleta. A transação aborta antes de criar qualquer chave.
   */
  const migration = montado.canonicalRegistrationMigration || {};
  if (tx !== _TX_LEITURA && montado.billingContract?.schema === 1
      && !montado.isSandbox && !migration.fingerprint) {
    throw new Error('[tournament-billing] contrato ativo sem elenco canônico confirmado');
  }
  if (migration.fingerprint) {
    const registrationSnap = await tx.get(ref.collection('registrations'));
    if (readCounter) readCounter.documents += registrationSnap.docs.length;
    const registrations = registrationSnap.docs.map((doc) => doc.data() || {});
    const expected = Number(migration.registrationCount || 0);
    if (expected !== registrations.length) {
      throw new Error('[canonical-registration] contagem divergente: esperado ' + expected + ', recebido ' + registrations.length);
    }
    if (tx !== _TX_LEITURA && montado.billingContract && montado.billingContract.schema === 1 && !montado.isSandbox) {
      const snapshot = _tournamentBilling.rosterSnapshot(registrations, montado.placeholderReservations);
      const fingerprint = createHash('sha256').update(snapshot.canonicalJson).digest('hex');
      const byPath = _billingSnapshots.get(tx) || new Map();
      byPath.set(ref.path, { fingerprint, participantCount: snapshot.participantCount,
        unreviewedProofCount:snapshot.unreviewedProofCount,
        unsettledPaymentCount:snapshot.unsettledPaymentCount });
      _billingSnapshots.set(tx, byPath);
    }
    try { montado.participants = _registrationRoster.rosterFromRegistrations(registrations); }
    catch (error) { throw new Error('[canonical-registration] elenco inválido: ' + error.message); }
    const labels = new Map((Array.isArray(montado.categoryDefinitions) ? montado.categoryDefinitions : [])
      .filter(def => def && def.id && def.label).map(def => [String(def.id), String(def.label)]));
    montado.participants = montado.participants.map(entry => {
      const label = labels.get(String(entry.categoryId || ''));
      return label ? Object.assign({}, entry, { category:label, categories:[label] }) : entry;
    });
    montado.participants = _competitionAssignments.overlay(montado.participants, montado.competitionPairAssignments);
    montado.participants = _appendPlaceholderReservations(montado.participants, montado);
    if (tx !== _TX_LEITURA && projectLateCandidates) {
      const late = _canonicalLateCandidates(registrations, montado);
      // A lista antiga não participa da decisão canônica. O original fica fora
      // do objeto serializável e é restaurado antes do planejador de escrita.
      Object.defineProperty(montado, '_canonicalLateSource', { value:{
        waitlist:Array.isArray(montado.waitlist) ? montado.waitlist : [],
        standbyParticipants:Array.isArray(montado.standbyParticipants) ? montado.standbyParticipants : [],
        monarchWaitlist:montado.monarchWaitlist && typeof montado.monarchWaitlist === 'object'
          ? montado.monarchWaitlist : {},
        registrations:registrationSnap.docs, eligible:late.eligible, blocked:late.blocked,
        fingerprint:String(migration.fingerprint)
      }, enumerable:false, configurable:true });
      montado.waitlist = late.entries;
      montado.standbyParticipants = [];
      montado.monarchWaitlist = {};
    }
  }
  montado.id = tId;
  if (phaseReadComplete) {
    const byPath = _phaseReadProofs.get(tx) || new Map();
    byPath.set(ref.path, { matchCount: lidas.matches.length });
    _phaseReadProofs.set(tx, byPath);
  }
  return montado;
}

// ⛔ Sandbox é um documento privado, não um torneio com prefixo diferente.
// Toda mutação deve validar o dono E a autorização atual no original dentro da
// própria transação. Nunca procurar em tournaments se sandboxes falhar.
async function _assertSandboxDrawOwner(tx, snap, uid) {
  if (!snap.exists) throw new HttpsError('not-found', 'Torneio não encontrado.');
  const sb = snap.data() || {};
  if (sb.isSandbox !== true || sb.sbState !== 'ready' ||
      sb.notificationsMuted !== true || !String(sb.sandboxOf || '') ||
      sb.sandboxOwnerUid !== uid) {
    throw new HttpsError('not-found', 'Torneio não encontrado.');
  }
  const originalSnap = await tx.get(db.collection('tournaments').doc(String(sb.sandboxOf)));
  const original = originalSnap.exists ? originalSnap.data() || {} : {};
  const cohost = Array.isArray(original.coHosts) && original.coHosts.some(c =>
    c && c.uid === uid && c.status === 'active');
  if (!originalSnap.exists || (!_isTournamentAdmin(original, uid) && !cohost)) {
    throw new HttpsError('not-found', 'Torneio não encontrado.');
  }
}

function _scheduleLocalDay(iso, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone:timeZone || 'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit'
  }).formatToParts(new Date(iso));
  const value = type => (parts.find(part => part.type === type) || {}).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function _pendingInitialScheduleExceedsWindow(t, draft) {
  if (!t.scheduleWindow || !Array.isArray(t.scheduleWindow.days) || !t.scheduleWindow.days.length) return false;
  const games = (draft.matches || []).filter(m => m && !m.isBye && !m.isSitOut);
  // Alguns formatos publicam uma chave ainda sem agenda. Só há janela a
  // fiscalizar quando algum jogo do rascunho recebeu horário; agenda parcial
  // continua inválida para não esconder um jogo sem encaixe.
  if (!games.some(m => !!m.scheduledAt)) {
    // Uma chave ainda não agendada pode ser publicada em formatos sem agenda
    // obrigatória, inclusive competição por equipes sem dias estritos. Essa
    // chave só ganha horários numa operação posterior; não há janela a medir.
    // Marcador de estimativa sem horário, porém, é uma agenda incompleta.
    return games.some(m => !!m.scheduledKind || !!m.scheduleSource);
  }
  if(t.scheduleWindow.interleavedPlan?.schema===2 && t.scheduleWindow.interleavedPlan.allowOverflow===true) {
    const newPolicy=t.scheduleWindow.interleavedPlan.schedulePolicyVersion===1;
    if(newPolicy) {
      const model=drawWindow.ScoreplacePhaseGridPlan;
      const capacity=model.assessCapacity(model.expand(t.scheduleWindow.interleavedPlan,t),
        t.scheduleWindow.interleavedPlan,t.scheduleWindow.days,t);
      if(!capacity.feasible) return true;
    }
    const projected=JSON.parse(JSON.stringify(t));
    _aplicaRascunhoDoSorteioInicial(projected,draft);
    const estimate=drawWindow._schGradeEstimada(projected);
    if(!estimate?.interleaved || !estimate.complete ||
        (newPolicy ? estimate.cabe!==true : !estimate.allowOverflow) ||
        estimate.slots.length!==games.length) return true;
    const slots=new Map(estimate.slots.map(slot=>[String(slot.matchId),slot]));
    return games.some(m=>{const slot=slots.get(String(m.id));return !slot || m.scheduledAt!==slot.iso || m.court!==slot.court;});
  }
  const windowPlan = drawWindow && drawWindow._schJanelaTorneio && drawWindow._schJanelaTorneio(t);
  if (!windowPlan || windowPlan.invalida || !Array.isArray(windowPlan.dias)) return true;
  return games.some(m => {
    const at = Date.parse(m.scheduledAt || '');
    if (!Number.isFinite(at)) return true;
    const localDay = _scheduleLocalDay(m.scheduledAt);
    const day = windowPlan.dias.find(item => item.ymd === localDay);
    if (!day || (m.requiredDay && String(m.requiredDay).slice(0, 10) !== localDay)) return true;
    const phase = drawWindow._faseDoTorneio(t, m.phaseIndex == null ? (t.currentPhaseIndex || 0) : m.phaseIndex);
    const duration = (drawWindow._minutosDaPartida(t, phase) || 30) * 60000;
    return at < day.iniMs || at + duration > day.fimMs;
  });
}

// O marcador de revisão fica no documento do torneio para o motor pausar e a
// organização saber que há uma decisão pendente. O conteúdo do sorteio inicial
// (times, confrontos e agenda) não pode ficar nesse documento: hoje ele ainda é
// lido por qualquer conta autenticada. O cofre abaixo só é acessado pelo Admin SDK.
function _refRascunhoInicialPrivado(ref) {
  return ref.collection('privateDraws').doc('initial');
}

function _marcadorPublicoDoRascunhoInicial(pd) {
  return {
    kind: 'initial', private: true,
    matchCount: Number(pd && pd.matchCount || 0),
    teamCount: Number(pd && pd.teamCount || 0),
    generatedAt: String(pd && pd.generatedAt || ''),
    source: String(pd && pd.source || 'drawRound')
  };
}

/* "Transação" só de leitura: `_leTorneio` pede um objeto com `.get(ref)`, e fora de uma
 * transação isso é o próprio `ref.get()`. Existe pra NÃO haver uma segunda montagem de
 * torneio dividido escrita à mão — duas versões da mesma leitura divergem. */
const _TX_LEITURA = { get: (r) => r.get() };

/* O fuso do LOCAL DO EVENTO, na ordem que o dono definiu: (a) declarado no evento;
 * (b) local/endereço/coordenada do evento; (c) cidade declarada do organizador;
 * (d) nada seguro → `{ tz: null, motivo }` e quem chama NÃO GERA.
 * ⛔ O passo (c) é a ÚNICA razão de isto ser async: ler o perfil custa uma leitura, então
 * só acontece quando o evento sozinho não resolveu. */
async function _fusoDoEvento(t, tx) {
  const r = _agenda.resolverFuso(t, null);
  if (r.tz) return r;
  const uid = t && (t.creatorUid || t.organizerUid);
  if (!uid) return r;
  try {
    const userRef = db.collection('users').doc(String(uid));
    const s = await (tx ? tx.get(userRef) : userRef.get());
    if (s.exists) return _agenda.resolverFuso(t, s.data() || {});
  } catch (e) { /* perfil ilegível: continua "não determinado", que é o desfecho seguro */ }
  return r;
}

/* ── L6.R1 · A TRAVA MANUAL × AUTOMÁTICO, DO LADO MANUAL ────────────────────────────────
 * Quando o organizador gera a rodada NA MÃO dentro de um slot que ainda estava devido, ele
 * CONSOME esse slot: o cron precisa reconhecer a geração e apenas agendar o próximo, em vez
 * de gerar de novo. A marca é a MESMA (`drawSlotAt`) e é gravada na MESMA transação que
 * grava a rodada — quem perder a corrida re-executa, relê e desiste.
 * ⛔ Não bloqueia o manual: se o slot já foi consumido, o organizador continua podendo
 * sortear (é direito dele, inclusive pra rodada de uma janela perdida). O que a marca faz é
 * impedir a SEGUNDA geração do MESMO slot.
 * Devolve o slot consumido, ou null quando o torneio não tem agenda automática.
 * ⛔ SÍNCRONA de propósito: roda DENTRO da transação, e transação não é lugar de leitura
 * fora do `tx`. O fuso é resolvido ANTES (uma vez, com `_fusoDoEvento`) e entra por
 * parâmetro — na re-execução da transação o valor já está em mãos. */
function _consumirSlotAgendado(t, nowMs, tz) {
  try {
    if (!tz || !drawWindow || typeof drawWindow._nextOwedDrawMs !== 'function') return null;
    if (typeof drawWindow._nextOwedDrawMs(t, nowMs) !== 'number') return null;  // sem sorteio previsto
    const fz = { tz: tz };
    const inc = !!(drawWindow._isIncrementalLigaPhase && drawWindow._isIncrementalLigaPhase(t));
    const cur = t.currentPhaseIndex || 0;
    const fonte = inc ? ((t.phases && t.phases[cur]) || {}) : t;
    const devido = _agenda.slotDevido(_agenda.cfgDeAgenda(fonte), nowMs, fz.tz);
    if (devido == null) return null;
    if (_agenda.slotReivindicado(t, devido)) return devido;   // já consumido — nada a escrever
    _agenda.reivindicarSlot(t, devido);
    return devido;
  } catch (e) { return null; }   // a trava nunca pode derrubar um sorteio manual
}

/* ── Rascunho do primeiro sorteio ──────────────────────────────────────────
 * A competição por times não pode exibir uma atribuição parcial: primeiro o motor
 * sorteia as seis duplas de cada time e os confrontos; só depois a organização
 * confirma que essa chave pode aparecer para os participantes. O objeto abaixo é
 * deliberadamente uma lista fechada de campos DERIVADOS. Configuração, local,
 * inscrições e permissões continuam sendo o documento fresco, e uma edição desses
 * campos durante a revisão não é apagada quando o rascunho é publicado.
 *
 * Os jogos permanecem apenas no payload até publicar. `_gravaTorneio` então grava
 * as partes canônicas (`matches`, `groups`…) na mesma transação da publicação; não
 * existe uma chave pública intermediária, nem duas cópias de agenda competindo. */
/*
 * [[regression_pending_draw_draft_materializes_matches]]
 * O contrato de sorteio inicial é implementado neste módulo
 * (`functions-autodraw/index.js`), que é o módulo inspecionado por
 * `tests/schedule-organizer.test.js` — não `functions/index.js`.
 * Ao publicar o rascunho, `matches` precisa ser materializado junto com a
 * estrutura planejada para que todas as rodadas apareçam na chave.
 */
const _CAMPOS_RASCUNHO_SORTEIO_INICIAL = [
  'participants', 'competitionTeams', 'competitionPairAssignments', 'teamOrigins',
  'matches', 'groups', 'rounds', 'phaseGroups', 'phaseRounds',
  'standings', 'sitOutHistory', 'opponentHistory', 'monarchWaitlist',
  'waitlist', 'standbyParticipants', 'checkedIn', 'absent',
  'status', 'currentStage', 'currentPhaseIndex', '_phaseMaterialized',
  'phaseStartedAt', '_canonicalDraw', 'sobraUnicaDecisoesV1', 'history', 'lastAutoDrawAt',
  'tournamentStarted', 'drawSlotAt', 'nextDrawAt', 'drawOperationsV2'
  , 'phaseBracketPlanVersion', 'phaseBracketPlanV1'
];
function _rascunhoDoSorteioInicial(t) {
  const draft = {};
  _CAMPOS_RASCUNHO_SORTEIO_INICIAL.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(t || {}, key)) draft[key] = t[key];
  });
  return JSON.parse(JSON.stringify(draft));
}
function _aplicaRascunhoDoSorteioInicial(t, draft) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    throw new HttpsError('failed-precondition', 'O rascunho do sorteio está inválido. Anule e sorteie novamente.');
  }
  _CAMPOS_RASCUNHO_SORTEIO_INICIAL.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(draft, key)) t[key] = draft[key];
  });
}

function _phaseBracketSignature(t, phaseIndex) {
  const eng = drawWindow && drawWindow._phasesEngine;
  if (!eng || typeof eng.projectPhaseCfg !== 'function' ||
      typeof eng.prevPhaseGroups !== 'function' || typeof eng.bracketPhaseGroups !== 'function') {
    throw new HttpsError('failed-precondition', 'Motor de classificação da chave indisponível.');
  }
  const cfg = eng && typeof eng.projectPhaseCfg === 'function'
    ? eng.projectPhaseCfg(t.phases[phaseIndex], t, phaseIndex) : {};
  const phaseGeometry = {
    kind:cfg && cfg.kind,
    source:cfg && cfg.source ? { type:cfg.source.type, scope:cfg.source.scope,
      rankingBasis:cfg.source.rankingBasis, mapping:cfg.source.mapping } : null,
    officialGroupBracketOrder:cfg && cfg.officialGroupBracketOrder,
    officialGroupBracketGroupOrder:cfg && cfg.officialGroupBracketGroupOrder,
    officialGroupBracketOverrides:cfg && cfg.officialGroupBracketOverrides,
    fixedPairs:cfg && cfg.fixedPairs, pairingStrategy:cfg && cfg.pairingStrategy,
    bracketSeeding:cfg && cfg.bracketSeeding, grandFinal:cfg && cfg.grandFinal,
    politicaDaChave:cfg && cfg.politicaDaChave, bracketType:cfg && cfg.bracketType,
    surplusResolution:cfg && cfg.surplusResolution
  };
  const categoryCuts = _mixedOfficialPhaseCuts(cfg);
  if (categoryCuts) phaseGeometry.qualificationCategoryRules = categoryCuts;
  const groups = phaseIndex === 1 ? eng.prevPhaseGroups(t) : eng.bracketPhaseGroups(t, phaseIndex - 1);
  return createHash('sha256').update(JSON.stringify({ phase:phaseGeometry,
    groups:(groups || []).map(g => [String(g && (g.category || g.categoryName) || ''), String(g && (g.name || g.label) || '')])
  })).digest('hex');
}

function _mixedOfficialPhaseCuts(cfg) {
  const cuts = cfg?.source?.qualificationCategoryRules;
  return cfg?.officialGroupBracketOrder?.length && Array.isArray(cuts) &&
    cuts.some(rule => Number(rule.perGroup) === 4) ? cuts : null;
}

function _prepareOfficialPhasePlan(t, phaseIndex, { rejectWhenDisabled = false } = {}) {
  const eng = drawWindow && drawWindow._phasesEngine;
  if (!eng || typeof eng.prepareOfficialGroupBracket !== 'function') return false;
  const prefix = 'ph-' + String(t.id) + '-' + phaseIndex +
    ((t.combinedCategories || []).length === 1 ? '-c0' : '');
  const plan = eng.prepareOfficialGroupBracket(t, phaseIndex, prefix);
  if (!plan) return false;
  const cfg = eng.projectPhaseCfg(t.phases?.[phaseIndex], t, phaseIndex);
  if (_mixedOfficialPhaseCuts(cfg) && process.env.SP_ENABLE_MIXED_PHASE_BRACKET !== '1') {
    if (rejectWhenDisabled) {
      throw new HttpsError('failed-precondition', 'O sorteio com corte misto está temporariamente indisponível.');
    }
    // A reconciliação de um torneio em andamento pode seguir sem instalar um novo plano.
    return false;
  }
  plan.signature = _phaseBracketSignature(t, phaseIndex);
  if (Buffer.byteLength(JSON.stringify(plan), 'utf8') > 128 * 1024) {
    throw new HttpsError('resource-exhausted', 'A chave planejada excede a capacidade do torneio.');
  }
  t.phaseBracketPlanV1 = plan;
  t.phaseBracketPlanVersion = 1;
  return true;
}

function _installFormedOpeningEliminationAtDraw(t) {
  const opening = t && t.fmt2 && t.fmt2.eliminatoria;
  if (!opening || opening.openingGroupSource !== 'formed' || opening.openReiRainha !== true ||
      t.teamCompetition?.enabled || t.teamCompetition?.schedule?.enabled) return false;
  const rules = _mixedOfficialPhaseCuts(t.phases?.[1]);
  if (rules && t.externalOfficialDraw?.finalReservations?.some(reservation=>
    rules.some(rule=>rule.category===reservation.category && Number(rule.perGroup)===4))) {
    throw new HttpsError('failed-precondition',
      'Revise a reserva de final oficial da categoria com quatro classificados por grupo antes do sorteio.');
  }
  if (!_prepareOfficialPhasePlan(t, 1, { rejectWhenDisabled:true })) return false;
  t.matches = Array.isArray(t.matches) ? t.matches : [];
  const ids = new Set(t.matches.filter(Boolean).map(m => String(m.id)));
  t.phaseBracketPlanV1.matches.forEach(m => {
    if (!ids.has(String(m.id))) {
      t.matches.push(JSON.parse(JSON.stringify(m)));
      ids.add(String(m.id));
    }
  });
  return true;
}

function _reconcileOfficialPhasePlan(t, before, ctx) {
  if (!t || !Array.isArray(t.phases) || t.phases.length < 2) return;
  const tieConfig = _phaseTieCore.canonicalTieFallbackView(t);
  const eng = drawWindow && drawWindow._phasesEngine;
  if (before && before.phaseBracketPlanVersion === 1 && !before.phaseBracketPlanV1) {
    throw new HttpsError('failed-precondition', 'A chave planejada do torneio está ausente.');
  }
  const oldPlan = before && before.phaseBracketPlanVersion === 1 && before.phaseBracketPlanV1;
  const drawing = !oldPlan && (!before || !hasDrawnBracket(before)) && hasDrawnBracket(t);
  // Torneios já sorteados antes da chave oficial só podem ser atualizados quando
  // a organização inicia uma partida. Preparar aqui, ainda na transação da chamada,
  // permite que a última chamada materialize a chave no instante correto sem
  // migrar ou sobrescrever partidas eliminatórias que já existam.
  const resumeDrawnPhase = !!(ctx && ctx.phasePlanResume === true) && !oldPlan &&
    Number(t.currentPhaseIndex || 0) === 0 && hasDrawnBracket(t) &&
    !(drawWindow._collectAllMatches(t) || []).some(m => m && Number(m.phaseIndex || 0) > 0 && !m.isBye && !m.isSitOut);
  if ((drawing || resumeDrawnPhase) && !t.phaseBracketPlanV1) _prepareOfficialPhasePlan(t, 1);
  if (oldPlan && !t.phaseBracketPlanV1 && !(ctx && ctx.phasePlanRedraw)) {
    if (hasDrawnBracket(t)) { t.phaseBracketPlanV1 = JSON.parse(JSON.stringify(oldPlan)); t.phaseBracketPlanVersion = 1; }
    else { delete t.phaseBracketPlanVersion; return; }
  }
  if (t.phaseBracketPlanVersion === 1 && !t.phaseBracketPlanV1) {
    throw new HttpsError('failed-precondition', 'A chave planejada do torneio está ausente.');
  }
  const plan = t.phaseBracketPlanV1;
  if (!plan) return;
  if (t.phaseBracketPlanVersion !== 1 || plan.schema !== 1 ||
      !Array.isArray(plan.matches) || !Number.isInteger(plan.phaseIndex) ||
      plan.phaseIndex >= t.phases.length || plan.signature !== _phaseBracketSignature(t, plan.phaseIndex)) {
    throw new HttpsError('failed-precondition', 'A configuração da chave planejada mudou. Revise o sorteio antes de continuar.');
  }
  if (!eng || typeof eng.resolveOfficialGroupSlot !== 'function' || !phaseStandingsFn) {
    throw new HttpsError('failed-precondition', 'Motor de classificação da chave indisponível.');
  }
  const opts = { tiebreakers:tieConfig.tiebreakers, rankingPrimary:tieConfig.rankingPrimary,
    birthByName:typeof drawWindow._tbBirthByName === 'function' ? drawWindow._tbBirthByName(t) : {} };
  const actual = new Map((t.matches || []).filter(m => m && m.id).map(m => [String(m.id), m]));
  const bySlot = new Map();
  plan.matches.forEach(m => {
    ['p1', 'p2'].forEach(slot => {
      const source = m[slot + 'GroupSource'];
      if (!source) return;
      const key = [plan.phaseIndex, m.category || '', source].join('\u0000');
      let team;
      if (bySlot.has(key)) team = bySlot.get(key);
      else {
        team = eng.resolveOfficialGroupSlot(t, plan.phaseIndex, m.category, source,
          group => phaseStandingsFn(group, t, opts, true));
        bySlot.set(key, team);
      }
      const target = actual.get(String(m.id));
      const name = team && team.displayName || 'TBD';
      if (target && String(target[slot] || 'TBD') !== name &&
          (target.courtCalledAt || target.startedAt || target.winner || target.resultAt || target.livePoints)) {
        throw new HttpsError('failed-precondition',
          'O classificado do Grupo ' + source + ' mudou após a chamada da eliminatória.');
      }
      m[slot] = name;
      if (target) target[slot] = name;
      const objKey = slot === 'p1' ? 'team1Obj' : 'team2Obj';
      const idsKey = slot === 'p1' ? 'team1Uids' : 'team2Uids';
      const uidKey = slot === 'p1' ? 'p1Uid' : 'p2Uid';
      if (team) {
        if (target) target[objKey] = team;
        const ids = (team.participants || []).map(p => p && p.uid).filter(Boolean);
        if (target) target[idsKey] = ids;
        if (ids.length === 1 && target) target[uidKey] = ids[0];
      } else {
        if (target) { delete target[objKey]; delete target[idsKey]; delete target[uidKey]; }
      }
    });
  });
  plan.matches.filter(m => m && m.isBye).forEach(m => {
    const firstBye = String(m.p1 || '').startsWith('BYE');
    const secondBye = String(m.p2 || '').startsWith('BYE');
    if (firstBye === secondBye) return;
    const side = firstBye ? 'p2' : 'p1';
    const name = String(m[side] || '');
    const winner = name && name !== 'TBD' ? name : null;
    m.winner = winner;
    const source = actual.get(String(m.id));
    if (source) source.winner = winner;
    if (!winner || !m.nextMatchId || !m.nextSlot) return;
    const next = plan.matches.find(item => item && item.id === m.nextMatchId);
    const nextActual = actual.get(String(m.nextMatchId));
    if (next && (!next[m.nextSlot] || next[m.nextSlot] === 'TBD')) next[m.nextSlot] = winner;
    if (nextActual && (!nextActual[m.nextSlot] || nextActual[m.nextSlot] === 'TBD')) {
      if (nextActual.courtCalledAt || nextActual.startedAt || nextActual.resultAt) {
        throw new HttpsError('failed-precondition', 'A vaga de folga mudou após a chamada da eliminatória.');
      }
      nextActual[m.nextSlot] = winner;
      const objKey = m.nextSlot === 'p1' ? 'team1Obj' : 'team2Obj';
      const sourceObj = source && source[side === 'p1' ? 'team1Obj' : 'team2Obj'];
      if (sourceObj) nextActual[objKey] = sourceObj;
    }
  });
}

function _activateOfficialPhasePlanOnCall(t, calledMatch, nowIso) {
  const plan = t && t.phaseBracketPlanVersion === 1 && t.phaseBracketPlanV1;
  if (!plan || Number(calledMatch && calledMatch.phaseIndex || 0) !== plan.fromPhaseIndex) return [];
  const all = drawWindow._collectAllMatches(t) || [];
  const classified = all.filter(m => m && Number(m.phaseIndex || 0) === plan.fromPhaseIndex &&
    !m.isBye && !m.isSitOut && !m.isTieBreak);
  if (t.scheduleWindow?.interleavedPlan?.schema===2) return [];
  const blocks = t.scheduleWindow && t.scheduleWindow.interleavedPlan && t.scheduleWindow.interleavedPlan.blocks;
  const groupBlocks = Array.isArray(blocks) ? blocks.filter(b => b && b.kind === 'groups') : [];
  const order = groupBlocks.map(b => String(b.category || ''));
  const closed = new Set(), seen = new Set(); let last = '', interleaved = !order.length;
  order.forEach(cat => { if (cat !== last && seen.has(cat)) interleaved = true;
    if (cat !== last && last) closed.add(last); seen.add(cat); last = cat; });
  const scope = interleaved ? classified : classified.filter(m => String(m.category || '') === String(calledMatch.category || ''));
  if (!scope.length || scope.some(m => !m.courtCalledAt && !m.winner && !m.wo)) return [];
  const categories = interleaved ? (t.combinedCategories || []) : [calledMatch.category];
  const activated = [];
  plan.operationalAtByCategory = plan.operationalAtByCategory || {};
  t.matches = Array.isArray(t.matches) ? t.matches : [];
  const ids = new Set(t.matches.map(m => String(m && m.id || '')));
  categories.forEach(category => {
    if (!category || plan.operationalAtByCategory[category]) return;
    const matches = plan.matches.filter(m => String(m.category || '') === String(category));
    if (!matches.length) return;
    matches.forEach(m => { if (!ids.has(String(m.id))) { t.matches.push(JSON.parse(JSON.stringify(m))); ids.add(String(m.id)); } });
    plan.operationalAtByCategory[category] = nowIso;
    t.phaseCategoryMaterialized = t.phaseCategoryMaterialized || {};
    t.phaseCategoryMaterialized[category] = { at:nowIso, count:matches.length };
    activated.push(category);
  });
  if (activated.length) {
    if (typeof drawWindow._schAplicarGrade === 'function') drawWindow._schAplicarGrade(t);
    if (typeof drawWindow._assignGlobalGameNumbers === 'function') drawWindow._assignGlobalGameNumbers(t);
    if ((t.combinedCategories || []).every(category => !!plan.operationalAtByCategory[category])) {
      t.currentPhaseIndex = plan.phaseIndex;
      t.currentStage = null;
      t._phaseMaterialized = plan.phaseIndex;
      t.phaseStartedAt = t.phaseStartedAt || {};
      if (!t.phaseStartedAt[String(plan.phaseIndex)]) t.phaseStartedAt[String(plan.phaseIndex)] = nowIso;
    }
  }
  return activated;
}


/* Grava o torneio respeitando o que saiu do documento. Devolve o mesmo `{persist, clean}`
 * de sempre, pra quem chama seguir devolvendo `clean` ao cliente sem saber de nada disto.
 * ⭐ Só os jogos que MUDARAM são escritos (`jogosQueMudaram`), que é o ponto inteiro: um
 * ponto de placar toca ~1 KB em vez de reescrever o torneio.
 * ⛔ E `participants`/`history` só saem do documento se estiverem NO MARCADOR — `dividir`
 * extrai os três por natureza, e gravar a config crua dele zeraria o elenco. */
function _gravaTorneio(tx, ref, tDepois, tAntes, ctx) {
  const reads = _editorDraftReads.get(tx);
  if (!reads || !reads.has(ref.path)) throw new HttpsError('internal', 'Leitura fresca do torneio ausente.');
  const savedDraft = reads.get(ref.path);
  if (savedDraft) {
    if (ctx?.clearEditorDraftRevision === savedDraft.revision) delete tDepois.editorDraftV1;
    else if (tDepois.editorDraftV1 && tDepois.editorDraftV1.revision !== savedDraft.revision)
      throw new HttpsError('aborted', 'Rascunho alterado em outra aba. Recarregue a ficha.');
    else tDepois.editorDraftV1 = savedDraft;
  } else if (tDepois.editorDraftV1) {
    throw new HttpsError('aborted', 'Rascunho alterado em outra aba. Recarregue a ficha.');
  }
  if(tDepois?.fmt2?.eliminatoria) delete tDepois.fmt2.eliminatoria.groupCrossChangeConfirmed;
  if (_drawCheckpoint.locked(tAntes)) {
    throw new HttpsError('failed-precondition', 'A fotografia ou restauração do sorteio está em andamento; operação temporariamente bloqueada.');
  }
  const rehearsalState = tAntes && tAntes.rehearsal && tAntes.rehearsal.state;
  if (rehearsalState === 'capturing' || rehearsalState === 'resetting') {
    throw new HttpsError('failed-precondition', 'Ensaio em captura ou restauração; operação temporariamente bloqueada.');
  }
  if (rehearsalState === 'active' && !ctx?.finishingRehearsal &&
      ['isPublic', 'membersOnly', 'organizerOnly', 'notificationsMuted']
    .some(key => (tDepois && tDepois[key] === true) !== (tAntes && tAntes[key] === true))) {
    throw new HttpsError('failed-precondition', 'A privacidade e o silêncio de notificações do ensaio devem ser mantidos até a restauração.');
  }
  if (rehearsalState === 'active' &&
      _rehearsal.fingerprint(tDepois && tDepois.canonicalRegistrationMigration) !==
      _rehearsal.fingerprint(tAntes && tAntes.canonicalRegistrationMigration)) {
    throw new HttpsError('failed-precondition', 'O recibo canônico de inscrições não pode ser alterado durante o ensaio.');
  }
  // Toda rota de W.O., substituição, placar e edição passa por esta escrita.
  // Uma fase já avançada não pode ter seus jogos dispensados alterados.
  if (tAntes && Array.isArray(tAntes.history) &&
      tAntes.history.some(entry => entry && entry.seedChoiceAccepted === true)) {
    if (!drawWindow || typeof drawWindow._collectAllMatches !== 'function') {
      throw new HttpsError('internal', 'Não foi possível conferir os jogos congelados desta fase.');
    }
    const collect = tournament => drawWindow._collectAllMatches(tournament);
    const alteredFrozen = _phasePendingDecision.changedFrozenMatchIds(tAntes, collect(tAntes), collect(tDepois));
    if (alteredFrozen.length) {
      throw new HttpsError('failed-precondition', 'Jogo dispensado no avanço da fase não pode ser alterado.');
    }
  }
  if (tDepois?.billingContract?.schema === 1 && !tDepois.isSandbox && !tAntes) {
    throw new Error('[tournament-billing] gravação sem estado anterior do torneio');
  }
  // O placar pode materializar a próxima fase na mesma transação. Isso não é um
  // novo sorteio solicitado pela organização e não pode exigir nova quitação.
  if (!ctx?.scoreWrite && tAntes && tAntes.billingContract && tAntes.billingContract.schema === 1 && !tAntes.isSandbox) {
    const snapshot = _billingSnapshots.get(tx)?.get(ref.path);
    _tournamentBilling.assertCanDraw(tAntes, tDepois, snapshot && snapshot.fingerprint,
      snapshot && snapshot.unreviewedProofCount, snapshot && snapshot.unsettledPaymentCount,
      snapshot && snapshot.participantCount, ctx?.preDrawRehearsalWaiver === true);
  }
  if (ref.parent.id === 'tournaments' && !ctx?.scoreWrite && _tournamentBilling.structuralGeneration(tAntes, tDepois)) {
    const locks = _offlineOrganizerReads.get(tx)?.get(ref.path);
    if (!locks) throw new HttpsError('internal', 'Leitura das travas da organização ausente.');
    _offlineLocks.assertOrganizerCanOperate(locks, ref.id, HttpsError);
  }
  /* ⭐ 2.2 — ESTA PORTA PASSOU A DELEGAR AO PLANEJADOR ÚNICO (`write-plan.js`).
   * Ordem do revisor externo: a checagem de limite e o executor têm de consumir EXATAMENTE
   * o mesmo plano; um preflight que estime por fora pode divergir da escrita real, e aí o
   * teto mede um plano enquanto o banco recebe outro.
   * A lógica de dividir, de `jogosQueMudaram` e dos contadores mora no planejador.
   * E05: a escrita normal produz apenas jogos físicos.
   * ⛔ E NÃO HÁ FALLBACK AQUI: quem não passa `ctx.agoraIso` recebe erro. Um fallback neste
   * ponto reintroduziria exatamente o defeito, só que calado. Cada chamador calcula o
   * instante UMA vez, imediatamente antes de `db.runTransaction`. */
  /* ⛔ FALHA FECHADA, SEM FALLBACK AQUI DENTRO. Esta função roda dentro do callback de
   * `db.runTransaction`, que o Firestore RE-EXECUTA quando aborta. Qualquer `new Date()`
   * neste ponto faria a 2ª tentativa gerar um plano diferente
   * da 1ª — o retry deixaria de ser idempotente. O instante é da OPERAÇÃO, calculado uma
   * vez antes de abrir a transação, e chega por argumento. */
  const _agoraIso = ctx && ctx.agoraIso;
  if (!_agoraIso) {
    throw new Error('[write-plan] _gravaTorneio exige ctx.agoraIso — instante estável calculado FORA da transação');
  }
  // Todas as rotas de preparação/enquete/reabertura passam por esta escrita.
  // Uma configuração externa ou paga nunca pode persistir status aberto, inclusive
  // quando uma rota antiga tenta restaurar o status anterior.
  if (tDepois && tDepois.status === 'open' && require('./registration-settings-core').requiresClosedEnrollment(tDepois.registrationSettings)
    && !require('./registration-settings-core').paidDirectReady(tDepois)) {
    tDepois.status = 'closed';
  }
  /* Todo torneio passa por esta fronteira antes de voltar ao banco. `fmt2` é a intenção
   * do configurador, não um certificado de que `phases[]` chegou inteiro à versão nova:
   * houve documentos híbridos com fmt2 salvo e fases ainda em dialeto Liga/Suíço. Pular a
   * projeção nesses casos deixava cada leitor decidir de novo pelo rótulo do topo.
   *
   * A projeção é lossless e idempotente: só completa `phases[]` com kind e a semântica de
   * classificação/eliminatória; não recria sorteio, rodada, grupo, jogo ou placar. Assim a
   * própria primeira escrita canônica de qualquer torneio absorve o legado, seja ele pré
   * ou pós-fmt2. */
  if (tDepois && drawWindow && drawWindow.FORMAT2
    && typeof drawWindow.FORMAT2.projectLegacyPhases === 'function') {
    const planoDeFases = _legacyPhaseProjection.planLegacyPhaseProjection(
      tDepois,
      drawWindow.FORMAT2.projectLegacyPhases
    );
    if (planoDeFases.changed) {
      tDepois.phases = planoDeFases.phases;
      if (Number.isInteger(planoDeFases.currentPhaseIndex)) tDepois.currentPhaseIndex = planoDeFases.currentPhaseIndex;
    }
  }
  /* ⛔⛔⛔ VAGA DE REPESCAGEM CARIMBADA NÃO MUDA — E A TRAVA MORA AQUI, NO SERVIDOR.
   *
   * RELATO DO DONO, 27/set/2026, com print: o jogo 153 aparecia na tela dele com
   * "Rodrigo Godinho / Betsy", que é uma das duplas ELIMINADAS. No banco estava certo — medido
   * no mesmo minuto: Sandra Bighetto / Flávia Barchetta, carimbada. Quem pintava errado era o
   * app das LOJAS, que está 20 versões atrás: ele recalcula a repescagem pela régua velha ao
   * abrir a chave. _"as pessoas estao vendo e ficando confusas"_.
   *
   * ⛔ O CARIMBO SOZINHO NÃO BASTA, e é a lição: ele vive no cliente NOVO. O cliente VELHO não
   * sabe que existe, recalcula e tenta gravar por cima — e uma trava que só o cliente atualizado
   * respeita não é trava, é combinado. Enquanto houver app antigo instalado, a única defesa que
   * vale é a que roda aqui. [[feedback_a_trava_vale_onde_mora_a_verdade]]
   *
   * ⇒ antes de planejar a escrita, toda vaga carimbada VOLTA ao valor que está no banco. Não
   * recuso a gravação inteira de propósito: o mesmo save carrega placar e outras mudanças
   * legítimas, e derrubar tudo por causa de um campo puniria quem está só lançando resultado.
   * Preservo o campo, deixo o resto passar, e registro.
   *
   * ⚠️ Só protege o que JÁ está carimbado no banco. Carimbar é decisão do motor, e continua
   * sendo — aqui não se carimba nada, só se impede de desfazer. */
  const _revertidas = _preservaRepescagemCarimbada(tDepois, tAntes, (ctx && ctx.woRepescagemPermits) || []);
  if (_revertidas.length) {
    console.warn('[gravaTorneio] ' + _revertidas.length + ' vaga(s) de repescagem carimbada(s) ' +
      'foram preservadas contra reescrita: ' + _revertidas.join(' · '));
  }
  /* Todas as callables passam por esta única fronteira de persistência. A fila
   * não pode sobreviver em paralelo a uma dupla, grupo ou jogo futuro por UID.
   * [[regression_confra_paula_promovida_nao_fica_na_espera]]
   *
   * O reconciliador é deliberadamente legado: ele reorganiza `participants` e
   * listas de espera. No torneio canônico, esses campos são projeções efêmeras
   * dos registros e não podem ser saneados/escritos por este caminho. */
  const _rosterCanonico = _preserveCanonicalRosterProjection(tDepois, tAntes);
  if (!_rosterCanonico) {
    const _reconciliacaoElenco = _rosterState.reconcileRosterStates(tDepois, {
      collectMatches: (torneio) => {
        if (drawWindow && typeof drawWindow._collectAllMatches === 'function') return drawWindow._collectAllMatches(torneio) || [];
        return Array.isArray(torneio && torneio.matches) ? torneio.matches : [];
      }
    });
    if (_reconciliacaoElenco.removed) console.warn('[gravaTorneio] removeu ' + _reconciliacaoElenco.removed + ' cópia(s) de espera já alocadas.');
  }
  _reconcileOfficialPhasePlan(tDepois, tAntes, ctx);
  const plan = _planejaEscrita(tDepois, tAntes, {
    agoraIso: _agoraIso, extras: (ctx && ctx.extras) || [],
    phaseReadProof: tx !== _TX_LEITURA && !!_phaseReadProofs.get(tx)?.get(ref.path)
  });
  if (tDepois && tDepois.phaseBracketPlanVersion === 1) {
    const root = plan.ops.find(op => op && op.colecao === null && op.tipo === 'set');
    if (!root || Buffer.byteLength(JSON.stringify(root.doc), 'utf8') >= 900 * 1024) {
      throw new HttpsError('resource-exhausted', 'A ficha com a chave planejada excede a capacidade do torneio.');
    }
  }
  _wp.applyPlan(tx, ref, plan, { FieldValue: FieldValue });
  /* O chamador da W.O. precisa distinguir "motor mudou o objeto" de "o slot entrou
   * no plano que esta transação realmente vai gravar". Expor somente os IDs (não o
   * plano inteiro) mantém a fronteira pequena e torna impossível responder sucesso
   * quando a parte `matches` ficou fora da escrita. [[regression_wo_receipt_requires_written_match]] */
  return Object.assign({}, plan.boundary, {
    writtenMatchIds: plan.ops
      .filter((op) => op && op.colecao === _tSplit.colecaoDaParte('matches') && op.tipo === 'set')
      .map((op) => String(op.chave))
  });
}

/* Devolve ao estado do banco toda vaga de repescagem que já está carimbada. Puro: mexe em
 * `tDepois` e diz o que reverteu. Sem isto, o cliente velho desfaz a decisão do motor novo. */
function _preservaRepescagemCarimbada(tDepois, tAntes, woRepescagemPermits) {
  const revertidas = [];
  if (!tDepois || !tAntes) return revertidas;
  const _todos = (t) => {
    if (!t) return [];
    if (drawWindow && typeof drawWindow._collectAllMatches === 'function') {
      try { return drawWindow._collectAllMatches(t) || []; } catch (e) { /* segue pelo caminho simples */ }
    }
    return Array.isArray(t.matches) ? t.matches : [];
  };
  const antesPorId = {};
  _todos(tAntes).forEach((m) => { if (m && m.id != null) antesPorId[String(m.id)] = m; });
  const permits = Array.isArray(woRepescagemPermits) ? woRepescagemPermits : [];
  const _uidsDoSlot = (m, sl) => {
    if (!m) return [];
    const chave = sl === 'p1' ? 'team1Uids' : 'team2Uids';
    const uids = Array.isArray(m[chave]) ? m[chave] : [];
    const unicos = uids.map(String).filter(Boolean);
    if (unicos.length) return unicos.sort();
    return m[sl + 'Uid'] ? [String(m[sl + 'Uid'])] : [];
  };
  const _igual = (a, b) => a.length === b.length && a.every((uid, i) => uid === b[i]);
  /* REGRESSÃO — Confra Prata, 29/set/2026: a mesma trava que impede cliente antigo
   * de sobrescrever uma vaga carimbada restaurou `Jogador X` depois de o motor oficial
   * ter promovido a suplente. Não há exceção por NOME, por `p1`/`p2` solto, nem por tela:
   * só a callable nesta transação pode apresentar um recibo com jogo + lado + UID que sai
   * + UID que entra + fotografia completa dos UIDs antes/depois. Qualquer save comum ou
   * recibo incompleto continua voltando ao valor do banco. [[regression_wo_can_replace_stamped_repechage_slot_by_uid]] */
  const _woAutorizado = (m, a, sl) => permits.some((p) => {
    if (!p || String(p.matchId || '') !== String(m.id) || p.slot !== sl) return false;
    const antes = _uidsDoSlot(a, sl), depois = _uidsDoSlot(m, sl);
    const pAntes = Array.isArray(p.beforeUids) ? p.beforeUids.map(String).sort() : [];
    const pDepois = Array.isArray(p.afterUids) ? p.afterUids.map(String).sort() : [];
    if (p.beforeIdentity && p.afterIdentity && typeof drawWindow._woTeamIdentity === 'function') {
      const objKey = sl === 'p1' ? 'team1Obj' : 'team2Obj';
      const oldTeam = drawWindow._woTeamIdentity(a[objKey]);
      const newTeam = drawWindow._woTeamIdentity(m[objKey]);
      return !!oldTeam && !!newTeam && oldTeam.key !== newTeam.key &&
        oldTeam.key === p.beforeIdentity && newTeam.key === p.afterIdentity &&
        _igual(antes, pAntes) && _igual(depois, pDepois);
    }
    return !!p.absentUid && !!p.subUid && antes.includes(String(p.absentUid)) &&
      !depois.includes(String(p.absentUid)) && depois.includes(String(p.subUid)) &&
      _igual(antes, pAntes) && _igual(depois, pDepois);
  });
  _todos(tDepois).forEach((m) => {
    if (!m || m.id == null) return;
    const a = antesPorId[String(m.id)];
    if (!a) return;
    ['p1', 'p2'].forEach((sl) => {
      /* Uma suspensão operacional é uma trava mais forte que o carimbo publicado:
       * o comando de auditoria grava "TBD" uma vez; em qualquer escrita posterior
       * (inclusive de cliente antigo) restauramos essa fotografia, nunca o nome
       * antigo. Assim a Prata fica oculta e sem reanúncio até a conferência acabar. */
      if (m[sl + 'RepescagemSuspensa']) return;
      if (a[sl + 'RepescagemSuspensa']) {
        /* A fotografia anterior pode ser da escrita que iniciou a suspensão e
         * ainda carregar o nome antigo. O estado canônico da pausa é sempre TBD,
         * nunca uma cópia desse rótulo; do contrário a chave volta a exibir a dupla. */
        m[sl] = 'TBD';
        const cOSuspensa = (sl === 'p1') ? 'team1Obj' : 'team2Obj';
        const cUSuspensa = (sl === 'p1') ? 'team1Uids' : 'team2Uids';
        m[cOSuspensa] = null; m[cUSuspensa] = []; m[sl + 'Uid'] = null;
        m[sl + 'AguardaMelhor'] = true;
        m[sl + 'RepescagemSuspensa'] = true;
        delete m[sl + 'RepescagemFixada'];
        return;
      }
      if (!a[sl + 'RepescagemFixada']) return;                 // não carimbada: o motor manda
      if (_woAutorizado(m, a, sl)) return;                     // W.O. canônico por UID: única exceção
      if (String(m[sl] == null ? '' : m[sl]) === String(a[sl] == null ? '' : a[sl])) return;
      revertidas.push(String(m.id) + '.' + sl + ': "' + m[sl] + '" → "' + a[sl] + '"');
      m[sl] = a[sl];
      /* a identidade volta junto: nome sem uid é o defeito que já derrubou o W.O. e os inscritos */
      const cO = (sl === 'p1') ? 'team1Obj' : 'team2Obj';
      const cU = (sl === 'p1') ? 'team1Uids' : 'team2Uids';
      m[cO] = a[cO]; m[cU] = a[cU]; m[sl + 'Uid'] = a[sl + 'Uid'];
      m[sl + 'RepescagemFixada'] = true;
    });
  });
  return revertidas;
}

/* Monta o plano com as dependências do servidor. Separado de `_gravaTorneio` para que o
 * avanço de fase possa PLANEJAR, checar o teto e só então executar — com o mesmo objeto. */
function _planejaEscrita(tDepois, tAntes, opts) {
  const o = opts || {};
  /* A marca é só contexto da leitura: nunca pode chegar ao Firestore. Quando uma
   * fotografia anterior ainda trazia uma parte no documento, ela instrui o plano a
   * gravar a cópia inicial na subcoleção antes de o documento-pai ser limpo. */
  const partesLegadasNoDocumento = (tAntes && tAntes._partesLegadasNoDocumento) || null;
  if (tDepois) delete tDepois._partesLegadasNoDocumento;
  return _wp.planWrites(tAntes, tDepois, {
    split: _tSplit,
    boundary: _applyWriteBoundary,
    agoraIso: o.agoraIso,
    tournamentId: o.tournamentId || (tDepois && tDepois.id) || null,
    partesLegadasNoDocumento: partesLegadasNoDocumento,
    phaseReadProof: o.phaseReadProof === true,
    extras: o.extras || [],
  });
}

function _applyWriteBoundary(data) {
  const w = drawWindow;
  if (!w) throw new HttpsError('internal', 'draw-core indisponível');
  // NUNCA ENCOLHE (união com o que já está no doc): um uid que só existe no denormalizado
  // (co-host por path que não popula participants) não pode sumir e derrubar o listener
  // `array-contains` de quem depende dele. Mesma blindagem do cliente.
  // EXCEÇÃO: SANDBOX substitui (não une) — o memberUids do SB é só o dev, senão os uids
  // reais clonados voltam a cada gravação e o Firestore entrega o SB pra todo mundo.
  // _mergeMemberUids é o MESMO helper do cliente (vendorado de persist-core.js).
  /* ⛔⛔ OS CAMPOS LEGADOS DE CONTATO/EXIBIÇÃO SAEM AQUI — E AQUI **OMITIR** É O CERTO (LGPD, 25/set/2026).
   *
   * Esta fronteira poderia ressuscitar e-mails ou o displayName do organizador em TODA escrita
   * do autodraw — sorteio, fecho de rodada, placar e cron. A identidade e a apresentação vêm,
   * respectivamente, do UID e do perfil vivo.
   *
   * ⛔⛔ E A REGRA É O CONTRÁRIO DA DO CLIENTE. Eu pus sentinela aqui também, por simetria, e a
   * escrita EXPLODIU: o documento do torneio é gravado com `set` SEM mesclagem, e o Firestore
   * recusa sentinela de remoção fora de `update`/`set({merge:true})`. Num `set` inteiro o campo
   * ausente já desaparece — omitir APAGA. No cliente é o oposto: lá a gravação é com mesclagem,
   * o ausente é preservado, e sem sentinela nada sai.
   * ⇒ Duas portas, duas regras, e a razão é a FORMA DA ESCRITA, não gosto. Copiar a solução de
   * uma para a outra quebra uma das duas — as duas maneiras já falharam uma vez cada.
   *
   * ⚠️ Onde o plano grava COM mesclagem, quem apaga campo é o canal `apagarCampos` do plano.
   * Quem manda na autorização é `adminUids`, logo abaixo, e ele FICA. */
  ['organizerEmail', 'creatorEmail', 'adminEmails', 'organizerName'].forEach((campo) => { delete data[campo]; });
  data.adminUids = w._computeAdminUids(data);
  data.memberUids = data.testModeEnabled === true ? [TEST_DEVELOPER_UID]
    : (data.testModeVisibilityBefore ? w._computeMemberUids(data)
      : w._mergeMemberUids(data, data.memberUids, w._computeMemberUids(data)));
  data.refereeUids = data.isSandbox === true || data.testModeEnabled === true ? [] : ScoreplaceRefereeRoster.sanitizeAll(data.arbitros)
    .filter(entry => entry.status === 'confirmed').map(entry => entry.uid).sort();
  /* ── L6.R1 · O `nextDrawAt` CANÔNICO SAI DAQUI, e nunca do passado ────────────────────
   * Esta é a fronteira por onde TODA escrita do autodraw passa — sorteio manual, fecho de
   * rodada, placar e o cron. Por isso a regra do agendamento mora aqui e não em cada porta:
   * uma segunda régua de agenda em outro lugar divergiria em silêncio.
   * A separação é: `_nextOwedDrawMs` decide SE ainda há sorteio previsto (formato, manual,
   * temporada encerrada, fase de chave, rodadas da fase) e o `agenda-core` decide QUANDO —
   * no calendário e no FUSO DO EVENTO.
   * ⛔ E o resultado NUNCA é um instante vencido: ou é o slot cuja janela de 1 minuto ainda
   * está viva e não foi reivindicada, ou é o próximo slot do calendário. Era exatamente
   * isso que faltava — um `nextDrawAt` vencido reescrito a cada gravação prendia o
   * documento na consulta do cron pra sempre (L6.P1).
   * ⛔ Sem fuso seguro, o campo SAI: sem ele não há calendário, e chutar horário é pior que
   * não agendar. O diagnóstico é escrito por quem chama (autoDraw/autoDrawReconcile). */
  if (data.editorDraftV1) delete data.nextDrawAt;
  else try {
    const owed = w._nextOwedDrawMs(data);
    if (typeof owed !== 'number') {
      delete data.nextDrawAt;
    } else {
      const _fz = _agenda.resolverFuso(data, null);
      if (!_fz.tz) {
        delete data.nextDrawAt;
      } else {
        const _inc = !!(w._isIncrementalLigaPhase && w._isIncrementalLigaPhase(data));
        const _cur = data.currentPhaseIndex || 0;
        const _agendaAtual = _agendaDaFaseAtual(data);
        const _fonte = _inc ? ((data.phases && data.phases[_cur]) || {}) : (_agendaAtual && _agendaAtual.schedule);
        const _q = _fonte ? _agenda.agendamentoCanonico(_agenda.cfgDeAgenda(_fonte), data, Date.now(), _fz.tz) : null;
        if (typeof _q === 'number') data.nextDrawAt = _q;
        else delete data.nextDrawAt;
      }
    }
  } catch (e) { /* otimização; nunca derruba a gravação */ }

  const clean = w._cleanUndefined(data);
  w._foldMonarchGroups(clean); // Rei/Rainha: grava só matchIds (fonte única = round.matches)
  // ── CLASSIFICAÇÃO É DERIVADA: NÃO VAI PRO BANCO (2.0.120) ────────────────────
  // Gêmea da nota em firebase-db.saveTournament. MEDIDO: 120 linhas gravadas em 2 torneios,
  // todas zeradas e nenhuma com uid — 12,5 KB (16%) do documento do Confra afirmando "0 jogo
  // disputado" num torneio com 115 jogos. O cálculo sobre o mesmo dado dá 95 pessoas com jogo.
  // ⚠️ Aqui a gravação é `tx.set` (substituição, não merge), então tirar daqui APAGA de
  // verdade — ao contrário do cliente, que só para de reescrever.
  // O payload do `pendingDraw` (mais abaixo) já lida com a ausência: quem lê é
  // `if (pd.standings)`, e sem ele a tela calcula pela porta `_standingsDoTorneio`.
  delete clean.standings;
  // Storage é só-uid: quem TEM perfil vivo não leva nome gravado (o display resolve por uid).
  // Guest e uid órfão MANTÊM o nome — é a única identidade que têm.
  let persist = clean;
  const stripped = {};
  ['participants', 'standbyParticipants', 'waitlist'].forEach((k) => {
    if (Array.isArray(clean[k])) stripped[k] = w._stripStoredNamesForUidEntries(clean[k]);
  });
  if (Object.keys(stripped).length) persist = Object.assign({}, clean, stripped);
  // Claims, ausências e histórico de W.O. de contas também são relações UID-only.
  // O rótulo de perfil continua no `clean` da sessão; o payload persistido não congela nomes.
  if (typeof w._stripStoredWoAccountLabels === 'function') persist = w._stripStoredWoAccountLabels(persist);
  if (typeof w._stripStoredOrganizationAccountLabels === 'function') persist = w._stripStoredOrganizationAccountLabels(persist);
  // ⚠️ NÃO hidratar `clean` aqui: Object.assign é RASO, então persist.rounds É clean.rounds —
  // hidratar devolveria group.matches pro persist e o Firestore gravaria cada jogo Rei/Rainha
  // EM DOBRO (o incidente que o fold existe pra evitar). O cliente escapa por ORDEM (dá o set
  // antes de hidratar); não dependemos dessa sutileza. Os dois saem FOLDADOS — que é como o doc
  // realmente é no Firestore — e quem receber hidrata no ingest, igual faz com o listener.
  return { persist: persist, clean: clean };
}

// Re-sorteio: usa o RESET CANÔNICO do cliente (window._clearTournamentDraw, vendorado em
// tournaments-draw.js) — NÃO uma limpeza à mão. Ele faz muito mais que zerar a chave: desmonta
// as duplas FORMADAS PELO SORTEIO (teamOrigins 'sorteada') de volta pros indivíduos, devolve
// waitlist/standby/monarchWaitlist pro pool e dedup. Uma lista à mão aqui divergiria do reset
// que o organizador VÊ na tela — e o servidor re-sortearia o elenco velho, ainda pareado.
// O CONFIRM continua no cliente (é UI); só a execução é daqui.
function _clearForRedraw(t) {
  const w = drawWindow;
  if (!w || typeof w._clearTournamentDraw !== 'function') {
    throw new HttpsError('internal', 'Reset de re-sorteio indisponível no servidor.');
  }
  w._clearTournamentDraw(t);
}

// Um HttpsError é erro ESPERADO de callable — o framework NÃO o loga. No 1º teste real na
// staging a CF recusou e não sobrou NENHUMA linha: instância subiu e silêncio. Ficamos cegos.
// Todo caminho de recusa passa por aqui: loga o motivo ANTES de lançar.
function _drawFail(code, reason, ctx) {
  console.error(`drawRound v${CF_VERSION} RECUSOU:`, reason, JSON.stringify(ctx || {}));
  return new HttpsError(code, reason);
}

function _duplicatePersonInMatches(matches) {
  const core = drawWindow && drawWindow.ScoreplaceParticipantIdentity;
  if (!core || typeof core.duplicatePersonInMatch !== 'function') {
    throw new HttpsError('internal', 'Validação de identidade das partidas indisponível.');
  }
  for (const match of Array.isArray(matches) ? matches : []) {
    const conflict = core.duplicatePersonInMatch(match);
    if (conflict) return conflict;
  }
  return null;
}

function _assertUniquePeopleInDraw(t) {
  const matches = drawWindow && typeof drawWindow._collectAllMatches === 'function'
    ? drawWindow._collectAllMatches(t) : (Array.isArray(t && t.matches) ? t.matches : []);
  const conflict = _duplicatePersonInMatches(matches);
  if (conflict) throw _drawFail('failed-precondition',
    'O sorteio colocou a mesma pessoa mais de uma vez no mesmo confronto. Corrija o elenco ou as duplas antes de sortear.',
    { matchId:String(matches.find(match => drawWindow.ScoreplaceParticipantIdentity.duplicatePersonInMatch(match))?.id || '') });
}

// Competição por times não pode nascer de defaults invisíveis do navegador.
// Dias/ordem e o modo (estruturado ou livre) precisam ser escolhas persistidas
// pela organização antes do primeiro sorteio. Esta validação vive no servidor
// para impedir que uma aba velha ou chamada manual pule a tela de decisão.
function _requireExplicitTeamDrawPlan(t, tId) {
  const core = drawWindow && drawWindow.ScoreplaceTeamCompetition;
  // Não usar `topo || fase`: um espelho incompleto no torneio já fez o
  // servidor ignorar a agenda e o modo confirmados na fase inicial.
  const raw = core && typeof core.configurationForTournament === 'function'
    ? core.configurationForTournament(t)
    : (t && (t.teamCompetition || ((t.phases || [])[0] || {}).teamCompetition));
  if (!raw || raw.enabled !== true || !raw.schedule || raw.schedule.enabled === false) return;
  const mode = raw.schedule.mode;
  if (raw.schedule.modeConfirmed !== true || (mode !== 'structured' && mode !== 'free')) {
    throw _drawFail('failed-precondition', 'A organização precisa escolher sorteio estruturado ou livre antes de sortear.', { tId });
  }
  const categories = (Array.isArray(t.combinedCategories) ? t.combinedCategories : (Array.isArray(t.categories) ? t.categories : []))
    .map(category => String(category || '').trim()).filter(Boolean);
  const plan = t.categorySchedule;
  const slots = plan && Array.isArray(plan.slots) ? plan.slots : [];
  const byCategory = new Map();
  slots.forEach(slot => { const category = String(slot && slot.category || '').trim(); if (category && !byCategory.has(category)) byCategory.set(category, slot); });
  const start = String(t.startDate || '').slice(0, 10), end = String(t.endDate || start).slice(0, 10);
  const validDay = day => /^\d{4}-\d{2}-\d{2}$/.test(day) && (!start || (day >= start && day <= end));
  const complete = plan && plan.confirmed === true && categories.length > 0 && categories.every(category => {
    const slot = byCategory.get(category), day = String(slot && slot.day || '').slice(0, 10);
    return !!slot && validDay(day) && Number(slot.order) >= 1;
  });
  if (!complete) {
    throw _drawFail('failed-precondition', 'A organização precisa distribuir todas as categorias pelos dias e definir a ordem antes de sortear.', { tId, categories:categories.length });
  }
  // A data define quais dias existem; o horário de funcionamento de cada dia
  // é uma decisão separada do organizador. Exigir ambas impede o velho padrão
  // silencioso de estender a agenda até 22h (ou para um terceiro dia).
  const windows = t.scheduleWindow && Array.isArray(t.scheduleWindow.days) ? t.scheduleWindow.days : [];
  const validWindows = new Set();
  windows.forEach(item => {
    const day = String(item && item.day || '').slice(0, 10);
    const startTime = String(item && item.startTime || '');
    const endTime = String(item && item.endTime || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && /^\d{2}:\d{2}$/.test(startTime) && /^\d{2}:\d{2}$/.test(endTime) && endTime > startTime) validWindows.add(day);
  });
  const calendarDays = [];
  if (start) {
    let cursor = start, guard = 0;
    while (guard++ < 8) {
      calendarDays.push(cursor);
      if (cursor === end) break;
      const next = new Date(cursor + 'T12:00:00Z');
      next.setUTCDate(next.getUTCDate() + 1);
      cursor = next.toISOString().slice(0, 10);
    }
  }
  if (!calendarDays.length || !calendarDays.every(day => validWindows.has(day))) {
    throw _drawFail('failed-precondition', 'A organização precisa informar início e fim de cada dia do torneio antes de sortear.', { tId, days:calendarDays.length });
  }
}

function _assertDrawParticipantsCategorized(t) {
  if (!drawWindow || typeof drawWindow._isMulticategoria !== 'function' ||
      typeof drawWindow._getParticipantCategories !== 'function' ||
      typeof drawWindow._uncategorizedDrawParticipants !== 'function') {
    throw _drawFail('failed-precondition', 'Validação de categorias indisponível. Sorteio não realizado.');
  }
  const missing = drawWindow._uncategorizedDrawParticipants(t);
  if (!missing.length) return;
  const names = missing.slice(0, 5).map(p =>
    typeof p === 'string' ? p : (p && (p.displayName || p.name)) || '?');
  throw _drawFail('failed-precondition',
    `${missing.length} inscrito(s) sem categoria: ${names.join(', ')}${missing.length > 5 ? '…' : ''}. Corrija antes de sortear.`);
}

function _officialDrawProtected(t) {
  const source=t?.fmt2?.eliminatoria?.openingGroupSource;
  if (source==='draw' || (!t?.officialGroupsByCategory && !t?.camisOfficialGroups && source!=='formed')) return false;
  if (!drawWindow || typeof drawWindow._officialOpeningGroups!=='function')
    throw new HttpsError('internal','Motor dos grupos oficiais indisponível; sorteio não alterado.');
  const groups=drawWindow._officialOpeningGroups(t);
  return !!(groups && (Object.keys(groups).length || t?.fmt2?.eliminatoria?.openingGroupSource==='formed')) &&
    (hasDrawnBracket(t) || Number(t && t._nJogos || 0)>0);
}

function _assertOfficialOpeningMatches(t) {
  if (t.phases?.[0]?.classification?.partnerRotation!=='groups') return;
  if (!drawWindow || typeof drawWindow._officialOpeningGroups!=='function')
    throw new HttpsError('internal','Motor dos grupos oficiais indisponível; sorteio não alterado.');
  const groups=drawWindow._officialOpeningGroups(t);
  if (t.fmt2?.eliminatoria?.openingGroupSource==='formed' && (!groups || !Object.keys(groups).length))
    throw new HttpsError('failed-precondition','Os grupos oficiais não foram encontrados.');
  if (!groups || !Object.keys(groups).length) return;
  const games=(t.matches||[]).filter(m=>m && m.phaseIndex===0 && m.isMonarch && !m.isBye && !m.isSitOut);
  const key=s=>String(s||'').trim().normalize('NFKC').toLocaleLowerCase('pt-BR');
  const participants=new Map((t.participants||[]).filter(p=>p&&p.displayName).map(p=>
    [String(p.category||p.categories?.[0]||'')+'\u0000'+key(p.displayName),p]));
  let expected=0;
  for (const [category,rows] of Object.entries(groups)) {
    if (!Array.isArray(rows) || !rows.length) throw new HttpsError('failed-precondition','Grupos oficiais incompletos.');
    rows.forEach((players,groupIndex)=>{
      if (!Array.isArray(players) || players.length!==4 || new Set(players.map(key)).size!==4)
        throw new HttpsError('failed-precondition','Quarteto oficial inválido.');
      const quartet=games.filter(m=>m.category===category && Number(m.groupIdx)===groupIndex);
      if (quartet.length!==3) throw new HttpsError('failed-precondition','Trio de jogos diverge do grupo oficial.');
      const officialName=t.officialGroupNamesByCategory?.[category]?.[groupIndex] || 'Grupo '+(groupIndex+1);
      const displayedName=(t.combinedCategories||[]).length>1 ? category+' · '+officialName : officialName;
      if (quartet.some(m=>m.groupName!==displayedName))
        throw new HttpsError('failed-precondition','Nome do grupo diverge do sorteio oficial.');
      const expectedPairs=new Set([[0,1,2,3],[0,2,1,3],[0,3,1,2]].map(pair=>
        JSON.stringify([pair.slice(0,2).map(i=>key(players[i])).sort(),pair.slice(2).map(i=>key(players[i])).sort()].sort())));
      quartet.forEach(m=>{
        const a=Array.isArray(m.team1)?m.team1:[],b=Array.isArray(m.team2)?m.team2:[];
        if (a.length!==2 || b.length!==2 || !expectedPairs.delete(JSON.stringify([a.map(key).sort(),b.map(key).sort()].sort())))
          throw new HttpsError('failed-precondition','Confronto diverge da posição oficial.');
        for (const [names,slots,uids] of [[a,m.team1SlotIds,m.team1Uids],[b,m.team2SlotIds,m.team2Uids]]) {
          names.forEach((name,index)=>{
            const participant=participants.get(category+'\u0000'+key(name));
            if (!participant || (participant.manualParticipantId && slots?.[index]!=='manual:'+participant.manualParticipantId) ||
                (participant.uid||null)!==(uids?.[index]||null))
              throw new HttpsError('failed-precondition','Identidade da posição oficial diverge do elenco.');
          });
        }
      });
      if (expectedPairs.size) throw new HttpsError('failed-precondition','Falta confronto do quarteto oficial.');
      expected+=3;
    });
  }
  if (games.length!==expected) throw new HttpsError('failed-precondition','Há jogo fora dos grupos oficiais.');
}

exports.drawRound = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const email = request.auth && request.auth.token && request.auth.token.email;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta pra sortear.');

  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!tId) throw new HttpsError('invalid-argument', 'tournamentId é obrigatório.');
  const sandbox = request.data && request.data.sandbox === true;
  if (sandbox !== tId.startsWith('sb_')) throw new HttpsError('not-found', 'Torneio não encontrado.');
  const allowRedraw = !!(request.data && request.data.allowRedraw);
  const autoStructured = request.data && request.data.autoStructured === true;
  const preDrawReview = request.data?.preDrawReview;
  if (preDrawReview != null && (typeof preDrawReview !== 'string' || preDrawReview.length > 256 * 1024)) {
    throw new HttpsError('invalid-argument', 'Revisão de classificados inválida.');
  }
  // Pacote de decisões do pré-sorteio (o organizador ESCOLHEU nos painéis; aqui a gente
  // APLICA, com as mesmas funções do cliente, sobre o doc fresco). Ver
  // docs/sorteio-ciclo-decisoes.md §5. Sem pacote = nada a aplicar (torneio sem pendência).
  const decisions = (request.data && request.data.decisions) || null;
  if (autoStructured && (allowRedraw || decisions))
    throw new HttpsError('invalid-argument', 'A preparação automática não aceita novo sorteio nem decisões de sorteio.');

  // Motor indisponível → NUNCA improvisar. Devolve erro e o cliente decide.
  if (typeof drawInitial !== 'function' || !drawWindow) {
    throw _drawFail('internal', 'Motor de sorteio indisponível no servidor.', { tId });
  }

  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId);

  // Leitura FORA da transação só pra (a) falhar cedo em authz e (b) pré-carregar os nomes
  // vivos (N reads em users/ — transação exige todo read ANTES de qualquer write, e nome é
  // dado advisory de display; o autoDraw faz igual).
  const pre = sandbox ? await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    await _assertSandboxDrawOwner(tx, snap, uid);
    return snap;
  }) : await ref.get();
  if (!pre.exists) throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
  if (!_isTournamentAdmin(pre.data(), uid)) {
    const _p = pre.data();
    throw _drawFail('permission-denied', 'Só o organizador ou um co-organizador pode sortear.',
      /* ⛔ O DIAGNÓSTICO NÃO LEVA E-MAIL (LGPD, 25/set/2026). Este payload vai para o navegador de
       * quem NÃO é organizador: levava a lista de e-mails da organização e o endereço do
       * organizador. A defesa vazava pela borda do erro. */
      { tId, uid, creatorUid: _p.creatorUid, adminUids: _p.adminUids });
  }
  if (autoStructured && hasDrawnBracket(pre.data())) return { ok:true, already:true };
  if (pre.data().editorDraftV1) throw new HttpsError('failed-precondition', 'Há um rascunho de configuração. Conclua ou descarte as pendências antes de sortear.');
  if (autoStructured && (!drawWindow._autoStructuredOpeningEligible ||
      !drawWindow._autoStructuredOpeningEligible(pre.data())))
    throw new HttpsError('failed-precondition', 'Grupos, jogos e cruzamentos ainda não estão estruturados para preparar as partidas.');
  if (allowRedraw && !sandbox && _officialDrawProtected(pre.data()))
    throw new HttpsError('failed-precondition','O sorteio oficial já está fixado. Use a substituição de atleta na mesma vaga.');
  if (allowRedraw || !hasDrawnBracket(pre.data())) _assertDrawParticipantsCategorized(pre.data());
  // A fotografia do ensaio privado pertence ao próprio ato de sortear. Ela é
  // concluída e conferida antes da transação que cria qualquer partida.
  let rehearsalActivatedHere = false;
  let out;
  try {
  if (!sandbox && uid === _rehearsal.OWNER_UID && pre.data().creatorUid === uid &&
      pre.data().isPublic === false && pre.data().organizerOnly === true &&
      (!pre.data().rehearsal?.state || pre.data().rehearsal.state === 'capturing') &&
      !hasDrawnBracket(pre.data()) && !allowRedraw) {
    // Rejeições previsíveis devem ocorrer ANTES de congelar a inscrição. Se a
    // transação ainda falhar, o catch abaixo restaura a fotografia imediatamente.
    const candidate = { ...pre.data() };
    if (decisions && decisions.groupConfig) {
      const g = decisions.groupConfig;
      candidate.gruposCount = parseInt(g.numGroups, 10) || candidate.gruposCount;
      candidate.gruposClassified = parseInt(g.classPerGroup, 10) || candidate.gruposClassified;
      if (g.advanceTotal) candidate.gruposAdvanceTotal = parseInt(g.advanceTotal, 10);
      if (typeof g.equalOnly === 'boolean') candidate.gruposEqualOnly = g.equalOnly;
    }
    if (decisions && (decisions.groupConfig || decisions.closeEnrollment)) candidate.status = 'closed';
    _requireExplicitTeamDrawPlan(candidate, tId);
    try { require('./category-window-core').validate(candidate, HttpsError); }
    catch (error) { throw _drawFail('failed-precondition', error.message, { tId }); }
    await _rehearsal.makeService({ db, HttpsError }).activate(autoStructured
      ? { ...request, data:{ ...request.data, tournamentId:tId, mode:'preDraw' } }
      : request);
    rehearsalActivatedHere = true;
  }
  await _preloadDrawNames(pre.data()); // popula drawWindow._profileNameByUid
  // L6.R1: o fuso do evento é resolvido FORA da transação (pode custar uma leitura de
  // perfil) e entra na trava de slot lá dentro, que é síncrona.
  const _fzManual = await _fusoDoEvento(pre.data());

  // A VERSÃO no log é o contrato: se a linha não disser CF_VERSION, é build velha atendendo
  // (deploy não pegou / instância antiga). Sem isto não dá pra saber que código respondeu.
  console.log(`drawRound v${CF_VERSION}: pedido de ${uid} pro torneio ${tId}` + (allowRedraw ? ' [re-sorteio]' : '') +
    (decisions ? ' decisoes=' + JSON.stringify(decisions) : ' (sem decisoes)'));

    /* ⛔ INSTANTE ESTÁVEL DA OPERAÇÃO — calculado UMA VEZ, FORA do callback.
     * O Firestore RE-EXECUTA o callback no retry; um `new Date()` lá dentro faria
     * cada tentativa produzir espelho e plano diferentes. */
    if (request.data && request.data.operationId != null &&
        !_operationReceipt.UUID_V4_RE.test(String(request.data.operationId))) {
      throw new HttpsError('invalid-argument', 'Identificador do sorteio inválido.');
    }
    const _manualOperationId = request.data && request.data.operationId
      ? String(request.data.operationId) : randomUUID();
    const _manualSeed = _manualOperationId + ':' + tId;
    const _agoraIsoTx = new Date().toISOString();
    out = await db.runTransaction(async (tx) => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (allowRedraw && !sandbox && _officialDrawProtected(t))
      throw new HttpsError('failed-precondition','O sorteio oficial já está fixado. Use a substituição de atleta na mesma vaga.');
    if (autoStructured) {
      if (!_isTournamentAdmin(t, uid)) throw new HttpsError('permission-denied', 'Só a organização prepara os jogos.');
      if (hasDrawnBracket(t)) return { ok:true, already:true };
      if (!drawWindow._autoStructuredOpeningEligible || !drawWindow._autoStructuredOpeningEligible(t))
        throw new HttpsError('failed-precondition', 'Grupos, jogos e cruzamentos mudaram. Revise a configuração antes de preparar as partidas.');
    }
    if (t.editorDraftV1) throw new HttpsError('failed-precondition', 'Conclua o rascunho antes de sortear.');
    if (_drawCheckpoint.locked(t)) {
      throw new HttpsError('failed-precondition', 'A fotografia do sorteio anterior ainda está em andamento. Use “Resetar teste” para retomar com segurança.');
    }
    // Em inscrições canônicas, o documento pai não contém os participantes.
    // Carregue os nomes do elenco reidratado nesta mesma transação; sem isso,
    // uma conta só-UID fica sem nome e o Super 8 enxerga apenas sete atletas.
    const canonicalDrawNames = t.canonicalRegistrationMigration?.fingerprint
      ? await _preloadDrawNames(t, tx) : null;
    const _tAntes = _antesDoMotor(t);
    if (decisions && decisions.groupConfig) { const g=decisions.groupConfig; t.gruposCount=parseInt(g.numGroups,10)||t.gruposCount; t.gruposClassified=parseInt(g.classPerGroup,10)||t.gruposClassified; if(g.advanceTotal) t.gruposAdvanceTotal=parseInt(g.advanceTotal,10); if(typeof g.equalOnly==='boolean') t.gruposEqualOnly=g.equalOnly; }
    if (decisions && (decisions.groupConfig || decisions.closeEnrollment)) { t.status='closed'; delete t._suspendedByPanel; delete t._previousStatus; }
    _withDrawNames(canonicalDrawNames, () => _enrichParticipantsFromProfiles(t)); // gênero/skill/etc. por uid

    // Re-checa authz sobre o doc FRESCO: entre o read de fora e a transação o organizador
    // pode ter perdido o acesso (transferência de organização / co-host removido).
    if (!_isTournamentAdmin(t, uid)) {
      throw _drawFail('permission-denied', 'Só o organizador ou um co-organizador pode sortear (doc fresco).', { tId, uid });
    }

    const reviewPlan=t.scheduleWindow?.interleavedPlan;
    if (preDrawReview != null) {
      const savedReview = _phaseGridPlan.categoryCutReviewStamp(t,reviewPlan,drawWindow);
      if (!savedReview || savedReview!==preDrawReview) {
        throw new HttpsError('failed-precondition', 'O elenco ou a grade mudou. Revise o corte antes de sortear.',
          { i18nKey:'phaseGrid.categoryCutReviewRequired' });
      }
    } else if (process.env.SP_REQUIRE_CATEGORY_CUT_REVIEW === '1' && !hasDrawnBracket(t) &&
        reviewPlan?.schema===2 && t.fmt2?.classifAtiva===false && t.fmt2?.eliminatoria?.openReiRainha &&
        t.fmt2?.eliminatoria?.ativa && !t.fmt2?.teamCompetition?.enabled) {
      let projectedReview;
      try { projectedReview=_phaseGridPlan.project(t,drawWindow); }
      catch (error) { throw new HttpsError('failed-precondition',error.message); }
      if (_phaseGridPlan.categoryCutReview(t,projectedReview).length) {
        throw new HttpsError('failed-precondition', 'Confira os classificados por categoria antes de sortear.',
          { i18nKey:'phaseGrid.categoryCutReviewRequired' });
      }
    }
    if (!hasDrawnBracket(t)) _requireExplicitTeamDrawPlan(t, tId);
    try { require('./category-window-core').validate(t, HttpsError); }
    catch (error) { throw _drawFail('failed-precondition', error.message, { tId }); }

    // Rei/Rainha: o doc fresco traz grupos só com matchIds — hidrata ANTES do motor,
    // igual mutateTournament faz antes do mutator.
    _hidrataGrupos(t, 'drawRound', tId);
    // A limpeza de duplicatas precisa ocorrer no MESMO documento fresco que será sorteado.
    // Antes a tela a gravava em uma transação separada, que podia competir com o drawRound.
    const duplicatesRemoved = (drawWindow && typeof drawWindow._deduplicateParticipants === 'function')
      ? (Number(drawWindow._deduplicateParticipants(t)) || 0) : 0;
    // Novo sorteio inicia presença limpa; só resultado e check-in explícito a preenchem.
    t.checkedIn = {}; t.absent = {};

    // Régua do SORTEIO, não a do recompile: torneio RESETADO tem _phaseMaterialized=0 (o
    // reset grava assim) e o canRecompile barrava com 'already-drawn' sem haver chave —
    // e o cliente, que conta só matches/rounds/groups, nem pedia re-sorteio. Bug v1.2.29.
    const hadBracket = hasDrawnBracket(t);
    if (hadBracket) {
      // Guarda de duplo-sorteio DENTRO da transação (mais forte que a do cliente, cujo
      // preHadBracket vem de um snapshot local): se já tem chave e o organizador não pediu
      // re-sorteio, outro admin sorteou primeiro — não clobbera a chave dele.
      if (!allowRedraw) {
        throw _drawFail('failed-precondition', 'already-drawn',
          { tId, matches: (t.matches || []).length, rounds: (t.rounds || []).length,
            groups: (t.groups || []).length, currentPhaseIndex: t.currentPhaseIndex,
            phaseMaterialized: t._phaseMaterialized });
      }
      if (_drawCheckpoint.protectedDraw(t)) throw new HttpsError('failed-precondition', 'O sorteio preservado não pode ser substituído.');
      _clearForRedraw(t);
    }

    _assertDrawParticipantsCategorized(t);

    const res = _withDrawNames(canonicalDrawNames, () => _drawSeed.withSeed(_manualSeed, () => drawInitial(t, {
      idStamp: Date.parse(_agoraIsoTx), decisions: decisions
    })));
    if (!res || !res.ok) {
      // Um motor que não gerou chave nunca pode virar sucesso apenas porque a
      // estimativa da grade devolveu zero jogos.
      if (res?.reason==='invalid-phase-grid' || res?.reason==='invalid-qualification')
        throw new HttpsError('failed-precondition',res.message,{reason:res.reason,
          ...(res.reason==='invalid-phase-grid' && t.scheduleWindow?.interleavedPlan?.groupAssignments?.length
            ? {i18nKey:'phaseGrid.groupAssignmentStale'} : {})});
      throw _drawFail('failed-precondition', (res && res.reason) || 'draw-failed',
        { tId, format: t.format, teamSize: t.teamSize, enrollmentMode: t.enrollmentMode,
          participantes: (t.participants || []).length, p2Resolution: t.p2Resolution,
          decisoes: decisions, erro: (res && res.error) || '' });
    }
    if (!Number.isSafeInteger(res.matchCount) ||
        (res.matchCount < 1 && !(hasSoleByeAdvancement && hasSoleByeAdvancement(t, res)))) {
      throw _drawFail('failed-precondition', 'O sorteio não gerou partidas. Confira inscritos e categorias antes de tentar novamente.',
        { tId, format:t.format, participants:(t.participants || []).length, storageCanonico:t.storageCanonico === true });
    }
    _assertUniquePeopleInDraw(t);
    _assertOfficialOpeningMatches(t);
    // Os quartetos formados já têm origem estável. Sorteamos os confrontos da
    // abertura e criamos a chave eliminatória real no mesmo commit, com vagas
    // pendentes vinculadas aos grupos. A fase 1 ainda não fica operacional.
    const formedOpening = _installFormedOpeningEliminationAtDraw(t);
    _recordSeededDraw(t, { seed: _manualSeed, operationId: _manualOperationId, at: _agoraIsoTx,
      decisionsHash: createHash('sha256').update(JSON.stringify(decisions || null)).digest('hex') });
    const teamSchedule = t.teamCompetition && t.teamCompetition.schedule;
    const _tcCore = drawWindow && drawWindow.ScoreplaceTeamCompetition;
    const _tcCfg = _tcCore && typeof _tcCore.configurationForTournament === 'function'
      ? _tcCore.configurationForTournament(t)
      : (t.teamCompetition || ((t.phases || [])[0] || {}).teamCompetition || null);
    const allDrawnMatches = drawWindow && typeof drawWindow._collectAllMatches === 'function'
      ? drawWindow._collectAllMatches(t) : (Array.isArray(t.matches) ? t.matches : []);
    const realDrawnMatches = (allDrawnMatches || []).filter(m => m && !m.isBye && !m.isSitOut);
    const unscoredDrawnMatches = realDrawnMatches.filter(m => !m.winner);
    const strictTeamDays = teamSchedule && teamSchedule.enabled === true &&
      (teamSchedule.mode === 'structured' || teamSchedule.mode === 'free') &&
      Number(teamSchedule.gamesPerTeam) === 3 &&
      t.categorySchedule && t.categorySchedule.confirmed === true &&
      Array.isArray(teamSchedule.pairDayAssignments) && teamSchedule.pairDayAssignments.length > 0 &&
      unscoredDrawnMatches.some(m => !!m.requiredDay) &&
      realDrawnMatches.length === unscoredDrawnMatches.length;
    if (strictTeamDays || (t.scheduleWindow && (
        (Array.isArray(t.scheduleWindow.categoryWindows) && t.scheduleWindow.categoryWindows.length) ||
        t.scheduleWindow.interleavedPlan))) {
      let plan = null;
      try {
        if (drawWindow && typeof drawWindow._schGradeEstimada === 'function') {
          plan = drawWindow._schGradeEstimada(t);
        }
      } catch (error) {
        console.error(`drawRound v${CF_VERSION}: falha ao estimar grade estrita para ${tId}:`, error);
      }
      const stagedOverflow = !!(plan && strictTeamDays && !hadBracket && _tcCfg && _tcCfg.enabled === true &&
        plan.cadenceValid === true && Array.isArray(plan.slots) && plan.slots.length === unscoredDrawnMatches.length);
      const gridOverflow=!!(t.scheduleWindow?.interleavedPlan?.schedulePolicyVersion!==1 && t.scheduleWindow?.interleavedPlan?.allowOverflow===true && plan?.interleaved && plan.complete===true && plan.allowOverflow===true && plan.slots?.length===realDrawnMatches.length);
      if (!plan || (strictTeamDays && plan.cadenceValid !== true) || (plan.cabe !== true && !stagedOverflow && !gridOverflow)) {
        throw _drawFail('failed-precondition',
          'Não foi possível gerar uma agenda completa com a cadência escolhida.',
          { tId, matches:unscoredDrawnMatches.length, courts:t.courtCount,
            slots:plan && plan.slots && plan.slots.length, reason:plan && plan.reason, mode:teamSchedule?.mode });
      }
    }
    // A grade estimada nasce com a chave, na mesma transação. Datas combinadas
    // continuam intocadas pelo núcleo (_schAplicarGrade preserva origem humana).
    const estimatedScheduleApplied = (drawWindow && typeof drawWindow._schAplicarGrade === 'function')
      ? (Number(drawWindow._schAplicarGrade(t)) || 0) : 0;
    if (formedOpening && t.phaseBracketPlanV1 &&
        typeof drawWindow._assignGlobalGameNumbers === 'function') drawWindow._assignGlobalGameNumbers(t);
    // Histórico do sorteio: quem GRAVA o sorteio grava a entrada. No cliente ela só
    // persistia carona no delta do _commitInitialDraw (logAction só mexe na memória) —
    // com a gravação aqui, ela se perderia. Mesmo texto do cliente (tournaments-draw.js).
    const msg = autoStructured
      ? `Jogos estruturados preparados — ${res.matchCount} partida(s) preliminar(es) e chave eliminatória futura`
      : res.native
      ? `Sorteio Realizado — ${t.format}: Rodada 1 gerada com ${res.matchCount} partida(s)` +
        (res.sitOuts ? ` e ${res.sitOuts} folga(s)` : '') + ' [motor canônico]'
      : `Sorteio Realizado — ${t.format} (motor canônico)`;
    if (!Array.isArray(t.history)) t.history = [];
    t.history.push({ date: new Date().toISOString(), message: msg });

    /* Competição por times: gerar não é publicar. O rascunho retém o resultado
     * integral (times, confrontos e agenda) fora da chave materializada até a
     * confirmação explícita. Assim a organização pode conferir/reordenar antes de
     * avisar os participantes. Um re-sorteio de chave já pública continua sendo uma
     * alteração explícita e não é escondido num rascunho. */
    if (t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint &&
        _tcCfg && _tcCfg.enabled && Array.isArray(t.competitionTeams) && t.competitionTeams.length) {
      // A fronteira canônica restaura participants antes da gravação. Persistir
      // somente a atribuição operacional, por fixedPairId, no rascunho privado;
      // registrations continua a única fonte de nomes/categorias/identidade.
      t.competitionPairAssignments = _competitionAssignments.snapshot(t.participants);
    }
    // Competição por equipes sempre entra no rascunho privado, mesmo sem
    // agenda obrigatória. Só resolvePendingDraw pode publicar essa chave.
    const _stageInitial = !hadBracket && (t.stagedDraw === true || !!(_tcCfg && _tcCfg.enabled));
    if (_stageInitial) {
      const tEspera = JSON.parse(JSON.stringify(_tAntes));
      const rascunhoPrivado = {
        kind: 'initial',
        draft: _rascunhoDoSorteioInicial(t),
        matchCount: res.matchCount || 0,
        teamCount: Array.isArray(t.competitionTeams) ? t.competitionTeams.length : 0,
        generatedAt: _agoraIsoTx,
        source: 'drawRound'
      };
      tEspera.pendingDraw = _marcadorPublicoDoRascunhoInicial(rascunhoPrivado);
      tx.set(_refRascunhoInicialPrivado(ref), rascunhoPrivado);
      const b = _gravaTorneio(tx, ref, tEspera, _tAntes, { agoraIso: _agoraIsoTx });
      return { ok: true, staged: true, format: res.format, native: !!res.native,
               matchCount: res.matchCount, sitOuts: res.sitOuts || 0,
               allMaleCount: res.allMaleCount || 0, duplicatesRemoved,
               estimatedScheduleApplied, tournament: b.clean };
    }

    // v4.1.30: o sorteio LIMPA a presença (drawInitial já zera checkedIn/absent).
    /* L6.R1 · MANUAL × AUTOMÁTICO: se havia um slot agendado devido, este sorteio o CONSOME
     * — na mesma transação que grava a rodada. O cron então reconhece a geração e apenas
     * agenda o próximo slot, em vez de sortear de novo. */
    const _slotManual = _consumirSlotAgendado(t, Date.now(), _fzManual && _fzManual.tz);
    if (_slotManual) console.log(`drawRound: slot ${new Date(_slotManual).toISOString()} consumido pelo manual (${_fzManual.tz})`);
    // O marcador de quadra liberada pertence à chave anterior, não ao ID textual
    // de um jogo. Apagá-lo na mesma transação impede que re-sorteio reutilize o ID.
    if (hadBracket) tx.delete(ref.collection('courtState').doc('main'));
    // O sorteio inicial sem revisão privada também precisa respeitar a janela.
    // Na rota em revisão, o excedente permanece apenas no cofre até o gate de
    // resolvePendingDraw; aqui a gravação seria diretamente pública.
    if (!hadBracket && _pendingInitialScheduleExceedsWindow(t, _rascunhoDoSorteioInicial(t))) {
      throw _drawFail('failed-precondition',
        'Há jogos fora dos horários configurados. Ajuste a agenda antes de publicar.', { tId });
    }
    const checkpointEpoch = _drawCheckpoint.prepareDraw(t);
    const b = _gravaTorneio(tx, ref, t, _tAntes, {
      agoraIso: _agoraIsoTx,
      preDrawRehearsalWaiver: autoStructured && uid === _rehearsal.OWNER_UID && _tAntes.creatorUid === uid
    }); // clobber-free; divide se o marcador mandar
    // Devolve o doc COM nome (b.clean, não b.persist) — o cliente precisa dele pra notificar
    // (_notifyDrawPersonalized lê os nomes) e pra sincronizar o AppStore sem esperar o listener.
    // Vem FOLDADO (como o doc é no Firestore); o ingest do cliente hidrata, igual ao listener.
    return { ok: true, format: res.format, native: !!res.native, matchCount: res.matchCount,
             sitOuts: res.sitOuts || 0, allMaleCount: res.allMaleCount || 0, duplicatesRemoved, estimatedScheduleApplied,
             redraw: hadBracket, checkpointEpoch, tournament: b.clean };
    });
    if (out && out.checkpointEpoch) {
      const captured = await _drawCheckpoint.makeService({ db, HttpsError }).capture(tId, out.checkpointEpoch);
      out.tournament = { ...out.tournament, drawCheckpoint: { state: 'active', epoch: captured.epoch, hash: captured.hash } };
    }
  } catch (e) {
    // A response loss after the draw transaction must never erase the key. Read
    // the root transactionally before deciding whether the rehearsal may roll back.
    // If that read is uncertain (or the root vanished), fail closed and keep the
    // current tournament state for an explicit reset/recovery.
    let checkpointRoot;
    try {
      checkpointRoot = await db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        return snap.exists ? snap.data() : null;
      });
    } catch (readError) {
      console.error(`drawRound: não foi possível confirmar o checkpoint em ${tId}; nenhuma restauração automática será iniciada:`, readError && readError.stack || readError);
      throw new HttpsError('aborted', 'Não foi possível confirmar o estado do sorteio. Atualize e tente novamente.');
    }
    if (!checkpointRoot) {
      throw new HttpsError('aborted', 'O torneio não está disponível para confirmar o sorteio. Nenhuma restauração automática foi iniciada.');
    }
    const checkpointExists = !!checkpointRoot.drawCheckpoint;
    if (rehearsalActivatedHere && !checkpointExists) {
      try {
        await _rehearsal.makeService({ db, HttpsError }).restore(request);
      } catch (resetError) {
        console.error(`drawRound: sorteio falhou e reset automático requer retomada em ${tId}:`, resetError && resetError.stack || resetError);
        throw new HttpsError('data-loss', 'Sorteio falhou; a restauração automática não terminou. Use Resetar teste para retomá-la.');
      }
    }
    // HttpsError já foi logado pelo _drawFail — repassa. Qualquer OUTRO erro (motor
    // estourando, Firestore, bug meu) chegaria ao cliente como 'internal' SEM RASTRO:
    // loga com stack antes de repassar. Foi a cegueira do 1º teste real.
    if (e instanceof HttpsError) throw e;
    console.error(`drawRound EXPLODIU no torneio ${tId} (uid ${uid}):`, e && e.stack || e);
    throw new HttpsError('internal', 'Falha no sorteio: ' + String((e && e.message) || e).slice(0, 300));
  }

  console.log(`drawRound: ${tId} sorteado por ${uid} — ${out.format}, ${out.matchCount} jogo(s)` +
    (out.redraw ? ' [re-sorteio]' : ' [1º sorteio]'));
  return out;
});

// ─── Convite de dupla: intenção do participante, decisão no documento fresco ───
exports.requestTournamentPair = onCall(async request => {
  const uid=request.auth&&request.auth.uid, data=request.data||{}, tId=String(data.tournamentId||'').trim(), inviteeUid=String(data.inviteeUid||'').trim();
  if(!uid) throw new HttpsError('unauthenticated','Entre na sua conta.');
  if(!tId||!inviteeUid||inviteeUid===uid) throw new HttpsError('invalid-argument','Convite inválido.');
  if(!drawWindow||!drawWindow._teamFormation||typeof drawWindow._teamFormation.requestPair!=='function'||typeof drawWindow._initialMonarchIndividualEnrollment!=='function') throw new HttpsError('internal','Núcleo de duplas indisponível no servidor.');
  const ref=db.collection('tournaments').doc(tId),nowIso=new Date().toISOString();
  return db.runTransaction(async tx=>{
    const t=await _leTorneio(tx,ref,tId);if(!t)throw new HttpsError('not-found','Torneio não encontrado.');
    if(drawWindow._initialMonarchIndividualEnrollment(t)) throw new HttpsError('failed-precondition','Na fase inicial Rei/Rainha, as inscrições são individuais; as duplas só podem ser formadas depois da classificação.');
    const parts=Array.isArray(t.participants)?t.participants:Object.values(t.participants||{});
    const find=(id)=>parts.find(p=>p&&typeof p==='object'&&((typeof drawWindow._participantUids==='function'?drawWindow._participantUids(p):[p.uid]).map(String).includes(String(id))));
    const inviter=find(uid),invitee=find(inviteeUid);if(!inviter||!invitee)throw new HttpsError('failed-precondition','Inscrito não encontrado.');
    if(t.canonicalRegistrationMigration&&t.canonicalRegistrationMigration.fingerprint&&
       (inviter.isPlaceholder===true||invitee.isPlaceholder===true||!inviter.uid||!invitee.uid))
      throw new HttpsError('failed-precondition','Convite exige duas inscrições individuais reais.');
    const nameOf=p=>String(p.displayName||p.name||'Participante');
    const reciprocal=(Array.isArray(t.pairRequests)?t.pairRequests:[]).find(r=>r&&r.inviterUid===inviteeUid&&r.inviteeUid===uid);
    const before=_antesDoMotor(t),out=drawWindow._teamFormation.requestPair(t,uid,inviteeUid,nameOf(inviter),nameOf(invitee),{now:Date.parse(nowIso)});
    if(!out||!out.ok) throw new HttpsError('failed-precondition',String((out&&out.error)||'convite-inválido'));
    if(out.action==='pending'){
      const b=_gravaTorneio(tx,ref,t,before,{agoraIso:nowIso}),r=out.request;
      tx.set(ref.collection('notificationOutbox').doc('pair-invite-'+_outboxDocIdPart(r.id)),{schema:1,kind:'tournament-notification',type:'pair_invite',title:'🤝 Convite de dupla',message:String(r.inviterName||'Participante')+' quer formar dupla com você em '+String(t.name||'torneio')+'.',tournamentId:tId,tournamentName:t.name||'',pairRequestId:r.id,pairInviterName:r.inviterName,pairInviteeName:r.inviteeName,level:'fundamental',recipients:[inviteeUid],ctaLabel:'Ver convite',ctaUrl:'https://scoreplace.app/#tournaments/'+encodeURIComponent(tId),createdAt:nowIso,createdAtMs:Date.parse(nowIso),dispatchStatus:'pending'},{merge:true});
      return {ok:true,action:'pending',requestId:r.id,inviterName:r.inviterName,inviteeName:r.inviteeName,tournament:b.clean};
    }
    if(!reciprocal||!reciprocal.id)throw new HttpsError('failed-precondition','Convite recíproco não encontrado.');
    return {ok:true,action:'confirm',requestId:reciprocal.id,inviterUid:out.inviterUid,inviteeUid:out.inviteeUid,inviterName:out.inviterName||nameOf(inviter),inviteeName:out.inviteeName||nameOf(invitee)};
  });
});

// ─── Cancelamento de convite: autorização, fato e avisos no mesmo commit ───
exports.cancelTournamentPairRequest = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim(), requestId = String(data.requestId || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !requestId) throw new HttpsError('invalid-argument', 'Convite inválido.');
  if (!drawWindow || !drawWindow._teamFormation || typeof drawWindow._teamFormation.cancelPair !== 'function') throw new HttpsError('internal', 'Núcleo de duplas indisponível.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    const byUid = _isTournamentAdmin(t, uid) ? null : uid;
    const before = _antesDoMotor(t), out = drawWindow._teamFormation.cancelPair(t, requestId, byUid);
    if (!out || !out.ok) throw new HttpsError('permission-denied', String((out && out.error) || 'sem-permissao'));
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso }), r = out.request;
    const recipients = [r.inviterUid, r.inviteeUid].filter(x => x && String(x) !== String(uid)).map(String);
    if (recipients.length) tx.set(ref.collection('notificationOutbox').doc('pair-cancel-' + _outboxDocIdPart(requestId) + '-' + Date.parse(agoraIso)), {
      schema: 1, kind: 'tournament-notification', type: 'enrollment_cancelled', title: '↩️ Convite de dupla cancelado',
      message: (_isTournamentAdmin(t, uid) ? 'O organizador' : 'Um participante') + ' cancelou o convite de dupla entre ' + String(r.inviterName || '') + ' e ' + String(r.inviteeName || '') + ' em ' + String(t.name || '') + '.',
      tournamentId: tId, tournamentName: t.name || '', level: 'important', recipients, createdAt: agoraIso, createdAtMs: Date.parse(agoraIso), dispatchStatus: 'pending'
    }, { merge: true });
    return { ok: true, tournament: b.clean };
  });
});

// ─── Placeholders: pedido do organizador, numeração e gravação canônicas ───
exports.addTournamentPlaceholders = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const fillToCapacity = data.fillToCapacity === true;
  const quantity = Math.min(200, Math.max(0, parseInt(data.quantity, 10) || 0));
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || (fillToCapacity ? Object.prototype.hasOwnProperty.call(data, 'quantity') : !quantity))
    throw new HttpsError('invalid-argument', 'Quantidade inválida.');
  if (!drawWindow || typeof drawWindow._addPlaceholdersCore !== 'function') throw new HttpsError('internal', 'Núcleo de participantes indisponível.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  // A transação pode repetir o callback: as identidades precisam permanecer iguais.
  const manualIdNonces = Array.from({ length: fillToCapacity ? 200 : quantity }, () => randomUUID().replace(/-/g, ''));
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw new HttpsError('permission-denied', 'Só a organização adiciona placeholders.');
    const rawDefinitions = Array.isArray(t.categoryDefinitions) ? t.categoryDefinitions : [];
    const validDefinitions = rawDefinitions
      .filter(def => def && String(def.id || '').trim() && String(def.label || '').trim());
    const isSuper8Template = _placeholderFill.isSingleCategorySuper8(t);
    if (isSuper8Template && (validDefinitions.length > 1 ||
        (rawDefinitions.length > 0 && validDefinitions.length !== rawDefinitions.length)))
      throw new HttpsError('failed-precondition', 'O template Super 8 exige uma categoria única.');
    const canonical = !!(t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint);
    let plan = null;
    if (!fillToCapacity && validDefinitions.length && _placeholderFill.countInvalidCategories(t))
      throw new HttpsError('failed-precondition', 'Há uma vaga vinculada a categoria inexistente.');
    if (fillToCapacity) {
      if (!canonical) throw new HttpsError('failed-precondition', 'Atualize o elenco canônico antes de preencher as vagas automaticamente.');
      await _assertCategoryConfigBeforeDraw(tx, ref, t, { message:'Vagas só podem ser preenchidas antes do primeiro sorteio.' });
      if ([t.matches,t.rounds,t.groups].some(value => Array.isArray(value) ? value.length > 0
        : value && typeof value === 'object' && Object.keys(value).length > 0))
        throw new HttpsError('failed-precondition', 'Vagas só podem ser preenchidas antes do primeiro sorteio.');
      try { plan = _placeholderFill.planFill(t); }
      catch (error) { throw new HttpsError('failed-precondition', error.message); }
      if (!plan.allocations.length) return { ok:true, added:0, remaining:0, complete:true };
    }
    const before = _antesDoMotor(t);
    const addedCount = fillToCapacity ? plan.allocations.length : quantity;
    const out = drawWindow._addPlaceholdersCore(tId, addedCount, null, {
      tournament:t, server:true, skipPersist:true, silent:true, manualIdNonces:manualIdNonces.slice(0,addedCount)
    });
    if (!out || !out.changed || !Array.isArray(out.placeholders) || (fillToCapacity &&
        (out.added !== addedCount || out.placeholders.length !== addedCount)))
      throw new HttpsError('failed-precondition', 'Não foi possível adicionar placeholders.');
    const singleSuper8Category = _placeholderFill.isSingleCategorySuper8(t) && validDefinitions.length === 1
      ? [String(validDefinitions[0].id), String(validDefinitions[0].label)] : null;
    // A categoria vigente também vale para a inclusão manual de uma única vaga.
    // Só template versionado/fmt2 e uma definição válida tornam essa inferência segura.
    if (singleSuper8Category && !fillToCapacity) {
      out.placeholders.forEach(entry => Object.assign(entry, {
        categoryId:singleSuper8Category[0], category:singleSuper8Category[1],
        categories:[singleSuper8Category[1]], genericPlaceholderReservation:false
      }));
    }
    if (fillToCapacity) {
      const labels = new Map(validDefinitions.map(def => [String(def.id), String(def.label)]));
      const singleCategory = singleSuper8Category && [singleSuper8Category[0], singleSuper8Category[1]];
      out.placeholders.forEach((entry,index) => {
        // Categoria única é inferida somente por template Super 8 versionado
        // ou pelo contrato legado fmt2. O booleano amplo `superEight` sozinho
        // nunca transforma a capacidade de um torneio multi-categoria.
        const categoryId = plan.allocations[index] || (singleCategory && singleCategory[0]) || null;
        if (categoryId) {
          const label = labels.get(categoryId);
          if (!label) throw new HttpsError('failed-precondition', 'Categoria da vaga não existe mais.');
          Object.assign(entry, { categoryId, category:label, categories:[label], genericPlaceholderReservation:false });
        } else if (entry.categoryId && validDefinitions.length) {
          const label = labels.get(String(entry.categoryId));
          if (!label) throw new HttpsError('failed-precondition', 'Categoria da vaga não existe mais.');
          Object.assign(entry, { category:label, categories:[label], genericPlaceholderReservation:false });
        } else {
          // Capacidade total pode existir sem definição de categoria. Não deixar
          // um ID órfão que venha do núcleo de vagas impedir a reserva genérica.
          delete entry.categoryId;
          delete entry.category;
          delete entry.categories;
          entry.genericPlaceholderReservation = true;
        }
      });
    }
    if (canonical) {
      const reservations = _rawPlaceholderReservations(t);
      const added = Array.isArray(out.placeholders) ? out.placeholders : [];
      t.placeholderReservations = reservations.concat(added.map((entry) => ({
        name: String(entry.name || entry.displayName || '').trim(),
        displayName: String(entry.displayName || entry.name || '').trim(),
        manualParticipantId: String(entry.manualParticipantId || '').trim(),
        isPlaceholder: true,
        genericPlaceholderReservation: !entry.categoryId,
        ...(entry.categoryId ? {categoryId:entry.categoryId,category:entry.category,categories:[entry.category]} : {}),
        createdAt: agoraIso
      })));
    }
    // O resumo deve ser gravado no mesmo commit, nunca somente na resposta.
    t.competitorsCount = fillToCapacity ? _placeholderFill.countConfirmed(t).total : _projectedPeopleCount(t.participants);
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    const clean = b.clean;
    if (canonical) {
      clean.placeholderReservations = _rawPlaceholderReservations(t);
      clean.participants = _appendPlaceholderReservations(clean.participants, t);
    }
    // Placeholders são pessoas reservadas, não equipes. Atualize somente a
    // contagem de inscritos; `teamsCount` continua refletindo as equipes reais.
    clean.competitorsCount = fillToCapacity ? t.competitorsCount : _projectedPeopleCount(clean.participants);
    return { ok: true, added: out.added, remaining: fillToCapacity ? plan.remaining : undefined,
      complete:fillToCapacity ? plan.remaining === 0 : undefined,
      destination: out.destination, tournament: clean };
  });
});

// ─── Remoção administrativa: elenco, mapas e aviso no mesmo commit ───
exports.removeTournamentParticipant = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const memberUid = String(data.memberUid || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !memberUid) throw new HttpsError('invalid-argument', 'UID ou ID manual do participante é obrigatório; nome não é identidade.');
  if (!drawWindow || typeof drawWindow._applyOrganizerParticipantRemoval !== 'function') throw new HttpsError('internal', 'Núcleo de elenco indisponível.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw new HttpsError('permission-denied', 'Só a organização remove participantes.');
    _assertLegacyRosterMutationAllowed(t, 'remoção administrativa legada');
    const before = _antesDoMotor(t);
    const out = drawWindow._applyOrganizerParticipantRemoval(t, '', memberUid);
    if (!out) throw new HttpsError('failed-precondition', 'Participante já não está inscrito.');
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    const removedUid = out.participant && out.participant.uid ? String(out.participant.uid) : '';
    if (removedUid) tx.set(ref.collection('notificationOutbox').doc('participant-removed-' + _outboxDocIdPart(removedUid) + '-' + Date.parse(agoraIso)), {
      schema: 1, kind: 'tournament-notification', type: 'participant_removed', title: 'Você foi removido do torneio',
      message: 'A organização removeu você do torneio "' + String(t.name || 'Torneio') + '".', tournamentId: tId, tournamentName: t.name || '',
      level: 'fundamental', recipients: [removedUid], createdAt: agoraIso, createdAtMs: Date.parse(agoraIso), dispatchStatus: 'pending'
    }, { merge: true });
    return { ok: true, tournament: b.clean };
  });
});

// ─── Desmembrar dupla: o recibo vem do elenco fresco, nunca da cópia da tela ───
exports.splitTournamentParticipant = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const participantName = String(data.participantName || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !participantName) throw new HttpsError('invalid-argument', 'Dupla inválida.');
  // Endpoint mantido apenas para clientes já abertos receberem uma orientação
  // segura. O contrato antigo só transporta participantName e não distingue homônimos.
  throw new HttpsError('failed-precondition', 'Atualize a lista e use splitPair com os dois IDs dos participantes; nome não é identidade.');
  /* c8 ignore next -- implementação histórica preservada temporariamente */
  if (!drawWindow || typeof drawWindow._applySplitParticipantFresh !== 'function') throw new HttpsError('internal', 'Núcleo de elenco indisponível.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw new HttpsError('permission-denied', 'Só a organização desfaz duplas.');
    _assertLegacyRosterMutationAllowed(t, 'desmembramento legado de dupla');
    const before = _antesDoMotor(t);
    if (!drawWindow._applySplitParticipantFresh(t, participantName)) throw new HttpsError('failed-precondition', 'A dupla já mudou no servidor.');
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, tournament: b.clean };
  });
});

// ─── Higiene de elenco: a tela pede, a Function decide e grava o documento fresco ───
exports.deduplicateTournamentParticipants = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  if (!drawWindow || typeof drawWindow._deduplicateParticipants !== 'function') {
    throw new HttpsError('internal', 'Núcleo de participantes indisponível.');
  }
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw new HttpsError('permission-denied', 'Só a organização pode reconciliar o elenco.');
    _assertLegacyRosterMutationAllowed(t, 'deduplicação legada');
    const before = _antesDoMotor(t);
    const removed = Number(drawWindow._deduplicateParticipants(t)) || 0;
    if (!removed) return { ok: true, changed: false, removed: 0 };
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, removed, tournament: b.clean };
  });
});

exports.drainTournamentWaitlists = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  if (!drawWindow || typeof drawWindow._drainWaitlistsIfOpen !== 'function') {
    throw new HttpsError('internal', 'Núcleo da lista de espera indisponível.');
  }
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw new HttpsError('permission-denied', 'Só a organização pode promover a lista de espera.');
    _assertLegacyRosterMutationAllowed(t, 'drenagem legada da lista de espera');
    const before = _antesDoMotor(t);
    const promoted = Number(drawWindow._drainWaitlistsIfOpen(t, { server: true })) || 0;
    if (!promoted) return { ok: true, changed: false, promoted: 0 };
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, promoted, tournament: b.clean };
  });
});

// ─── Liga: recusa de convite de substituição ───
exports.declineLigaSubstitutionInvite = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim(), inviteId = String(data.inviteId || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !inviteId) throw new HttpsError('invalid-argument', 'Convite inválido.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    const invite = (Array.isArray(t.ligaSubInvites) ? t.ligaSubInvites : []).find(x => x && x.id === inviteId && x.status === 'pending');
    if (!invite) throw new HttpsError('failed-precondition', 'Esse convite já foi resolvido.');
    if (String(invite.inviteeUid || '') !== String(uid)) throw new HttpsError('permission-denied', 'Esse convite não é para você.');
    const before = _antesDoMotor(t);
    invite.status = 'declined'; invite.resolvedAt = agoraIso;
    const round = (t.rounds || [])[invite.roundIndex];
    const group = round && Array.isArray(round.monarchGroups) ? round.monarchGroups.find(g => g && g.name === invite.groupName) : null;
    const stillPending = (t.ligaSubInvites || []).some(x => x && x.status === 'pending' && x.groupName === invite.groupName && x.roundIndex === invite.roundIndex);
    if (group && !stillPending) { group.subStatus = 'open'; delete group.pendingInviteId; }
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    if (invite.byUid) tx.set(ref.collection('notificationOutbox').doc('liga-sub-declined-' + _outboxDocIdPart(inviteId) + '-' + Date.parse(agoraIso)), {
      schema: 1, kind: 'tournament-notification', type: 'liga_sub_declined', title: 'Convite de substituição recusado',
      message: String(invite.inviteeName || 'O participante') + ' recusou o convite para substituir ' + String(invite.absentName || '') + ' no ' + String(invite.groupName || '') + '.',
      tournamentId: tId, tournamentName: t.name || '', level: 'fundamental', recipients: [String(invite.byUid)], createdAt: agoraIso, createdAtMs: Date.parse(agoraIso), dispatchStatus: 'pending'
    }, { merge: true });
    return { ok: true, tournament: b.clean };
  });
});

exports.cancelLigaSubstitutionInvites = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim(), groupName = String(data.groupName || '').trim();
  const roundIndex = Number(data.roundIndex);
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !groupName || !Number.isInteger(roundIndex) || roundIndex < 0) throw new HttpsError('invalid-argument', 'Grupo inválido.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    const round = (t.rounds || [])[roundIndex];
    const group = round && Array.isArray(round.monarchGroups) ? round.monarchGroups.find(g => g && g.name === groupName) : null;
    if (!group) throw new HttpsError('not-found', 'Grupo não encontrado.');
    if (!_canManageLigaGroup(t, group, uid)) throw new HttpsError('permission-denied', 'Só a organização ou alguém do grupo pode cancelar o convite.');
    const before = _antesDoMotor(t);
    let cancelled = 0;
    (t.ligaSubInvites || []).forEach(invite => { if (invite && invite.groupName === groupName && invite.roundIndex === roundIndex && invite.status === 'pending') { invite.status = 'cancelled'; invite.resolvedAt = agoraIso; cancelled++; } });
    group.subStatus = 'open'; delete group.pendingInviteId;
    if (!cancelled) return { ok: true, changed: false, cancelled: 0 };
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, cancelled, tournament: b.clean };
  });
});

exports.acceptLigaSubstitutionInvite = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim(), inviteId = String(data.inviteId || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !inviteId) throw new HttpsError('invalid-argument', 'Convite inválido.');
  if (!acceptLigaSubstitutionFn) throw new HttpsError('internal', 'Núcleo de substituição indisponível.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    const invite = (t.ligaSubInvites || []).find(x => x && x.id === inviteId && x.status === 'pending');
    if (!invite) throw new HttpsError('failed-precondition', 'Esse convite já foi resolvido.');
    if (String(invite.inviteeUid || '') !== String(uid)) throw new HttpsError('permission-denied', 'Esse convite não é para você.');
    const siblings = (t.ligaSubInvites || []).filter(x => x && x.id !== inviteId && x.status === 'pending' && x.groupName === invite.groupName && x.roundIndex === invite.roundIndex);
    const before = _antesDoMotor(t);
    const out = acceptLigaSubstitutionFn(t, { uid: uid, displayName: String(invite.inviteeName || '') }, tId, inviteId);
    if (!out || !out.changed) throw new HttpsError('failed-precondition', 'O convite mudou antes do aceite.');
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    const base = { schema: 1, kind: 'tournament-notification', tournamentId: tId, tournamentName: t.name || '', level: 'fundamental', createdAt: agoraIso, createdAtMs: Date.parse(agoraIso), dispatchStatus: 'pending' };
    siblings.forEach((s, i) => { if (s.inviteeUid) tx.set(ref.collection('notificationOutbox').doc('liga-sub-superseded-' + _outboxDocIdPart(inviteId) + '-' + i + '-' + Date.parse(agoraIso)), Object.assign({}, base, { type: 'liga_sub_superseded', title: 'Vaga já preenchida', message: String(invite.inviteeName || 'Outro participante') + ' aceitou primeiro a vaga no ' + String(invite.groupName || '') + '.', recipients: [String(s.inviteeUid)] }), { merge: true }); });
    if (invite.byUid) tx.set(ref.collection('notificationOutbox').doc('liga-sub-accepted-' + _outboxDocIdPart(inviteId) + '-' + Date.parse(agoraIso)), Object.assign({}, base, { type: 'liga_sub_accepted', title: 'Substituição aceita', message: String(invite.inviteeName || 'O participante') + ' aceitou entrar no lugar de ' + String(invite.absentName || '') + ' no ' + String(invite.groupName || '') + '.', recipients: [String(invite.byUid)] }), { merge: true });
    return { ok: true, tournament: b.clean };
  });
});

/* A UI pode exibir e pesquisar por nomes, mas nenhuma mutação de grupo escolhe
 * pessoa por rótulo. Estes resolvedores vivem na borda transacional: o cliente
 * envia o id do slot/participante e o servidor reobtém o texto somente para o
 * motor legado que ainda recebe `absentName` como parâmetro de apresentação. */
function _ligaGroupNameByIdentity(group, identity) {
  const key = String(identity || '').trim();
  if (!key || !group) return '';
  const ids = Array.isArray(group.playersUids) ? group.playersUids : [];
  const players = Array.isArray(group.players) ? group.players : [];
  const hits = [];
  ids.forEach((value, index) => { if (String(value || '') === key && players[index]) hits.push(String(players[index])); });
  return hits.length === 1 ? hits[0] : '';
}

function _ligaParticipantNameByIdentity(tournament, identity) {
  const key = String(identity || '').trim();
  if (!key || !tournament) return '';
  const names = new Set();
  const visit = entry => {
    if (!entry || typeof entry !== 'object') return;
    const own = String(entry.uid || entry.manualParticipantId || '').trim();
    if (own === key) {
      const name = String(entry.displayName || entry.name || '').trim();
      if (name) names.add(name);
    }
    [['p1Uid', 'p1Name'], ['p2Uid', 'p2Name']].forEach(([idField, nameField]) => {
      if (String(entry[idField] || '').trim() === key && String(entry[nameField] || '').trim()) names.add(String(entry[nameField]).trim());
    });
  };
  ['participants', 'standbyParticipants', 'waitlist'].forEach(field => (Array.isArray(tournament[field]) ? tournament[field] : []).forEach(visit));
  const grouped = tournament.monarchWaitlist;
  if (grouped && typeof grouped === 'object') Object.values(grouped).forEach(list => (Array.isArray(list) ? list : []).forEach(visit));
  return names.size === 1 ? Array.from(names)[0] : '';
}

function _ligaAbsentNameOrFail(group, absentUid) {
  const name = _ligaGroupNameByIdentity(group, absentUid);
  if (!name) throw new HttpsError('failed-precondition', 'A pessoa deste grupo não tem identidade estrutural única. Atualize o torneio antes de registrar o W.O.');
  return name;
}

exports.applyLigaGroupWO = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim(), groupName = String(data.groupName || '').trim(), absentUid = String(data.absentUid || '').trim();
  const roundIndex = Number(data.roundIndex);
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !groupName || !absentUid || !Number.isInteger(roundIndex) || roundIndex < 0) throw new HttpsError('invalid-argument', 'W.O. inválido.');
  if (!runLigaActionFn) throw new HttpsError('internal', 'Núcleo de substituição indisponível.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    const round = (t.rounds || [])[roundIndex], group = round && Array.isArray(round.monarchGroups) ? round.monarchGroups.find(g => g && g.name === groupName) : null;
    if (!group) throw new HttpsError('not-found', 'Grupo não encontrado.');
    if (!_canManageLigaGroup(t, group, uid)) throw new HttpsError('permission-denied', 'Só a organização ou alguém do grupo pode aplicar W.O.');
    const absentName = _ligaAbsentNameOrFail(group, absentUid);
    const before = _antesDoMotor(t);
    const out = runLigaActionFn(t, { uid: uid }, '_ligaApplyWo', [tId, roundIndex, groupName, absentName]);
    if (!out || !out.changed) throw new HttpsError('failed-precondition', 'O grupo mudou antes do W.O.');
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, tournament: b.clean };
  });
});

// Ações de preenchimento usam o mesmo núcleo que a tela, executado dentro da
// transação do servidor. O navegador apenas pede a operação e renderiza o recibo.
async function _applyLigaGroupAction(request, action, options) {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim(), groupName = String(data.groupName || '').trim();
  const roundIndex = Number(data.roundIndex);
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !groupName || !Number.isInteger(roundIndex) || roundIndex < 0) throw new HttpsError('invalid-argument', 'Dados do grupo inválidos.');
  if (!runLigaActionFn) throw new HttpsError('internal', 'Núcleo de substituição indisponível.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    const round = (t.rounds || [])[roundIndex], group = round && Array.isArray(round.monarchGroups) ? round.monarchGroups.find(g => g && g.name === groupName) : null;
    if (!group) throw new HttpsError('not-found', 'Grupo não encontrado.');
    const allowed = options.adminOnly ? _isTournamentAdmin(t, uid) : _canManageLigaGroup(t, group, uid);
    if (!allowed) throw new HttpsError('permission-denied', options.adminOnly ? 'Só a organização pode substituir diretamente.' : 'Só a organização ou alguém do grupo pode completar a vaga.');
    const absentUid = String(data.absentUid || '').trim();
    const absentName = options.requiresAbsentIdentity ? _ligaAbsentNameOrFail(group, absentUid) : '';
    const normalizedData = Object.assign({}, data, { absentUid, absentName });
    const before = _antesDoMotor(t);
    const out = runLigaActionFn(t, { uid: uid }, action, options.args(normalizedData, tId, roundIndex, groupName, t));
    if (!out || !out.changed) throw new HttpsError('failed-precondition', 'O grupo mudou antes da operação.');
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, tournament: b.clean };
  });
}

exports.fillLigaGuest = onCall(request => _applyLigaGroupAction(request, '_ligaFillGuest', {
  requiresAbsentIdentity: true,
  args: (data, tId, roundIndex, groupName) => [tId, roundIndex, groupName, String(data.absentName || '').trim(), String(data.guestName || '').trim() || 'Jogador X']
}));

exports.substituteLigaGroupDirect = onCall(request => _applyLigaGroupAction(request, '_ligaSubstituteNow', {
  adminOnly: true,
  requiresAbsentIdentity: true,
  args: (data, tId, roundIndex, groupName, tournament) => {
    const subUid = String(data.subUid || '').trim();
    const subName = _ligaParticipantNameByIdentity(tournament, subUid);
    if (!subUid || !subName) throw new HttpsError('failed-precondition', 'O substituto precisa ter uma identidade estrutural única no torneio.');
    return [tId, roundIndex, groupName, String(data.absentName || '').trim(), subUid, subName];
  }
}));

exports.inviteLigaSubstitutes = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim(), groupName = String(data.groupName || '').trim(), absentUid = String(data.absentUid || '').trim();
  const roundIndex = Number(data.roundIndex);
  const invitees = Array.isArray(data.invitees) ? data.invitees.map(x => ({ uid: String(x && x.uid || '').trim() })).filter(x => x.uid).slice(0, 20) : [];
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !groupName || !absentUid || !Number.isInteger(roundIndex) || roundIndex < 0 || !invitees.length) throw new HttpsError('invalid-argument', 'Convite inválido.');
  if (!runLigaActionFn) throw new HttpsError('internal', 'Núcleo de substituição indisponível.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    const round = (t.rounds || [])[roundIndex], group = round && Array.isArray(round.monarchGroups) ? round.monarchGroups.find(g => g && g.name === groupName) : null;
    if (!group) throw new HttpsError('not-found', 'Grupo não encontrado.');
    if (!_canManageLigaGroup(t, group, uid)) throw new HttpsError('permission-denied', 'Só a organização ou alguém do grupo pode convidar.');
    const absentName = _ligaAbsentNameOrFail(group, absentUid);
    const resolvedInvitees = invitees.map(x => ({ uid: x.uid, name: _ligaParticipantNameByIdentity(t, x.uid) })).filter(x => x.name);
    if (resolvedInvitees.length !== invitees.length) throw new HttpsError('failed-precondition', 'Todo convidado precisa ter uma identidade estrutural única no torneio.');
    const before = _antesDoMotor(t);
    const out = runLigaActionFn(t, { uid: uid, displayName: String(request.auth.token && request.auth.token.name || '') }, '_ligaInviteSubMulti', [tId, roundIndex, groupName, absentName, resolvedInvitees]);
    if (!out || !out.changed) throw new HttpsError('failed-precondition', 'O grupo mudou antes do convite.');
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    const base = { schema: 1, kind: 'tournament-notification', tournamentId: tId, tournamentName: t.name || '', level: 'fundamental', createdAt: agoraIso, createdAtMs: Date.parse(agoraIso), dispatchStatus: 'pending', type: 'liga-sub-invite', title: 'Convite para substituição' };
    resolvedInvitees.forEach((x, i) => tx.set(ref.collection('notificationOutbox').doc('liga-sub-invite-' + _outboxDocIdPart(x.uid) + '-' + Date.parse(agoraIso) + '-' + i), Object.assign({}, base, { recipients: [x.uid], message: 'Chegou um convite para entrar no lugar de ' + absentName + ' no ' + groupName + ' do torneio "' + (t.name || 'torneio') + '". O primeiro que aceitar joga e pontua.' }), { merge: true }));
    return { ok: true, tournament: b.clean, invited: resolvedInvitees.length };
  });
});

exports.revertLigaGroupWO = onCall(request => _applyLigaGroupAction(request, '_ligaRevertWo', {
  args: (data, tId, roundIndex, groupName) => [tId, roundIndex, groupName, String(data.absentUid || '').trim() || undefined, undefined]
}));

async function _applyMonarchWO(request, action, args) {
  const uid = request.auth && request.auth.uid, data = request.data || {};
  const tId = String(data.tournamentId || '').trim(), groupName = String(data.groupName || '').trim(), phaseIndex = Number(data.phaseIndex || 0);
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !groupName || !Number.isInteger(phaseIndex) || phaseIndex < 0) throw new HttpsError('invalid-argument', 'Dados do grupo inválidos.');
  if (!runLigaActionFn) throw new HttpsError('internal', 'Núcleo de W.O. indisponível.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_canManageMonarchGroup(t, groupName, phaseIndex, uid)) throw new HttpsError('permission-denied', 'Só a organização ou alguém do grupo pode alterar o W.O.');
    const before = _antesDoMotor(t), out = runLigaActionFn(t, { uid: uid }, action, args(data, tId, phaseIndex, groupName, t));
    if (!out || !out.changed) throw new HttpsError('failed-precondition', 'O grupo mudou antes da operação.');
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, tournament: b.clean };
  });
}
function _monarchSlotByReference(tournament, groupName, phaseIndex, slotId, identity) {
  const wantedSlot = String(slotId || '').trim(), wantedIdentity = String(identity || '').trim();
  if (!wantedSlot && !wantedIdentity) throw new HttpsError('invalid-argument', 'Escolha a vaga pelo identificador do participante.');
  const matches = (tournament.matches || []).filter(m => m && m.bracket === 'monarch' && String(m.groupName || '') === String(groupName || '') && Number(m.phaseIndex || 0) === Number(phaseIndex || 0) && !m.isSitOut);
  const hits = [];
  matches.forEach(m => [['team1', 'team1Uids', 'team1SlotIds'], ['team2', 'team2Uids', 'team2SlotIds']].forEach(([nameField, uidField, slotField]) => {
    const names = Array.isArray(m[nameField]) ? m[nameField] : [], ids = Array.isArray(m[uidField]) ? m[uidField] : [], slots = Array.isArray(m[slotField]) ? m[slotField] : [];
    names.forEach((name, index) => {
      const foundId = String(ids[index] || '').trim(), foundSlot = String(slots[index] || '').trim();
      if ((wantedSlot && foundSlot === wantedSlot) || (!wantedSlot && wantedIdentity && foundId === wantedIdentity)) hits.push({ name: String(name || '').trim(), identity: foundId, slotId: foundSlot });
    });
  }));
  const names = new Set(hits.map(x => x.name).filter(Boolean)), identities = new Set(hits.map(x => x.identity).filter(Boolean)), slots = new Set(hits.map(x => x.slotId).filter(Boolean));
  if (!hits.length || names.size !== 1 || (wantedIdentity && (identities.size !== 1 || Array.from(identities)[0] !== wantedIdentity)) || (wantedSlot && slots.size !== 1)) throw new HttpsError('failed-precondition', 'A vaga deste grupo não tem identidade estrutural única. Atualize o torneio antes de registrar o W.O.');
  return { name: Array.from(names)[0], identity: identities.size ? Array.from(identities)[0] : '', slotId: slots.size ? Array.from(slots)[0] : wantedSlot };
}
exports.applyMonarchGroupWO = onCall(request => _applyMonarchWO(request, '_monWoApply', (d, tId, p, g, tournament) => {
  const absent = _monarchSlotByReference(tournament, g, p, d.absentSlotId, d.absentUid);
  const isGuest = !!d.isGuest;
  const fillUid = isGuest ? '' : String(d.fillUid || '').trim();
  const fillName = isGuest ? (String(d.guestName || '').trim() || 'Jogador X') : _ligaParticipantNameByIdentity(tournament, fillUid);
  if (!fillName || (!isGuest && !fillUid)) throw new HttpsError('failed-precondition', 'O substituto precisa ter uma identidade estrutural única no torneio.');
  return [tId, p, g, absent.name, fillName, isGuest, absent.slotId, absent.identity, fillUid];
}));
exports.revertMonarchGroupWO = onCall(request => _applyMonarchWO(request, '_monWoRevert', (d, tId, p, g) => [tId, p, g]));

// ─── Reset para inscrições: confirmação no cliente, mutação completa no servidor ───
exports.resetTournamentToEnrollment = onCall({ timeoutSeconds: 540, memory: '512MiB' }, async request => {
  const uid = request.auth && request.auth.uid;
  const requestData = request.data || {};
  const tId = String(requestData.tournamentId || '').trim();
  const restoreMode = String(requestData.restoreMode || '').trim();
  if (restoreMode === 'rehearsal') {
    return _rehearsal.makeService({ db, HttpsError }).restore(request);
  }
  if (restoreMode === 'testModePostDraw') {
    return _drawCheckpoint.makeService({ db, HttpsError,
      loadTournament: id => db.runTransaction(tx => _leTorneio(tx, db.collection('tournaments').doc(id), id))
    }).restore(request);
  }
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  if (!drawWindow || typeof drawWindow._clearTournamentDraw !== 'function') {
    throw new HttpsError('internal', 'Motor de reset indisponível no servidor.');
  }
  const sandbox = tId.startsWith('sb_');
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId), agora = new Date(), agoraIso = agora.toISOString();
  return db.runTransaction(async tx => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) {
      throw _drawFail('permission-denied', 'Só a organização reseta o torneio.', { tId, uid });
    }
    if (!sandbox && _officialDrawProtected(t))
      throw new HttpsError('failed-precondition','A chave oficial publicada não pode ser apagada. Use a substituição da vaga correspondente.');
    if (_drawCheckpoint.protectedDraw(t)) throw new HttpsError('failed-precondition', 'Este sorteio está preservado. Use o reset pós-sorteio.');
    // O modo de teste é uma configuração persistida e protegida no servidor.
    // Qualquer formato pode voltar ao pré-sorteio, inclusive após placares.
    const isFinished = t.status === 'finished' || t._finished === true;
    const isSandboxRestore = restoreMode === 'sandbox' && sandbox && t.isSandbox === true && !isFinished;
    const isPrePublicationRestore = restoreMode === 'prePublication' && sandbox &&
      t.isSandbox === true && t.allowPrePublicationRestore === true;
    const mayRestorePrePublication = isPrePublicationRestore && !isFinished && !t.tournamentStarted &&
      typeof drawWindow._hasAnyMatchResult === 'function' && !drawWindow._hasAnyMatchResult(t);
    const mayRestoreTestMode = restoreMode === 'testModePreDraw' && !sandbox &&
      uid === TEST_DEVELOPER_UID && t.testModeEnabled === true &&
      hasDrawnBracket(t) && !t.pendingDraw;
    if (!isSandboxRestore && !mayRestorePrePublication && !mayRestoreTestMode) {
      throw _drawFail('permission-denied', 'Esta restauração não está habilitada para este torneio.', { tId, uid, restoreMode });
    }
    const before = _antesDoMotor(t), wasAuto = t.drawManual !== true && t.drawFirstDate;
    drawWindow._clearTournamentDraw(t);
    if (mayRestoreTestMode) delete t.drawCheckpoint;
    // Na cópia de teste, repetir o sorteio não autoriza inscrições novas.
    // Torneios reais conservam o comportamento anterior de reabertura.
    t.status = (isSandboxRestore || mayRestoreTestMode) ? 'closed' : 'open';
    // Preserva a configuração automática e impede que um horário já vencido redesenhe agora.
    if (isSandboxRestore && wasAuto) {
      const at = new Date(String(t.drawFirstDate) + 'T' + String(t.drawFirstTime || '19:00')).getTime();
      if (!Number.isFinite(at) || at <= agora.getTime()) {
        const tomorrow = new Date(agora.getTime()); tomorrow.setDate(tomorrow.getDate() + 1);
        t.drawFirstDate = tomorrow.getFullYear() + '-' + String(tomorrow.getMonth() + 1).padStart(2, '0') + '-' + String(tomorrow.getDate()).padStart(2, '0');
      }
    }
    const boundary = _gravaTorneio(tx, ref, t, before, { agoraIso });
    tx.delete(ref.collection('courtState').doc('main'));
    /* Recibo consumido pela UI em `tournaments-draw.js`: este é o codebase
     * Functions AUTODRAW, não `functions/index.js`. A fotografia `clean` é
     * pós-plano transacional (matches/rounds/resultados já removidos), portanto
     * é a única que a tela pode usar para confirmar a restauração. */
    return { ok: true, changed: true, tournament: boundary.clean };
  });
});

exports.startTournamentRehearsal = onCall({ timeoutSeconds: 540, memory: '512MiB' }, request =>
  _rehearsal.makeService({ db, HttpsError }).activate(request));

// ─── Rodada extra manual: intenção estreita, motor e transação no servidor ───
exports.generateExtraTournamentRound = onCall(async (request) => {
  const uid=request.auth&&request.auth.uid, data=request.data||{}, tId=String(data.tournamentId||'').trim();
  const expectedRound=Math.max(1, Math.floor(Number(data.expectedRound)||0)), intentTs=Number(data.intentTs)||Date.now();
  if(!uid) throw new HttpsError('unauthenticated','Entre na sua conta.');
  if(!tId||!expectedRound) throw new HttpsError('invalid-argument','Rodada inválida.');
  if(!drawWindow||typeof drawWindow._generateNextRound!=='function') throw new HttpsError('internal','Motor de rodadas indisponível no servidor.');
  const ref=db.collection('tournaments').doc(tId), pre=await ref.get();
  if(!pre.exists) throw new HttpsError('not-found','Torneio não encontrado.');
  if(pre.data().editorDraftV1) throw new HttpsError('failed-precondition','Conclua o rascunho antes de gerar uma rodada.');
  if(!_isTournamentAdmin(pre.data(),uid)) throw _drawFail('permission-denied','Só a organização gera rodada extra.',{tId,uid});
  await _preloadDrawNames(pre.data());
  const agoraIso=new Date().toISOString();
  return db.runTransaction(async tx=>{
    const t=await _leTorneio(tx,ref,tId); if(!t) throw new HttpsError('not-found','Torneio não encontrado.');
    if(t.editorDraftV1) throw new HttpsError('failed-precondition','Conclua o rascunho antes de gerar uma rodada.');
    if(!_isTournamentAdmin(t,uid)) throw _drawFail('permission-denied','Só a organização gera rodada extra.',{tId,uid});
    if(t.superEight === true && t.superEightDrawMode === 'single') {
      throw new HttpsError('failed-precondition','O sorteio único já preparou todas as rodadas configuradas.');
    }
    const max=(t.rounds||[]).reduce((n,r)=>Math.max(n,Number(r&&r.round)||0),0);
    if(max>=expectedRound) return {ok:true,changed:false};
    const names=t.canonicalRegistrationMigration?.fingerprint ? await _preloadDrawNames(t,tx) : null;
    const before=_antesDoMotor(t);
    try { _withDrawNames(names,()=>drawWindow._generateNextRound(t,{ts:intentTs})); } catch(e) { throw new HttpsError('failed-precondition','Não foi possível gerar a rodada: '+String(e&&e.message||e).slice(0,200)); }
    const round=(t.rounds||[]).find(r=>r&&Number(r.round)===expectedRound);
    if(!round) return {ok:true,changed:false};
    t.status='active';
    _applyProjectedSchedule(t);
    const b=_gravaTorneio(tx,ref,t,before,{agoraIso});
    /* REGRESSÃO: `matchCount` volta para a tela e pode virar texto de rodada.
     * Folga e BYE são marcadores estruturais, não partidas — nunca podem inflar
     * essa contagem, ainda que cheguem misturados num formato/registro legado. */
    const matchCount = (round.matches || []).filter(m => m && !m.isSitOut && !m.isBye).length;
    return {ok:true,changed:true,matchCount,tournament:b.clean};
  });
});

// ─── Cura de rótulos órfãos: intenção do browser, mutação canônica na CF ───
exports.healOrphanTournamentMatchLabels = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  if (!drawWindow || typeof drawWindow._stampMissingMatchUids !== 'function') {
    throw new HttpsError('internal', 'Motor de reparo indisponível no servidor.');
  }
  const ref = db.collection('tournaments').doc(tId), pre = await ref.get();
  if (!pre.exists) throw new HttpsError('not-found', 'Torneio não encontrado.');
  if (!_isTournamentAdmin(pre.data(), uid)) {
    throw _drawFail('permission-denied', 'Só a organização repara a chave.', { tId, uid });
  }
  // Carrega nomes e perfis antes da transação; o motor usa o contexto por invocação.
  await _preloadDrawNames(pre.data());
  const agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) {
      throw _drawFail('permission-denied', 'Só a organização repara a chave.', { tId, uid });
    }
    const before = _antesDoMotor(t);
    const fixed = Number(drawWindow._stampMissingMatchUids(t)) || 0;
    if (!fixed) return { ok: true, changed: false, fixed: 0 };
    const boundary = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, fixed, tournament: boundary.clean };
  });
});

// ─── Desfazer mesclagem: navegador só envia a intenção identificada ───
exports.undoTournamentParticipantMerge = onCall(async request => {
  const uid = request.auth && request.auth.uid, data = request.data || {};
  const tId = String(data.tournamentId || '').trim(), personName = String(data.personName || '').trim();
  const placeholderName = String(data.placeholderName || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !personName || !placeholderName) throw new HttpsError('invalid-argument', 'Mesclagem inválida.');
  if (!drawWindow || typeof drawWindow._applyUndoParticipantMergeFresh !== 'function') {
    throw new HttpsError('internal', 'Motor de mesclagem indisponível no servidor.');
  }
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) {
      throw _drawFail('permission-denied', 'Só a organização desfaz a mesclagem.', { tId, uid });
    }
    const before = _antesDoMotor(t);
    if (!drawWindow._applyUndoParticipantMergeFresh(t, personName, placeholderName)) {
      return { ok: true, changed: false };
    }
    const boundary = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, tournament: boundary.clean };
  });
});

// ─── Integração de TARDIOS no servidor (v1.2.57) ────────────────────────────
// O organizador DISPARA ao abrir o bracket; a mutação (tardios entram na chave) + a
// persistência rodam AQUI, com as mesmas funções vendoradas que o cliente rodava. Espelha a
// estrutura da drawRound: authz (uid + admin), transação sobre o doc FRESCO, motor canônico,
// _applyWriteBoundary + tx.set (clobber-free). `changed=false` → NÃO grava (idempotente).
// Ver project_canon_runs_on_server / project_late_enrollment_elimination.
exports.integrateLateEntries = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const email = request.auth && request.auth.token && request.auth.token.email;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!tId) throw new HttpsError('invalid-argument', 'tournamentId é obrigatório.');

  if (typeof integrateLateFn !== 'function' || !drawWindow) {
    throw _drawFail('internal', 'Motor de integração indisponível no servidor.', { tId });
  }

  const ref = db.collection('tournaments').doc(tId);
  const pre = await ref.get();
  if (!pre.exists) throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
  if (!_isTournamentAdmin(pre.data(), uid)) {
    throw _drawFail('permission-denied', 'Só o organizador ou um co-organizador integra tardios.', { tId, uid });
  }
  // A espera canônica só aparece depois de _leTorneio. O preload fica dentro
  // do read-set transacional para incluir seus perfis e não usar a lista antiga.

  let out;
  try {
    /* ⛔ INSTANTE ESTÁVEL DA OPERAÇÃO — calculado UMA VEZ, FORA do callback.
     * O Firestore RE-EXECUTA o callback no retry; um `new Date()` lá dentro faria
     * cada tentativa produzir espelho e plano diferentes. */
    const _agoraIsoTx = new Date().toISOString();
    // Corridas de chegada × integração podem encerrar a transação durante a
    // releitura das subcoleções. Reabrir uma transação fresca é seguro: nenhuma
    // escrita da tentativa abortada foi confirmada, e o motor deduplica a vaga.
    for (let _tentativa = 0; _tentativa < 3; _tentativa++) {
    try { out = await db.runTransaction(async (tx) => {
      const t = await _leTorneio(tx, ref, tId, null, true);
      if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
      const names = await _preloadDrawNames(t, tx);
      return drawWindow._spRodaComNomes(names.nameByUid, names.profByUid, () => {
      const _tAntes = _antesDoMotor(t);
      if (!_isTournamentAdmin(t, uid)) {
        throw _drawFail('permission-denied', 'Sem permissão (doc fresco).', { tId, uid });
      }
      // Rei/Rainha: o doc fresco traz grupos só com matchIds — hidrata ANTES do motor.
      _hidrataGrupos(t, 'integrateLateEntries', tId);
      // ── v1.2.58 · SEM ISTO A FILA NUNCA FORMA GRUPO ────────────────────────────────
      // `_preloadDrawNames` acima popula só o MAPA `_profByUid`; quem ESCREVE `gender` nas
      // entradas é esta função — e ela faltava AQUI (as outras 5 chamadas do arquivo a
      // fazem; esta era a única sem). Consequência medida no doc real do Confra: as
      // entradas são strippadas desde a v1.3.52, no servidor `_genderForUid` é STUB que
      // devolve '' e `_pGender(p)` lê `p.gender` — ou seja, sem enriquecer, TODO MUNDO da
      // fila fica "sem gênero". E a regra da v1.7.16 ("sem gênero determinado NÃO entra em
      // grupo", criada depois do R1 Grupo B2 fechar com 3 homens) então barra a fila
      // inteira, em silêncio: `changed:false`, nenhum grupo, nenhum erro.
      // PROVADO com o módulo real contra o doc real: sem enriquecer → 31 grupos, changed
      // false; enriquecendo → 32 grupos (Marcos + M.Delia + Debora + Juliana) e Daniel
      // segue na fila, que é exatamente o que o dono descreveu.
      // ⚠️ O outro caminho que roda o mesmo motor (dentro do autoDraw) já enriquecia — por
      // isso a formação "funcionava antes": ela acontecia por LÁ. Só que aquele bloco só
      // visita torneio com `nextDrawAt`, e o Confra tem sorteio único já disparado.
      _enrichParticipantsFromProfiles(t);

      const res = integrateLateFn(t, { agora: _agoraIsoTx });
      if (!res || !res.ok) {
        throw _drawFail('failed-precondition', (res && res.reason) || 'integrate-failed', { tId, format: t.format });
      }
      const recusas = (res.recusas || []).concat(t._canonicalLateSource?.blocked || []);
      // `recusas` viaja MESMO com changed=false — é justamente o caso "chave cheia": o
      // tardio está presente, NÃO entrou, e o organizador precisa saber por quê e o que
      // fazer. Devolver só `changed:false` aqui era silêncio, e silêncio foi o pecado da 1.5.x.
      if (!res.changed) {
        if (!res.recusas?.length && t._canonicalLateSource?.eligible.length) {
          recusas.push({ motivo:'sem-vaga-ou-janela' });
        }
        return { ok: true, changed: false, recusas };
      }
      const promoted = _promoteCanonicalLateEntries(tx, ref, _tAntes, t, _agoraIsoTx);
      const b = _gravaTorneio(tx, ref, t, _tAntes, { agoraIso: _agoraIsoTx }); // clobber-free; divide se o marcador mandar
      if (t._canonicalLateSource?.eligible.length && (res.placed > 0 || res.monarch > 0)
        && promoted.length === 0) {
        throw new HttpsError('failed-precondition', 'Entrada tardia sem prova de vaga; nenhuma alteração foi gravada.');
      }
      if (!res.recusas?.length && t._canonicalLateSource?.eligible.length > promoted.length) {
        recusas.push({ motivo:'sem-vaga-ou-janela' });
      }
      if (b.clean && t._canonicalLateSource) {
        Object.assign(b.clean, _canonicalLateResponseRoster(t, promoted));
      }
      // Devolve TODOS os contadores (v1.4.43): faltava `placed`/`repfill`/etc. — o "jogo 5" novo
      // (via _growAdefinir/_placeLateEntriesSurgically volta em `placed`) não aparecia no trace nem
      // disparava o toast, dando a impressão de "não criou" mesmo tendo criado. Todo caminho que muda
      // a chave TEM de aparecer no retorno. Ver [[project_late_dupla_fills_awaiting_slot]].
      return { ok: true, changed: true, extra: res.extra, duplas: res.duplas, duplasTier: res.duplasTier,
               dissolved: res.dissolved, monarch: res.monarch, repfill: res.repfill, placed: res.placed,
               wlClean: res.wlClean, promoted:promoted.length, recusas, tournament: b.clean };
      });
    }); break; } catch (error) {
      if (_tentativa === 2 || Number(error && error.code) !== 3 ||
          !/Transaction is invalid or closed/i.test(String(error && error.message || ''))) throw error;
    }
    }
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    console.error(`integrateLateEntries EXPLODIU no torneio ${tId} (uid ${uid}):`, e && e.stack || e);
    throw new HttpsError('internal', 'Falha na integração de tardios: ' + String((e && e.message) || e).slice(0, 300));
  }

  console.log(`integrateLateEntries v${CF_VERSION}: ${tId} por ${uid} — changed=${out.changed}` +
    (out.changed ? ` extra=${out.extra||0} duplas=${out.duplas||0}(tier${out.duplasTier||0}) dissolved=${out.dissolved||0} monarch=${out.monarch||0}` : ''));
  return out;
});

// ─── FORMAR dupla na LISTA DE ESPERA + INTEGRAR, atômico (CF-only) ──────────
// O cliente só dispara (key1/key2 = uid||manualParticipantId||nome legado dos 2 avulsos); a CF forma a dupla _lateJoin,
// marca presença, integra na chave e persiste — tudo numa transação. Devolve o doc pro cliente
// refletir SEM reload. Espelha integrateLateEntries (authz + txn + write-boundary).
exports.formLatePair = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const email = request.auth && request.auth.token && request.auth.token.email;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  const key1 = String((request.data && request.data.key1) || '').trim();
  const key2 = String((request.data && request.data.key2) || '').trim();
  if (!tId || !key1 || !key2) throw new HttpsError('invalid-argument', 'tournamentId, key1 e key2 são obrigatórios.');
  if (typeof formLatePairFn !== 'function' || !drawWindow) throw _drawFail('internal', 'Motor indisponível.', { tId });

  const ref = db.collection('tournaments').doc(tId);
  const pre = await ref.get();
  if (!pre.exists) throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
  if (!_isTournamentAdmin(pre.data(), uid)) throw _drawFail('permission-denied', 'Só o organizador ou co-organizador forma duplas.', { tId, uid });
  await _preloadDrawNames(pre.data());

  let out;
  try {
    /* ⛔ INSTANTE ESTÁVEL DA OPERAÇÃO — calculado UMA VEZ, FORA do callback.
     * O Firestore RE-EXECUTA o callback no retry; um `new Date()` lá dentro faria
     * cada tentativa produzir espelho e plano diferentes. */
    const _agoraIsoTx = new Date().toISOString();
    out = await db.runTransaction(async (tx) => {
      const t = await _leTorneio(tx, ref, tId);
      if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
      if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Sem permissão (doc fresco).', { tId, uid });
      if (t.canonicalRegistrationMigration?.fingerprint) throw new HttpsError('failed-precondition', 'Atualize o aplicativo para formar duplas na espera canônica.');
      const _tAntes = _antesDoMotor(t);
      _hidrataGrupos(t, 'formLatePair', tId);
      const res = formLatePairFn(t, { key1: key1, key2: key2, nowTs: Date.now() });
      if (!res || !res.ok) throw _drawFail('failed-precondition', (res && res.reason) || 'form-failed', { tId });
      const b = _gravaTorneio(tx, ref, t, _tAntes, { agoraIso: _agoraIsoTx });
      return { ok: true, formed: res.formed, integrated: res.integrated, tournament: b.clean };
    });
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    console.error(`formLatePair EXPLODIU ${tId} (uid ${uid}):`, e && e.stack || e);
    throw new HttpsError('internal', 'Falha ao formar dupla: ' + String((e && e.message) || e).slice(0, 300));
  }
  console.log(`formLatePair v${CF_VERSION}: ${tId} por ${uid} — ${out.formed} · integrated.changed=${out.integrated && out.integrated.changed}`);
  return out;
});

// ─── DESFAZER dupla da LISTA DE ESPERA, atômico (CF-only) ──────────────────
exports.splitLatePair = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const email = request.auth && request.auth.token && request.auth.token.email;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  const id1 = String((request.data && request.data.id1) || '').trim();
  const id2 = (request.data && request.data.id2 != null) ? String(request.data.id2).trim() : '';
  if (!tId || !id1) throw new HttpsError('invalid-argument', 'tournamentId e id1 são obrigatórios.');
  if (typeof splitLatePairFn !== 'function' || !drawWindow) throw _drawFail('internal', 'Motor indisponível.', { tId });

  const ref = db.collection('tournaments').doc(tId);
  const pre = await ref.get();
  if (!pre.exists) throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
  if (!_isTournamentAdmin(pre.data(), uid)) throw _drawFail('permission-denied', 'Só o organizador ou co-organizador desfaz duplas.', { tId, uid });
  await _preloadDrawNames(pre.data());

  let out;
  try {
    /* ⛔ INSTANTE ESTÁVEL DA OPERAÇÃO — calculado UMA VEZ, FORA do callback.
     * O Firestore RE-EXECUTA o callback no retry; um `new Date()` lá dentro faria
     * cada tentativa produzir espelho e plano diferentes. */
    const _agoraIsoTx = new Date().toISOString();
    out = await db.runTransaction(async (tx) => {
      const t = await _leTorneio(tx, ref, tId);
      if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
      if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Sem permissão (doc fresco).', { tId, uid });
      if (t.canonicalRegistrationMigration?.fingerprint) throw new HttpsError('failed-precondition', 'Atualize o aplicativo para desfazer duplas na espera canônica.');
      const _tAntes = _antesDoMotor(t);
      _hidrataGrupos(t, 'splitLatePair', tId);
      const res = splitLatePairFn(t, { id1: id1, id2: id2 });
      if (!res || !res.ok) throw _drawFail('failed-precondition', (res && res.reason) || 'split-failed', { tId });
      const b = _gravaTorneio(tx, ref, t, _tAntes, { agoraIso: _agoraIsoTx });
      return { ok: true, split: res.split, tournament: b.clean };
    });
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    console.error(`splitLatePair EXPLODIU ${tId} (uid ${uid}):`, e && e.stack || e);
    throw new HttpsError('internal', 'Falha ao desfazer dupla: ' + String((e && e.message) || e).slice(0, 300));
  }
  console.log(`splitLatePair v${CF_VERSION}: ${tId} por ${uid} — ${out.split}`);
  return out;
});

// ─── FECHO de rodada no servidor (Suíço-pow2, Opção B) ──────────────────────
// O cliente DISPARA ao salvar o último placar da rodada; a mutação (gera a próxima rodada
// Suíço / marca a classificatória completa) + a persistência rodam AQUI, com as MESMAS funções
// vendoradas que o cliente rodava. Espelha drawRound/integrateLateEntries (authz + txn sobre o
// doc FRESCO + closeRoundCore + _applyWriteBoundary + tx.set clobber-free). Guards de
// concorrência (stale-round/already-closed/round-incomplete) → NÃO grava, devolve o motivo
// (outro fechou primeiro / echo). AUTHZ = PARTICIPANTE (o fecho é disparado por quem salva o
// placar, num resultEntry='players' pode ser participante) — difere do drawRound (admin-only).
// Ver project_draw_canonization_cf_phase23_deferred / project_concurrency_safe_saves.

// ─── applyMatchResult (v1.7): QUEM pode lançar o placar, decidido no SERVIDOR ───────
// O cliente segue INTERPRETANDO o placar (GSM/tie-break/sets pela config do torneio) e
// manda o `payload` pronto — o que muda é que a AUTORIZAÇÃO deixa de morar só no
// navegador: resultEntry POR FASE, o lado do jogador por uid e a fase da negociação
// (proposta → contraproposta → disputa) passam a ser checados aqui, sobre o doc FRESCO.
//
// AUTHZ = PARTICIPANTE ou ADMIN (igual closeRound, diferente do drawRound que é admin-only):
// num resultEntry='players' quem lança é jogador. Quem decide de fato é o result-core.
//
// A autoridade é exclusiva da Function: as Firestore Rules recusam escrita do
// cliente tanto no jogo quanto no resultado. O app não tem queda que reaplique
// placar localmente; sem confirmação do servidor o resultado não é lançado.
/* ── O MIOLO DO LANÇAMENTO DE PLACAR, EM UM LUGAR SÓ ───────────────────────────────
 * Duas portas chegam aqui: a CHAMADA direta (`applyMatchResult`, quando há sinal) e a
 * FILA (`applyQueuedResult`, quando não havia). ⛔ Elas NÃO podem ter cada uma a sua
 * aplicação — divergir é exatamente o problema que a fila existe pra resolver, e a ordem
 * do dono é clara: _"imagina diferentes clientes com diferentes versões... de forma
 * alguma. tudo na cf"_. Duas versões DENTRO da CF seria o mesmo defeito, um andar acima.
 * Devolve { ok, outcome, tournament } ou { ok:false, reason } — recusa é resposta
 * legítima ("o outro time já lançou"), não falha de infra.
 */
async function _aplicaPlacarNaTransacao(db, tId, matchId, payload, ator, logMessage, sandbox, operationId,
  enforceClientProtocol = false, clientOperationId = operationId, offline = null, onlinePermit = null) {
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId);
  const receipt = operationId == null ? null : _operationReceipt.prepare({ operationId,
    actorUid: ator.uid, parentPath: ref.path, kind: offline ? 'offline-score' : 'score', target: matchId,
    action: String((payload && payload.action) || ''),
    payload: offline ? offline.envelope : { payload, logMessage: String(logMessage || '') } });
  const receiptRef = receipt ? ref.collection('operationReceipts').doc(receipt.id) : null;
  // Recibo independente do documento do torneio. O id nasce fora do callback porque a
  // transação pode repetir; assim uma repetição não cria dois fatos de auditoria.
  const auditRef = ref.collection('scoreAudit').doc();
  // A entrega de aviso nasce no MESMO commit do placar. O navegador não é uma
  // fonte confiável para esse fato: ele pode ainda ter o card anterior na memória
  // (o incidente Fabio/Priscila, que enviou `?` apesar de 6-2, 6-2 já estar no
  // servidor). O gatilho abaixo consome esta caixa de saída de forma idempotente.
  // Resultado pode ser corrigido logo em seguida. Para esse tipo de aviso a caixa
  // usa uma chave por jogo: a correção substitui o rascunho pendente, em vez de
  // produzir um segundo e-mail com o placar que deixou de existir.
  const notifOutboxRef = ref.collection('notificationOutbox').doc('score-final-' + _outboxDocIdPart(matchId));
  /* ⛔ INSTANTE ESTÁVEL DA OPERAÇÃO — calculado UMA VEZ, FORA do callback.
   * O Firestore RE-EXECUTA o callback no retry; um `new Date()` lá dentro faria
   * cada tentativa produzir espelho e plano diferentes. */
  const _agoraIsoTx = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), ator.uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) return { ok: false, reason: 'not-found' };
    if (enforceClientProtocol) await _operationProtocolGuard(tx, ref, clientOperationId);
    const _tAntes = _antesDoMotor(t);
    _enrichParticipantsFromProfiles(t);
    const _matchAntes = (typeof drawWindow._findMatch === 'function')
      ? _scoreAuditSnapshot(drawWindow._findMatch(t, matchId)) : null;
    // A aprovação consome pendingResult. Guardamos a proposta ANTES de o motor
    // removê-la para que a comunicação posterior não atribua o lançamento a quem
    // apenas confirmou (incidente do organizador identificado pelo e-mail).
    const _pendingAntes = (typeof drawWindow._findMatch === 'function')
      ? (() => { const m = drawWindow._findMatch(t, matchId); return m && m.pendingResult ? JSON.parse(JSON.stringify(m.pendingResult)) : null; })()
      : null;
    // Re-checa sobre o doc FRESCO (acesso pode ter mudado entre o read e a txn).
    if ((!sandbox && !_isTournamentParticipant(t, ator.uid) && !_isTournamentAdmin(t, ator.uid) && !_isConfirmedTournamentReferee(t, ator.uid)) ||
        (sandbox && !_isTournamentAdmin(t, ator.uid))) {
      return { ok: false, reason: 'permission-denied' };
    }
    let offlineSession = null;
    if (offline) {
      offlineSession = await _contingency.authorizeReplay(tx, db, tId, t, ator.uid,
        offline.envelope, offline.proofHash, HttpsError);
    } else if (!sandbox) {
      await _contingency.authorizeOnlineMutation(tx,db,ref,t,ator.uid,onlinePermit,HttpsError);
    }
    if (receiptRef) {
      const existing = await tx.get(receiptRef);
      if (offline && _contingency.classifyReplay(offlineSession.cursor, offline.envelope,
          existing.data(), receipt, HttpsError) === 'replay') return _operationReceipt.replay(existing.data());
      if (existing.exists) {
        if (!_operationReceipt.matches(existing.data(), receipt)) throw _drawFail('failed-precondition', 'operationId já pertence a outra ação.', { tId, matchId });
        return _operationReceipt.replay(existing.data());
      }
    }
    // Clientes antigos ainda podem mostrar Simular após o teste ser desligado.
    // As duas rotas de placar (chamada e fila) passam por esta transação.
    if (/^Resultado simulado (?:na quadra: jogo |no modo de teste)/.test(String(logMessage || '')) &&
        t.testModeEnabled !== true) {
      return { ok: false, reason: 'test-mode-disabled' };
    }
    // Read before any transaction write. A result closes the temporary release
    // marker atomically, preventing a stale restore from reoccupying the court.
    const _courtStateRef = ref.collection('courtState').doc('main');
    const _courtState = await tx.get(_courtStateRef);
    const _courtStateData = _courtState.exists ? _courtState.data() || {} : {};
    _hidrataGrupos(t, 'aplicaPlacarNaTransacao', tId);
    const _courtSourceBefore = typeof drawWindow._findMatch === 'function'
      ? drawWindow._findMatch(t, matchId) : null;
    if (offline) {
      const lineup = drawWindow._woMatchLineup(_courtSourceBefore);
      const current = _contingency.protocol.projectPrecondition(_courtSourceBefore, lineup);
      if (!current || t.status === 'finished' ||
          JSON.stringify(current) !== JSON.stringify(offline.envelope.precondition)) {
        throw new HttpsError('aborted', 'O jogo mudou. Confira o placar salvo antes de sincronizar.',
          { reason:'match-conflict', matchId });
      }
    }
    if (t.phaseBracketPlanVersion !== 1 && t.scheduleWindow && t.scheduleWindow.interleavedPlan && _courtSourceBefore &&
        Number(_courtSourceBefore.phaseIndex || 0) === 0 &&
        t.phaseCategoryMaterialized && t.phaseCategoryMaterialized[String(_courtSourceBefore.category || '')]) {
      return { ok:false, reason:'category-bracket-already-published',
        message:'A eliminatória desta categoria já foi publicada. Corrija a chave antes de reabrir a classificatória.' };
    }
    const _occupiedCourtBefore = _courtSourceBefore && _courtSourceBefore.court &&
      (_courtSourceBefore.courtCalledAt || _courtSourceBefore.startedAt) && !_courtStateData.released?.[String(matchId)] &&
      !_courtOccupancy.isFinished(_courtSourceBefore)
      ? String(_courtSourceBefore.court || '') : '';
    const _courtSeriesEligible = _courtSourceBefore && _courtSourceBefore.isMonarch === true &&
      _courtSourceBefore.court && _courtSourceBefore.courtCalledAt &&
      !_courtOccupancy.isFinished(_courtSourceBefore);
    const _releasedCourts = _courtStateData.released && typeof _courtStateData.released === 'object'
      ? _courtStateData.released : {};
    if (_phasePendingDecision.isFrozenMatch(t, matchId)) {
      return { ok: false, reason: 'phase-seeding-frozen',
        message: 'Este jogo ficou pendente quando a organização congelou a ordem da classificação para avançar a fase.' };
    }
    if (typeof assertSurplusMatchMayStartFn !== 'function') {
      throw _drawFail('internal', 'Trava da folga indisponível.', { tId, matchId });
    }
    // Desfazer um resultado é o caminho de reparo de uma chave antiga; a trava
    // vale para iniciar/confirmar jogo, não para retirar um placar já lançado.
    const _desfazResultado = ['reset-match', 'reopen-result', 'revert-wo'].includes(String((payload && payload.action) || ''));
    try { if (!_desfazResultado) assertSurplusMatchMayStartFn(t, matchId); }
    catch (e) { throw _drawFail('failed-precondition', (e && e.message) || 'Folga ainda pendente.', { tId, matchId }); }
    const res = applyResultFn(t, {
      matchId: matchId, payload: payload, actor: { uid: ator.uid, email: ator.email || '', name: ator.name || '' },
      logMessage: logMessage, now: Date.parse(_agoraIsoTx)
    });
    if (!res || !res.ok) return { ok: false, reason: (res && res.reason) || 'apply-failed' };
    const _courtAdvance = _courtSeriesEligible && res.outcome === 'applied' &&
      typeof drawWindow._collectAllMatches === 'function'
      ? _monarchCourtSeries.advance(t, drawWindow._findMatch(t, matchId),
        drawWindow._collectAllMatches(t), _agoraIsoTx, _courtOccupancy, _matchTiming, _releasedCourts)
      : null;
    if (res.outcome === 'applied' && typeof drawWindow._collectAllMatches === 'function') {
      _monarchCourtSeries.estimateAfterFinalResult(t, drawWindow._findMatch(t, matchId),
        drawWindow._collectAllMatches(t), _agoraIsoTx, _matchTiming, _courtOccupancy);
    }
    const _blockCourtMap = _courtStateData.blockCourt && typeof _courtStateData.blockCourt === 'object'
      ? _courtStateData.blockCourt : {};
    const _needsCourtCleanup = Object.prototype.hasOwnProperty.call(_releasedCourts, String(matchId)) ||
      Object.prototype.hasOwnProperty.call(_blockCourtMap, String(matchId));
    const _freedByResult = _occupiedCourtBefore && _courtOccupancy.isFinished(drawWindow._findMatch(t,matchId));
    if (_courtAdvance || _needsCourtCleanup || _freedByResult) {
      const _courtPatch = { revision: FieldValue.increment(1) };
      if (_freedByResult) _courtPatch.lastReleasedByCourt=Object.assign({},_courtStateData.lastReleasedByCourt || {},
        {[_occupiedCourtBefore]:{matchId:String(matchId),releasedAt:_agoraIsoTx}});
      if (_needsCourtCleanup) {
        const _nextReleased = Object.assign({}, _releasedCourts);
        const _nextBlockCourt = Object.assign({}, _blockCourtMap);
        delete _nextReleased[String(matchId)]; delete _nextBlockCourt[String(matchId)];
        _courtPatch.released = _nextReleased;
        _courtPatch.blockCourt = _nextBlockCourt;
      }
      tx.set(_courtStateRef, _courtPatch, { merge: true });
    }
    const _tieBeforeResult = {
      decisions: t.phaseTieDecisions && JSON.parse(JSON.stringify(t.phaseTieDecisions)),
      suffix: t.phaseTieNextSuffix && JSON.parse(JSON.stringify(t.phaseTieNextSuffix)),
      history: t.history && JSON.parse(JSON.stringify(t.history))
    };
    try { _refreshAutomaticPhaseTies(t, matchId, _agoraIsoTx); }
    catch (err) {
      if (_tieBeforeResult.decisions) t.phaseTieDecisions = _tieBeforeResult.decisions;
      else delete t.phaseTieDecisions;
      if (_tieBeforeResult.suffix) t.phaseTieNextSuffix = _tieBeforeResult.suffix;
      else delete t.phaseTieNextSuffix;
      if (_tieBeforeResult.history) t.history = _tieBeforeResult.history;
      else delete t.history;
      t.phaseTieAutoError = { phaseIndex: Number(t.currentPhaseIndex || 0),
        message: String(err && err.message || err).slice(0, 240), at: _agoraIsoTx };
      console.error('Desempate automático pendente após placar confirmado', { tId, matchId,
        error: String(err && err.message || err) });
    }
    if (t.scheduleWindow?.interleavedPlan?.schema===2 && _courtSourceBefore?.bracket==='grand' && !_courtSourceBefore.isExtra)
      _applyProjectedSchedule(t);
    if (t.scheduleWindow && t.scheduleWindow.interleavedPlan && _courtSourceBefore &&
        Number(_courtSourceBefore.phaseIndex || 0) === 0) {
      _materializeInterleavedReadyCategories(t, tId, _agoraIsoTx);
    }
    if (t.rulesContractVersion >= 2 && (t.status === 'finished' || t.titleAwards)) {
      const titleResolver = drawWindow && drawWindow.ScoreplaceTournamentTitles;
      if (!titleResolver || typeof titleResolver.resolve !== 'function') {
        throw new HttpsError('internal', 'Resolvedor de títulos indisponível.');
      }
      const titleResult = titleResolver.resolve(t, {
        engine: drawWindow._phasesEngine,
        teamCore: drawWindow.ScoreplaceTeamCompetition,
        standings: drawWindow._computeStandings
      });
      if (titleResult.ok && t.status === 'finished') {
        t.titleAwards = titleResult.titles.map(title => Object.assign({ rulesContractVersion: 2 }, title));
        t.titleAwardsAt = _agoraIsoTx;
      } else if (!titleResult.ok && t.titleAwards) {
        delete t.titleAwards; delete t.titleAwardsAt;
        if (t.status === 'finished') { t.status = 'active'; delete t.finishedAt; }
      }
    }
    _reconcileSurplusBeforeWrite(t, tId, _tAntes);
    // A cobrança do sorteio não se aplica à gravação de um placar. O motor acima
    // já validou o jogo e a autorização sobre o estado fresco do torneio.
    const b = _gravaTorneio(tx, ref, t, _tAntes, {
      agoraIso: _agoraIsoTx,
      scoreWrite: true,
      preDrawRehearsalWaiver: ator.uid === _rehearsal.OWNER_UID && _tAntes.creatorUid === ator.uid
    }); // clobber-free; divide se o marcador mandar
    // O mesmo commit do placar contém o antes/depois. Diferentemente do histórico de
    // interface, este recibo não depende de um cliente chegar ao fim da operação e não é
    // reescrito quando o espelho ou o documento principal forem podados.
    tx.set(auditRef, {
      schema: 1,
      kind: 'score-write',
      tournamentId: tId,
      matchId: matchId,
      actorUid: String(ator.uid || ''),
      actorEmail: String(ator.email || ''),
      outcome: res.outcome || 'applied',
      at: _agoraIsoTx,
      before: _matchAntes,
      after: (typeof drawWindow._findMatch === 'function')
        ? _scoreAuditSnapshot(drawWindow._findMatch(t, matchId)) : null,
      payload: _scoreAuditPayload(payload),
      logMessage: String(logMessage || '')
    });
    const _matchDepois = (typeof drawWindow._findMatch === 'function')
      ? drawWindow._findMatch(t, matchId) : null;
    // A transação já conhece o jogo canônico. Devolva seus campos de resultado
    // para que o card confirme o placar sem uma segunda viagem ao Firestore.
    // Recibos antigos podem não conter este recorte; o cliente mantém a releitura.
    const _matchResult = _matchDepois ? { matchId: String(matchId) } : null;
    if (_matchResult) {
      ['scoreP1', 'scoreP2', 'winner', 'winnerUid', 'winnerUids', 'draw', 'sets',
        'setsWonP1', 'setsWonP2', 'totalGamesP1', 'totalGamesP2', 'fixedSet',
        'resultAt', 'updatedAt', 'startedAt', 'pendingResult', 'wo', 'woAbsent',
        'woAbsentSide', 'confirmedAt'].forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(_matchDepois, key)) _matchResult[key] = _matchDepois[key];
      });
    }
    // Histórico de torneio é lido do jogo físico. A transação não cria uma
    // segunda cópia de placar em users/{uid}/matchHistory.
    const _notif = sandbox ? null : _scoreNotificationEvent(t, _matchDepois, res.outcome, ator, _agoraIsoTx, {
      action: payload && payload.action,
      pendingBefore: _pendingAntes,
      liveNames: ator.liveNames || {}
    });
    const _transitionNotif = sandbox ? null : res.outcome === 'disputed'
      ? _disputeNotificationEvent(t, _matchDepois, ator, _agoraIsoTx)
      : (res.outcome === 'match-reset' || res.outcome === 'result-reopened' || res.outcome === 'wo-reverted')
        ? _matchReopenedNotificationEvent(t, _matchDepois, res.outcome, ator, _agoraIsoTx) : null;
    if (_notif) {
      const _proposalWaitMs = _notif.type === 'match-pending-approval'
        ? PENDING_SCORE_APPROVAL_MS : SCORE_NOTIFICATION_CONSOLIDATION_MS;
      tx.set(notifOutboxRef, Object.assign({}, _notif, {
        // Cada gravação ganha revisão nova. O entregador só envia se esta revisão
        // continuar atual depois da janela; uma revisão anterior simplesmente morre.
        consolidationRevision: auditRef.id,
        consolidateAfterMs: Date.parse(_agoraIsoTx) + _proposalWaitMs,
        dispatchStatus: 'pending'
      }), { merge: true });
    } else if (_transitionNotif) {
      // Disputa/reabertura não carregam placar consolidado e permanecem eventos
      // próprios, com id do recibo para não colidir com o próximo resultado.
      tx.set(ref.collection('notificationOutbox').doc(auditRef.id), _transitionNotif);
    }
    if (receiptRef) {
      const response = { ok: true, outcome: res.outcome, courtAdvance: _courtAdvance };
      const document = _operationReceipt.document(receipt, response, Date.parse(_agoraIsoTx));
      if (offline) {
        const { sessionId, deviceId, seq, operationId } = offline.envelope;
        document.contingency = { sessionId, deviceId, seq, operationId };
        delete document.expireAt;
        tx.update(offlineSession.ref, { cursor:seq });
      }
      tx.create(receiptRef, document);
    }
    return { ok: true, outcome: res.outcome, tournament: b.clean, matchResult: _matchResult,
      courtAdvance: _courtAdvance };
  });
}

// ─── Caixa de saída canônica de placar ──────────────────────────────────────
// Um resultado só vira comunicação quando há sets completos e válidos. Nunca
// substituímos dado ausente por "?": melhor não comunicar do que avisar um
// placar inexistente. O recibo scoreAudit acima continua registrando o fato para
// investigação, inclusive nesses casos anômalos.
function _notificationScoreboard(m, pending) {
  const source = pending ? (m && m.pendingResult) : m;
  if (!m || !source || !Array.isArray(source.sets) || !source.sets.length) return null;
  const sets = source.sets.map((s, i) => {
    const p1 = s && s.gamesP1, p2 = s && s.gamesP2;
    if (!Number.isFinite(p1) || !Number.isFinite(p2)) return null;
    return { label: s.superTiebreak ? 'STB' : ('Set ' + (i + 1)), p1, p2, superTiebreak: !!s.superTiebreak };
  });
  if (sets.some(s => !s)) return null;
  return { p1: String(m.p1 || ''), p2: String(m.p2 || ''), winner: String(source.winner || ''), sets };
}

function _scoreNotificationRecipients(t, m, pending) {
  const all = new Set();
  const p1 = _slotUidsOf(m, 'p1'), p2 = _slotUidsOf(m, 'p2');
  if (pending) {
    const proposer = String((m.pendingResult && m.pendingResult.proposedBy) || '');
    const proposerOnP1 = proposer && p1.indexOf(proposer) !== -1;
    const proposerOnP2 = proposer && p2.indexOf(proposer) !== -1;
    // O outro time confirma; o próprio time já conhece o que lançou.
    (proposerOnP1 ? p2 : proposerOnP2 ? p1 : []).forEach(uid => all.add(uid));
  } else {
    p1.concat(p2).forEach(uid => all.add(uid));
  }
  // Organizador e co-organizadores recebem sempre o acompanhamento oficial.
  if (t && t.creatorUid) all.add(String(t.creatorUid));
  (t && Array.isArray(t.adminUids) ? t.adminUids : []).forEach(uid => { if (uid) all.add(String(uid)); });
  return Array.from(all);
}

function _notificationPersonName(value, fallback) {
  const name = String(value || '').trim();
  // E-mail é identificador técnico, nunca autoria para participantes. Dados
  // históricos ainda podem carregá-lo em proposedByName; nesse caso preferimos
  // o papel compreensível a repetir um endereço no toast ou e-mail.
  return name && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(name) ? name : fallback;
}

function _scoreNotificationEvent(t, m, outcome, actor, at, context) {
  if (t && (t.testModeEnabled === true || t.notificationsMuted === true || _rehearsal.enrollmentFrozen(t))) return null;
  // Disputa nunca é confirmação: mesmo que o jogo conserve sets de um placar
  // anterior, só a notificação própria da transição pode sair da transação.
  if (!m || outcome === 'in-progress' || outcome === 'disputed') return null;
  const ctx = context || {};
  /* Lançamento direto e correção são passos de trabalho do placar e não geram
   * aviso. A proposta só vira aviso se continuar pendente por uma hora; nesse
   * caso o agendador a libera. A confirmação é comunicada após consolidar. */
  const isPending = outcome === 'pending' && !!m.pendingResult;
  const isApproval = outcome === 'applied' && ctx.action === 'approve-pending' && !!ctx.pendingBefore;
  if (!isPending && !isApproval) return null;
  const pending = isPending;
  const proposal = pending ? m.pendingResult : ctx.pendingBefore;
  const scoreboard = _notificationScoreboard(m, pending);
  if (!scoreboard || !scoreboard.p1 || !scoreboard.p2) return null;
  const compact = (side) => scoreboard.sets.map(s => String(s[side])).join(' ');
  /* ⛔ "JOGADOR LANÇOU:" — O AVISO NÃO DIZIA O NOME DE NINGUÉM.
   *
   * Relato do dono (13/set/2026, e-mail do Confra): _"as notificacoes estao todas assim:
   * jogador lancou. e numa delas eu lancei como organizador. o certo seria dizer o nome de
   * quem lançou com (org.) quando foi na qualidade de organizador."_
   *
   * ⛔ A CAUSA: o nome saía SÓ da PROPOSTA (`proposal.proposedBy` / `proposedByName`). Quando
   * o organizador lança direto — sem etapa de aprovação, que é o caminho dele — não existe
   * proposta: `proposal` é nulo, `proposerUid` vira '', `liveNames['']` é `undefined`, e o
   * texto caía no literal `'Jogador'`. Ou seja, o caso mais comum do organizador era
   * justamente o que perdia a autoria.
   *
   * ⭐ QUEM LANÇOU É A PROPOSTA **OU O ATOR**. Sem proposta, quem age É quem lançou — o dado
   * sempre esteve em `actor`, e ninguém perguntava.
   *
   * ⭐ E O PAPEL VAI JUNTO: `(org.)` quando quem lançou é organizador ou co-organizador. O
   * dono precisa distinguir "um jogador lançou o placar do jogo dele" de "a organização
   * lançou por eles" — são responsabilidades diferentes sobre o mesmo número. */
  const proposerUid = String((proposal && proposal.proposedBy) || '');
  const autorUid = proposerUid || String((actor && actor.uid) || '');
  const autorEhOrg = _isTournamentAdmin(t, autorUid);
  const liveProposerName = (ctx.liveNames && ctx.liveNames[autorUid]) || (actor && actor.name);
  const proposerBase = _notificationPersonName(
    proposal && proposal.proposedByName,
    _notificationPersonName(liveProposerName, autorEhOrg ? 'Organizador' : 'Jogador')
  );
  /* ⚠️ Sem sufixo duplo: quando nem o nome resolveu, o rótulo já É "Organizador" — somar
   * "(org.)" ali daria "Organizador (org.)". */
  const proposerName = (autorEhOrg && proposerBase !== 'Organizador')
    ? proposerBase + ' (org.)'
    : proposerBase;
  const actorEhOrg = _isTournamentAdmin(t, actor && actor.uid);
  const actorFallback = actorEhOrg ? 'Organizador' : 'Jogador';
  const confirmerBase = _notificationPersonName(actor && actor.name, actorFallback);
  const confirmerName = (actorEhOrg && confirmerBase !== 'Organizador')
    ? confirmerBase + ' (org.)'
    : confirmerBase;
  const authorName = pending ? proposerName : confirmerName;
  const type = pending ? 'match-pending-approval' : 'result';
  const messagePrefix = pending
    ? proposerName + ' lançou um resultado que ainda precisa de confirmação:'
    : confirmerName + ' confirmou o resultado lançado por ' + proposerName + ':';
  return {
    schema: 1,
    kind: 'score-notification',
    type,
    title: pending ? '⏳ Resultado aguardando confirmação' : '✅ Resultado confirmado',
    message: messagePrefix + '\n' + scoreboard.p1 + ' ' + compact('p1') + '\nvs\n' + scoreboard.p2 + ' ' + compact('p2'),
    tournamentId: String(t.id || ''),
    tournamentName: String(t.name || ''),
    matchId: String(m.id || ''),
    fromUid: String((pending ? proposerUid : actor && actor.uid) || ''),
    fromName: authorName,
    level: 'fundamental',
    /* ⛔ FUNDAMENTAL É SÓ PARA QUEM JOGA AQUELE JOGO. Ordem do dono (12/set/2026): _"essas
     * notificações de placar só são fundamentais se for o placar de jogo no qual participa;
     * caso contrário é só importante"_. O nível ia igual para TODO destinatário — inclusive
     * para o organizador, que recebe o acompanhamento de dezenas de jogos por dia. Quem sabe
     * quem joga é o JOGO, então os uids dos dois lados viajam no item e a entrega decide por
     * pessoa (ver `deliverScoreNotification`). */
    matchUids: _slotUidsOf(m, 'p1').concat(_slotUidsOf(m, 'p2')).map(String),
    scoreboard,
    recipients: _scoreNotificationRecipients(t, m, pending),
    createdAt: at,
    createdAtMs: Date.parse(at),
    dispatchStatus: 'pending'
  };
}

// Contestação não tem novo placar para comunicar; ela é uma transição do fluxo. Ainda
// assim o aviso nasce junto com a mudança canônica, nunca do navegador que apertou o botão.
function _disputeNotificationEvent(t, m, actor, at) {
  if (!t || !m || t.testModeEnabled === true || t.notificationsMuted === true || _rehearsal.enrollmentFrozen(t)) return null;
  const recipients = new Set();
  if (t.creatorUid) recipients.add(String(t.creatorUid));
  (Array.isArray(t.adminUids) ? t.adminUids : []).forEach(uid => { if (uid) recipients.add(String(uid)); });
  const who = String((m.pendingResult && m.pendingResult.disputedByName) || actor.name || 'Alguém');
  return {
    schema: 1,
    kind: 'score-notification',
    type: 'match-disputed',
    title: '🚨 Resultado em disputa',
    message: String(m.p1 || '') + ' vs ' + String(m.p2 || '') + ' — contestado por ' + who + '. Intervenha para resolver.',
    tournamentId: String(t.id || ''),
    tournamentName: String(t.name || ''),
    matchId: String(m.id || ''),
    fromUid: String(actor.uid || ''),
    fromName: who,
    level: 'fundamental',
    recipients: Array.from(recipients),
    createdAt: at,
    createdAtMs: Date.parse(at),
    dispatchStatus: 'pending'
  };
}

// Reabertura é uma transição, não um resultado: nasce no mesmo commit que limpa o
// placar e nunca no telefone do organizador. Assim participantes recebem o aviso mesmo
// quando o browser fecha logo depois de apertar o botão.
function _matchReopenedNotificationEvent(t, m, outcome, actor, at) {
  if (!t || !m || t.testModeEnabled === true || t.notificationsMuted === true || _rehearsal.enrollmentFrozen(t)) return null;
  const recipients = new Set(_slotUidsOf(m, 'p1').concat(_slotUidsOf(m, 'p2')));
  if (t.creatorUid) recipients.add(String(t.creatorUid));
  (Array.isArray(t.adminUids) ? t.adminUids : []).forEach(uid => { if (uid) recipients.add(String(uid)); });
  const isWo = outcome === 'wo-reverted';
  const title = isWo ? '↩️ W.O. revertido pelo organizador' : '🔄 Partida reaberta pelo organizador';
  const suffix = isWo
    ? 'o organizador desfez o W.O. A partida está reaberta e deve ser jogada.'
    : 'o organizador zerou o placar. A partida deve ser jogada novamente.';
  return {
    schema: 1, kind: 'score-notification', type: isWo ? 'wo-reverted' : 'match-reset', title,
    message: String(m.p1 || '') + ' vs ' + String(m.p2 || '') + ' — ' + suffix,
    tournamentId: String(t.id || ''), tournamentName: String(t.name || ''), matchId: String(m.id || ''),
    fromUid: String(actor.uid || ''), fromName: String(actor.name || 'Organizador'),
    level: 'fundamental', recipients: Array.from(recipients), createdAt: at,
    createdAtMs: Date.parse(at), dispatchStatus: 'pending'
  };
}

function _outboxDocIdPart(v) {
  return String(v || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 500);
}

/*
 * Um jogo não "nasce" apenas na primeira gravação da chave: ele pode receber o
 * segundo lado depois do resultado anterior, de um W.O. ou de uma substituição.
 * Por isso este leitor sempre vê o torneio já montado e tenta criar recibos com
 * chave determinística. `create()` é a trava: outra invocação pode reexaminar o
 * mesmo jogo, mas jamais gera uma segunda mensagem para o mesmo UID.
 */
async function _criarOutboxDeJogoLiberado(tournamentId, tournament, specs, nowMs) {
  const at = new Date(nowMs || Date.now()).toISOString();
  for (const spec of specs || []) {
    if (!spec || !spec.eventId || !spec.recipientUid) continue;
    const ref = db.collection('tournaments').doc(String(tournamentId)).collection('notificationOutbox')
      .doc(_outboxDocIdPart(spec.eventId));
    const item = {
      schema: 1,
      kind: 'tournament-notification',
      type: spec.type,
      title: spec.title,
      message: spec.message,
      tournamentId: String(tournamentId),
      tournamentName: String((tournament && tournament.name) || ''),
      matchId: String(spec.matchId || ''),
      matchUids: Array.isArray(spec.matchUids) ? spec.matchUids.map(String) : [],
      recipients: [String(spec.recipientUid)],
      roundDeadlineAtMs: spec.deadlineMs || null,
      roundDeadlineLabel: spec.deadlineText || '',
      level: 'fundamental',
      ctaLabel: 'Ver jogo',
      ctaUrl: 'https://scoreplace.app/#tournaments/' + encodeURIComponent(String(tournamentId)),
      createdAt: at,
      createdAtMs: Date.parse(at),
      dispatchStatus: 'pending'
    };
    try {
      await ref.create(item);
    } catch (error) {
      // 6 / already-exists é o recibo que já garantiu a entrega deste jogo para este UID.
      if (!error || (error.code !== 6 && error.code !== 'already-exists')) {
        console.error('[match-ready] não criou outbox', tournamentId, spec.eventId, error && error.message);
      }
    }
  }
}

async function _notificarJogosProntosDoTorneio(tournamentId, rawTournament, includeDeadlineReminders) {
  if (!rawTournament || rawTournament.testModeEnabled === true || rawTournament.organizerOnly === true || !drawWindow || typeof drawWindow._collectAllMatches !== 'function') return;
  let tournament = rawTournament;
  const ref = db.collection('tournaments').doc(String(tournamentId));
  /* ⛔ A NOTIFICAÇÃO SEMPRE LÊ O TORNEIO MONTADO. O marcador legado pode faltar na
   * fotografia, mas os jogos canônicos continuam na subcoleção; usar o doc magro aqui
   * silenciaria precisamente os avisos de confrontos liberados. [[project_torneio_nasce_dividido]] */
  tournament = await _leTorneio(_TX_LEITURA, ref, String(tournamentId));
  if (!tournament || tournament.testModeEnabled === true || tournament.organizerOnly === true) return;
  const matches = drawWindow._collectAllMatches(tournament);
  const now = Date.now();
  const ready = _matchReadyNotifications.readySpecs(tournament, matches);
  await _criarOutboxDeJogoLiberado(tournamentId, tournament, ready, now);
  if (includeDeadlineReminders) {
    const reminders = _matchReadyNotifications.deadlineReminderSpecs(tournament, matches, now);
    await _criarOutboxDeJogoLiberado(tournamentId, tournament, reminders, now);
    // placar lançado e sem confirmação há 24h (e a cada 24h) — ordem do dono, 18/set/2026
    const pendentes = _matchReadyNotifications.pendingApprovalReminderSpecs(tournament, matches, now);
    await _criarOutboxDeJogoLiberado(tournamentId, tournament, pendentes, now);
  }
}

async function _rehearsalRootEventBlocked(event, tournamentId) {
  const before = event.data && event.data.before && event.data.before.exists ? event.data.before.data() : null;
  const after = event.data && event.data.after && event.data.after.exists ? event.data.after.data() : null;
  if (_rehearsal.locked(before) || _rehearsal.locked(after)) return true;
  if (_drawCheckpoint.locked(before) || _drawCheckpoint.locked(after)) return true;
  const eventMarker = (after && after.rehearsal) || (before && before.rehearsal);
  if (eventMarker && eventMarker.state === 'active') {
    const fresh = await db.collection('tournaments').doc(tournamentId).get();
    const current = fresh.exists ? fresh.data() : null;
    if (!current || !current.rehearsal || current.rehearsal.state !== 'active' ||
        current.rehearsal.epoch !== eventMarker.epoch) return true;
  }
  return false;
}

// Todo write no documento raiz é uma oportunidade para a chave ter preenchido o segundo
// lado de um confronto. O recibo por `jogo + uid` permite varrer todos os jogos sem
// depender de uma comparação frágil entre snapshots de torneios divididos.
exports.queueMatchReadyNotifications = onDocumentWritten(
  { document: 'tournaments/{tournamentId}', region: 'us-central1', memory: '512MiB', timeoutSeconds: 300 },
  async (event) => {
    const after = event.data && event.data.after;
    if (!after || !after.exists) return;
    const tournamentId = String(event.params && event.params.tournamentId || '');
    if (!tournamentId) return;
    if (await _rehearsalRootEventBlocked(event, tournamentId)) return;
    if (_rehearsal.marker && _rehearsal.marker(after.data() || {}) === 'active') return;
    try {
      await _notificarJogosProntosDoTorneio(tournamentId, after.data() || {}, false);
    } catch (error) {
      console.error('[match-ready] falhou ao examinar confronto liberado', tournamentId, error && error.stack || error);
    }
  }
);

// Cobrança de ORGANIZAÇÃO por torneio. Nenhum endpoint de assinatura Pro é
// reutilizado; os recibos e o webhook têm contrato próprio.
const _tournamentFeeService = require('./tournament-billing-service').makeService({
  db, HttpsError, FieldValue,
  stripe: () => new (require('stripe'))(_tournamentFeeStripeKey.value())
});
exports.getTournamentFeeStatus = onCall(_tournamentFeeService.status);
exports.simulateTournamentRegistrationFees = onCall(_tournamentFeeService.estimate);
exports.acceptTournamentFeeTerms = onCall(_tournamentFeeService.acceptTerms);
exports.setTournamentFeePerPerson = onCall(_tournamentFeeService.setFeePerPerson);
exports.prepareTournamentFee = onCall(_tournamentFeeService.prepare);
exports.reportTournamentFeePix = onCall(_tournamentFeeService.reportPix);
exports.rejectTournamentFeePixReport = onCall(_tournamentFeeService.rejectPixReport);
exports.listTournamentFeePixReports = onCall(_tournamentFeeService.listPixReports);
exports.getTournamentFinanceAdminStatus = onCall(_tournamentFeeService.financeAdminStatus);
exports.startTournamentFeeCheckout = onCall({ secrets:[_tournamentFeeStripeKey] }, _tournamentFeeService.checkout);
exports.cancelTournamentFeeCardAttempt = onCall({ secrets:[_tournamentFeeStripeKey] }, _tournamentFeeService.cancelCardAttempt);
exports.confirmTournamentFeePix = onCall(_tournamentFeeService.confirmPix);
exports.reconcileReversedTournamentFee = onCall({ secrets:[_tournamentFeeStripeKey] }, _tournamentFeeService.reconcileReversedTournamentFee);
// O webhook Stripe da taxa do torneio só será exportado quando o segredo
// específico estiver provisionado e o cartão homologado. Sem a porta de
// conciliação automática, cardCatalogReady mantém o cartão indisponível.

// Backfill de confrontos que já estavam definidos quando esta regra entrou no ar, e
// lembrete único para partidas pendentes a até sete dias do prazo da sua rodada. A mesma
// chave determinística torna cada execução idempotente; não há "reaviso" fora da janela.
exports.reconcileMatchReadyNotifications = onSchedule('every 15 minutes', async () => {
  const snapshot = await db.collection('tournaments').get();
  for (const doc of snapshot.docs) {
    try {
      await _notificarJogosProntosDoTorneio(doc.id, doc.data() || {}, true);
    } catch (error) {
      console.error('[match-ready] reconciliação falhou', doc.id, error && error.stack || error);
    }
  }
});

const SCORE_NOTIFICATION_CONSOLIDATION_MS = 60 * 1000;
const PENDING_SCORE_APPROVAL_MS = 60 * 60 * 1000;

function _sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));
}

function _matchRoundForScoreNotice(tournament, match) {
  if (!drawWindow || typeof drawWindow._matchRoundDisplayNum !== 'function') return null;
  const hasRoundIndex = Number.isInteger(match.roundIndex) && match.roundIndex >= 0;
  const hasRound = Number.isInteger(match.round) && match.round >= 0;
  if (!hasRoundIndex && !hasRound) return null;
  const round = drawWindow._matchRoundDisplayNum(tournament, match);
  return Number.isInteger(round) && round > 0 ? round : null;
}

async function _freshConsolidatedScoreNotification(tournamentId, item) {
  if (!item || item.kind !== 'score-notification' ||
      !['result', 'match-pending-approval'].includes(item.type)) return item;
  const ref = db.collection('tournaments').doc(String(tournamentId));
  const raw = await ref.get();
  if (!raw.exists) return null;
  const tournament = await _leTorneio(_TX_LEITURA, ref, String(tournamentId));
  const match = tournament && drawWindow && typeof drawWindow._findMatch === 'function'
    ? drawWindow._findMatch(tournament, String(item.matchId || '')) : null;
  if (!match) return null;
  const pending = item.type === 'match-pending-approval';
  // Uma aprovação ou reabertura durante a janela torna a proposta antiga obsoleta.
  if (pending ? !match.pendingResult : (!!match.pendingResult || (!match.winner && !match.draw))) return null;
  const scoreboard = _notificationScoreboard(match, pending);
  if (!scoreboard || !scoreboard.p1 || !scoreboard.p2) return null;
  const prefix = String(item.message || '').split('\n')[0] || 'Resultado atualizado:';
  const compact = side => scoreboard.sets.map(s => String(s[side])).join(' ');
  return Object.assign({}, item, {
    message: prefix + '\n' + scoreboard.p1 + ' ' + compact('p1') + '\nvs\n' + scoreboard.p2 + ' ' + compact('p2'),
    ...(!pending && item.consolidationRevision
      ? { matchRound: _matchRoundForScoreNotice(tournament, match) } : {}),
    scoreboard,
    matchUids: _slotUidsOf(match, 'p1').concat(_slotUidsOf(match, 'p2')).map(String),
    recipients: _scoreNotificationRecipients(tournament, match, pending)
  });
}

// Libera propostas somente depois de uma hora. A releitura canônica descarta a
// proposta se ela foi aprovada, contestada, corrigida ou reaberta nesse intervalo.
exports.releasePendingScoreApprovalNotifications = onSchedule('every 1 minutes', async () => {
  const due = await db.collectionGroup('notificationOutbox')
    .where('dispatchStatus', '==', 'pending')
    .limit(200)
    .get();
  const now = Date.now();
  for (const snap of due.docs) {
    const item = snap.data() || {};
    if (item.kind !== 'score-notification' || item.type !== 'match-pending-approval') continue;
    if (Number(item.consolidateAfterMs || 0) > now) continue;
    const tournamentId = String((snap.ref.parent.parent && snap.ref.parent.parent.id) || item.tournamentId || '');
    const fresh = await _freshConsolidatedScoreNotification(tournamentId, item);
    if (!fresh || fresh.type !== 'match-pending-approval') {
      await snap.ref.set({ dispatchStatus: 'superseded', supersededAt: new Date().toISOString() }, { merge: true });
      continue;
    }
    // A escrita acorda o entregador; ele relê mais uma vez antes de efetivar.
    await snap.ref.set({ dispatchStatus: 'ready', releasedAt: new Date().toISOString() }, { merge: true });
  }
});

// A transação só escreve o fato. Este gatilho faz I/O depois do commit e pode
// repetir sem duplicar. Resultado de placar espera a janela de consolidação e
// relê o jogo canônico; os demais avisos seguem imediatos.
exports.deliverScoreNotification = onDocumentWritten(
  { document: 'tournaments/{tournamentId}/notificationOutbox/{eventId}', region: 'us-central1', timeoutSeconds: 120 },
  async (event) => {
    const after = event.data && event.data.after;
    let item = after && after.exists ? after.data() : null;
    if (!item || !['score-notification', 'tournament-notification'].includes(item.kind)) return;
    if (!['pending', 'ready'].includes(item.dispatchStatus)) return;
    const tId = String(event.params.tournamentId || item.tournamentId || '');
    const eventId = String(event.params.eventId || '');
    const tournamentUrl = 'https://scoreplace.app/#tournaments/' + encodeURIComponent(tId);
    const freshItem = await after.ref.get();
    if (!freshItem.exists) return;
    const revision = String(item.consolidationRevision || '');
    if (revision) {
      const due = Number(item.consolidateAfterMs || 0);
      // Proposta pendente aguarda o agendador de uma hora; a confirmação final
      // usa a janela curta de consolidação no próprio gatilho.
      if (item.type === 'match-pending-approval' && item.dispatchStatus !== 'ready') return;
      const waitMs = item.type === 'match-pending-approval'
        ? 0 : Math.min(SCORE_NOTIFICATION_CONSOLIDATION_MS, Math.max(0, due - Date.now()));
      if (waitMs) await _sleep(waitMs);
      const fresh = await after.ref.get();
      if (!fresh.exists) return;
      item = fresh.data() || {};
      // Uma edição posterior substituiu este rascunho e possui sua própria execução.
      if (item.dispatchStatus !== 'pending' || String(item.consolidationRevision || '') !== revision) return;
      item = await _freshConsolidatedScoreNotification(tId, item);
      if (!item) {
        await fresh.ref.set({ dispatchStatus: 'superseded', supersededAt: new Date().toISOString() }, { merge: true });
        return;
      }
    }
    const recipients = Array.isArray(item.recipients) ? Array.from(new Set(item.recipients.map(String).filter(Boolean))) : [];
    const visibilitySnap = await db.collection('tournaments').doc(tId).get();
    const visibility = visibilitySnap.exists ? (visibilitySnap.data() || {}) : {};
    if (_rehearsal.enrollmentFrozen(visibility) || visibility.notificationsMuted === true || visibility.organizerOnly === true || visibility.testModeEnabled === true) {
      // update, nunca set: um gatilho atrasado não pode recriar o recibo
      // depois de o reset ter apagado a árvore do torneio.
      await after.ref.update({ dispatchStatus: 'suppressed', suppressedAt: new Date().toISOString() })
        .catch(error => { if (error && error.code !== 5 && error && error.code !== 'not-found') throw error; });
      return;
    }
    const profiles = await _loadLiveNames(new Set(recipients));
    const isPairInvite = item.type === 'pair_invite';
    const now = Date.now();
    const day = String(item.createdAt || new Date(now).toISOString()).slice(0, 10);
    let batch = db.batch(); let writes = 0;
    const commit = async () => {
      if (!writes) return;
      await batch.commit();
      batch = db.batch();
      writes = 0;
    };
    for (const uid of recipients) {
      const profile = profiles.profByUid[uid];
      if (!profile) continue;
      const key = _outboxDocIdPart(eventId + '_' + uid);
      if (profile.notifyPlatform !== false) {
        batch.set(db.collection('users').doc(uid).collection('notifications').doc('score_' + key), {
          type: item.type, title: item.title, message: item.message,
          tournamentId: tId, tournamentName: item.tournamentName || '', matchId: item.matchId || '',
          ...(isPairInvite && typeof item.pairRequestId === 'string' && item.pairRequestId.trim()
            ? { pairRequestId: item.pairRequestId } : {}),
          ...(item.kind === 'score-notification' && item.type === 'result' && revision
            ? { matchRound: Number.isInteger(item.matchRound) && item.matchRound > 0 ? item.matchRound : null }
            : {}),
          fromUid: item.fromUid || '', fromName: item.fromName || '', fromPhoto: '',
          // fundamental para quem está em quadra; importante para quem só acompanha
          level: (Array.isArray(item.matchUids) && item.matchUids.length)
            ? (item.matchUids.indexOf(String(uid)) !== -1 ? 'fundamental' : 'important')
            : (item.level || 'fundamental'),
          scoreboard: item.scoreboard || null,
          createdAt: item.createdAt || new Date(now).toISOString(), timestamp: item.createdAtMs || now, read: false,
          outboxEventId: eventId
        }, { merge: true });
        if (++writes >= 380) await commit();
      }
      if (!_notifLevelOk(profile.notifyLevel, item.level || 'fundamental')) continue;
      for (const email of _profileEmails(profile)) {
        const eKey = _outboxDocIdPart(eventId + '_' + uid + '_' + email);
        batch.set(db.collection('notif_email_queue').doc('score_' + eKey), {
          email, level: item.level || 'fundamental', message: item.message || '',
          tournamentName: item.tournamentName || '', tournamentUrl,
          ctaLabel: isPairInvite ? 'Ver convite' : (item.ctaLabel || 'Conferir placar'),
          ctaUrl: isPairInvite ? tournamentUrl : (item.ctaUrl || tournamentUrl),
          scoreboard: item.scoreboard || null, createdAt: now, flushAtMs: now + 5 * 60 * 1000,
          outboxEventId: eventId, recipientUid: uid, day
        }, { merge: true });
        if (++writes >= 380) await commit();
      }
    }
    await commit();
    await after.ref.set({ dispatchStatus: 'dispatched', dispatchedAt: new Date().toISOString() }, { merge: true });
  }
);

// ─── Consenso de W.O.: contexto fresco, consenso e motor na mesma transação ───────
// O browser só aponta ids.  Nome, integrantes, adversário, permissões e o motor são
// todos recompostos aqui, a partir do documento que a transação acabou de reler.
function _woClaimContext(t, raw) {
  const scope = raw && raw.scope === 'group' ? 'group' : 'match';
  const all = typeof drawWindow._collectAllMatches === 'function' ? drawWindow._collectAllMatches(t) : (t.matches || []);
  const nameOf = uid => (typeof drawWindow._memberNameByUid === 'function' ? drawWindow._memberNameByUid(t, uid) : '') || String(uid || '');
  if (scope === 'match') {
    const id = String(raw && raw.matchId || '');
    const match = all.find(m => m && String(m.id) === id);
    if (!match) return null;
    const sides = {};
    ['p1', 'p2'].forEach(side => {
      const uids = _slotUidsOf(match, side).filter(Boolean).map(String);
      sides[side] = { name: String(match[side] || ''), uids };
    });
    const members = uniqueWoMembers(Object.entries(sides).flatMap(([side, value]) => value.uids.length
      ? value.uids.map(uid => ({ uid, name: nameOf(uid) })) : (value.name ? [{ uid: '', name: value.name, side }] : [])));
    return { key: 'm|' + id, scope, matchId: id, match, matchIds: [id], matchSides: sides,
      members, memberUids: members.map(m => m.uid), isLeague: false };
  }
  const roundIndex = Number(raw && raw.roundIndex);
  const groupName = String(raw && raw.groupName || '');
  const round = Array.isArray(t.rounds) ? t.rounds[roundIndex] : null;
  const group = round && Array.isArray(round.monarchGroups) ? round.monarchGroups.find(g => g && String(g.name) === groupName) : null;
  if (!group) return null;
  const players = Array.isArray(group.players) ? group.players : [];
  const playerUids = Array.isArray(group.playersUids) ? group.playersUids : [];
  const members = uniqueWoMembers(players.map((name, index) => ({ uid: String(playerUids[index] || ''), name: String(name || '') })).filter(m => m.uid));
  const matchIds = all.filter(m => m && (String(m.groupName || '') === groupName || String(m.group || '') === groupName || String(m.monarchGroup || '') === groupName)).map(m => String(m.id));
  return { key: 'g|' + roundIndex + '|' + groupName, scope, roundIndex, groupName, group, matchIds,
    members, memberUids: members.map(m => m.uid), isLeague: true };
}
function uniqueWoMembers(entries) {
  const seen = new Set();
  return entries.filter(m => {
    const key = m && (m.uid ? 'u:' + String(m.uid) : (m.name ? 'n:' + String(m.name) : ''));
    return !!key && !seen.has(key) && seen.add(key);
  });
}

function _courtReleaseEventsAfterResult(tx,ref,state,before,after,agoraIso) {
  const previous=drawWindow._collectAllMatches(before), current=new Map(drawWindow._collectAllMatches(after).map(m=>[String(m.id),m]));
  const events=Object.assign({},state.lastReleasedByCourt || {});
  let changed=false;
  previous.forEach(m=>{
    if(!m.court || !(m.courtCalledAt || m.startedAt) || state.released?.[String(m.id)] || _courtOccupancy.isFinished(m)) return;
    const result=current.get(String(m.id));
    if(result && _courtOccupancy.isFinished(result)) {
      events[String(m.court)]={matchId:String(m.id),releasedAt:agoraIso};changed=true;
    }
  });
  if(changed) tx.set(ref.collection('courtState').doc('main'),{lastReleasedByCourt:events,revision:FieldValue.increment(1)},{merge:true});
}

exports.manageWOClaim = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const action = String(data.action || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !action) throw new HttpsError('invalid-argument', 'Torneio e ação são obrigatórios.');
  if (typeof applyWoFn !== 'function' || !drawWindow) throw _drawFail('internal', 'Motor de W.O. indisponível no servidor.', { tId });
  const ref = db.collection('tournaments').doc(tId);
  const agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
    await _preloadDrawNames(t);
    _enrichParticipantsFromProfiles(t);
    const existing = action === 'declare' ? null : _woClaimCore.claimOf(t, String(data.claimId || ''));
    const ctxRaw = action === 'declare' ? data.context : (existing || {});
    const ctx = _woClaimContext(t, ctxRaw);
    if (!ctx) throw _drawFail('failed-precondition', 'O jogo ou grupo não existe mais no torneio fresco.', { tId, action });
    if (t.phaseBracketPlanVersion !== 1 && t.scheduleWindow && t.scheduleWindow.interleavedPlan &&
        (ctx.matchIds || [ctx.match && ctx.match.id]).some(id => {
          const m = (drawWindow._collectAllMatches(t) || []).find(item => item && String(item.id) === String(id));
          return m && Number(m.phaseIndex || 0) === 0 && t.phaseCategoryMaterialized &&
            t.phaseCategoryMaterialized[String(m.category || '')];
        })) {
      throw _drawFail('failed-precondition', 'A eliminatória desta categoria já foi publicada; W.O. da classificatória bloqueado.', { tId, action });
    }
    const courtTracked=drawWindow._collectAllMatches(t).some(item=>item.court && (item.courtCalledAt || item.startedAt));
    const courtStateSnap=courtTracked?await tx.get(ref.collection('courtState').doc('main')):null;
    const courtState=courtStateSnap?.exists?courtStateSnap.data() || {}:{};
    const before = _antesDoMotor(t);
    const step = _woClaimCore.transition(t, {
      action, uid, isAdmin: _isTournamentAdmin(t, uid), context: ctx,
      absentUid: String(data.absentUid || ''), absentName: String(data.absentName || ''),
      claimId: action === 'declare' ? ('wo_' + Date.now() + '_' + Math.floor(Math.random() * 1e6)) : String(data.claimId || ''),
      choice: String(data.choice || ''), now: agoraIso
    });
    if (!step.ok) throw _drawFail(step.reason === 'permission-denied' ? 'permission-denied' : 'failed-precondition', 'Ação de W.O. não é válida no estado atual.', { tId, action, reason: step.reason });
    let motor = null;
    if (step.apply) {
      const claim = step.claim;
      // A tela pode ter aberto antes dos perfis e enviado um UID como rótulo.
      // O servidor rederiva o nome no torneio fresco antes de chamar o motor.
      const canonicalAbsentName = (claim.absentUids && claim.absentUids[0] && typeof drawWindow._memberNameByUid === 'function')
        ? (drawWindow._memberNameByUid(t, claim.absentUids[0]) || '') : String(claim.absentName || '');
      if (!canonicalAbsentName) throw _drawFail('not-found', 'Perfil do participante não foi encontrado.', { tId, claimId: claim.id });
      const motorOpts = {
        absentName: canonicalAbsentName, absentUids: claim.absentUids, scope: ctx.scope,
        matches: ctx.scope === 'group' ? ctx.matchIds.map(id => (typeof drawWindow._collectAllMatches === 'function' ? drawWindow._collectAllMatches(t) : []).find(m => String(m.id) === id)).filter(Boolean) : [ctx.match],
        roundIndex: ctx.roundIndex, groupName: ctx.groupName, noSubBehavior: 'escalate',
        woScope: t.woScope || 'individual', offerOutcomeChoice: !!step.offerOutcomeChoice,
        outcomeChoice: step.choice || null, forceWaitlistSub: !!step.forceWaitlistSub,
        onlyAbsentUids: claim.absentUids || []
      };
      // `needsOutcomeChoice` é uma sondagem: o motor marca ausência antes de
      // chegar nessa decisão. Rodá-lo numa cópia impede que uma escolha ainda não
      // feita deixe qualquer marca no documento canônico.
      const probe = JSON.parse(JSON.stringify(t));
      const probeResult = applyWoFn(probe, motorOpts);
      if (probeResult && probeResult.outcome === 'needsOutcomeChoice') {
        const boundary = _gravaTorneio(tx, ref, t, before, { agoraIso });
        return { ok: true, changed: !!step.changed, needsOutcomeChoice: true, claim: step.claim, outcome: probeResult, tournament: boundary.clean };
      }
      motor = applyWoFn(t, motorOpts);
      if (!motor || !motor.ok) throw _drawFail('failed-precondition', 'O motor recusou aplicar este W.O.', { tId, action, reason: motor && motor.reason });
      _reconcileSurplusBeforeWrite(t, tId, before);
      claim.status = 'applied'; claim.resolvedAt = agoraIso;
      if (step.choice) claim.outcomeStage = 'resolved';
      if (t.scheduleWindow && t.scheduleWindow.interleavedPlan) {
        _materializeInterleavedReadyCategories(t, tId, agoraIso);
      }
    }
    if(courtTracked) _courtReleaseEventsAfterResult(tx,ref,courtState,before,t,agoraIso);
    const boundary = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: !!step.changed || !!step.apply, claim: step.claim, outcome: motor, tournament: boundary.clean,
      requiresGroupReplacement: !!(motor && motor.outcome === 'ligaDelegated') };
  });
});

// ─── W.O. declarado pela organização: intenção fina, motor e escrita no servidor ───
// O navegador não monta mapas nem propaga chave. Ele só informa a pessoa escolhida;
// a CF relê o torneio, revalida a organização e roda o motor vendored na transação.
exports.applyTournamentWO = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const input = request.data || {};
  const offline = _contingency.parseCommand(input,'match-wo',HttpsError);
  const data = offline ? {
    tournamentId:_contingency.idOrThrow(input.tournamentId,HttpsError),
    matchId:offline.envelope.matchId, matchDecision:offline.envelope.payload.matchDecision
  } : input;
  const tId = String(data.tournamentId || '').trim();
  const absentName = String(data.absentName || '').trim();
  const requestedUid = String(data.absentUid || '').trim();
  const matchId = String(data.matchId || '').trim();
  const matchDecision = data.matchDecision;
  const forceTeamWO = data.forceTeamWO === true;
  const teamDecisionV2 = data.teamDecisionV2 === true;
  const teamOutcome = String(data.teamOutcome || '');
  const individualDecisionV2 = data.individualDecisionV2 === true;
  const requestedTeamUids = Array.isArray(data.teamUids) ? data.teamUids.filter(Boolean).map(String) : [];
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const sandbox = data.sandbox === true;
  if (sandbox !== tId.startsWith('sb_')) throw new HttpsError('not-found', 'Torneio não encontrado.');
  if (!tId || (!matchDecision && !forceTeamWO && !absentName && !requestedUid)) {
    throw new HttpsError('invalid-argument', 'Torneio e participante são obrigatórios.');
  }
  if (matchDecision && (!matchId || forceTeamWO || individualDecisionV2 || teamDecisionV2 ||
      ![0,1].includes(matchDecision.side) ||
      !(matchDecision.member === null || (Number.isInteger(matchDecision.member) && matchDecision.member >= 0)) ||
      !Array.isArray(matchDecision.lineup))) {
    throw new HttpsError('invalid-argument', 'Escolha um atleta ou uma dupla deste jogo.');
  }
  if (forceTeamWO && (!matchId || !requestedTeamUids.length)) {
    throw new HttpsError('invalid-argument', 'Jogo e UIDs do time são obrigatórios para desclassificar a dupla.');
  }
  if (teamDecisionV2 && (!forceTeamWO || !['wo', 'substitute'].includes(teamOutcome))) {
    throw new HttpsError('invalid-argument', 'Escolha substituir a dupla ou encerrar o jogo por W.O.');
  }
  if (individualDecisionV2 && (forceTeamWO || !matchId || !requestedUid)) {
    throw new HttpsError('invalid-argument', 'Escolha uma pessoa e um jogo para o W.O. individual com suplente.');
  }
  if (typeof applyWoFn !== 'function' || !drawWindow) throw _drawFail('internal', 'Motor de W.O. indisponível no servidor.', { tId });

  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId);
  const pre = sandbox ? await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    await _assertSandboxDrawOwner(tx, snap, uid);
    return snap;
  }) : await ref.get();
  if (!pre.exists) throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
  if (!_isTournamentAdmin(pre.data(), uid)) throw _drawFail('permission-denied', 'Só a organização pode declarar W.O.', { tId, uid });
  await _preloadDrawNames(pre.data());
  const agoraIso = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Sem permissão (doc fresco).', { tId, uid });
    const operation = await _contingency.beginMutation(tx,db,ref,t,uid,offline,HttpsError,input.contingencyOnline);
    if (operation?.replay) return operation.replay;
    _enrichParticipantsFromProfiles(t);

    // A intenção sempre aponta para um jogo fresco. Isso impede que um clique antigo
    // afete outra partida futura do mesmo inscrito.
    const allMatches = typeof drawWindow._collectAllMatches === 'function'
      ? drawWindow._collectAllMatches(t) : (Array.isArray(t.matches) ? t.matches : []);
    const selectedMatch = matchId
      ? (allMatches || []).find(m => m && String(m.id) === matchId)
      : null;
    if (t.phaseBracketPlanVersion !== 1 && t.scheduleWindow && t.scheduleWindow.interleavedPlan &&
        (!selectedMatch || (Number(selectedMatch.phaseIndex || 0) === 0 &&
          t.phaseCategoryMaterialized && t.phaseCategoryMaterialized[String(selectedMatch.category || '')]))) {
      throw _drawFail('failed-precondition', 'Selecione um jogo aberto da categoria para aplicar W.O.', { tId, matchId });
    }
    const selectedHasRealPlay = !!(selectedMatch && (
      (typeof drawWindow._matchHasRealPlay === 'function' && drawWindow._matchHasRealPlay(selectedMatch)) ||
      selectedMatch.winner != null || selectedMatch.startedAt || selectedMatch.resultAt || selectedMatch.liveScored === true ||
      (Array.isArray(selectedMatch.sets) && selectedMatch.sets.length) ||
      (((typeof selectedMatch.scoreP1 === 'number' && selectedMatch.scoreP1 > 0) || (typeof selectedMatch.scoreP2 === 'number' && selectedMatch.scoreP2 > 0)) && !selectedMatch.wo)
    ));
    if (matchId && (!selectedMatch || selectedHasRealPlay || selectedMatch.isBye || selectedMatch.isSitOut)) {
      throw _drawFail('failed-precondition', 'Este jogo não está mais disponível para W.O.', { tId, matchId });
    }

    const courtTracked=drawWindow._collectAllMatches(t).some(item=>item.court && (item.courtCalledAt || item.startedAt));
    const courtStateSnap=courtTracked?await tx.get(ref.collection('courtState').doc('main')):null;
    const courtState=courtStateSnap?.exists?courtStateSnap.data() || {}:{};
    let canonicalName;
    let targetUids;
    let result;
    const before = _antesDoMotor(t);

    if (matchDecision) {
      if (!selectedMatch || t.status === 'finished' || selectedMatch.wo || selectedMatch.draw ||
          selectedMatch.pendingResult || _phasePendingDecision.isFrozenMatch(t, matchId)) {
        throw _drawFail('failed-precondition', 'Este jogo não está mais disponível para W.O.', { tId, matchId });
      }
      const lineup = drawWindow._woMatchLineup(selectedMatch);
      if (offline) {
        const decision = offline.envelope.payload.matchDecision;
        const identity = decision.member === null ? null : lineup?.[decision.side]?.[decision.member]?.identity;
        const before = _contingency.protocol.projectPrecondition(selectedMatch,lineup);
        if (identity !== decision.memberIdentity || !before ||
            JSON.stringify(before) !== JSON.stringify(offline.envelope.precondition)) {
          throw new HttpsError('aborted','A escalação ou o placar mudou antes da sincronização.',
            { reason:'match-conflict', matchId });
        }
      }
      const sides = lineup?.map(side => side.map(member => member.identity));
      if (!lineup || selectedMatch.p1 === selectedMatch.p2 ||
          (!offline && Number(t.rosterRev || 0) !== matchDecision.rosterRev) ||
          JSON.stringify(sides) !== JSON.stringify(matchDecision.lineup)) {
        throw _drawFail('failed-precondition', 'A escalação mudou ou está indefinida. Atualize a chave e confira o jogo.', { tId, matchId });
      }
      const side = lineup[matchDecision.side];
      const member = matchDecision.member === null ? null : side[matchDecision.member];
      if (matchDecision.member === null ? side.length < 2 : !member) {
        throw new HttpsError('invalid-argument', 'Escolha uma pessoa ou dupla da escalação atual.');
      }
      const activeClaim = (Array.isArray(t.woClaims) ? t.woClaims : []).some(claim =>
        ['pending','disputed'].includes(claim.status) && (String(claim.matchId) === matchId ||
          (claim.matchIds || []).some(id => String(id) === matchId)));
      if (activeClaim) {
        throw _drawFail('failed-precondition', 'Resolva o apontamento já aberto neste jogo pelo painel de W.O.', { tId, matchId });
      }
      result = applyWoFn(t, {
        absentName: member?.name || side.map(person => person.name).join(' / '),
        scope:'match', matches:[selectedMatch], matchOnlySide:matchDecision.side === 0 ? 'p1' : 'p2',
        woScope:member ? 'individual' : 'team', _forceNoSub:true
      });
      if (!result?.ok || result.outcome !== 'woApplied') {
        throw _drawFail('failed-precondition', 'O W.O. não foi aplicado neste jogo.', { tId, matchId });
      }
    } else if (forceTeamWO) {
      // A tela envia o CONJUNTO de UIDs da dupla, nunca "p1"/"p2". O servidor
      // encontra o time no jogo relido dentro da transação e recusa conjunto parcial.
      const selected = _woClaimCore.validateTeamWO(selectedMatch, requestedTeamUids);
      if (!selected.ok) throw _drawFail('failed-precondition', 'Esta dupla não está mais disponível para W.O.', { tId, matchId, reason: selected.reason });
      const { team } = selected;
      const teamUids = team.uids;
      const nameOf = memberUid => (typeof drawWindow._memberNameByUid === 'function'
        ? drawWindow._memberNameByUid(t, memberUid) : '') || '';
      const teamName = team.uids.length === 1 ? team.label : (teamUids.map(nameOf).filter(Boolean).join(' / ') || team.label);
      // O cliente novo escolhe expressamente o desfecho. Chamadores antigos
      // preservam o W.O. sem substituição durante a publicação servidor→cliente.
      result = applyWoFn(t, {
        absentName: teamName,
        absentUids: teamUids,
        scope: 'match',
        matches: [selectedMatch],
        noSubBehavior: 'escalate',
        woScope: 'team',
        _forceNoSub: !teamDecisionV2 || teamOutcome === 'wo',
        teamSubstitution: teamDecisionV2 && teamOutcome === 'substitute',
        requireTeamSubstitution: teamDecisionV2 && teamOutcome === 'substitute',
        forceWaitlistSub: teamDecisionV2 && teamOutcome === 'substitute'
      });
    } else {
      // O texto vindo da tela só localiza o alvo. O UID e o nome vivo são
      // rederivados no torneio fresco, para que homônimos não redirecionem W.O.
      const entries = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
      /* REGRESSÃO — Prata, 28/set/2026: `Jogador X` pode ser o substituto provisório
       * de uma dupla já publicada. Ele tem UID no SLOT, mas não pertence ao elenco de
       * inscrições. Recusar o W.O. por não achá-lo em `participants` congelava exatamente
       * o fluxo que existe para trocá-lo pelo primeiro suplente. A identidade do alvo é o
       * UID no jogo; o elenco só é fonte complementar para quem ainda não entrou na chave. */
      const slotMember = selectedMatch && requestedUid ? _matchMemberByUid(selectedMatch, requestedUid) : null;
      const entry = entries.find((p) => {
        const uids = typeof drawWindow._participantUids === 'function' ? drawWindow._participantUids(p).filter(Boolean) : [];
        if (requestedUid) return uids.includes(requestedUid);
        const display = typeof drawWindow._pName === 'function' ? drawWindow._pName(p, '') : String((p && (p.displayName || p.name)) || '');
        return display === absentName || display.split('/').map(x => x.trim()).includes(absentName);
      });
      if (!entry && !slotMember) throw _drawFail('not-found', 'Participante não pertence mais ao torneio.', { tId, uid, absentName, requestedUid });
      const entryUids = typeof drawWindow._participantUids === 'function' ? drawWindow._participantUids(entry).filter(Boolean) : [];
      targetUids = requestedUid ? [requestedUid] : (typeof drawWindow._memberUidByName === 'function' ? [drawWindow._memberUidByName(t, absentName)].filter(Boolean) : entryUids);
      canonicalName = requestedUid && typeof drawWindow._memberNameByUid === 'function'
        ? (drawWindow._memberNameByUid(t, requestedUid) || absentName) : absentName;
      if (!canonicalName) throw _drawFail('not-found', 'Participante não pertence mais ao torneio.', { tId, uid, requestedUid });
      if (selectedMatch) {
        const inMatch = targetUids.length
          ? targetUids.every(targetUid => !!_matchMemberByUid(selectedMatch, targetUid))
          : false;
        if (!inMatch) throw _drawFail('failed-precondition', 'A pessoa não está mais neste jogo.', { tId, matchId, requestedUid });
      }
      // Individual é sempre uma ação disponível para a organização. Com elegível,
      // promove a primeira pessoa da espera; sem ela, o motor concede o W.O.
      result = applyWoFn(t, {
        absentName: canonicalName,
        absentUids: targetUids,
        scope: 'match',
        matches: selectedMatch ? [selectedMatch] : undefined,
        noSubBehavior: 'escalate',
        woScope: 'individual',
        forceWaitlistSub: true,
        onlyAbsentUids: targetUids
      });
      if (individualDecisionV2 && (!result || !result.ok || result.outcome !== 'subbed')) {
        throw _drawFail('failed-precondition', 'Não há suplente elegível para este W.O. individual. Escolha o W.O. da dupla ou faça uma troca direta.',
          { tId, matchId, reason: 'individual-substitute-unavailable' });
      }
    }
    if (teamDecisionV2 && teamOutcome === 'substitute' && (!result || !result.ok)) {
      throw _drawFail('failed-precondition', 'A dupla suplente não está mais disponível. Reabra a escolha.',
        { tId, matchId, reason: 'substitute-unavailable' });
    }
    if (!result || !result.ok) return { ok: false, result: result || { outcome: 'error' } };
    _reconcileSurplusBeforeWrite(t, tId, before);
    /* O recibo vem exclusivamente do motor que acabou de alterar `t` dentro desta
     * transação. Ele não é dado da tela e é comparado de novo na guarda de repescagem.
     * Assim uma vaga carimbada fica protegida contra qualquer save antigo, mas o W.O.
     * oficial consegue promover a suplente pelo único caminho de identidade: UID. */
    const coletar = (x) => typeof drawWindow._collectAllMatches === 'function'
      ? drawWindow._collectAllMatches(x) : (Array.isArray(x && x.matches) ? x.matches : []);
    const porIdAntes = {};
    coletar(before).forEach((m) => { if (m && m.id != null) porIdAntes[String(m.id)] = m; });
    const uidDoSlot = (m, slot) => {
      const chave = slot === 'p1' ? 'team1Uids' : 'team2Uids';
      const uids = Array.isArray(m && m[chave]) ? m[chave].map(String).filter(Boolean) : [];
      return (uids.length ? uids : ((m && m[slot + 'Uid']) ? [String(m[slot + 'Uid'])] : [])).sort();
    };
    const depoisPorId = {};
    coletar(t).forEach((m) => { if (m && m.id != null) depoisPorId[String(m.id)] = m; });
    const alteredFrozen = _phasePendingDecision.changedFrozenMatchIds(before,
      Object.values(porIdAntes), Object.values(depoisPorId));
    if (alteredFrozen.length) {
      throw _drawFail('failed-precondition', 'Jogo dispensado no avanço da fase não pode receber W.O. ou substituição.',
        { tId, matchIds: alteredFrozen });
    }
    /* Defesa de persistência: o motor já consome a suplente por UID, mas esta
     * callable é a última fronteira antes de gravar o snapshot transacional.
     * Reaplicar a remoção usando o recibo que o próprio motor produziu impede
     * que uma cópia enxuta sobrevivente em outro storage (waitlist/standby/
     * monarchWaitlist) ressuscite a suplente no listener seguinte. Não há nome
     * nem dado vindo da tela aqui: só o `subUid` confirmado no jogo fresco.
     * [[regression_confra_paula_promovida_nao_fica_na_espera]] */
    if (typeof drawWindow._removeFromWaitlistByKey === 'function') {
      (result.subDetails || []).forEach((detail) => {
        // A dupla já saiu dos dois depósitos pela identidade estrutural no motor.
        // A remoção por UID abaixo é exclusiva da substituição individual.
        if (detail && detail.afterIdentity) return;
        const promotedUid = String(detail && detail.subUid || '').trim();
        if (promotedUid) drawWindow._removeFromWaitlistByKey(t, promotedUid);
      });
    }
    const woRepescagemPermits = (result.subDetails || []).map((d) => {
      const matchIdDoRecibo = d && d.matchId != null ? String(d.matchId) : '';
      const slot = d && d.slot;
      const antesDoJogo = porIdAntes[matchIdDoRecibo], depoisDoJogo = depoisPorId[matchIdDoRecibo];
      if (!matchIdDoRecibo || (slot !== 'p1' && slot !== 'p2') || !antesDoJogo || !depoisDoJogo) return null;
      if (d.afterIdentity) {
        const key = slot === 'p1' ? 'team1Obj' : 'team2Obj';
        const beforeTeam = drawWindow._woTeamIdentity(antesDoJogo[key]);
        const afterTeam = drawWindow._woTeamIdentity(depoisDoJogo[key]);
        if (!beforeTeam || !afterTeam || beforeTeam.key !== d.beforeIdentity || afterTeam.key !== d.afterIdentity) {
          throw _drawFail('internal', 'Recibo da dupla não confere com a partida gravada.', { tId, matchId: matchIdDoRecibo });
        }
      }
      return {
        matchId: matchIdDoRecibo, slot,
        absentUid: String(d.absentUid || ''), subUid: String(d.subUid || ''),
        beforeIdentity: d.beforeIdentity || null, afterIdentity: d.afterIdentity || null,
        beforeUids: uidDoSlot(antesDoJogo, slot), afterUids: uidDoSlot(depoisDoJogo, slot)
      };
    }).filter(Boolean);
    if (t.scheduleWindow && t.scheduleWindow.interleavedPlan) {
      _materializeInterleavedReadyCategories(t, tId, agoraIso);
    }
    if(courtTracked) _courtReleaseEventsAfterResult(tx,ref,courtState,before,t,agoraIso);
    const boundary = _gravaTorneio(tx, ref, t, before, { agoraIso, woRepescagemPermits });
    /* ⛔ Um toast de substituição é uma afirmação forte: cada jogo que o motor diz
     * ter trocado PRECISA estar na escrita da subcoleção `matches` desta mesma txn.
     * Antes a resposta podia sair como `subbed` mesmo se a leitura seguinte ainda
     * recebesse o slot velho. Falhar fechado é preferível a anunciar uma troca que
     * não ficou persistida. [[regression_wo_substitution_receipt_is_uid_and_match]] */
    const changedIds = Array.from(new Set((result.subDetails || [])
      .map((d) => d && d.matchId != null ? String(d.matchId) : '')
      .filter(Boolean)));
    if (matchDecision) changedIds.push(matchId);
    const written = new Set((boundary.writtenMatchIds || []).map(String));
    if (changedIds.some((id) => !written.has(id))) {
      throw _drawFail('internal', 'A substituição não entrou na gravação do jogo.', { tId, changedIds, written: Array.from(written) });
    }
    /* Recibo canônico para repintura imediata. Não é um segundo caminho de escrita:
     * vem do MESMO `t` transacional que o write-plan acabou de programar. O listener
     * continua sendo a confirmação durável e corrige qualquer aba já aberta. */
    const byId = {};
    /* Lê o objeto depois do motor, não o array capturado antes: em fases aninhadas a
     * identidade da partida é a mesma, mas o recibo precisa devolver a dupla já trocada. */
    coletar(t).forEach((m) => { if (m && m.id != null && changedIds.includes(String(m.id))) byId[String(m.id)] = m; });
    const matchUpdates = changedIds.map((id) => byId[id]).filter(Boolean)
      .map((m) => JSON.parse(JSON.stringify(m)));
    if (operation) return operation.commit({ ok:true, seq:offline.envelope.seq, outcome:result.outcome, matchId });
    return { ok: true, result, tournament: boundary.clean, matchUpdates };
  });
});

// Prévia estritamente de leitura. A decisão é sempre revalidada em applyTournamentWO.
exports.previewTournamentTeamWO = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const matchId = String(data.matchId || '').trim();
  const sandbox = data.sandbox === true;
  const requestedTeamUids = Array.isArray(data.teamUids) ? data.teamUids.map(String).filter(Boolean) : [];
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || sandbox !== tId.startsWith('sb_')) throw new HttpsError('not-found', 'Torneio não encontrado.');
  if (!matchId || !requestedTeamUids.length) throw new HttpsError('invalid-argument', 'Jogo e dupla são obrigatórios.');
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId);
  const pre = sandbox ? await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    await _assertSandboxDrawOwner(tx, snap, uid);
    return snap;
  }) : await ref.get();
  if (!pre.exists) throw new HttpsError('not-found', 'Torneio não encontrado.');
  if (!_isTournamentAdmin(pre.data(), uid)) throw new HttpsError('permission-denied', 'Só a organização pode declarar W.O.');
  await _preloadDrawNames(pre.data());
  return db.runTransaction(async tx => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw new HttpsError('permission-denied', 'Sem permissão (doc fresco).');
    _enrichParticipantsFromProfiles(t);
    const all = typeof drawWindow._collectAllMatches === 'function'
      ? drawWindow._collectAllMatches(t) : (Array.isArray(t.matches) ? t.matches : []);
    const match = all.find(m => m && String(m.id) === matchId);
    const selected = match && _woClaimCore.validateTeamWO(match, requestedTeamUids);
    if (!selected || !selected.ok) throw new HttpsError('failed-precondition', 'Esta dupla não está mais disponível para W.O.');
    const hasEligiblePair = !!(typeof drawWindow._woFindEligibleTeamStandby === 'function' &&
      drawWindow._woFindEligibleTeamStandby(t, match, selected.team.slot, { forceWaitlistSub: true }));
    return { hasEligiblePair };
  });
});

// ─── Presença da organização com substituição de W.O. ─────────────────────────
// Quando já há ausentes, marcar alguém presente pode mudar a chave. Por isso a
// intenção não pode voltar ao navegador: a Function aplica presença + motor de
// substituições dentro da mesma transação e devolve o estado canônico.
exports.setTournamentPresenceWithWOSubstitution = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (request.data && request.data.probe === true) return _operationProbeReply();
  const input = request.data || {};
  const offline = _contingency.parseCommand(input,'presence',HttpsError);
  const payload = offline?.envelope.payload;
  if (offline && (payload.writer !== 'wo' || (!payload.targetUid && !payload.targetManualId))) {
    throw new HttpsError('invalid-argument','Identifique a inscrição para registrar a presença no Modo Quadra.');
  }
  const data = offline ? {
    tournamentId:_contingency.idOrThrow(input.tournamentId,HttpsError),
    targetUid:payload.targetUid, targetManualId:payload.targetManualId, action:payload.action
  } : input;
  const tId = String(data.tournamentId || '').trim();
  const targetUid = String(data.targetUid || '').trim();
  const targetName = String(data.targetName || '').trim();
  const targetManualId = String(data.targetManualId || '').trim();
  if (targetUid && targetManualId) throw new HttpsError('invalid-argument', 'Identidade ambígua.');
  const action = String(data.action || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || (!targetUid && !targetManualId && !targetName)) throw new HttpsError('invalid-argument', 'Torneio e participante são obrigatórios.');
  if (action !== 'present' && action !== 'clear') throw new HttpsError('invalid-argument', 'Ação de presença inválida.');
  if (typeof setPresenceWithWOSubstitutionFn !== 'function' || !drawWindow) {
    throw _drawFail('internal', 'Motor de presença indisponível no servidor.', { tId });
  }

  const ref = db.collection('tournaments').doc(tId);
  let receipt = null;
  try {
    if (data.operationId != null) receipt = _operationReceipt.prepare({ operationId: data.operationId,
      actorUid: uid, parentPath: ref.path, kind: 'presence-wo', target: targetUid || (targetManualId ? 'manual:' + targetManualId : targetName),
      action, payload: { targetUid, targetName, ...(targetManualId ? { targetManualId } : {}) } });
  } catch (e) { throw new HttpsError('invalid-argument', e.message); }
  const receiptRef = receipt ? ref.collection('operationReceipts').doc(receipt.id) : null;
  const pre = await ref.get();
  if (!pre.exists) throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
  if (!_isTournamentAdmin(pre.data(), uid)) throw _drawFail('permission-denied', 'Só a organização controla esta presença.', { tId, uid });
  await _preloadDrawNames(pre.data());
  const agoraIso = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Sem permissão (doc fresco).', { tId, uid });
    if (!offline) await _operationProtocolGuard(tx, ref, data.operationId);
    const operation = await _contingency.beginMutation(tx,db,ref,t,uid,offline,HttpsError,input.contingencyOnline);
    if (operation?.replay) return operation.replay;
    if (receiptRef) {
      const existing = await tx.get(receiptRef);
      if (existing.exists) {
        if (!_operationReceipt.matches(existing.data(), receipt)) throw _drawFail('failed-precondition', 'operationId já pertence a outra ação.', { tId });
        return _operationReceipt.replay(existing.data());
      }
    }
    _enrichParticipantsFromProfiles(t);

    const pools = ['participants', 'standbyParticipants', 'waitlist'];
    let target = null;
    let targetIsStandby = false;
    for (const key of pools) {
      const entries = Array.isArray(t[key]) ? t[key] : Object.values(t[key] || {});
      const found = entries.find((p) => {
        const uids = typeof drawWindow._participantUids === 'function' ? drawWindow._participantUids(p).filter(Boolean) : [];
        if (targetUid) return uids.includes(targetUid);
        if (targetManualId) return typeof drawWindow._identitySlotsForEntry === 'function' &&
          drawWindow._identitySlotsForEntry(p).some(slot => slot.manualParticipantId === targetManualId);
        const display = typeof drawWindow._pName === 'function' ? drawWindow._pName(p, '') : String((p && (p.displayName || p.name)) || '');
        return display === targetName || display.split('/').map(x => x.trim()).includes(targetName);
      });
      if (found) { target = found; targetIsStandby = key !== 'participants'; break; }
    }
    if (!target) throw _drawFail('not-found', 'Participante não pertence mais ao torneio.', { tId, uid, targetUid, targetName });

    const resolvedUid = targetUid || (!targetManualId && (typeof drawWindow._memberUidByName === 'function' && targetName)
      ? String(drawWindow._memberUidByName(t, targetName) || '') : '');
    const canonicalName = resolvedUid && typeof drawWindow._memberNameByUid === 'function'
      ? (drawWindow._memberNameByUid(t, resolvedUid) || targetName) : targetManualId && typeof drawWindow._memberNameByIdentity === 'function'
      ? (drawWindow._memberNameByIdentity(t, { manualParticipantId: targetManualId }) || targetName) : targetName;
    const who = resolvedUid ? { uid: resolvedUid, displayName: canonicalName } : targetManualId ? { manualParticipantId: targetManualId, displayName: canonicalName } : canonicalName;
    if (!canonicalName && !resolvedUid) throw _drawFail('not-found', 'Participante não pertence mais ao torneio.', { tId, uid });
    if (action === 'present' && targetIsStandby && typeof drawWindow._idMapHas === 'function' && drawWindow._idMapHas(t, t.absent || {}, who)) {
      throw _drawFail('failed-precondition', 'Use Reverter para reativar este suplente.', { tId, uid, targetUid: resolvedUid });
    }

    if (offline) {
      const has = map => drawWindow._idMapHas(t,map || {},who);
      const state = _contingency.presenceState(has(t.absent),has(t.checkedIn),has(t.checkedInConfirmed));
      _contingency.assertPresence(state,drawWindow._idMapKey(t,who).key,offline.envelope,HttpsError);
    }
    const before = _antesDoMotor(t);
    const result = setPresenceWithWOSubstitutionFn(t, { uid: resolvedUid, manualParticipantId: targetManualId, name: canonicalName, action, at: Date.now() });
    if (!result || !result.ok) return { ok: false, result: result || { reason: 'error' } };
    _reconcileSurplusBeforeWrite(t, tId, before);
    const boundary = _gravaTorneio(tx, ref, t, before, { agoraIso });
    // O motor pode devolver detalhes de suplência com nomes e campos opcionais.
    // O recibo só guarda o desfecho mínimo; no replay B2 relê o torneio canônico.
    if (operation) return operation.commit({ok:true,seq:offline.envelope.seq});
    if (receiptRef) tx.create(receiptRef, _operationReceipt.document(receipt,
      { ok: true, result: { ok: true, action: String(result.action || action),
        substitutions: { ok: !!(result.substitutions && result.substitutions.ok),
          subCount: Number(result.substitutions && result.substitutions.subCount) || 0 } } },
      Date.parse(agoraIso)));
    return { ok: true, result, tournament: boundary.clean };
  });
});

// ─── Escolha explícita de substituto que quebra categoria ────────────────────
// A tela somente escolhe entre as opções que a própria Function registrou. O
// aceite (ou o W.O. definitivo) é reaplicado no documento fresco para impedir
// que uma pendência vencida ou um UID injetado alterem a chave.
exports.resolveWOSubstitutionChoice = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const absentUid = String(data.absentUid || '').trim();
  const substituteUid = String(data.substituteUid || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !absentUid) throw new HttpsError('invalid-argument', 'Torneio e ausência são obrigatórios.');
  if (typeof resolveWOSubstitutionChoiceFn !== 'function' || !drawWindow) {
    throw _drawFail('internal', 'Motor de substituição indisponível no servidor.', { tId });
  }

  const ref = db.collection('tournaments').doc(tId);
  const pre = await ref.get();
  if (!pre.exists) throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
  if (!_isTournamentAdmin(pre.data(), uid)) throw _drawFail('permission-denied', 'Só a organização escolhe o substituto.', { tId, uid });
  await _preloadDrawNames(pre.data());
  const agoraIso = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Sem permissão (doc fresco).', { tId, uid });
    _enrichParticipantsFromProfiles(t);
    const choice = (Array.isArray(t.woSubChoices) ? t.woSubChoices : []).find((x) => x && String(x.absentUid || '') === absentUid && !x.resolved);
    if (!choice) throw _drawFail('failed-precondition', 'Esta escolha de substituto já foi resolvida.', { tId, uid, absentUid });
    if (substituteUid && !(choice.options || []).some((o) => o && String(o.uid || '') === substituteUid)) {
      throw _drawFail('permission-denied', 'O substituto não pertence às opções desta pendência.', { tId, uid, absentUid, substituteUid });
    }

    const before = _antesDoMotor(t);
    const result = resolveWOSubstitutionChoiceFn(t, absentUid, substituteUid);
    if (!result || !result.ok) return { ok: false, result: result || { reason: 'error' } };
    _reconcileSurplusBeforeWrite(t, tId, before);
    const boundary = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, result, tournament: boundary.clean };
  });
});

// ─── Ocupar placeholder na chave ──────────────────────────────────────────────
// O navegador só escolhe uma vaga e um UID que já está na espera. A Function relê o
// torneio fresco e faz a troca integralmente: chave, elenco, lista de espera, membro e
// histórico. Assim uma aba antiga não pode ressuscitar uma vaga nem sobrescrever placar.
exports.occupyTournamentPlaceholder = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const placeholderName = String(data.placeholderName || '').trim();
  const participantUid = String(data.participantUid || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !participantUid || !/^(Jogador|Placeholder)\s+\d+$/i.test(placeholderName)) {
    throw new HttpsError('invalid-argument', 'Vaga ou participante inválido.');
  }
  const ref = db.collection('tournaments').doc(tId);
  const agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização ocupa uma vaga.', { tId, uid });
    _assertLegacyRosterMutationAllowed(t, 'ocupação legada de placeholder');
    const espera = [].concat(Array.isArray(t.standbyParticipants) ? t.standbyParticipants : [], Array.isArray(t.waitlist) ? t.waitlist : []);
    const person = espera.find(p => p && String(p.uid || '') === participantUid);
    const realName = String(person && (person.displayName || person.name) || '').trim();
    if (!person || !realName) throw _drawFail('failed-precondition', 'Este suplente não pertence mais à espera.', { tId, participantUid });
    const before = _antesDoMotor(t);
    const placeholderLc = placeholderName.toLowerCase();
    let changed = false;
    const replaceLabel = value => {
      if (typeof value !== 'string' || !value) return value;
      if (value.indexOf(' / ') !== -1) return value.split(' / ').map(part => {
        if (part.trim().toLowerCase() === placeholderLc) { changed = true; return realName; }
        return part.trim();
      }).join(' / ');
      if (value.trim().toLowerCase() === placeholderLc) { changed = true; return realName; }
      return value;
    };
    const allMatches = typeof drawWindow._collectAllMatches === 'function' ? drawWindow._collectAllMatches(t) : (Array.isArray(t.matches) ? t.matches : []);
    allMatches.forEach(m => {
      if (!m) return;
      m.p1 = replaceLabel(m.p1); m.p2 = replaceLabel(m.p2);
      ['team1', 'team2'].forEach(key => {
        if (Array.isArray(m[key])) m[key] = m[key].map(name => {
          if (String(name || '').trim().toLowerCase() === placeholderLc) { changed = true; return realName; }
          return name;
        });
      });
    });
    (Array.isArray(t.participants) ? t.participants : []).forEach(p => {
      if (!p || typeof p !== 'object') return;
      if (!(p.p1Uid || p.p1Name) && !(p.p2Uid || p.p2Name) && String(p.displayName || p.name || '').trim().toLowerCase() === placeholderLc) {
        p.name = realName; p.displayName = realName; p.uid = participantUid;
        delete p.email; delete p.phone; delete p.photoURL; delete p.isPlaceholder; changed = true;
      }
      if (String(p.p1Name || '').trim().toLowerCase() === placeholderLc) { p.p1Name = realName; p.p1Uid = participantUid; delete p.p1Email; delete p.p1Phone; delete p.p1Photo; changed = true; }
      if (String(p.p2Name || '').trim().toLowerCase() === placeholderLc) { p.p2Name = realName; p.p2Uid = participantUid; delete p.p2Email; delete p.p2Phone; delete p.p2Photo; changed = true; }
      if (p.p1Name && p.p2Name && typeof p.displayName === 'string' && p.displayName.indexOf(' / ') !== -1) p.displayName = p.p1Name + ' / ' + p.p2Name;
      if (Array.isArray(p.participants)) p.participants = p.participants.map(slot => {
        if (slot && String(slot.displayName || slot.name || '').trim().toLowerCase() === placeholderLc) {
          changed = true;
          return { name: realName, displayName: realName, uid: participantUid };
        }
        return slot;
      });
    });
    if (!changed) return { ok: true, changed: false, reason: 'placeholder-not-found' };
    const isPerson = p => p && String(p.uid || '') === participantUid;
    if (Array.isArray(t.standbyParticipants)) t.standbyParticipants = t.standbyParticipants.filter(p => !isPerson(p));
    if (Array.isArray(t.waitlist)) t.waitlist = t.waitlist.filter(p => !isPerson(p));
    if (!Array.isArray(t.history)) t.history = [];
    t.history.push({ date: agoraIso, message: '"' + realName + '" assumiu a vaga de "' + placeholderName + '"' });
    const boundary = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, tournament: boundary.clean };
  });
});

// ─── Vínculo de participante genérico com conta real ─────────────────────────
function _mergeParticipantInFreshTournament(t, realUid, manualParticipantId) {
  const arr = Array.isArray(t.participants) ? t.participants : [];
  const realIndex = arr.findIndex(p => p && typeof p === 'object' && String(p.uid || '') === realUid);
  const genericIndex = arr.findIndex(p => p && typeof p === 'object' && !p.uid && String(p.manualParticipantId || '') === manualParticipantId);
  if (realIndex < 0 || genericIndex < 0 || realIndex === genericIndex) return null;
  const real = arr[realIndex], generic = arr[genericIndex];
  const genericName = String(generic.displayName || generic.name || '').trim();
  const realName = String(real.displayName || real.name || '').trim();
  if (!realName) return null;
  const entry = Object.assign({}, real, { displayName: realName, name: realName, _mergedFrom: { placeholder: JSON.parse(JSON.stringify(generic)), person: JSON.parse(JSON.stringify(real)) } });
  arr[genericIndex] = entry;
  arr.splice(realIndex, 1);
  const swap = value => {
    if (typeof value !== 'string') return value;
    if (value === genericName) return realName;
    if (value.indexOf(' / ') !== -1) return value.split(' / ').map(n => n.trim() === genericName ? realName : n.trim()).join(' / ');
    return value;
  };
  const matches = typeof drawWindow._collectAllMatches === 'function' ? drawWindow._collectAllMatches(t) : (t.matches || []);
  matches.forEach(m => { if (!m) return; m.p1=swap(m.p1); m.p2=swap(m.p2); m.winner=swap(m.winner); ['team1','team2'].forEach(k => { if (Array.isArray(m[k])) m[k]=m[k].map(n => n === genericName ? realName : n); }); });
  return { realName };
}
exports.requestParticipantMerge = onCall(async request => {
  const uid=request.auth&&request.auth.uid, data=request.data||{}, tId=String(data.tournamentId||'').trim(), realUid=String(data.realUid||'').trim(), manualParticipantId=String(data.manualParticipantId||'').trim();
  if(!uid) throw new HttpsError('unauthenticated','Entre na sua conta.');
  if(!tId||!realUid||!manualParticipantId) throw new HttpsError('invalid-argument','Dados de vínculo inválidos.');
  const ref=db.collection('tournaments').doc(tId), agoraIso=new Date().toISOString();
  return db.runTransaction(async tx=>{const t=await _leTorneio(tx,ref,tId);if(!t)throw new HttpsError('not-found','Torneio não encontrado.');if(!_isTournamentAdmin(t,uid))throw _drawFail('permission-denied','Só a organização pede o vínculo.',{tId,uid});_assertLegacyRosterMutationAllowed(t, 'vínculo legado de participante');const real=(t.participants||[]).find(p=>p&&String(p.uid||'')===realUid), generic=(t.participants||[]).find(p=>p&&!p.uid&&String(p.manualParticipantId||'')===manualParticipantId);if(!real||!generic)throw _drawFail('failed-precondition','Os participantes mudaram no servidor.',{tId});const genericName=String(generic.displayName||generic.name||'').trim(), before=_antesDoMotor(t), req={id:'merge__'+Date.now()+'__'+Math.floor(Math.random()*1e6),realName:String(real.displayName||real.name||''),realUid,manualParticipantId,genericName,byUid:uid,byName:'A organização',at:agoraIso};t.pendingMerges=(Array.isArray(t.pendingMerges)?t.pendingMerges:[]).filter(r=>!(r&&r.realUid===realUid&&r.manualParticipantId===manualParticipantId));t.pendingMerges.push(req);const boundary=_gravaTorneio(tx,ref,t,before,{agoraIso});return {ok:true,changed:true,request:req,tournament:boundary.clean};});
});
exports.resolveParticipantMerge = onCall(async request => {
  const uid=request.auth&&request.auth.uid, data=request.data||{}, tId=String(data.tournamentId||'').trim(), reqId=String(data.requestId||'').trim(), action=data.action==='accept'?'accept':(data.action==='reject'?'reject':'');
  if(!uid) throw new HttpsError('unauthenticated','Entre na sua conta.'); if(!tId||!reqId||!action) throw new HttpsError('invalid-argument','Pedido inválido.');
  const ref=db.collection('tournaments').doc(tId),agoraIso=new Date().toISOString();
  return db.runTransaction(async tx=>{const t=await _leTorneio(tx,ref,tId);if(!t)throw new HttpsError('not-found','Torneio não encontrado.');const req=(t.pendingMerges||[]).find(r=>r&&r.id===reqId);if(!req) return {ok:true,changed:false,reason:'already-resolved'};if(String(req.realUid||'')!==uid)throw _drawFail('permission-denied','Só a conta indicada decide o vínculo.',{tId,uid});if(!String(req.manualParticipantId||'').trim())throw _drawFail('failed-precondition','Pedido legado sem identificador estável; crie um novo vínculo.',{tId,reqId});const before=_antesDoMotor(t);t.pendingMerges=t.pendingMerges.filter(r=>r&&r.id!==reqId);if(action==='reject'){const boundary=_gravaTorneio(tx,ref,t,before,{agoraIso});return {ok:true,changed:true,action,tournament:boundary.clean};}_assertLegacyRosterMutationAllowed(t, 'aceite legado de vínculo de participante');const result=_mergeParticipantInFreshTournament(t,String(req.realUid),String(req.manualParticipantId));if(!result)throw _drawFail('failed-precondition','Os participantes mudaram no servidor.',{tId,reqId});if(!Array.isArray(t.history))t.history=[];t.history.push({date:agoraIso,message:'"'+result.realName+'" assumiu a vaga de "'+req.genericName+'"'});const boundary=_gravaTorneio(tx,ref,t,before,{agoraIso});return {ok:true,changed:true,action,tournament:boundary.clean};});
});

function _woIdentitySlots(entry) {
  const out = [];
  const add = (uid, manualParticipantId, name) => {
    uid = String(uid || '').trim();
    manualParticipantId = String(manualParticipantId || '').trim();
    name = String(name || '').trim();
    if (!uid && !manualParticipantId && !name) return;
    out.push({ uid, manualParticipantId, displayName: name });
  };
  if (typeof entry === 'string') { add('', '', entry); return out; }
  if (!entry || typeof entry !== 'object') return out;
  if (Array.isArray(entry.participants)) {
    entry.participants.forEach((slot) => {
      if (typeof slot === 'string') add('', '', slot);
      else if (slot && typeof slot === 'object') add(slot.uid, slot.manualParticipantId || slot.manualId, slot.displayName || slot.name);
    });
    return out;
  }
  if (entry.p1Uid || entry.p2Uid || entry.p1ManualId || entry.p2ManualId || entry.p1Name || entry.p2Name) {
    add(entry.p1Uid, entry.p1ManualId, entry.p1Name);
    add(entry.p2Uid, entry.p2ManualId, entry.p2Name);
    return out;
  }
  add(entry.uid, entry.manualParticipantId || entry.manualId, entry.displayName || entry.name);
  return out;
}

function _normalizeWOIdentity(raw, seen, allEntries) {
  const hasName = !!raw && typeof raw === 'object' && Object.prototype.hasOwnProperty.call(raw, 'name');
  const uid = String(raw && raw.uid || '').trim();
  const manualParticipantId = String(raw && raw.manualParticipantId || '').trim();
  if (hasName || (uid && manualParticipantId) || (!uid && !manualParticipantId)) {
    throw new HttpsError('invalid-argument', 'Identidade estrutural inválida.');
  }
  const key = uid ? 'uid:' + uid : 'manual:' + manualParticipantId;
  if (seen[key]) throw new HttpsError('invalid-argument', 'Participante repetido.');
  const matches = [];
  (allEntries || []).forEach((entry) => _woIdentitySlots(entry).forEach((slot) => {
    if ((uid && slot.uid === uid) || (manualParticipantId && slot.manualParticipantId === manualParticipantId)) matches.push(slot);
  }));
  if (!matches.length) throw new HttpsError('not-found', 'Participante não pertence mais ao torneio.');
  if (matches.length !== 1) throw new HttpsError('failed-precondition', 'Identidade duplicada na inscrição; corrija o cadastro antes de aplicar W.O.');
  const displayName = String(matches[0].displayName || '').trim();
  if (!displayName) throw new HttpsError('failed-precondition', 'Participante sem nome de apresentação; atualize a inscrição antes de aplicar W.O.');
  seen[key] = true;
  return uid ? { uid, displayName } : { manualParticipantId, displayName };
}

// ─── Declarar/reverter ausência de W.O. ──────────────────────────────────────
// Esta porta cobre os botões compactos de chamada. O browser envia identidades e
// o alvo absoluto; a Function confere cada identidade no elenco fresco e roda a
// mesma reversão vendorizada, inclusive a trava de placar já jogado.
exports.setTournamentWOAbsence = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const wantAbsent = data.action === 'absent' ? true : (data.action === 'revert' ? false : null);
  const requested = Array.isArray(data.identities) ? data.identities.slice(0, 4) : [];
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || wantAbsent === null || !requested.length) throw new HttpsError('invalid-argument', 'Torneio, ação e participante são obrigatórios.');
  if (typeof setTournamentWOAbsenceFn !== 'function' || !drawWindow) {
    throw _drawFail('internal', 'Motor de W.O. indisponível no servidor.', { tId });
  }

  const ref = db.collection('tournaments').doc(tId);
  const pre = await ref.get();
  if (!pre.exists) throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
  if (!_isTournamentAdmin(pre.data(), uid)) throw _drawFail('permission-denied', 'Só a organização altera W.O.', { tId, uid });
  await _preloadDrawNames(pre.data());
  const agoraIso = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Sem permissão (doc fresco).', { tId, uid });
    _enrichParticipantsFromProfiles(t);
    const pools = ['participants', 'standbyParticipants', 'waitlist'];
    const allEntries = pools.flatMap((key) => Array.isArray(t[key]) ? t[key] : Object.values(t[key] || {}));
    const seenIdentities = {};
    const identities = requested.map((raw) => _normalizeWOIdentity(raw, seenIdentities, allEntries));

    if (!wantAbsent) {
      const allMatches = typeof drawWindow._collectAllMatches === 'function' ? drawWindow._collectAllMatches(t) : (t.matches || []);
      for (const who of identities) {
        const meta = typeof drawWindow._woHistGet === 'function' ? drawWindow._woHistGet(t, who) : null;
        const match = meta && meta.matchNum ? allMatches[Number(meta.matchNum) - 1] : null;
        if (match && typeof drawWindow._matchHasRealPlay === 'function' && drawWindow._matchHasRealPlay(match)) {
          throw _drawFail('failed-precondition', 'A partida já foi jogada e o W.O. não pode ser revertido.', { tId, uid, matchNum: meta.matchNum });
        }
      }
    }

    const before = _antesDoMotor(t);
    const result = setTournamentWOAbsenceFn(t, identities, wantAbsent);
    if (!result || !result.ok) return { ok: false, result: result || { reason: 'error' } };
    _reconcileSurplusBeforeWrite(t, tId, before);
    const boundary = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, result, tournament: boundary.clean };
  });
});

// Só campos de placar e transição entram no recibo; jamais perfil completo, nem o objeto
// inteiro do torneio. O formato é deliberadamente estável para a conferência posterior.
function _scoreAuditSnapshot(m) {
  if (!m) return null;
  const pick = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  return {
    p1: String(m.p1 || ''), p2: String(m.p2 || ''),
    sets: pick(m.sets), setsWonP1: m.setsWonP1 == null ? null : m.setsWonP1,
    setsWonP2: m.setsWonP2 == null ? null : m.setsWonP2,
    scoreP1: m.scoreP1 == null ? null : m.scoreP1, scoreP2: m.scoreP2 == null ? null : m.scoreP2,
    winner: m.winner == null ? null : m.winner, winnerUids: pick(m.winnerUids),
    draw: !!m.draw, pendingResult: pick(m.pendingResult), resultAt: m.resultAt == null ? null : m.resultAt
  };
}

function _scoreAuditPayload(payload) {
  const p = payload || {};
  return {
    action: p.action == null ? null : String(p.action),
    setsInProgress: !!p.setsInProgress, gsmFinal: !!p.gsmFinal,
    isFixedSet: !!p.isFixedSet, useSets: !!p.useSets,
    sets: Array.isArray(p.sets) ? JSON.parse(JSON.stringify(p.sets)) : null,
    pending: p.pending ? JSON.parse(JSON.stringify(p.pending)) : null,
    s1: p.s1 == null ? null : p.s1, s2: p.s2 == null ? null : p.s2,
    at: p.at == null ? null : p.at
  };
}

async function _buildContingencyPackage(tx, ref, t) {
  if (!t || t.status === 'finished' || t.pendingDraw || t.isSandbox || t.testModeEnabled === true ||
      _rehearsal.locked(t) || !t.canonicalRegistrationMigration?.fingerprint) {
    throw new HttpsError('failed-precondition', 'Abra uma chave publicada e com elenco confirmado.');
  }
  const billing = _billingSnapshots.get(tx)?.get(ref.path);
  try {
    _tournamentBilling.assertCanPublishPendingDraw('publish', t, billing?.fingerprint,
      billing?.unreviewedProofCount, billing?.unsettledPaymentCount, billing?.participantCount);
  } catch (error) {
    throw new HttpsError('failed-precondition', error.message);
  }
  _hidrataGrupos(t, 'modoQuadra', ref.id);
  const matches = drawWindow._collectAllMatches(t);
  if (!matches.some(match => _contingency.protocol.projectPrecondition(match, drawWindow._woMatchLineup(match)))) {
    throw new HttpsError('failed-precondition', 'Não há jogo com escalação confirmada para baixar.');
  }
  const courtState = (await tx.get(ref.collection('courtState').doc('main'))).data();
  try { return _contingencyPackage.build(t,courtState); }
  catch (error) {
    if (error.code !== 'package-too-large') throw error;
    throw new HttpsError('resource-exhausted', error.message, { reason:error.code });
  }
}

exports.getTournamentContingencyPackage = onCall(async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const tId = _contingency.idOrThrow(request.data?.tournamentId, HttpsError);
  const ref = db.collection('tournaments').doc(tId);
  return db.runTransaction(async tx => {
    await _contingency.requireEnabled(tx, db, HttpsError);
    const root = (await tx.get(ref)).data();
    if (root?.creatorUid !== uid || (root.organizerUid && root.organizerUid !== uid)) {
      throw new HttpsError('permission-denied', 'Só o titular baixa a chave para o Modo Quadra.');
    }
    const tournament = await _leTorneio(tx, ref, tId);
    const pack = await _buildContingencyPackage(tx, ref, tournament);
    return { ...pack, schemaVersion:1, ownerUid:uid, tournamentId:tId, generatedAt:new Date().toISOString() };
  });
});


exports.prepareTournamentContingency = onCall(_contingency.makePrepare({
  db, HttpsError, readTournament: _leTorneio,
  proveBase: async (tx, ref, _root, tournament) =>
    (await _buildContingencyPackage(tx, ref, tournament)).baseVersion
}));

exports.recoverTournamentContingency = onCall(_contingency.makeRecovery({
  db, HttpsError, administratorUid: _rehearsal.OWNER_UID
}));

exports.replayTournamentOfflineScore = onCall(async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const data = request.data || {};
  const tId = _contingency.idOrThrow(data.tournamentId, HttpsError);
  const proofHash = _contingency.secretDigest(data.sessionProof, HttpsError);
  let envelope;
  try {
    envelope = _contingency.protocol.parseEnvelope(data.envelope);
    if (envelope.type !== 'score') throw Object.assign(new Error('Operação incompatível'),{code:'operation-unsupported'});
  }
  catch (error) {
    throw new HttpsError('invalid-argument', 'Operação local inválida.', { reason:error.code });
  }
  const pre = await db.collection('tournaments').doc(tId).get();
  if (pre.data()?.creatorUid !== uid) throw new HttpsError('permission-denied', 'Só a organização pode sincronizar.');
  await _preloadDrawNames(pre.data());
  const liveIdentity = await _loadLiveNames(new Set([uid]));
  const result = await _aplicaPlacarNaTransacao(db, tId, envelope.matchId, envelope.payload, {
    uid, name:liveIdentity.nameByUid?.[uid] || '', liveNames:liveIdentity.nameByUid || {}
  }, 'Placar do Modo Quadra', false, envelope.operationId, false, envelope.operationId, { envelope, proofHash });
  if (!result.ok) throw new HttpsError('failed-precondition', 'O placar precisa de conferência antes da sincronização.',
    { reason:result.reason });
  return { ok:true, seq:envelope.seq, outcome:result.outcome, replayed:result.replayed === true };
});

exports.applyMatchResult = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const email = request.auth && request.auth.token && request.auth.token.email;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta pra lançar o placar.');
  if (request.data && request.data.probe === true) return _operationProbeReply();

  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!tId) throw new HttpsError('invalid-argument', 'tournamentId é obrigatório.');
  const sandbox = request.data && request.data.sandbox === true;
  if (sandbox !== tId.startsWith('sb_')) throw new HttpsError('not-found', 'Torneio não encontrado.');
  const matchId = String((request.data && request.data.matchId) || '').trim();
  if (!matchId) throw new HttpsError('invalid-argument', 'matchId é obrigatório.');
  const payload = (request.data && request.data.payload) || null;
  if (!payload) throw new HttpsError('invalid-argument', 'payload é obrigatório.');
  const logMessage = (request.data && request.data.logMessage) || '';
  const operationId = request.data && request.data.operationId;
  if (operationId != null && !_operationReceipt.UUID_V4_RE.test(String(operationId))) {
    throw new HttpsError('invalid-argument', 'operationId tem que ser um UUID v4');
  }

  // Motor indisponível → NUNCA improvisar a regra aqui. Erro claro; o cliente cai no
  // caminho antigo (que ainda é permitido pelas rules) em vez de ficar sem lançar placar.
  if (typeof applyResultFn !== 'function' || !drawWindow) {
    throw _drawFail('internal', 'Motor de resultado indisponível no servidor.', { tId, matchId });
  }

  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId);
  const pre = await ref.get();
  if (!pre.exists) throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
  if (sandbox && (pre.data().isSandbox !== true || pre.data().sandboxOwnerUid !== uid ||
      pre.data().sbState !== 'ready' || pre.data().notificationsMuted !== true)) {
    throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
  }
  if ((!sandbox && !_isTournamentParticipant(pre.data(), uid) && !_isTournamentAdmin(pre.data(), uid) && !_isConfirmedTournamentReferee(pre.data(), uid)) ||
      (sandbox && !_isTournamentAdmin(pre.data(), uid))) {
    throw _drawFail('permission-denied', 'Só quem está no torneio pode lançar placar.',
      { tId, matchId, uid, email: email || '(sem email)' });
  }
  await _preloadDrawNames(pre.data()); // nome vivo por uid (o motor pode gerar/avançar)
  // A comunicação usa nome de exibição, nunca e-mail. Também pré-carregamos quem
  // propôs a pendência: a aprovação remove esse objeto durante a transação.
  const preMatch = typeof drawWindow._findMatch === 'function' ? drawWindow._findMatch(pre.data(), matchId) : null;
  const namesToLoad = new Set([String(uid)]);
  if (preMatch && preMatch.pendingResult && preMatch.pendingResult.proposedBy) namesToLoad.add(String(preMatch.pendingResult.proposedBy));
  const liveIdentity = await _loadLiveNames(namesToLoad);
  const callerName = (liveIdentity.nameByUid && liveIdentity.nameByUid[String(uid)]) ||
    (request.auth && request.auth.token && request.auth.token.name) || '';

  let out;
  try {
    // MESMO miolo que a fila usa — ver _aplicaPlacarNaTransacao.
    out = await _aplicaPlacarNaTransacao(db, tId, matchId, payload, {
      uid, email, name: callerName, liveNames: liveIdentity.nameByUid || {}
    }, logMessage, sandbox, operationId, true, operationId, null, request.data?.contingencyOnline);
    if (!out.ok && out.reason === 'permission-denied') {
      throw _drawFail('permission-denied', 'Sem permissão (doc fresco).', { tId, matchId, uid });
    }
    if (!out.ok && out.reason === 'not-found') throw new HttpsError('not-found', 'Torneio não encontrado.');
  } catch (e) {
    if (e instanceof HttpsError) {
      console.error('applyMatchResult recusou', { tId, matchId, uid,
        code: e.code, message: e.message });
      throw e;
    }
    console.error(`applyMatchResult EXPLODIU em ${tId}/${matchId} (uid ${uid}):`, e && e.stack || e);
    throw new HttpsError('internal', 'Falha ao lançar placar: ' + String((e && e.message) || e).slice(0, 300));
  }

  console.log(`applyMatchResult v${CF_VERSION}: ${tId}/${matchId} por ${uid} — ` +
    (out.ok ? out.outcome : 'recusado(' + out.reason + ')'));
  return out;
});

/* ── A FILA DO PLACAR: sem sinal, a intenção espera; a CF é que aplica ─────────────
 *
 * O PROBLEMA QUE ELA RESOLVE. A ordem do dono é "tudo na cf" — e ele está certo: cliente
 * derivando avanço de chave é versão diferente gerando estado diferente. Mas tirar a
 * queda pro cliente sem mais nada teria um custo que o argumento dele não cobria: o
 * caminho local escreve no Firestore, que tem FILA OFFLINE (`enablePersistence` — "saves
 * sobrevivem a fechar o app"). Uma CF chamável NÃO tem: sem sinal, falha na hora. Numa
 * quadra com sinal ruim isso é a diferença entre o placar entrar e não entrar.
 *
 * ⭐ A saída atende os dois: o cliente grava uma INTENÇÃO — escrita comum de Firestore,
 * que o SDK enfileira e entrega sozinho quando o sinal volta — e QUEM APLICA é a CF.
 * Nenhum cliente calcula avanço de chave nunca mais, e nada se perde sem sinal.
 * ⚠️ O custo, dito na cara: sem sinal o placar fica SALVO mas a chave NÃO AVANÇA até o
 * sinal voltar. É o preço de não deixar o cliente derivar — e é o que o dono escolheu.
 *
 * ⛔ O ATOR VEM DO DOCUMENTO E É CONFERIDO CONTRA A REGRA, não confiado. A regra exige
 * `actorUid == request.auth.uid` na criação: ninguém enfileira em nome de outro. Aqui a
 * autorização é refeita do zero sobre o doc FRESCO, igual à porta chamável.
 *
 * ⭐ IDEMPOTÊNCIA: a CF chamável pode ter APLICADO e a resposta ter se perdido na volta —
 * o cliente, sem saber, enfileira. Aplicar duas vezes é o pior erro possível num placar.
 * Duas travas: (1) o id do documento da fila é derivado da intenção pelo cliente, então
 * reenviar a MESMA intenção grava no MESMO doc e o gatilho roda uma vez só; (2) o motor
 * (`applyResultFn`) recusa sozinho quando o jogo já tem aquele resultado — e recusa é
 * resposta legítima, não erro.
 */
exports.applyQueuedResult = onDocumentCreated(
  { document: 'tournaments/{tournamentId}/resultQueue/{itemId}', region: 'us-central1', timeoutSeconds: 120, retry: true },
  async (event) => {
    const tId = event.params && event.params.tournamentId;
    const itemId = event.params && event.params.itemId;
    const snap = event.data;
    try {
    if (!snap || !snap.exists) return;
    const item = snap.data() || {};
    const db = getFirestore();
    const [freshItem, freshRoot] = await Promise.all([snap.ref.get(), db.collection('tournaments').doc(tId).get()]);
    if (!freshItem.exists || !freshRoot.exists) return;
    if (_drawCheckpoint.locked(freshRoot.data())) {
      throw new Error('checkpoint-lock: resultado permanece na fila até terminar a fotografia/restauração do sorteio');
    }
    if (_rehearsal.locked(freshRoot.data())) return;

    const marca = async (campos) => {
      // ⛔ `merge` e NUNCA apagar o item: ele é o recibo do que a pessoa mandou. Se a
      // aplicação falhar, é por ele que dá pra saber o que se perdeu — apagar seria
      // repetir o erro de "registrar numa lista que o próximo passo apaga".
      try { await snap.ref.update(Object.assign({ processedAt: Date.now() }, campos)); }
      catch (e) { console.error('[filaPlacar] não consegui marcar', tId, itemId, e); }
    };

    if (typeof applyResultFn !== 'function' || !drawWindow) {
      console.error('[filaPlacar]', tId, itemId, '⛔ motor indisponível — item FICA na fila, não marcado');
      return;  // sem marcar: um redeploy e o reprocessamento manual ainda alcançam
    }
    const matchId = String(item.matchId || '').trim();
    const actorUid = String(item.actorUid || '').trim();
    if (!matchId || !actorUid || !item.payload) {
      await marca({ status: 'invalido', reason: 'faltou matchId, actorUid ou payload' });
      return;
    }

    let out;
    try {
      // Itens anteriores ao roteador não têm operationId. A chave é derivada do
      // caminho imutável da fila e permanece a mesma em toda reentrega do gatilho.
      const queueHash = createHash('sha256').update(`${tId}/${itemId}`).digest('hex');
      const queueOperationId = _operationReceipt.UUID_V4_RE.test(String(item.operationId || ''))
        ? item.operationId
        : `${queueHash.slice(0, 8)}-${queueHash.slice(8, 12)}-4${queueHash.slice(13, 16)}-8${queueHash.slice(17, 20)}-${queueHash.slice(20, 32)}`;
      const pre = await db.collection('tournaments').doc(tId).get();
      if (!pre.exists) { await marca({ status: 'recusado', reason: 'not-found' }); return; }
      await _preloadDrawNames(pre.data());   // nome vivo por uid (o motor pode avançar)
      out = await _aplicaPlacarNaTransacao(db, tId, matchId, item.payload,
        { uid: actorUid, email: item.actorEmail || '' }, item.logMessage || '', false,
        queueOperationId, true, item.operationId || null);
    } catch (e) {
      if (e && e.code === 'failed-precondition' &&
          String((e && e.message) || '').includes('Atualize o aplicativo')) {
        await marca({ status: 'recusado', reason: 'protocol' });
        return;
      }
      if (_summaryTransient(e)) throw e;
      console.error('[filaPlacar] EXPLODIU', tId, itemId, e && e.stack || e);
      await marca({ status: 'erro', reason: String((e && e.message) || e).slice(0, 300) });
      return;
    }

    if (out.ok) {
      console.log(`[filaPlacar] ${tId}/${matchId} por ${actorUid} — ${out.outcome} (enfileirado ${item.at || '?'})`);
      await marca({ status: 'aplicado', outcome: out.outcome });
    } else {
      // Recusa do MOTOR é resposta legítima — inclusive "já lançado", que é o caso normal
      // de idempotência quando a porta chamável tinha aplicado e a resposta se perdeu.
      console.log(`[filaPlacar] ${tId}/${matchId} por ${actorUid} — recusado(${out.reason})`);
      await marca({ status: 'recusado', reason: out.reason });
    }
    } catch (error) {
      // Só o lock curto da fotografia pede retry do gatilho. Erros permanentes
      // ficam no log e não reaplicam uma intenção por dias; a intenção continua
      // preservada no documento da fila para resolução operacional.
      if (String(error && error.message || error).startsWith('checkpoint-lock:') || _summaryTransient(error)) throw error;
      console.error('[filaPlacar] falha fora da aplicação; intenção preservada sem retry',
        tId, itemId, error && error.stack || error);
    }
  }
);

exports.closeRound = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const email = request.auth && request.auth.token && request.auth.token.email;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!tId) throw new HttpsError('invalid-argument', 'tournamentId é obrigatório.');
  const roundIdx = parseInt((request.data && request.data.roundIdx), 10);
  if (isNaN(roundIdx) || roundIdx < 0) throw new HttpsError('invalid-argument', 'roundIdx é obrigatório.');
  const resultCtx = (request.data && request.data.resultCtx) || null;

  if (typeof closeRoundFn !== 'function' || !drawWindow) {
    throw _drawFail('internal', 'Motor de fecho de rodada indisponível no servidor.', { tId });
  }

  const ref = db.collection('tournaments').doc(tId);
  const pre = await ref.get();
  if (!pre.exists) throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
  // Pedido do dono (22/out/2026): o árbitro lança o placar e opera a partida
  // "tudo como o organizador faz", sem as ferramentas administrativas. O fecho
  // já era permitido aos participantes; consome uma rodada completa e gera a
  // próxima deterministicamente. Sem ele, o último placar do árbitro travaria
  // a continuidade da chave mesmo quando todos os resultados estão decididos.
  if (!_isTournamentParticipant(pre.data(), uid) && !_isTournamentAdmin(pre.data(), uid) && !_isConfirmedTournamentReferee(pre.data(), uid)) {
    throw _drawFail('permission-denied', 'Só um participante, árbitro confirmado ou organizador fecha a rodada.', { tId, uid, email: email || '(sem email)' });
  }
  await _preloadDrawNames(pre.data()); // nome vivo por uid (o motor gera a próxima rodada e lê nomes)
  const _fzClose = await _fusoDoEvento(pre.data());   // L6.R1: fuso fora da transação

  let out;
  try {
    /* ⛔ INSTANTE ESTÁVEL DA OPERAÇÃO — calculado UMA VEZ, FORA do callback.
     * O Firestore RE-EXECUTA o callback no retry; um `new Date()` lá dentro faria
     * cada tentativa produzir espelho e plano diferentes. */
    const _agoraIsoTx = new Date().toISOString();
    out = await db.runTransaction(async (tx) => {
      const t = await _leTorneio(tx, ref, tId);
      if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
      const names = t.canonicalRegistrationMigration?.fingerprint ? await _preloadDrawNames(t, tx) : null;
      const _tAntes = _antesDoMotor(t);
      // Re-checa authz sobre o doc FRESCO (acesso pode ter mudado entre o read de fora e a txn).
      if (!_isTournamentParticipant(t, uid) && !_isTournamentAdmin(t, uid) && !_isConfirmedTournamentReferee(t, uid)) {
        throw _drawFail('permission-denied', 'Sem permissão (doc fresco).', { tId, uid });
      }
      _hidrataGrupos(t, 'closeRound', tId);

      const res = _withDrawNames(names, () => closeRoundFn(t, roundIdx, resultCtx));
      if (!res || !res.ok) {
        // stale-round/already-closed/round-incomplete = idempotência/concorrência: NÃO grava
        // (outro fechou primeiro, ou a rodada não fechou de fato). O cliente reconcilia pelo listener.
        return { ok: false, reason: (res && res.reason) || 'close-failed' };
      }
      /* L6.R1 · MANUAL × AUTOMÁTICO: fechar a rodada e gerar a próxima CONSOME o slot
       * agendado que estivesse devido — mesma marca, mesma transação. */
      _applyProjectedSchedule(t);
      const _slotClose = _consumirSlotAgendado(t, Date.now(), _fzClose && _fzClose.tz);
      if (_slotClose) console.log(`closeRound: slot ${new Date(_slotClose).toISOString()} consumido pelo manual (${_fzClose.tz})`);
      const b = _gravaTorneio(tx, ref, t, _tAntes, { agoraIso: _agoraIsoTx }); // clobber-free; divide se o marcador mandar
      return { ok: true, branch: res.branch, tournament: b.clean };
    });
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    console.error(`closeRound EXPLODIU no torneio ${tId} r${roundIdx} (uid ${uid}):`, e && e.stack || e);
    throw new HttpsError('internal', 'Falha no fecho de rodada: ' + String((e && e.message) || e).slice(0, 300));
  }

  console.log(`closeRound v${CF_VERSION}: ${tId} r${roundIdx} por ${uid} — ` +
    (out.ok ? 'branch=' + out.branch : 'noop(' + out.reason + ')'));
  return out;
});

// ─── Atribuição de quadra: intenção administrativa estreita ─────────────────
// O preflight CORS chega sem o ID token; o invoker do Cloud Run precisa admitir
// essa entrada para que a callable valide login e papel de organizador abaixo.
// O organizador pode reorganizar a chamada por bloco após o sorteio. Os números
// e documentos de jogo continuam oficiais: só este metadado do torneio muda.
function _distributionPlayerIdentities(match) {
  const ids = new Set(), labels = new Set();
  let incomplete = false;
  for (const side of ['p1', 'p2']) {
    const teamField = side === 'p1' ? 'team1' : 'team2';
    const team = match[teamField + 'Obj'];
    const teamNames = Array.isArray(match[teamField]) ? match[teamField] : [];
    const teamUids = Array.isArray(match[teamField + 'Uids']) ? match[teamField + 'Uids'] : [];
    const uids = drawWindow._slotUids ? drawWindow._slotUids(match, side) : _slotUidsOf(match, side);
    const manualIds = [!match[side + 'Uid'] && match[side + 'ManualId'],
      team && (team.manualParticipantId || team.manualId),
      team && !team.p1Uid && team.p1ManualId, team && !team.p2Uid && team.p2ManualId].filter(Boolean);
    const sideIds = new Set([...uids.filter(Boolean).map(uid => 'uid:' + uid), ...manualIds.map(id => 'manual:' + id)]);
    const expected = Math.max(match.isMonarch ? 2 : 1, teamNames.length, teamUids.length,
      team && (team.p2Uid || team.p2ManualId || team.p2Name) ? 2 : 0);
    if (sideIds.size < expected) incomplete = true;
    for (const id of sideIds) ids.add(id);
    for (const name of [match[side], ...teamNames].filter(Boolean)) {
      const label = String(name).trim().toLocaleLowerCase();
      if (label && label !== 'bye' && label !== 'tbd') labels.add(label);
    }
  }
  return {ids, labels, incomplete};
}

function _distributionDurations(t, matches) {
  const proposal = drawWindow._schGradeEstimada(t);
  const usable = proposal && (proposal.cabe || (proposal.interleaved && proposal.complete && proposal.allowOverflow));
  const planned = new Map((usable ? proposal.slots || [] : []).filter(slot => Number.isFinite(slot.durationMs) && slot.durationMs > 0)
    .map(slot => [String(slot.matchId), slot.durationMs]));
  const fallbackByPhase = new Map();
  return new Map(matches.map(match => {
    const id = String(match.id);
    if (planned.has(id)) return [id, planned.get(id)];
    const phaseIndex = Number(match.phaseIndex || 0);
    if (!fallbackByPhase.has(phaseIndex)) {
      const phase = drawWindow._faseDoTorneio(t, phaseIndex);
      const gameDuration = Number(phase?.gameDuration || t.gameDuration);
      const minutes = gameDuration > 0 && Number.isFinite(gameDuration)
        ? gameDuration * drawWindow._setsEsperadosDaFase(t, phase)
        : 0;
      fallbackByPhase.set(phaseIndex, minutes * 60000);
    }
    return [id, fallbackByPhase.get(phaseIndex)];
  }));
}

function _assertOrganizerScheduleHasNoNewConflicts(t, proposed, all, effective) {
  // Uma partida fixada no calendário ainda reserva a quadra. O histórico e as
  // partidas já chamadas têm relógio próprio e não entram na projeção futura.
  const reservations = all.filter(m => m && m.id != null && !m.isBye && !m.isSitOut &&
    !m.courtCalledAt && !m.startedAt && !m.completedAt && !m.resultAt && m.winner == null && m.wo !== true);
  if (reservations.length < 2) return;
  const durations = _distributionDurations(t, reservations);
  const identities = new Map(reservations.map(m => [String(m.id), _distributionPlayerIdentities(m)]));
  const shares = (left, right) => Array.from(left).some(value => right.has(value));
  const conflictKeys = schedule => {
    const entries = reservations.map(match => {
      const slot = effective.resolveOperationalSlot(schedule, match);
      const at = Date.parse(String(slot.scheduledAt || ''));
      const id = String(match.id);
      return {id, at, end:at + durations.get(id), court:String(slot.court || ''), ...identities.get(id)};
    }).filter(item => Number.isFinite(item.at)).sort((a,b) => a.at - b.at);
    const conflicts = new Map();
    for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i], b = entries[j];
      const sameStart = a.at === b.at;
      if (!sameStart && b.at >= a.end) break;
      // Sem duração comprovada, proteger só o início idêntico.
      if (!sameStart && b.end === b.at) continue;
      const pair = [a.id, b.id].sort();
      if (a.court && a.court === b.court) conflicts.set(JSON.stringify(['court', ...pair]), 'court');
      if (shares(a.ids, b.ids) || (sameStart && (a.incomplete || b.incomplete) && shares(a.labels, b.labels))) {
        conflicts.set(JSON.stringify(['athlete', ...pair]), 'athlete');
      }
    }
    return conflicts;
  };
  const before = conflictKeys(t);
  for (const [key, resource] of conflictKeys(proposed)) {
    if (before.has(key)) continue;
    throw new HttpsError('failed-precondition', resource === 'court'
      ? 'Dois jogos ficariam com horários sobrepostos na mesma quadra.'
      : 'Um atleta ficaria com dois jogos em horários sobrepostos.');
  }
}

exports.setOrganizerDistribution = onCall({ invoker: 'public' }, async (request) => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const sandbox = data.sandbox === true;
  if (!tId || sandbox !== tId.startsWith('sb_')) throw new HttpsError('not-found', 'Torneio não encontrado.');
  if (Object.keys(data).some(key => !['tournamentId','sandbox','operationId','expectedRevision','restore','blocks'].includes(key)))
    throw new HttpsError('invalid-argument', 'Pedido de distribuição inválido.');
  const restore = data.restore === true;
  if (!Number.isSafeInteger(Number(data.expectedRevision)) || Number(data.expectedRevision) < 0) throw new HttpsError('invalid-argument', 'Revisão da distribuição inválida.');
  if (!restore && (!Array.isArray(data.blocks) || data.blocks.length > 300)) throw new HttpsError('invalid-argument', 'Blocos de distribuição inválidos.');
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId);
  let receipt;
  try {
    receipt = _operationReceipt.prepare({ operationId:data.operationId, actorUid:uid, parentPath:ref.path,
      kind:'organizer-distribution', target:tId, action:restore?'restore':'save',
      payload:{ sandbox, expectedRevision:Number(data.expectedRevision), restore, blocks:restore?[]:data.blocks } });
  } catch (e) { throw new HttpsError('invalid-argument', e.message); }
  const receiptRef = ref.collection('operationReceipts').doc(receipt.id);
  return db.runTransaction(async tx => {
    const initial = await tx.get(ref);
    if (sandbox) await _assertSandboxDrawOwner(tx, initial, uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw new HttpsError('permission-denied', 'Só a organização pode alterar a distribuição.');
    await _operationProtocolGuard(tx, ref, data.operationId);
    const prior = await tx.get(receiptRef);
    if (prior.exists) {
      if (!_operationReceipt.matches(prior.data(), receipt)) throw new HttpsError('failed-precondition', 'operationId já pertence a outra ação.');
      return _operationReceipt.replay(prior.data());
    }
    if (t.status === 'finished' || t._finished === true) {
      throw new HttpsError('failed-precondition', 'O torneio já foi encerrado.');
    }
    const currentRevision = Number(t.organizerDistributionRevision || 0);
    if (Number(data.expectedRevision) !== currentRevision) throw new HttpsError('aborted', 'A distribuição foi alterada em outra tela. Atualize o torneio e tente novamente.');
    if (!t._hasDrawnBracket && !(Array.isArray(t.matches) && t.matches.length)) throw new HttpsError('failed-precondition', 'O sorteio ainda não foi realizado.');
    const all = typeof drawWindow._collectAllMatches === 'function' ? drawWindow._collectAllMatches(t) : (t.matches || []);
    const effective = drawWindow.ScoreplaceEffectiveScheduleSlot;
    if (!effective) throw new HttpsError('internal', 'Resolvedor de distribuição indisponível.');
    const groups = new Map();
    all.filter(m => m && !m.isBye && !m.isSitOut).forEach(m => {
      const key = effective.reservationKey(m);
      if (!key) return;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    });
    const names = Array.isArray(t.courtNames) && t.courtNames.length ? t.courtNames.map(String) :
      Array.from({length:Math.max(1,Number(t.courtCount)||1)},(_,i)=>'Quadra '+(i+1));
    const allowedDays = new Set((t.scheduleWindow && Array.isArray(t.scheduleWindow.days) ? t.scheduleWindow.days : []).map(day => String(day.date || day.day || day.ymd || '').slice(0,10)));
    const scheduleZone = allowedDays.size ? await _fusoDoEvento(t, tx) : null;
    if (allowedDays.size && !(scheduleZone && scheduleZone.tz)) throw new HttpsError('failed-precondition', 'Não foi possível determinar o fuso horário do torneio para validar a data.');
    let blocks = [], perMatchOverrides = {};
    if (!restore) {
      const seen = new Set();
      blocks = data.blocks.map(block => {
        if (!block || Object.keys(block).some(key => !['key','order','startAt','baseStartAt','court'].includes(key))) throw new HttpsError('invalid-argument', 'O bloco contém campos não permitidos.');
        const key = String(block.key || '');
        if (!groups.has(key) || seen.has(key)) throw new HttpsError('invalid-argument', 'Grupo inválido ou repetido na distribuição.');
        seen.add(key);
        const order = Number(block.order), start = Date.parse(String(block.startAt || '')), base = Date.parse(String(block.baseStartAt || ''));
        const court = String(block.court || '');
        if (!Number.isSafeInteger(order) || order < 0 || !Number.isFinite(start) || !Number.isFinite(base) || (court && !names.includes(court))) throw new HttpsError('invalid-argument', 'Horário, ordem ou quadra inválidos.');
        const date = _scheduleLocalDay(new Date(start).toISOString(), scheduleZone && scheduleZone.tz);
        if (allowedDays.size && !allowedDays.has(date)) throw new HttpsError('failed-precondition', 'O horário escolhido está fora das datas configuradas no torneio.');
        const groupMatches = groups.get(key);
        const firstTimes = groupMatches.map(m => Date.parse(String(m.scheduledAt || ''))).filter(Number.isFinite);
        if (!firstTimes.length || Math.abs(Math.min(...firstTimes) - base) > 1000) throw new HttpsError('failed-precondition', 'A grade base mudou. Atualize a distribuição antes de salvar.');
        // A resolução operacional ignora a substituição em cada jogo já chamado,
        // iniciado ou concluído. Jogos futuros do mesmo grupo ainda podem ser
        // remanejados sem reescrever o histórico.
        return { key, order, startAt:new Date(start).toISOString(), baseStartAt:new Date(base).toISOString(), court };
      });
      if (seen.size !== groups.size) throw new HttpsError('invalid-argument', 'A distribuição precisa incluir todos os grupos e fases.');
      const orders = blocks.map(block => block.order);
      if (new Set(orders).size !== orders.length || orders.some(order => order >= orders.length)) throw new HttpsError('invalid-argument', 'A ordem dos blocos precisa ser contínua e sem repetições.');
      // Blocos mistos podem ter partidas já chamadas/concluídas junto com partidas
      // futuras. Materializamos overrides individuais apenas para as futuras: a
      // resolução no cliente e no servidor não depende de reinterpretar o bloco e
      // nenhum horário/quadra dos jogos imutáveis entra na gravação operacional.
      perMatchOverrides = {};
      blocks.forEach(block => {
        const groupMatches = groups.get(block.key) || [];
        if (!groupMatches.some(effective.immutable)) return;
        const start = Date.parse(block.startAt), base = Date.parse(block.baseStartAt), delta = start - base;
        groupMatches.forEach(match => {
          if (effective.immutable(match)) return;
          const at = Date.parse(String(match.scheduledAt || ''));
          if (!match.id || !Number.isFinite(at) || !Number.isFinite(delta)) return;
          perMatchOverrides[String(match.id)] = {
            scheduledAt:new Date(at + delta).toISOString(),
            court:block.court || String(match.scheduledCourt || match.court || ''),
            order:block.order
          };
        });
      });
    }
    const distribution = restore ? null : {schema:1, blocks, matches:perMatchOverrides};
    const proposed = Object.assign({}, t, {organizerDistributionOverride:distribution});
    if (distribution) {
      // Regra de integridade no servidor: mesmo que o cliente envie um bloco com
      // horário/quadra diferentes, cada jogo immutable deve resolver exatamente para
      // o slot gravado originalmente. Só entradas mutáveis podem ter override por ID.
      for (const match of all.filter(m => m && !m.isBye && !m.isSitOut && effective.immutable(m))) {
        const baseSlot = effective.resolveBaseSlot(t, match);
        const nextSlot = effective.resolveOperationalSlot(proposed, match);
        const hasIndividualOverride = Object.prototype.hasOwnProperty.call(perMatchOverrides, String(match.id || ''));
        if (hasIndividualOverride || nextSlot.scheduledAt !== baseSlot.scheduledAt || nextSlot.court !== baseSlot.court ||
            nextSlot.scheduledGameNumber !== baseSlot.scheduledGameNumber) {
          throw new HttpsError('failed-precondition', 'Jogos já chamados ou com resultado não podem mudar de horário ou quadra.');
        }
      }
    }
    _assertOrganizerScheduleHasNoNewConflicts(t, proposed, all, effective);
    const nextRevision = currentRevision + 1;
    const patch = { organizerDistributionRevision:nextRevision, organizerDistributionGeneration:Number(t.organizerDistributionGeneration || 0)+1,
      organizerDistributionOverride:restore ? FieldValue.delete() : Object.assign({ schema:1, blocks, updatedAt:new Date().toISOString(), updatedBy:uid },
        { matches:Object.fromEntries(Object.entries(perMatchOverrides)) }) };
    tx.update(ref, patch);
    const reply = { ok:true, revision:nextRevision, restored:restore };
    tx.create(receiptRef, _operationReceipt.document(receipt, reply, Date.now()));
    return reply;
  });
});

exports.assignMatchCourt = onCall({ invoker: 'public' }, async (request) => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (request.data && request.data.probe === true) return _operationProbeReply();
  const input = request.data || {};
  const offline = _contingency.parseCommand(input,'court',HttpsError);
  if (offline) {
    const payload = offline.envelope.payload;
    if (payload.writer !== 'assign' || !(!payload.swapWithMatchId && !payload.clockAction)) {
      throw new HttpsError('invalid-argument','Operação de quadra inválida para o Modo Quadra.');
    }
    request = { ...request, data: { court:payload.court, confirmCall:payload.confirmCall,
      action:payload.action, tournamentId:_contingency.idOrThrow(input.tournamentId,HttpsError),
      matchId:offline.envelope.matchId } };
  }
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  const matchId = String((request.data && request.data.matchId) || '').trim();
  const court = String((request.data && request.data.court) || '').trim().slice(0, 120);
  const confirmCall = request.data && request.data.confirmCall === true;
  const swapWithMatchId = String((request.data && request.data.swapWithMatchId) || '').trim();
  const expectedCourt = String((request.data && request.data.expectedCourt) || '').trim();
  const clockAction = String((request.data && request.data.clockAction) || '');
  if (clockAction && clockAction !== 'next' && clockAction !== 'restart') throw new HttpsError('invalid-argument', 'Ação do relógio inválida.');
  if (!tId || !matchId) throw new HttpsError('invalid-argument', 'Torneio e jogo são obrigatórios.');
  const sandbox = request.data && request.data.sandbox === true;
  if (sandbox !== tId.startsWith('sb_')) throw new HttpsError('not-found', 'Torneio não encontrado.');
  if (!drawWindow || typeof drawWindow._findMatch !== 'function') {
    throw _drawFail('internal', 'Motor de chave indisponível no servidor.', { tId, matchId });
  }
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId);
  const courtStateRef = ref.collection('courtState').doc('main');
  let receipt = null;
  try {
    if (request.data && request.data.operationId != null) receipt = _operationReceipt.prepare({
      operationId: request.data.operationId, actorUid: uid, parentPath: ref.path,
      kind: 'court', target: matchId, action: clockAction || (swapWithMatchId ? 'swap' : confirmCall ? 'call' : 'assign'),
      payload: { court, confirmCall, clockAction, sandbox,
        ...(swapWithMatchId ? { swapWithMatchId } : {}), ...(expectedCourt ? { expectedCourt } : {}) }
    });
  } catch (e) { throw new HttpsError('invalid-argument', e.message); }
  const receiptRef = receipt ? ref.collection('operationReceipts').doc(receipt.id) : null;
  const agoraIso = new Date().toISOString();
  try {
    return await db.runTransaction(async (tx) => {
      if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
      const t = await _leTorneio(tx, ref, tId);
      if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
      if (!offline) await _operationProtocolGuard(tx, ref, request.data && request.data.operationId);
      const operation = await _contingency.beginMutation(tx,db,ref,t,uid,offline,HttpsError,input.contingencyOnline);
      if (operation?.replay) return operation.replay;
      const referee = ScoreplaceRefereeRoster.sanitizeAll(t.arbitros).some(e => e.uid === uid && e.status === 'confirmed');
      if (!_isTournamentAdmin(t, uid) && !referee) throw _drawFail('permission-denied', 'Só a organização ou árbitro confirmado define a quadra.', { tId, matchId, uid });
      if (receiptRef) {
        const existing = await tx.get(receiptRef);
        if (existing.exists) {
          if (!_operationReceipt.matches(existing.data(), receipt)) throw _drawFail('failed-precondition', 'operationId já pertence a outra ação.', { tId, matchId });
          return _operationReceipt.replay(existing.data());
        }
      }
      const commitReply = (reply) => {
        if (operation && reply?.ok) return operation.commit({ ok:true, seq:offline.envelope.seq });
        if (receiptRef && reply && reply.ok) tx.create(receiptRef, _operationReceipt.document(receipt,
          Object.fromEntries(Object.entries(reply).filter(([key]) => key !== 'tournament')), Date.parse(agoraIso)));
        return reply;
      };
      const courtStateSnap = await tx.get(courtStateRef);
      const courtState = courtStateSnap.exists ? courtStateSnap.data() || {} : {};
      const released = courtState.released && typeof courtState.released === 'object' ? courtState.released : {};
      if (released[matchId]) throw _drawFail('failed-precondition', 'Este jogo já saiu da quadra e aguarda placar.', { tId, matchId });
      const m = drawWindow._findMatch(t, matchId);
      if (offline && m) _contingency.assertCourt(m,drawWindow._woMatchLineup(m),released[matchId],offline.envelope,HttpsError);
      if (!m) return { ok: false, reason: 'match-not-found' };
      if (clockAction) {
        // FF/REW controlam apenas o cronômetro operacional, inclusive durante
        // o jogo. Placar, sets, startedAt e resultado nunca são alterados aqui.
        if (!m.courtCalledAt || !m.court || m.winner || m.wo || m.resultAt) {
          throw _drawFail('failed-precondition', 'O jogo precisa estar chamado e sem resultado.', { tId, matchId });
        }
        const timing = _matchTiming.config(t);
        const nowMs = Date.parse(agoraIso);
        const anchorMs = Date.parse(String(m.courtClockBaseAt || m.courtCalledAt));
        if (!Number.isFinite(anchorMs)) throw _drawFail('failed-precondition', 'Horário da chamada inválido.', { tId, matchId });
        const shifted = _matchTiming.adjust(anchorMs, timing, nowMs, clockAction);
        if (!shifted.changed) return commitReply({ ok: true, changed: false, phase: shifted.phase, courtClockBaseAt: new Date(anchorMs).toISOString() });
        const beforeClock = _antesDoMotor(t);
        m.courtClockBaseAt = new Date(shifted.start).toISOString();
        const boundary = _gravaTorneio(tx, ref, t, beforeClock, { agoraIso });
        return commitReply({ ok: true, changed: true, phase: shifted.phase, courtClockBaseAt: m.courtClockBaseAt, tournament: boundary.clean });
      }
      const jaEmJogo = (typeof drawWindow._matchHasRealPlay === 'function' && drawWindow._matchHasRealPlay(m)) ||
        m.liveScored === true || m.startedAt || m.resultAt || m.wo === true || m.winner != null ||
        (Array.isArray(m.sets) && m.sets.length > 0) ||
        (((typeof m.scoreP1 === 'number' && m.scoreP1 > 0) || (typeof m.scoreP2 === 'number' && m.scoreP2 > 0)) && !m.wo);
      const atual = String(m.court || '');
      const activeMove = !confirmCall && !!court && court !== atual &&
        _courtOccupancy.occupiesCourt(m) && !_courtOccupancy.isFinished(m);
      if (jaEmJogo && !activeMove) throw _drawFail('failed-precondition', 'Jogo iniciado ou concluído não pode mudar de quadra.', { tId, matchId });
      if (activeMove) {
        const courtNames = Array.isArray(t.courtNames) && t.courtNames.length ? t.courtNames.map(String) :
          Array.from({ length:Number(t.courtCount || 0) }, (_, i) => 'Quadra ' + (i + 1));
        if (!courtNames.includes(court))
          throw _drawFail('invalid-argument', 'A quadra escolhida não pertence a este torneio.', { tId, matchId, court });
      }
      // Clientes antigos ainda podem corrigir uma chamada sem jogo iniciado.
      // Durante a partida, a origem precisa vir explícita para evitar ação stale.
      if (activeMove && (expectedCourt ? expectedCourt !== atual : !!jaEmJogo))
        throw _drawFail('failed-precondition', 'A quadra deste jogo mudou. Atualize a tela antes de trocar.', { tId, matchId });
      if (swapWithMatchId && (!activeMove || swapWithMatchId === matchId))
        throw _drawFail('failed-precondition', 'Inversão de quadras inválida. Atualize a tela.', { tId, matchId });
      const antes = _antesDoMotor(t);
      // A transferência de jogo ativo conserva os carimbos da chamada e do jogo.
      const callStarted = Date.parse(String(m.courtClockBaseAt || m.courtCalledAt || ''));
      const callState = Number.isFinite(callStarted) ? _matchTiming.phaseAt(callStarted, _matchTiming.config(t), Date.parse(agoraIso)) : null;
      if (!court && m.courtCalledAt) {
        throw _drawFail('failed-precondition', 'Escolha outra quadra para o jogo já chamado.', { tId, matchId });
      }
      if (court !== atual && callState && callState.phase !== 'call' && !activeMove) {
        throw _drawFail('failed-precondition', 'A chamada terminou; não é mais possível mudar a quadra.', { tId, matchId });
      }
      if (confirmCall && !court) throw _drawFail('failed-precondition', 'Escolha uma quadra antes de chamar o jogo.', { tId, matchId });
      // O horário da grade orienta a fila, sem bloquear uma chamada manual.
      if (!drawWindow || typeof drawWindow._collectAllMatches !== 'function') {
        throw _drawFail('internal', 'Não foi possível conferir a ocupação das quadras.', { tId, matchId });
      }
      const all = drawWindow._collectAllMatches(t);
      if (!Array.isArray(all)) throw _drawFail('internal', 'Não foi possível conferir a ocupação das quadras.', { tId, matchId });
      const activeTies = _courtOccupancy.activeMatches([], released, t);
      const activeCandidates = all.filter(item => item && !released[String(item.id)]).concat(activeTies);
      const occupantForCall = confirmCall && !m.courtCalledAt && court
        ? _courtOccupancy.occupant(activeCandidates, court, matchId) : null;
      // Chamada nova só pode usar quadra livre. Para mover um jogo ativo para
      // outra quadra ocupada, a troca explícita segue pelo fluxo activeMove,
      // com confirmação e inversão atômica dos dois jogos.
      if (occupantForCall) throw _drawFail('failed-precondition',
        'Quadra ocupada. Escolha uma quadra livre ou use a troca de quadras.', { tId, matchId, court });
      if (confirmCall && !t.externalOfficialDraw && drawWindow.ScoreplaceGroupAlternation?.enabled(t) && m.isMonarch === true && !m.isTieBreak) {
        const fast = drawWindow.ScoreplaceGroupAlternation;
        if (!fast) throw _drawFail('failed-precondition','Atualize o aplicativo para usar o Fast 8.',{reason:'fast8-incomplete-draw'});
        if (m.courtCalledAt && court !== atual) throw _drawFail('failed-precondition','Este jogo já foi chamado em outra quadra. Atualize a ficha.',{reason:'fast8-turn'});
        if (!m.courtCalledAt) {
          const gate = fast.selection(t,all,released,{occupancy:_courtOccupancy,next:drawWindow.ScoreplaceNextMatch}).check(m,court);
          if (!gate.ok) throw _drawFail('failed-precondition',gate.message,{reason:gate.reason});
        }
      }
      if (confirmCall && !m.courtCalledAt) {
        if (Number(m.phaseIndex || 0) > 0 &&
            (!drawWindow.ScoreplaceNextMatch ||
             !drawWindow.ScoreplaceNextMatch.knownSide(m.p1) ||
             !drawWindow.ScoreplaceNextMatch.knownSide(m.p2))) {
          throw _drawFail('failed-precondition', 'Esta eliminatória depende da definição das duplas classificadas.', { tId, matchId });
        }
        if (m.isMonarch === true && !m.isTieBreak) {
          const series = _monarchSeriesGroup.groupFor(t, m, all);
          if (series) {
            // Encerrar um jogo sem placar mantém a série na quadra e chama o
            // seguinte. O marcador de liberação, portanto, também conclui a
            // etapa operacional anterior para fins de ordem de chamada.
            const firstPending = series.find(item => !_courtOccupancy.isFinished(item) && !released[String(item.id)]);
            if (firstPending && String(firstPending.id) !== matchId) {
              throw _drawFail('failed-precondition', 'Chame primeiro o Jogo ' +
                String(firstPending._gameNum || firstPending.scheduledGameNumber || firstPending.id) + ' deste grupo.', { tId, matchId });
            }
          }
        }
        const activeMatches = _courtOccupancy.activeMatches(all, released, t);
        if (!drawWindow.ScoreplaceNextMatch ||
            drawWindow.ScoreplaceNextMatch.conflictsWithActive(m, activeMatches)) {
          throw _drawFail('failed-precondition', 'Uma das duplas já está em quadra. Chame outro jogo e tente novamente depois.', { tId, matchId });
        }
      }
      var swapped = null;
      var assignedToBusyCourt = false;
      if (court && (court !== atual || (confirmCall && !m.courtCalledAt))) {
        const occupant = _courtOccupancy.occupant(activeCandidates, court, matchId);
        if (occupant) {
          if (!confirmCall && !activeMove && !m.courtCalledAt) {
            assignedToBusyCourt = true;
          } else if (!activeMove || !swapWithMatchId || String(occupant.id) !== swapWithMatchId)
            throw _drawFail('failed-precondition', 'Quadra ocupada. Confirme a inversão dos jogos antes de trocar.', { tId, matchId, court });
          if (!assignedToBusyCourt) {
            const other = drawWindow._findMatch(t, swapWithMatchId);
            if (!other || !_courtOccupancy.occupiesCourt(other) || String(other.court) !== court ||
                _courtOccupancy.occupant(activeCandidates, atual, matchId))
              throw _drawFail('failed-precondition', 'A ocupação das quadras mudou. Atualize a tela e confirme novamente.', { tId, matchId });
            other.court = atual;
            swapped = { matchId:swapWithMatchId, court:atual };
          }
        }
        else if (swapWithMatchId) throw _drawFail('failed-precondition', 'A quadra de destino ficou livre. Atualize a tela e escolha novamente.', { tId, matchId });
      }
      if (atual === court && (!confirmCall || m.courtCalledAt)) return commitReply({ ok: true, changed: false, courtCalledAt: m.courtCalledAt || null });
      const reassigned = [];
      if (!assignedToBusyCourt && !activeMove && !drawWindow.ScoreplaceGroupAlternation?.enabled(t) && court && m.scheduledAt && (court !== atual || (confirmCall && !m.courtCalledAt))) {
        // A troca vale só para o mesmo horário. Jogos de rodadas posteriores
        // podem usar a mesma quadra; jogos já chamados ou iniciados são intocáveis.
        const slot = Date.parse(String(m.scheduledAt));
        const other = Number.isFinite(slot) ? activeCandidates.find(item => item && String(item.id) !== matchId &&
          String(item.court || '') === court && !_courtOccupancy.isFinished(item) &&
          Date.parse(String(item.scheduledAt || '')) === slot) : null;
        if (other) {
          const occupied = new Set(activeCandidates.filter(item => item && String(item.id) !== matchId && String(item.id) !== String(other.id) &&
            !_courtOccupancy.isFinished(item) && Date.parse(String(item.scheduledAt || '')) === slot).map(item => String(item.court || '')));
          const names = Array.isArray(t.courtNames) ? t.courtNames.map(String) : [];
          const free = name => name && name !== court && !occupied.has(name) &&
            !_courtOccupancy.occupant(activeCandidates.filter(item => item && String(item.id) !== matchId), name, other.id);
          const replacement = free(atual) ? atual : names.find(free) || '';
          activeCandidates.filter(item => item && String(item.id) === String(other.id)).forEach(item => {
            if (replacement) item.court = replacement; else delete item.court;
            delete item.courtCalledAt;
          });
          reassigned.push({ matchId: String(other.id), court: replacement });
        }
      }
      if (!m.scheduledCourt && m.scheduledAt && m.court) m.scheduledCourt = m.court;
      if (court) m.court = court; else delete m.court;
      // Mudar/remover a quadra desfaz a chamada anterior. Confirmar em outra
      // quadra cria uma chamada nova; repetir na mesma conserva o instante.
      if (confirmCall && !m.courtCalledAt) {
        m.courtCalledAt = agoraIso;
        if (m.isMonarch === true && !m.isTieBreak) m.monarchTimingMode = 'perGame';
        if (t.phaseBracketPlanVersion !== 1 && !t.phaseBracketPlanV1) {
          _reconcileOfficialPhasePlan(t, antes, { phasePlanResume:true });
        }
        _activateOfficialPhasePlanOnCall(t, m, agoraIso);
      }
      const b = _gravaTorneio(tx, ref, t, antes, { agoraIso: agoraIso });
      let queueReply = {};
      if (confirmCall) {
        const postponed = (Array.isArray(courtState.postponed) ? courtState.postponed : []).map(String)
          .filter(id => id !== matchId);
        const ready = (Array.isArray(courtState.postponedReady) ? courtState.postponedReady : []).map(String)
          .filter(id => id !== matchId);
        if (postponed.length) {
          const returning = postponed.shift();
          if (ready.indexOf(returning) < 0) ready.push(returning);
        }
        queueReply = { postponed, postponedReady: ready, courtRevision: Number(courtState.revision || 0) + 1 };
        const courtPatch = { postponed, postponedReady: ready, revision: FieldValue.increment(1) };
        tx.set(courtStateRef, courtPatch, { merge: true });
      } else {
        tx.set(courtStateRef, { revision: FieldValue.increment(1) }, { merge: true });
      }
      return commitReply({ ok: true, changed: true, court, courtCalledAt: m.courtCalledAt || null,
        swapped, reassigned, tournament: b.clean, ...queueReply });
    });
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    console.error(`assignMatchCourt EXPLODIU em ${tId}/${matchId} (uid ${uid}):`, e && e.stack || e);
    throw new HttpsError('internal', 'Falha ao definir quadra: ' + String((e && e.message) || e).slice(0, 300));
  }
});

// Libera a quadra sem fabricar resultado. A revisão do estado é compartilhada
// com assignMatchCourt, de modo que duas operações concorrentes sejam repetidas.
const _OPERATION_REGIONS = new Set(['us-east1', 'us-east4', 'us-south1', 'us-central1', 'southamerica-east1']);
exports.tournamentOperationControl = onCall({ invoker: 'public' }, async (request) => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const data = request.data || {};
  if (data.probe === true) return _operationProbeReply();
  const action = String(data.action || 'current');
  const tId = String(data.tournamentId || '').trim();
  const sandbox = data.sandbox === true;
  if (!tId || sandbox !== tId.startsWith('sb_') || !['current', 'select', 'failover', 'receipt'].includes(action)) {
    throw new HttpsError('invalid-argument', 'Controle regional inválido.');
  }
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId);
  if (action === 'receipt') {
    const id = String(data.operationId || '');
    if (!_operationReceipt.UUID_V4_RE.test(id)) throw new HttpsError('invalid-argument', 'Identificador inválido.');
    const [tSnap, rSnap] = await Promise.all([ref.get(), ref.collection('operationReceipts').doc(id).get()]);
    if (!tSnap.exists) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (sandbox) await _assertSandboxDrawOwner(_TX_LEITURA, tSnap, uid);
    else if (tSnap.data().isSandbox === true) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!sandbox && !_isTournamentAdmin(tSnap.data(), uid) &&
        !_isConfirmedTournamentReferee(tSnap.data(), uid) && !_isTournamentParticipant(tSnap.data(), uid)) {
      throw new HttpsError('permission-denied', 'Sem acesso ao torneio.');
    }
    if (!rSnap.exists) return { found: false };
    const receipt = rSnap.data();
    if (receipt.actorUid !== uid) throw new HttpsError('permission-denied', 'Recibo de outro usuário.');
    return { found: true, receipt: { kind: receipt.kind, hash: receipt.hash, response: receipt.response, committedAt: receipt.committedAt } };
  }
  const region = String(data.region || '');
  if ((action === 'select' || action === 'failover') &&
      (!_OPERATION_REGIONS.has(region) || region !== process.env.SP_OPERATION_REGION ||
       data.sourceDigest !== process.env.SP_SOURCE_DIGEST)) {
    throw new HttpsError('failed-precondition', 'Região ou revisão não verificada.');
  }
  const now = new Date();
  return db.runTransaction(async tx => {
    const tSnap = await tx.get(ref);
    if (!tSnap.exists) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (sandbox) await _assertSandboxDrawOwner(tx, tSnap, uid);
    const tournament = tSnap.data() || {};
    if (!sandbox && tournament.isSandbox === true) throw new HttpsError('not-found', 'Torneio não encontrado.');
    const operator = sandbox || _isTournamentAdmin(tournament, uid) || _isConfirmedTournamentReferee(tournament, uid);
    const participant = _isTournamentParticipant(tournament, uid);
    if (!operator && !participant) throw new HttpsError('permission-denied', 'Sem acesso ao torneio.');
    // O próprio inscrito também pode iniciar uma troca após falha da presença.
    // A CAS da revisão impede que duas contas mudem a escolha em paralelo.
    let day;
    try { day = await _operationDay.operationDay(tournament, tx, db, now.toISOString()); }
    catch (error) { throw new HttpsError('failed-precondition', error.message); }
    const controlRef = ref.collection('operationControl').doc(day);
    const protocolRef = ref.collection('operationControl').doc('_protocol');
    const [controlSnap, protocolSnap] = await Promise.all([tx.get(controlRef), tx.get(protocolRef)]);
    const current = controlSnap.exists ? controlSnap.data() || {} : null;
    if (action === 'current') return { selected: !!current, day, region: current && current.region || '', revision: current && current.revision || 0,
      reason: current && current.reason || null };
    if (action === 'select') {
      if (current) return { selected: true, day, region: current.region, revision: current.revision, reason: current.reason || null, adopted: true };
      // O primeiro placar pode ser lançado por um inscrito antes de qualquer ação
      // operacional da organização. Selecionar a região apenas escolhe a porta;
      // a autorização do placar continua em applyMatchResult, por jogo e por UID.
      if (protocolSnap.exists && protocolSnap.data().protocolVersion !== 2) throw new HttpsError('failed-precondition', 'Protocolo incompatível.');
      if (!protocolSnap.exists) tx.create(protocolRef, { protocolVersion: 2, activatedAt: now.toISOString(), activatedBy: uid });
      tx.create(controlRef, { region, revision: 1, day, reason: 'initial', selectedAt: now.toISOString(), selectedBy: uid,
        expireAt: new Date(now.getTime() + 30 * 86400000) });
      return { selected: true, day, region, revision: 1, reason: 'initial', adopted: false };
    }
    if (!protocolSnap.exists || protocolSnap.data().protocolVersion !== 2 ||
        !current || Number(data.observedRevision) !== Number(current.revision) || region === current.region ||
        !['infrastructure', 'performance'].includes(data.reason) || (data.reason === 'performance' && !operator)) {
      throw new HttpsError('failed-precondition', 'Seleção mudou; consulte novamente.');
    }
    tx.update(controlRef, { region, revision: Number(current.revision) + 1, switchedAt: now.toISOString(), switchedBy: uid,
      previousRegion: current.region, reason: data.reason });
    return { selected: true, day, region, revision: Number(current.revision) + 1, reason: data.reason };
  });
});

exports.endMatchOnCourt = onCall({ invoker: 'public' }, async (request) => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (request.data && request.data.probe === true) return Object.assign(_operationProbeReply(), {
    centralSourceDigest: (process.env.SP_OPERATION_REGION && process.env.SP_OPERATION_COMPAT_CENTRAL_DIGEST) ||
      _courtCapabilityDigest.digestFor(__dirname),
    ...(process.env.SP_OPERATION_REGION && process.env.SP_OPERATION_COMPAT_CENTRAL_DIGEST
      ? {writerCentralSourceDigest:_courtCapabilityDigest.digestFor(__dirname)} : {})
  });
  const input = request.data || {};
  const offline = _contingency.parseCommand(input,'court',HttpsError);
  if (offline) {
    const payload = offline.envelope.payload;
    if (payload.writer !== 'end' || !(['release', 'restore', 'cancel-call'].includes(payload.action) && !payload.monarchEndWholeBlock)) {
      throw new HttpsError('invalid-argument','Operação de quadra inválida para o Modo Quadra.');
    }
    request = { ...request, data: { court:payload.court, confirmCall:payload.confirmCall,
      action:payload.action, tournamentId:_contingency.idOrThrow(input.tournamentId,HttpsError),
      matchId:offline.envelope.matchId } };
  }
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  const matchId = String((request.data && request.data.matchId) || '').trim();
  const sandbox = request.data && request.data.sandbox === true;
  if (!tId || sandbox !== tId.startsWith('sb_')) throw new HttpsError('invalid-argument', 'Torneio ou jogo inválido.');
  const action = String((request.data && request.data.action) || 'release');
  if (!['release', 'restore', 'cancel-call', 'postpone', 'series-mode'].includes(action)) throw new HttpsError('invalid-argument', 'Ação inválida.');
  if (!matchId) throw new HttpsError('invalid-argument', 'Jogo inválido.');
  if (!offline && !(request.data && request.data.operationId)) {
    throw new HttpsError('invalid-argument', 'Identificador da operação obrigatório.');
  }
  if ((action === 'postpone' || action === 'series-mode') && (!Number.isInteger(request.data.expectedRevision) || request.data.expectedRevision < 0)) {
    throw new HttpsError('invalid-argument', 'Revisão da fila inválida.');
  }
  if (action === 'series-mode' && typeof request.data.enabled !== 'boolean') throw new HttpsError('invalid-argument', 'Estado do encerramento em bloco inválido.');
  if (!drawWindow || typeof drawWindow._findMatch !== 'function' ||
      typeof drawWindow._collectAllMatches !== 'function') {
    throw new HttpsError('internal', 'Motor de chave indisponível no servidor.');
  }
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId);
  const stateRef = ref.collection('courtState').doc('main');
  let receipt = null;
  try {
    if (request.data && request.data.operationId != null) receipt = _operationReceipt.prepare({
      operationId: request.data.operationId, actorUid: uid, parentPath: ref.path,
      kind: 'court-end', target: matchId, action,
      payload: action === 'series-mode' ? { sandbox, matchId, enabled: request.data.enabled, expectedRevision: request.data.expectedRevision } :
        { sandbox, monarchEndWholeBlock: request.data.monarchEndWholeBlock === true }
    });
  } catch (error) { throw new HttpsError('invalid-argument', error.message); }
  const receiptRef = receipt ? ref.collection('operationReceipts').doc(receipt.id) : null;
  const agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!offline) await _operationProtocolGuard(tx, ref, request.data && request.data.operationId);
    const operation = await _contingency.beginMutation(tx,db,ref,t,uid,offline,HttpsError,input.contingencyOnline);
    if (operation?.replay) return operation.replay;
    const receiptSnap = receiptRef ? await tx.get(receiptRef) : null;
    const stateSnap = await tx.get(stateRef);
    const state = stateSnap.exists ? stateSnap.data() || {} : {};
    const released = state.released && typeof state.released === 'object' ? state.released : {};
    const monarchModes = state.monarchEndWholeBlockByMatch && typeof state.monarchEndWholeBlockByMatch === 'object'
      ? state.monarchEndWholeBlockByMatch : {};
    const monarchModeRevisions = state.monarchEndWholeBlockRevisionByMatch && typeof state.monarchEndWholeBlockRevisionByMatch === 'object'
      ? state.monarchEndWholeBlockRevisionByMatch : {};
    const m = drawWindow._findMatch(t, matchId);
    if (offline && m) _contingency.assertCourt(m,drawWindow._woMatchLineup(m),released[matchId],offline.envelope,HttpsError);
    const all = drawWindow._collectAllMatches(t);
    if (!m || !Array.isArray(all)) throw new HttpsError('failed-precondition', 'Jogo não encontrado na chave completa.');
    const legacyModeEnabled = state.monarchEndWholeBlock === true;
    const groupRecords = m.isMonarch === true && !m.isTieBreak && m.monarchGroup != null && m.round != null && (m.category || m.rotationSeries)
      ? all.filter(item => item && item.isMonarch === true && !item.isTieBreak &&
        String(item.category || '') === String(m.category) && Number(item.phaseIndex || 0) === Number(m.phaseIndex || 0) &&
        String(item.round) === String(m.round) && String(item.monarchGroup) === String(m.monarchGroup))
      : [];
    const groupById = new Map();
    for (const item of groupRecords) {
      const id = String(item.id);
      const previous = groupById.get(id);
      if (!previous || (!previous.courtCalledAt && item.courtCalledAt)) groupById.set(id, item);
    }
    const seriesMatches = Array.from(groupById.values())
      .sort((a, b) => Number(a._gameNum || a.scheduledGameNumber || 0) - Number(b._gameNum || b.scheduledGameNumber || 0) ||
          Date.parse(a.scheduledAt || '') - Date.parse(b.scheduledAt || '') || String(a.id).localeCompare(String(b.id)));
    const series = seriesMatches.length === 3 ? seriesMatches : null;
    const seriesIds = series ? series.map(item => String(item.id)) : [];
    const modeEnabled = Object.prototype.hasOwnProperty.call(monarchModes, matchId) && typeof monarchModes[matchId] === 'boolean'
      ? monarchModes[matchId] : !!series && legacyModeEnabled;
    const seriesRevision = series ? Math.max(0, ...seriesIds.map(id => Number(monarchModeRevisions[id]) || 0)) : 0;
    const needsReadiness = action === 'series-mode' && request.data.enabled === true ||
      action === 'release' && request.data.monarchEndWholeBlock === true;
    const admin = _isTournamentAdmin(t, uid);
    const referee = ScoreplaceRefereeRoster.sanitizeAll(t.arbitros).some(e => e.uid === uid && e.status === 'confirmed');
    if (!admin && !referee) throw new HttpsError('permission-denied', 'Só a organização ou árbitro confirmado pode liberar a quadra.');
    if (action === 'series-mode' && !admin) throw new HttpsError('permission-denied', 'Só a organização pode alterar o encerramento em bloco.');
    const commitReply = (reply) => {
      if (operation && reply?.ok) return operation.commit({ ok:true, seq:offline.envelope.seq });
      if (receiptRef) tx.create(receiptRef, _operationReceipt.document(receipt, reply, Date.parse(agoraIso)));
      return reply;
    };
    if (receiptSnap && receiptSnap.exists) {
      if (!_operationReceipt.matches(receiptSnap.data(), receipt)) throw new HttpsError('failed-precondition', 'operationId já pertence a outra ação.');
      return _operationReceipt.replay(receiptSnap.data());
    }
    const readinessSnap = needsReadiness
      ? await tx.get(db.collection('operationRuntimeCapabilities').doc('endMatchOnCourt')) : null;
    const readiness = readinessSnap && readinessSnap.exists ? readinessSnap.data() || {} : {};
    if (needsReadiness) {
      let centralDigest = '';
      try { centralDigest = _courtCapabilityDigest.digestFor(__dirname); } catch (_) {}
      if (!_courtReadinessDigests.readyForExecution(readiness, centralDigest, process.env.SP_SOURCE_DIGEST)) {
        throw new HttpsError('failed-precondition', 'Operação em bloco indisponível durante atualização das quadras. Atualize a tela mais tarde.');
      }
    }
    if (action === 'series-mode') {
      if (!series) throw new HttpsError('failed-precondition', 'Não foi possível identificar os três jogos deste bloco. Atualize a tela.');
      if (seriesRevision !== request.data.expectedRevision) throw new HttpsError('failed-precondition', 'A configuração desta série mudou; atualize a tela.');
      const validMonarchIds = new Set();
      const grouped = new Map();
      all.filter(item => item && item.isMonarch === true && !item.isTieBreak && item.monarchGroup != null && item.round != null && (item.category || item.rotationSeries))
        .forEach(item => {
          const key = [String(item.category), Number(item.phaseIndex || 0), String(item.round), String(item.monarchGroup)].join('|');
          if (!grouped.has(key)) grouped.set(key, new Set());
          grouped.get(key).add(String(item.id));
        });
      grouped.forEach(ids => { if (ids.size === 3) ids.forEach(id => validMonarchIds.add(id)); });
      const nextModes = {};
      const nextRevisions = {};
      Object.keys(monarchModes).forEach(id => {
        if (validMonarchIds.has(id) && typeof monarchModes[id] === 'boolean') nextModes[id] = monarchModes[id];
      });
      Object.keys(monarchModeRevisions).forEach(id => {
        if (validMonarchIds.has(id) && Number.isInteger(Number(monarchModeRevisions[id]))) nextRevisions[id] = Number(monarchModeRevisions[id]);
      });
      const alreadyExplicit = seriesIds.every(id => Object.prototype.hasOwnProperty.call(nextModes, id));
      const changed = !alreadyExplicit || modeEnabled !== request.data.enabled;
      const nextRevision = changed ? seriesRevision + 1 : seriesRevision;
      seriesIds.forEach(id => { nextModes[id] = request.data.enabled; nextRevisions[id] = nextRevision; });
      if (changed) tx.set(stateRef, {
        monarchEndWholeBlockByMatch: nextModes,
        monarchEndWholeBlockRevisionByMatch: nextRevisions
      }, { mergeFields: ['monarchEndWholeBlockByMatch', 'monarchEndWholeBlockRevisionByMatch'] });
      return commitReply({ ok: true, changed, enabled: request.data.enabled, matchIds: seriesIds, revision: nextRevision });
    }
    const hasPartialScore = item => !!item.pendingResult || item.liveScored === true ||
      (Array.isArray(item.sets) && item.sets.length > 0) || Number(item.scoreP1) > 0 || Number(item.scoreP2) > 0;
    const hasScore = _courtOccupancy.isFinished(m) || m.draw === true || hasPartialScore(m);
    if (action === 'release') {
      if (request.data.monarchEndWholeBlock === true) {
        if (seriesMatches.length > 1 && !series)
          throw new HttpsError('failed-precondition', 'Não foi possível identificar os jogos deste bloco.');
        const block = series || [m];
        const records = series ? groupRecords : [m];
        const preserved = new Set(records.filter(item => released[String(item.id)] ||
          _courtOccupancy.isFinished(item) || item.draw === true || item.isBye || item.isSitOut).map(item => String(item.id)));
        const eligible = block.filter(item => !preserved.has(String(item.id)));
        if (!eligible.length) return commitReply({ ok: true, changed: false, releasedMatchIds: [] });
        if (records.some(item => !preserved.has(String(item.id)) && hasPartialScore(item)))
          throw new HttpsError('failed-precondition', 'Há um placar parcial em andamento no bloco. Confirme o resultado antes de encerrar.');
        if (!records.some(item => released[String(item.id)] || (item.court && (item.courtCalledAt || item.startedAt))))
          throw new HttpsError('failed-precondition', 'O bloco precisa ter sido chamado para a quadra.');
        const before = _antesDoMotor(t);
        const nextReleased = { ...released };
        const blockCourt = Object.assign({}, state.blockCourt || {});
        const audits = [];
        const lastReleasedByCourt=Object.assign({},state.lastReleasedByCourt || {});
        const eligibleIds = new Set(eligible.map(item => String(item.id)));
        const keepQueued = queue => (Array.isArray(queue) ? queue : []).map(String).filter(id => !eligibleIds.has(id)).slice(-all.length);
        eligible.forEach(item => {
          const id = String(item.id);
          blockCourt[id] = item.court == null ? null : String(item.court);
          nextReleased[id] = agoraIso;
          if(item.court && (item.courtCalledAt || item.startedAt)) lastReleasedByCourt[String(item.court)]={matchId:id,releasedAt:agoraIso};
          audits.push({ matchId: id, court: item.court == null ? null : String(item.court), releasedAt: agoraIso,
            releasedBy: uid, block: true, group: item.monarchGroup == null ? null : String(item.monarchGroup) });
        });
        records.forEach(item => { if (!preserved.has(String(item.id))) item.court = null; });
        const estimatedDurationMs = eligible.length === 3 && eligible.every(item => item.courtCalledAt)
          ? _monarchCourtSeries.estimateLegacyDurations(t, eligible, agoraIso, _matchTiming) : null;
        _gravaTorneio(tx, ref, t, before, { agoraIso });
        tx.set(stateRef, { revision: FieldValue.increment(1), released: nextReleased, blockCourt, lastReleasedByCourt,
          postponed: keepQueued(state.postponed), postponedReady: keepQueued(state.postponedReady) }, { merge: true });
        audits.forEach(audit => tx.create(ref.collection('courtReleases').doc(), audit));
        return commitReply({ ok: true, changed: true, releasedAt: agoraIso, releasedMatchIds: eligible.map(item => String(item.id)),
          estimatedDurationMs: estimatedDurationMs || null });
      }
      if (released[matchId]) return commitReply({ ok: true, changed: false });
      if (!m.court || !(m.courtCalledAt || m.startedAt) || hasScore)
        throw new HttpsError('failed-precondition', 'O jogo precisa estar em quadra e sem resultado.');
      let completedSeries = null;
      if (m.isMonarch === true && !m.isTieBreak) {
        const series = _monarchSeriesGroup.groupFor(t, m, all);
        if (series) {
          const completeAfterRelease = series.every(item => String(item.id) === matchId ||
            _courtOccupancy.isFinished(item) || released[String(item.id)]);
          if (completeAfterRelease) completedSeries = series;
        }
      }
      const auditRef = ref.collection('courtReleases').doc();
      const nextReleased = { ...released, [matchId]: agoraIso };
      const before = _antesDoMotor(t);
      const advanced = _monarchCourtSeries.advanceAfterRelease(t, m, all, agoraIso,
        _courtOccupancy, _matchTiming, released);
      if (advanced) _activateOfficialPhasePlanOnCall(t,
        drawWindow._findMatch(t, advanced.matchId) || all.find(item => String(item.id) === advanced.matchId), agoraIso);
      const courtPatch = {
        revision: FieldValue.increment(1), released: nextReleased,
        lastReleasedByCourt:Object.assign({},state.lastReleasedByCourt || {},{[String(m.court)]:{matchId,releasedAt:agoraIso}}),
        postponed: (Array.isArray(state.postponed) ? state.postponed : []).map(String).filter(id => id !== matchId),
        postponedReady: (Array.isArray(state.postponedReady) ? state.postponedReady : []).map(String).filter(id => id !== matchId)
      };
      if (advanced) {
        courtPatch.postponed = courtPatch.postponed.filter(id => id !== advanced.matchId);
        courtPatch.postponedReady = courtPatch.postponedReady.filter(id => id !== advanced.matchId);
      }
      const estimatedDurationMs = completedSeries
        ? _monarchCourtSeries.estimateLegacyDurations(t, completedSeries, agoraIso, _matchTiming) : null;
      if (advanced || estimatedDurationMs) _gravaTorneio(tx, ref, t, before, { agoraIso });
      tx.set(stateRef, courtPatch, { merge: true });
      tx.create(auditRef, { matchId, court: String(m.court), releasedAt: agoraIso, releasedBy: uid });
      return commitReply({ ok: true, changed: true, releasedAt: agoraIso,
        estimatedDurationMs: estimatedDurationMs || null,
        advancedMatchId: advanced && advanced.matchId || null,
        advancedCourt: advanced && advanced.court || null });
    }
    if (hasScore) {
      throw new HttpsError('failed-precondition', 'Resultado já lançado. Use Editar placar para corrigi-lo.');
    }
    if (action === 'postpone') {
      if (released[matchId] || m.courtCalledAt || m.startedAt) {
        throw new HttpsError('failed-precondition', 'Este jogo já saiu da fila; atualize a tela.');
      }
      if (Number(state.revision || 0) !== request.data.expectedRevision) {
        throw new HttpsError('failed-precondition', 'A fila mudou; atualize a tela.');
      }
      const eligibleIds = new Set(all.filter(item => item && !released[String(item.id)] &&
        !item.isBye && !item.isSitOut && !item.courtCalledAt && !item.startedAt && !_courtOccupancy.isFinished(item) &&
        item.draw !== true && !item.pendingResult && item.liveScored !== true &&
        !(Array.isArray(item.sets) && item.sets.length) &&
        !(Number(item.scoreP1) > 0) && !(Number(item.scoreP2) > 0))
        .map(item => String(item.id)));
      if (!eligibleIds.has(matchId)) {
        throw new HttpsError('failed-precondition', 'Este jogo não está aguardando chamada.');
      }
      const postponed = (Array.isArray(state.postponed) ? state.postponed : [])
        .map(String).filter((id, index, list) => id !== matchId && eligibleIds.has(id) && list.indexOf(id) === index);
      postponed.push(matchId);
      const ready = (Array.isArray(state.postponedReady) ? state.postponedReady : [])
        .map(String).filter((id, index, list) => id !== matchId && eligibleIds.has(id) && list.indexOf(id) === index);
      tx.set(stateRef, { postponed: postponed.slice(-all.length), postponedReady: ready,
        revision: FieldValue.increment(1) }, { merge: true });
      return commitReply({ ok: true, changed: true });
    }
    if (action === 'restore') {
      if (!released[matchId]) throw new HttpsError('failed-precondition', 'Este jogo não está em Placares pendentes.');
      const blockCourt = state.blockCourt && typeof state.blockCourt === 'object' ? state.blockCourt : {};
      const restoreCourt = m.court || blockCourt[matchId] || null;
      if (!(m.courtCalledAt || m.startedAt)) {
        tx.update(stateRef, new FieldPath('released', matchId), FieldValue.delete(), new FieldPath('blockCourt', matchId), FieldValue.delete(), 'revision', FieldValue.increment(1));
        tx.create(ref.collection('courtReleases').doc(), { kind:'restore', matchId, court:null,
          originalReleasedAt:released[matchId], restoredAt:agoraIso, restoredBy:uid });
        return commitReply({ ok:true, changed:true, restoredAt:agoraIso, restoredWithoutCourt:true });
      }
      if (!restoreCourt) throw new HttpsError('failed-precondition', 'Chamada original indisponível.');
      const candidates = all.filter(item => item && !released[String(item.id)]);
      if (_courtOccupancy.occupant(candidates, restoreCourt, matchId)) {
        throw new HttpsError('failed-precondition', 'A quadra original está ocupada; libere-a antes de restaurar o jogo.');
      }
      // O intervalo em Placares pendentes não pertence ao tempo de jogo.
      // Deslocar a âncora mantém o tempo transcorrido exato quando a chamada volta.
      const pausedAt = Date.parse(String(released[matchId] || ''));
      const clockBase = Date.parse(String(m.courtClockBaseAt || m.courtCalledAt || m.startedAt || ''));
      if (Number.isFinite(pausedAt) && Number.isFinite(clockBase) && pausedAt >= clockBase) {
        const before = _antesDoMotor(t);
        m.courtClockBaseAt = new Date(clockBase + Math.max(0, Date.parse(agoraIso) - pausedAt)).toISOString();
        _gravaTorneio(tx, ref, t, before, { agoraIso });
      }
      const auditRef = ref.collection('courtReleases').doc();
      const beforeRestore = _antesDoMotor(t);
      m.court = String(restoreCourt);
      if (m.courtCalledAt || m.startedAt) _gravaTorneio(tx, ref, t, beforeRestore, { agoraIso });
      tx.update(stateRef, new FieldPath('released', matchId), FieldValue.delete(), new FieldPath('blockCourt', matchId), FieldValue.delete(), 'revision', FieldValue.increment(1));
      tx.create(auditRef, { kind: 'restore', matchId, court: String(restoreCourt), originalReleasedAt: released[matchId], restoredAt: agoraIso, restoredBy: uid });
      return commitReply({ ok: true, changed: true, restoredAt: agoraIso });
    }
    if (released[matchId]) throw new HttpsError('failed-precondition', 'Restaure primeiro o jogo encerrado.');
    if (!m.courtCalledAt) throw new HttpsError('failed-precondition', 'Este jogo ainda não foi chamado.');
    const cancelDeadline = _matchTiming.cancelCallDeadline(m, t);
    if (!Number.isFinite(cancelDeadline) || Date.parse(agoraIso) >= cancelDeadline)
      throw new HttpsError('failed-precondition', 'O prazo para cancelar a chamada terminou: chamada, aquecimento e cinco minutos de jogo.');
    const before = _antesDoMotor(t);
    const auditRef = ref.collection('courtReleases').doc();
    tx.create(auditRef, {
      kind: 'cancel-call', matchId, court: String(m.court || ''),
      previousCourtCalledAt: m.courtCalledAt || null,
      previousStartedAt: m.startedAt || null,
      previousCourtClockBaseAt: m.courtClockBaseAt || null,
      cancelledAt: agoraIso, cancelledBy: uid,
    });
    delete m.courtCalledAt;
    delete m.startedAt;
    delete m.courtClockBaseAt;
    _gravaTorneio(tx, ref, t, before, { agoraIso });
    tx.set(stateRef, { revision: FieldValue.increment(1),
      lastReleasedByCourt:Object.assign({},state.lastReleasedByCourt || {},m.court?{[String(m.court)]:{matchId,releasedAt:agoraIso}}:{}) }, { merge: true });
    return commitReply({ ok: true, changed: true });
  });
});


// ─── Atribuições da análise: torneio e perfil no mesmo comando canônico ─────────
/* Resolve uma intenção de categoria pelo identificador estrutural. Nome só é
 * permitido no caminho de migração de um documento histórico sem ID, e somente
 * se apontar para UMA entrada. Isso evita que uma ação administrativa escolha a
 * primeira "Maria" do array e também mantém o dado antigo recuperável: a
 * transação chama ensureManualIdentity logo depois de encontrar esse alvo único. */
function _findEnrollmentAssignmentTarget(arr, e) {
  const hits=[];
  (arr||[]).forEach(p=>{
    if(!p||typeof p!=='object')return;
    const u=[p.uid,p.p1Uid,p.p2Uid].filter(Boolean).map(String);
    const manual=[p.manualParticipantId,p.manualId,p.p1ManualId,p.p2ManualId].filter(Boolean).map(String);
    const names=[p.name,p.displayName];
    if(e.pairMember&&p[e.pairMember+'Name']) names.push(p[e.pairMember+'Name']);
    if(Array.isArray(p.participants))p.participants.forEach(q=>{
      if(!q)return;
      if(q.uid)u.push(String(q.uid));
      if(q.manualParticipantId)manual.push(String(q.manualParticipantId));
      if(q.name)names.push(q.name);
      if(q.displayName)names.push(q.displayName);
    });
    if(e.uid?u.includes(e.uid):e.manualParticipantId?manual.includes(e.manualParticipantId):(e.legacyName&&names.some(n=>String(n||'')===e.legacyName)))hits.push(p);
  });
  return hits.length===1?{target:hits[0],ambiguous:false}:{target:null,ambiguous:hits.length>1};
}

/* `invoker:'public'` só abre o transporte callable deste salvamento: identidade e
 * autorização continuam exigidas abaixo (request.auth + _isTournamentAdmin). Sem
 * isso o Cloud Run bloqueia o preflight e a tela mostra apenas "Failed to fetch".
 * [[regression_analysis_assignment_callable_has_public_preflight]] */
exports.applyEnrollmentAssignments = onCall({ invoker: 'public' }, async (request) => {
  const uid=request.auth&&request.auth.uid, data=request.data||{}, tId=String(data.tournamentId||'').trim();
  const sport=String(data.sport||'').trim().slice(0,80), raw=Array.isArray(data.edits)?data.edits:null;
  if(!uid) throw new HttpsError('unauthenticated','Entre na sua conta.');
  if(!tId||!raw||!raw.length||raw.length>160) throw new HttpsError('invalid-argument','Selecione de 1 a 160 atribuições por salvamento.');
  /* `name` é aceito só como ponte de clientes ainda em cache: entra no mesmo
   * caminho `legacyName`, que exige alvo único. Clientes atuais nunca o enviam;
   * portanto não há retorno à mutação por nome nem janela de rollout quebrada. */
  const clean=raw.map(x=>({uid:String(x&&x.uid||'').trim(),manualParticipantId:String(x&&x.manualParticipantId||'').trim().slice(0,180),legacyName:String(x&&(x.legacyName||x.name)||'').trim().slice(0,120),waitlist:!!(x&&x.waitlist),pairMember:(x&&['p1','p2'].includes(x.pairMember))?x.pairMember:'',gender:(x&&['feminino','masculino','outro',''].includes(x.gender))?x.gender:undefined,category:x&&Object.prototype.hasOwnProperty.call(x,'category')?String(x.category||'').trim().slice(0,80):undefined,uncategorizedByOrganizer:!!(x&&x.uncategorizedByOrganizer),markWasUncategorized:!!(x&&x.markWasUncategorized),notifyCategory:!!(x&&x.notifyCategory)}));
  if(clean.some(x=>((x.uid&&x.manualParticipantId)||(!x.uid&&!x.manualParticipantId&&!x.legacyName))||(x.gender===undefined&&x.category===undefined))) throw new HttpsError('invalid-argument','Alvo ou alteração inválida.');
  const seenEdits=new Set();
  for(const e of clean){const key=(e.uid?'u:'+e.uid:e.manualParticipantId?'m:'+e.manualParticipantId:'n:'+e.legacyName)+'|'+(e.waitlist?'w':'p')+'|'+e.pairMember;
    if(seenEdits.has(key)) throw new HttpsError('invalid-argument','Pessoa repetida no bloco.'); seenEdits.add(key);}
  const ref=db.collection('tournaments').doc(tId),agoraIso=new Date().toISOString();
  // Migração preguiçosa de registros antigos: novas vagas já nascem com ID manual,
  // mas fotos legadas só tinham nome. O nonce é criado fora da transação para que um
  // retry preserve a mesma família de IDs; após a primeira gravação o nome nunca mais
  // é usado como identidade para esse registro.
  const legacyIdPrefix='legacy-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
  let legacyIdSequence=0;
  return db.runTransaction(async tx=>{
    const t=await _leTorneio(tx,ref,tId); if(!t) throw new HttpsError('not-found','Torneio não encontrado.');
    if(!_isTournamentAdmin(t,uid)) throw _drawFail('permission-denied','Só a organização altera inscrições.',{tId,uid});
    _assertLegacyRosterMutationAllowed(t, 'atribuição legada de categoria');
    const before=_antesDoMotor(t), valid=new Set(Array.isArray(t.combinedCategories)?t.combinedCategories:[]); let changed=0;
    const missing=[], categoryByTarget=new Map();
    const ensureManualIdentity=(target,e)=>{
      const next=()=>legacyIdPrefix+'-'+(++legacyIdSequence);
      if(e.pairMember){
        ['p1','p2'].forEach(side=>{const uidField=side+'Uid', manualField=side+'ManualId', nameField=side+'Name'; if(!target[uidField]&&!target[manualField]&&target[nameField])target[manualField]=next();});
      }else if(!target.uid&&!target.manualParticipantId&&(target.name||target.displayName)) target.manualParticipantId=next();
      if(Array.isArray(target.participants)) target.participants.forEach(slot=>{if(slot&&typeof slot==='object'&&!slot.uid&&!slot.manualParticipantId&&(slot.name||slot.displayName))slot.manualParticipantId=next();});
    };
    for(const e of clean){const pools=e.waitlist?[t.waitlist,t.standbyParticipants,t.monarchWaitlist]:[t.participants]; let target=null, ambiguous=false; for(const pool of pools){const found=_findEnrollmentAssignmentTarget(pool,e);if(found.ambiguous){ambiguous=true;break;} if(found.target){if(target&&target!==found.target){ambiguous=true;break;}target=found.target;}} if(!target||ambiguous){missing.push(ambiguous?'alvo ambíguo':(e.legacyName||e.manualParticipantId||e.uid));continue;}
      if(e.category!==undefined){const prior=categoryByTarget.get(target);if(prior!==undefined&&prior!==e.category) throw new HttpsError('invalid-argument','Dupla recebeu categorias diferentes no mesmo bloco.');categoryByTarget.set(target,e.category);}
      ensureManualIdentity(target,e);
      /* ⛔ O PAR {valor, marca} ANDA JUNTO, inclusive por MEMBRO de dupla — antes o membro recebia só
       * o valor, e o sanitizador (que agora exige a marca) o apagaria no próximo save: a decisão
       * evaporaria em silêncio. Apagar também é simétrico. ⛔ `misto` saiu do domínio: é CATEGORIA,
       * nunca gênero de pessoa. */
      if(e.gender!==undefined){if(e.pairMember){const _c=e.pairMember+'Gender',_f=e.pairMember+'GenderSource';if(e.gender){target[_c]=e.gender;target[_f]='organizador';}else{delete target[_c];delete target[_f];}}else if(e.gender){target.gender=e.gender;target.genderSource='organizador';}else{delete target.gender;delete target.genderSource;} changed++;}
      if(e.category!==undefined){if(e.category&&valid.size&&!valid.has(e.category)) throw new HttpsError('invalid-argument','Categoria não pertence ao torneio.'); if(e.category){target.categories=[e.category];target.category=e.category;target.categorySource='organizador';if(e.markWasUncategorized)target.wasUncategorized=true;else delete target.wasUncategorized;delete target.autoWeakestCat;delete target.staleCat;if(e.notifyCategory){if(!Array.isArray(t.categoryNotifications))t.categoryNotifications=[];t.categoryNotifications.push({targetUid:String(target.uid||target.p1Uid||''),targetName:String(target.displayName||target.name||''),category:e.category,source:'organizador',timestamp:Date.now(),read:false});t.categoryNotifications=t.categoryNotifications.slice(-200);}}else{target.categories=[];target.category='';if(e.uncategorizedByOrganizer){target.categorySource='organizador';target.wasUncategorized=true;}else{delete target.categorySource;delete target.wasUncategorized;}} changed++;}
      const profileUid=e.uid||((e.pairMember&&target[e.pairMember+'Uid'])||target.uid);
      // Uma dupla pode ter duas alterações na mesma chamada. Junta por UID antes de
      // escrever: assim cada perfil recebe uma única atualização transacional.
      /* ⛔ 23/set/2026 — NADA DO ORGANIZADOR ENTRA NO PERFIL GLOBAL. Primeiro saiu a categoria;
       * agora sai o GÊNERO, que era o último. Decisão do dono: o que o organizador define vale
       * DENTRO do torneio; o perfil é da pessoa. E ser organizador não prova consentimento —
       * inscrever terceiro é fluxo suportado (`selfEnrolled:false`, `addedByUid`).
       * ⭐ MEDIDO ANTES DE TIRAR, em toda a base: 181 slots com uid, **zero** divergências entre o
       * gênero do inscrito e o do perfil (174 só têm no perfil, 2 iguais). Ou seja, a escrita não
       * estava sustentando nada — o medo dos "19 leitores" era teórico.
       * ⚠️ Para a decisão NOVA do organizador valer no sorteio, quem decide é `genderSource` no
       * inscrito, respeitado pelo sanitizador e pelas duas hidratações.
       * [[project_categoria_do_organizador_vale_no_torneio]] */
    }
    /* ⚰️ O LAÇO QUE ESCREVIA `users/{uid}` SAIU INTEIRO em 23/set/2026 — categoria primeiro, gênero
     * depois. Esta porta não toca mais em perfil de ninguém. */
    /* Uma confirmação sem alvo era pior que erro: a tela limpava o âmbar e a dupla
     * voltava para "sem categoria" no refresh. A transação inteira falha para que o
     * organizador conserve as alterações pendentes e receba uma instrução honesta. */
    if(missing.length) throw new HttpsError('failed-precondition','Um ou mais inscritos não foram encontrados. Atualize a análise e tente novamente.');
    if(!changed)return {ok:true,changed:0,outcome:'unchanged',resolvedEntries:clean.length};
    const b=_gravaTorneio(tx,ref,t,before,{agoraIso}); return {ok:true,changed,tournament:b.clean,outcome:'assigned',resolvedEntries:clean.length};
  });
});

// ─── Formação manual dos times da classificatória ───────────────────────────
// A chave enviada pela tela é `_tSplit.chaveDoInscrito`: uid(s) ou manualParticipantId,
// nunca o nome visível. A transação recalcula todas as chaves no documento fresco e
// exige cobertura completa; por isso uma dupla não troca de time ao ser renomeada e o
// sorteio jamais recebe uma atribuição parcial para "completar" aleatoriamente.
exports.assignCompetitionTeams = onCall(async (request) => {
  const uid = request.auth && request.auth.uid, data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const rawTeams = Array.isArray(data.teams) ? data.teams.slice(0, 32) : null;
  const rawAssignments = Array.isArray(data.assignments) ? data.assignments.slice(0, 256) : null;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !rawTeams || !rawAssignments) throw new HttpsError('invalid-argument', 'Times e atribuições são obrigatórios.');
  const teams = rawTeams.map(team => ({
    id: String(team && team.id || '').trim().slice(0, 80),
    name: String(team && team.name || '').trim().slice(0, 80)
  }));
  const assignments = rawAssignments.map(item => ({
    entryKey: String(item && item.entryKey || '').trim().slice(0, 240),
    teamId: String(item && item.teamId || '').trim().slice(0, 80)
  }));
  if (teams.some(team => !team.id || !team.name) || new Set(teams.map(team => team.id)).size !== teams.length ||
      assignments.some(item => !item.entryKey || !item.teamId) || new Set(assignments.map(item => item.entryKey)).size !== assignments.length) {
    throw new HttpsError('invalid-argument', 'Times ou atribuições inválidos.');
  }
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização forma os times.', { tId, uid });
    _assertLegacyRosterMutationAllowed(t, 'formação legada de times');
    if (typeof hasDrawnBracket !== 'function') throw _drawFail('internal', 'Motor do sorteio indisponível no servidor.', { tId });
    if (hasDrawnBracket(t)) throw _drawFail('failed-precondition', 'Os times não podem mudar depois do sorteio.', { tId });
    const core = drawWindow && drawWindow.ScoreplaceTeamCompetition;
    const cfg = core && typeof core.normalize === 'function' ? core.normalize(t.teamCompetition) : null;
    if (!cfg || !cfg.enabled || cfg.formation !== 'manual') throw _drawFail('failed-precondition', 'A formação manual de times não está ativa.', { tId });
    if (teams.length !== cfg.teamCount) throw new HttpsError('invalid-argument', 'A quantidade de times não confere com a configuração.');
    const knownTeams = new Set(teams.map(team => team.id));
    if (assignments.some(item => !knownTeams.has(item.teamId))) throw new HttpsError('invalid-argument', 'Uma atribuição aponta para time inexistente.');
    const entries = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
    const isDouble = entry => entry && typeof entry === 'object' &&
      ((Array.isArray(entry.participants) && entry.participants.length >= 2) ||
       ((entry.p1Uid || entry.p1Name || entry.p1ManualId) && (entry.p2Uid || entry.p2Name || entry.p2ManualId)));
    if (!entries.length || entries.some(entry => !isDouble(entry))) throw _drawFail('failed-precondition', 'Forme todas as duplas antes de distribuir os times.', { tId });
    const byKey = new Map(entries.map(entry => [_tSplit.chaveDoInscrito(entry), entry]));
    if (byKey.size !== entries.length || assignments.length !== entries.length || assignments.some(item => !byKey.has(item.entryKey))) {
      throw _drawFail('failed-precondition', 'As duplas mudaram; atualize a tela antes de salvar os times.', { tId });
    }
    const before = _antesDoMotor(t);
    assignments.forEach(item => { byKey.get(item.entryKey).competitionTeamId = item.teamId; });
    t.competitionTeams = teams;
    const boundary = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, tournament: boundary.clean };
  });
});

exports.applyCategoryCommunicationMarkers = onCall(async (request) => {
  const uid = request.auth && request.auth.uid, data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const updates = Array.isArray(data.updates) ? data.updates.slice(0, 100).map(x => ({
    identity: String(x && x.identity || '').trim().slice(0, 180), clear: !!(x && x.clear),
    at: String(x && x.at || '').trim().slice(0, 40), fields: Array.isArray(x && x.fields) ? x.fields.map(v => String(v || '').trim().slice(0, 80)).filter(Boolean).slice(0, 8) : [], pending: String(x && x.pending || '').trim().slice(0, 240)
  })).filter(x => x.identity) : [];
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !updates.length) throw new HttpsError('invalid-argument', 'Marcadores inválidos.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização registra comunicação de categorias.', { tId, uid });
    _assertLegacyRosterMutationAllowed(t, 'marcadores legados de categoria');
    const before = _antesDoMotor(t), parts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
    let changed = false;
    const identityOf = p => String((p && (p.uid || p.p1Uid || p.displayName || p.name)) || '');
    for (const update of updates) {
      const participant = parts.find(p => identityOf(p) === update.identity);
      if (!participant) continue;
      if (update.clear) { if (participant.categoryCommPending) { delete participant.categoryCommPending; changed = true; } continue; }
      if (participant.categoryCommPending === update.pending && participant.categoryCommAt) continue;
      participant.categoryCommAt = update.at || agoraIso;
      participant.categoryCommFields = update.fields;
      participant.categoryCommPending = update.pending;
      changed = true;
    }
    if (!changed) return { ok: true, changed: false };
    if (!Array.isArray(t.participants)) t.participants = parts;
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, tournament: b.clean };
  });
});

function _queueProfileCategoryNotice(tx, ref, t, eventId, recipients, type, level, message, nowIso) {
  const unique = Array.from(new Set((recipients || []).map(String).filter(Boolean)));
  if (!unique.length || t.testModeEnabled === true || t.isSandbox || t.notificationsMuted || t.organizerOnly) return;
  tx.set(ref.collection('notificationOutbox').doc(_outboxDocIdPart(eventId)), {
    schema: 1, kind: 'tournament-notification', type, title: '🏷️ Categoria atualizada', message,
    tournamentId: String(t.id || ''), tournamentName: String(t.name || ''), level: level || 'all', recipients: unique,
    ctaLabel: 'Ver torneio', ctaUrl: 'https://scoreplace.app/#tournaments/' + String(t.id || ''),
    createdAt: nowIso, createdAtMs: Date.parse(nowIso), dispatchStatus: 'pending'
  }, { merge: true });
}
function _profileCategoryAdmins(t) {
  const out = new Set();
  if (t && t.creatorUid) out.add(String(t.creatorUid));
  (t && Array.isArray(t.adminUids) ? t.adminUids : []).forEach(v => { if (v) out.add(String(v)); });
  return Array.from(out);
}

exports.syncProfileTournamentCategory = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio inválido.');
  if (!drawWindow || !drawWindow._categoryMutationsCore || typeof drawWindow._categoryMutationsCore.syncProfile !== 'function') throw new HttpsError('internal', 'Núcleo de categorias indisponível no servidor.');
  const ref = db.collection('tournaments').doc(tId), nowIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    _assertLegacyRosterMutationAllowed(t, 'sincronização legada de categoria do perfil');
    const profileSnap = await tx.get(db.collection('users').doc(uid));
    const profile = profileSnap.exists ? (profileSnap.data() || {}) : {};
    const before = _antesDoMotor(t), outcome = drawWindow._categoryMutationsCore.syncProfile(t, profile, uid, nowIso);
    if (!outcome.changed) return { ok: true, changed: false, action: outcome.action || 'unchanged' };
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso: nowIso });
    if (outcome.action === 'direct') {
      _queueProfileCategoryNotice(tx, ref, t, 'profile-category-direct-' + _outboxDocIdPart(uid) + '-' + Date.parse(nowIso), [uid], 'category-change-result', 'all', 'Sua categoria em "' + String(t.name || 'torneio') + '" foi atualizada para ' + String(outcome.toCat || '') + ' com base no seu perfil.', nowIso);
    } else if (outcome.action === 'requested') {
      const r = outcome.request || {};
      _queueProfileCategoryNotice(tx, ref, t, 'profile-category-request-' + _outboxDocIdPart(uid) + '-' + Date.parse(nowIso), _profileCategoryAdmins(t), 'category-change-request', 'fundamental', String(r.playerName || 'Participante') + ' atualizou o perfil e pediu mudança de categoria: ' + String(r.fromCat || 'sem categoria') + ' → ' + String(r.toCat || '') + '. Aprove ou recuse nas Categorias.', nowIso);
    }
    return { ok: true, changed: true, action: outcome.action, tournament: b.clean };
  });
});

exports.resolveProfileTournamentCategoryChange = onCall(async (request) => {
  const uid = request.auth && request.auth.uid, data = request.data || {};
  const tId = String(data.tournamentId || '').trim(), participantUid = String(data.participantUid || '').trim(), approve = !!data.approve;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !participantUid) throw new HttpsError('invalid-argument', 'Pedido de categoria inválido.');
  if (!drawWindow || !drawWindow._categoryMutationsCore || typeof drawWindow._categoryMutationsCore.resolveProfile !== 'function') throw new HttpsError('internal', 'Núcleo de categorias indisponível no servidor.');
  const ref = db.collection('tournaments').doc(tId), nowIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização decide mudança de categoria.', { tId, uid });
    _assertLegacyRosterMutationAllowed(t, 'decisão legada de categoria do perfil');
    const before = _antesDoMotor(t), outcome = drawWindow._categoryMutationsCore.resolveProfile(t, participantUid, approve, nowIso);
    if (!outcome.changed) return { ok: true, changed: false, action: outcome.action || 'missing' };
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso: nowIso }), r = outcome.request || {};
    const message = approve
      ? 'Sua categoria em "' + String(t.name || 'torneio') + '" foi atualizada para ' + String(r.toCat || '') + '.'
      : 'Sua mudança de categoria em "' + String(t.name || 'torneio') + '" foi recusada pela organização; você segue em ' + String(r.fromCat || 'sua categoria atual') + '.';
    _queueProfileCategoryNotice(tx, ref, t, 'profile-category-' + (approve ? 'approved-' : 'rejected-') + _outboxDocIdPart(participantUid) + '-' + _outboxDocIdPart(r.requestedAt), [participantUid], 'category-change-result', 'all', message, nowIso);
    return { ok: true, changed: true, action: outcome.action, tournament: b.clean };
  });
});

exports.normalizeTournamentCategories = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio inválido.');
  if (!drawWindow || !drawWindow._categoryMutationsCore || typeof drawWindow._categoryMutationsCore.normalize !== 'function') {
    throw new HttpsError('internal', 'Núcleo de categorias indisponível no servidor.');
  }
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização normaliza categorias.', { tId, uid });
    _assertLegacyRosterMutationAllowed(t, 'normalização legada de categorias');
    const before = _antesDoMotor(t);
    if (!drawWindow._categoryMutationsCore.normalize(t)) return { ok: true, changed: false };
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, tournament: b.clean };
  });
});

exports.autoAssignTournamentCategories = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio inválido.');
  if (!drawWindow || !drawWindow._categoryMutationsCore || typeof drawWindow._categoryMutationsCore.autoAssign !== 'function') {
    throw new HttpsError('internal', 'Núcleo de categorias indisponível no servidor.');
  }
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização enquadra participantes.', { tId, uid });
    _assertLegacyRosterMutationAllowed(t, 'enquadramento automático legado');
    // Hidrate somente a cópia transacional com o perfil canônico. Nada do perfil
    // volta para o browser e nenhum snapshot local participa da decisão.
    const participants = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
    const profileIds = [...new Set(participants.flatMap(p => p && typeof p === 'object' ? [p.uid, p.p1Uid, p.p2Uid].filter(Boolean).map(String) : []))];
    const profiles = new Map();
    for (const profileUid of profileIds) {
      const user = await tx.get(db.collection('users').doc(profileUid));
      if (user.exists) profiles.set(profileUid, user.data() || {});
    }
    participants.forEach(p => {
      if (!p || typeof p !== 'object') return;
      const profile = profiles.get(String(p.uid || p.p1Uid || ''));
      if (!profile) return;
      if (!p.birthDate && profile.birthDate) p.birthDate = profile.birthDate;
      if ((!p.skillBySport || !Object.values(p.skillBySport).some(Boolean)) && profile.skillBySport) p.skillBySport = profile.skillBySport;
      if (!p.defaultCategory && profile.defaultCategory) p.defaultCategory = profile.defaultCategory;
      if (!p.gender && profile.gender) p.gender = profile.gender;
    });
    if (!Array.isArray(t.participants)) t.participants = participants;
    const before = _antesDoMotor(t);
    const outcome = drawWindow._categoryMutationsCore.autoAssign(t);
    if (!outcome.changed) return { ok: true, changed: false, assigned: 0 };
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, assigned: outcome.assigned, tournament: b.clean };
  });
});

exports.mergeTournamentCategories = onCall(async (request) => {
  const uid = request.auth && request.auth.uid, data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const sourceCat = String(data.sourceCat || '').trim().slice(0, 80);
  const targetCat = String(data.targetCat || '').trim().slice(0, 80);
  const mergedName = String(data.mergedName || '').trim().slice(0, 160);
  const timestamp = Number(data.timestamp) || Date.now();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !sourceCat || !targetCat || sourceCat === targetCat || !mergedName) throw new HttpsError('invalid-argument', 'Categorias inválidas para mesclagem.');
  if (!drawWindow || !drawWindow._categoryMutationsCore || typeof drawWindow._categoryMutationsCore.merge !== 'function') throw new HttpsError('internal', 'Núcleo de categorias indisponível no servidor.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização mescla categorias.', { tId, uid });
    _assertLegacyRosterMutationAllowed(t, 'mesclagem legada de categorias');
    const cats = Array.isArray(t.combinedCategories) ? t.combinedCategories : [];
    if (!cats.includes(sourceCat) || !cats.includes(targetCat)) return { ok: true, changed: false, reason: 'categories-changed' };
    const before = _antesDoMotor(t);
    if (!drawWindow._categoryMutationsCore.merge(t, sourceCat, targetCat, mergedName, timestamp)) return { ok: true, changed: false };
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, tournament: b.clean };
  });
});

exports.deleteEmptyTournamentCategory = onCall(async (request) => {
  const uid = request.auth && request.auth.uid, data = request.data || {};
  const tId = String(data.tournamentId || '').trim(), category = String(data.category || '').trim().slice(0, 80);
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !category) throw new HttpsError('invalid-argument', 'Categoria inválida.');
  if (!drawWindow || !drawWindow._categoryMutationsCore || typeof drawWindow._categoryMutationsCore.deleteEmpty !== 'function') throw new HttpsError('internal', 'Núcleo de categorias indisponível no servidor.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização exclui categorias.', { tId, uid });
    if (t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint) {
      await _assertCategoryConfigBeforeDraw(tx, ref, t);
      if (!Array.isArray(t.categoryDefinitions)) throw new HttpsError('failed-precondition', 'Definições canônicas de categoria ausentes.');
      const matches = t.categoryDefinitions.filter(def => def && def.label === category);
      const excluded = Array.isArray(t.excludedCategories) ? t.excludedCategories : [];
      const normalize = label => String(label || '').trim().normalize('NFKC').toLocaleLowerCase('pt-BR');
      const nextExcluded = excluded.filter(label => normalize(label) !== normalize(category));
      if (matches.length !== 1) {
        if (nextExcluded.length === excluded.length) return { ok:true, changed:false, outcome:'missing' };
        tx.update(ref, { excludedCategories:nextExcluded, updatedAt:FieldValue.serverTimestamp() });
        return { ok:true, changed:true, outcome:'exclusion-cleared' };
      }
      const definition = matches[0];
      const prices = t.registrationSettings && t.registrationSettings.pricing;
      if ((prices && prices.mode === 'category' && Object.prototype.hasOwnProperty.call(prices.centsByCategory || {}, category))
        || Object.prototype.hasOwnProperty.call(t.maxParticipantsByCategory || {}, category)) {
        throw new HttpsError('failed-precondition', 'Remova primeiro o preço ou o limite de vagas desta categoria.');
      }
      const next = t.categoryDefinitions.filter(def => def && def.id !== definition.id);
      const categoryChange = await _categoryDefinitionsForLabels(tx, ref, t, next.map(def => def.label));
      _writeCategoryRemoval(tx, ref, t, categoryChange.removal, categoryChange.reservations);
      tx.update(ref, { categoryDefinitions:next, combinedCategories:next.map(def => def.label),
        canonicalRegistrationMigration:t.canonicalRegistrationMigration,
        ...(categoryChange.reservations ? { placeholderReservations:categoryChange.reservations } : {}),
        updatedAt:FieldValue.serverTimestamp() });
      return { ok:true, changed:true, outcome:'deleted' };
    }
    _assertLegacyRosterMutationAllowed(t, 'exclusão legada de categoria');
    const excluded = Array.isArray(t.excludedCategories) ? t.excludedCategories : [];
    const normalize = label => String(label || '').trim().normalize('NFKC').toLocaleLowerCase('pt-BR');
    const nextExcluded = excluded.filter(label => normalize(label) !== normalize(category));
    const exclusionCleared = nextExcluded.length !== excluded.length;
    const before = _antesDoMotor(t), outcome = drawWindow._categoryMutationsCore.deleteEmpty(t, category);
    if (outcome !== true && !exclusionCleared) return { ok: true, changed: false, outcome };
    if (exclusionCleared) t.excludedCategories = nextExcluded;
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, outcome: outcome === true ? 'deleted' : 'exclusion-cleared', tournament: b.clean };
  });
});

exports.undoTournamentCategoryMerge = onCall(async (request) => {
  const uid = request.auth && request.auth.uid, data = request.data || {}, i = data.mergeIdentity || {};
  const tId = String(data.tournamentId || '').trim();
  const identity = { timestamp: Number(i.timestamp), mergedName: String(i.mergedName || '').trim().slice(0,160), sourceCat: String(i.sourceCat || '').trim().slice(0,80), targetCat: String(i.targetCat || '').trim().slice(0,80) };
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !Number.isFinite(identity.timestamp) || !identity.mergedName || !identity.sourceCat || !identity.targetCat) throw new HttpsError('invalid-argument', 'Mesclagem inválida.');
  if (!drawWindow || !drawWindow._categoryMutationsCore || typeof drawWindow._categoryMutationsCore.unmerge !== 'function') throw new HttpsError('internal', 'Núcleo de categorias indisponível no servidor.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => { const t=await _leTorneio(tx,ref,tId); if(!t) throw new HttpsError('not-found','Torneio não encontrado.'); if(!_isTournamentAdmin(t,uid)) throw _drawFail('permission-denied','Só a organização desfaz a mesclagem.',{tId,uid}); _assertLegacyRosterMutationAllowed(t, 'desfazer legado de mesclagem de categorias'); const before=_antesDoMotor(t); if(!drawWindow._categoryMutationsCore.unmerge(t,identity)) return {ok:true,changed:false}; const b=_gravaTorneio(tx,ref,t,before,{agoraIso}); return {ok:true,changed:true,tournament:b.clean}; });
});

exports.undoInferredTournamentCategoryMerge = onCall(async (request) => {
  const uid = request.auth && request.auth.uid, data = request.data || {}, tId = String(data.tournamentId || '').trim(), mergedName = String(data.mergedName || '').trim().slice(0,160);
  const inferredCats = Array.isArray(data.inferredCats) ? [...new Set(data.inferredCats.map(x=>String(x||'').trim().slice(0,80)).filter(Boolean))].slice(0,12) : [];
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !mergedName || inferredCats.length < 2) throw new HttpsError('invalid-argument', 'Categorias inferidas inválidas.');
  if (!drawWindow || !drawWindow._categoryMutationsCore || typeof drawWindow._categoryMutationsCore.unmergeInferred !== 'function') throw new HttpsError('internal', 'Núcleo de categorias indisponível no servidor.');
  const ref=db.collection('tournaments').doc(tId),agoraIso=new Date().toISOString();
  return db.runTransaction(async tx=>{const t=await _leTorneio(tx,ref,tId);if(!t)throw new HttpsError('not-found','Torneio não encontrado.');if(!_isTournamentAdmin(t,uid))throw _drawFail('permission-denied','Só a organização desfaz a mesclagem.',{tId,uid});_assertLegacyRosterMutationAllowed(t, 'desfazer legado de mesclagem inferida');const before=_antesDoMotor(t);if(!drawWindow._categoryMutationsCore.unmergeInferred(t,mergedName,inferredCats))return {ok:true,changed:false};const b=_gravaTorneio(tx,ref,t,before,{agoraIso});return {ok:true,changed:true,tournament:b.clean};});
});

// ─── Escolha de equilíbrio antes do sorteio: uma intenção, uma transação ───────
exports.setDrawBalanceChoice = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  if (data.genderRatioDisabled !== undefined && typeof data.genderRatioDisabled !== 'boolean') {
    throw new HttpsError('invalid-argument', 'A opção de proporção deve ser verdadeira ou falsa.');
  }
  const tId = String(data.tournamentId || '').trim();
  const mode = String(data.mode || '').trim();
  const ratio = String(data.ratio || '').trim();
  const locked = data.locked !== false;
  const raw = mode==='livre' ? [] : (Array.isArray(data.assignments) && data.assignments.length<=100 ? data.assignments : null);
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !['livre', 'equilibrado'].includes(mode) || !raw) {
    throw new HttpsError('invalid-argument', 'Escolha de equilíbrio inválida.');
  }
  const assignments = raw.map(item => ({
    uid: String(item && item.uid || '').trim(),
    manualParticipantId:String(item && item.manualParticipantId || '').trim(),
    categoryId:String(item && item.categoryId || '').trim(),
    name: String(item && item.name || '').trim().slice(0, 120),
    gender: String(item && item.gender || '').trim()
  }));
  if (assignments.some(item => (!item.uid && !item.manualParticipantId && !item.name) || !['feminino', 'masculino'].includes(item.gender))) {
    throw new HttpsError('invalid-argument', 'Gênero ou participante inválido.');
  }
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização define o equilíbrio do sorteio.', { tId, uid });
    if(t.canonicalRegistrationMigration?.fingerprint) {
      if(_drawCheckpoint.locked(t) || ['capturing','resetting'].includes(t.rehearsal?.state))
        throw new HttpsError('failed-precondition','A fotografia do sorteio está em andamento. Tente novamente ao terminar.');
      var phaseIndex=Number(t.currentPhaseIndex || 0),phase=t.phases?.[phaseIndex];
      var rotation=phase?.classification?.partnerRotation==='groups' || phase?.superEight ||
        (!phaseIndex && ['rotation_groups','rotation_groups_8','super_eight'].includes(t.fmt2?.parceria));
      var effectiveMode=mode==='equilibrado' && !rotation && drawWindow._ratioAppliesTo(t) ? 'equilibrado' : 'livre';
      var patch={_drawBalanceMode:effectiveMode,equilibrado:effectiveMode==='equilibrado',
        genderRatioDisabled:effectiveMode==='livre' || data.genderRatioDisabled===true,
        wlGroupBalance:effectiveMode==='livre' || !locked?'livre':'equilibrado',updatedAt:agoraIso};
      var updates=[];
      if(effectiveMode==='equilibrado' && assignments.length) {
        var snapshot=await tx.get(ref.collection('registrations'));
        if(snapshot.size!==Number(t.canonicalRegistrationMigration.registrationCount)) throw new HttpsError('failed-precondition','Inscrições divergentes; atualize o elenco.');
        var docs=snapshot.docs.map(doc=>({ref:doc.ref,data:doc.data(),id:doc.id})),seen=new Set();
        for(var item of assignments) {
          if(!!item.uid===!!item.manualParticipantId) throw new HttpsError('invalid-argument','Informe UID ou identidade manual da inscrição.');
          var found=docs.filter(doc=>doc.data.status==='confirmed' && (!item.categoryId || doc.data.categoryId===item.categoryId) &&
            (item.uid?doc.data.participantUid===item.uid:doc.data.manualParticipantId===item.manualParticipantId));
          if(found.length!==1 || found[0].data.registrationId!==found[0].id) throw new HttpsError('failed-precondition','Inscrição ausente ou ambígua; informe a categoria e atualize o elenco.');
          if(seen.has(found[0].id)) throw new HttpsError('invalid-argument','Inscrição repetida na atribuição de gênero.');
          seen.add(found[0].id);updates.push({ref:found[0].ref,gender:item.gender});
        }
      }
      if(effectiveMode==='equilibrado' && !patch.genderRatioDisabled && drawWindow._GENDER_RATIOS?.[ratio]) {
        var index=Number(t.currentPhaseIndex || 0);
        if(Array.isArray(t.phases) && t.phases[index]) patch.phases=t.phases.map((phase,i)=>i===index?Object.assign({},phase,{genderRatio:ratio}):phase);
        else patch.genderRatio=ratio;
      }
      updates.forEach(item=>tx.update(item.ref,{gender:item.gender,genderSource:'organizador',updatedAt:agoraIso}));
      tx.update(ref,patch);
      return {ok:true,changed:true,tournament:Object.assign({},t,patch)};
    }
    _assertLegacyRosterMutationAllowed(t, 'equilíbrio legado do sorteio');
    const before = _antesDoMotor(t);
    const find = item => (t.participants || []).find(participant => {
      if (!participant || typeof participant !== 'object') return false;
      if (item.uid) return String(participant.uid || '') === item.uid;
      return !participant.uid && (String(participant.displayName || participant.name || '') === item.name);
    });
    for (const item of assignments) {
      const participant = find(item);
      if (!participant) continue;
      participant.gender = item.gender;
      /* ⭐ A DECISÃO FICA AQUI, no inscrito, e é `genderSource` que a faz valer: o sanitizador
       * preserva o par marcado e as duas hidratações não o sobrescrevem pelo perfil. */
      participant.genderSource = 'organizador';
    }
    // Os dois campos são consumidos por motores diferentes. Mantê-los juntos aqui
    // impede que a formação de duplas e o espalhamento por grupo leiam decisões opostas.
    t._drawBalanceMode = mode;
    t.equilibrado = mode === 'equilibrado';
    if (data.genderRatioDisabled !== undefined) t.genderRatioDisabled = data.genderRatioDisabled;
    const hasRatio = drawWindow && drawWindow._GENDER_RATIOS && drawWindow._GENDER_RATIOS[ratio];
    const ratioApplies = !drawWindow || typeof drawWindow._ratioAppliesTo !== 'function' || drawWindow._ratioAppliesTo(t);
    if (mode === 'equilibrado' && hasRatio && ratioApplies && t.genderRatioDisabled !== true) {
      const phaseIndex = Number.isInteger(t.currentPhaseIndex) ? t.currentPhaseIndex : 0;
      if (Array.isArray(t.phases) && t.phases[phaseIndex]) t.phases[phaseIndex].genderRatio = ratio;
      else t.genderRatio = ratio;
      t.wlGroupBalance = locked ? 'equilibrado' : 'livre';
    }
    /* ⚰️ A ESCRITA NO PERFIL SAIU DAQUI em 23/set/2026, junto com a da outra porta. O equilíbrio da
     * proporção é decisão DO TORNEIO; o gênero no cadastro global é da pessoa. Ser organizador não
     * prova consentimento — inscrever terceiro é fluxo suportado. */
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, tournament: b.clean };
  });
});

// ─── Metadados de apresentação: comandos estreitos, nunca ficha inteira ───────────


// ─── Fechamento por prazo: a tela pede; a organização e o servidor confirmam ─────
exports.closeExpiredEnrollment = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  const ref = db.collection('tournaments').doc(tId), agora = Date.now(), agoraIso = new Date(agora).toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização fecha inscrições por prazo.', { tId, uid });
    const deadline = Date.parse(t.registrationLimit || '');
    if (!Number.isFinite(deadline) || deadline > agora) return { ok:true, changed:false, reason:'not-expired' };
    if (t.status === 'closed' || t.status === 'finished' || hasDrawnBracket(t)) return { ok:true, changed:false, reason:'already-closed-or-drawn' };
    const antes = _antesDoMotor(t); t.status = 'closed';
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

// A tela pode pedir o fecho para refletir a mudança imediatamente, mas não
// recebe nem persiste um torneio: a decisão e toda escrita vivem no servidor.
exports.closeExpiredLeagueSeason = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  const ref = db.collection('tournaments').doc(tId);
  const pre = await _leTorneio(_TX_LEITURA, ref, tId);
  if (!pre) throw new HttpsError('not-found', 'Torneio não encontrado.');
  if (!_isTournamentAdmin(pre, uid)) throw _drawFail('permission-denied', 'Só a organização encerra a temporada.', { tId, uid });
  return _closeExpiredLeagueSeason(ref, tId, new Date().toISOString());
});

// Mesma porta de configuração usada pelos toggles da Análise; sem preflight público
// a mudança visual de categoria nunca chega à validação/autorização abaixo.
exports.setTournamentCategoryConfig = onCall({ invoker: 'public' }, async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const cleanList = value => Array.isArray(value) ? [...new Set(value.map(v => String(v).trim()).filter(v => v && v.length <= 48))].slice(0, 12) : null;
  const genderCategories = cleanList(data.genderCategories), skillCategories = cleanList(data.skillCategories);
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !genderCategories || !skillCategories) throw new HttpsError('invalid-argument', 'Categorias inválidas.');
  const combinedCategories = !genderCategories.length ? skillCategories.slice() : !skillCategories.length ? genderCategories.slice() : genderCategories.flatMap(g => skillCategories.map(sk => g + ' ' + sk));
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização configura categorias.', { tId, uid });
    const sameAxes = JSON.stringify(t.genderCategories || []) === JSON.stringify(genderCategories) &&
      JSON.stringify(t.skillCategories || []) === JSON.stringify(skillCategories);
    const canonical = !!(t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint);
    if (sameAxes && !canonical) return { ok:true, changed:false };
    // Uma edição pela porta tipada pode ter mudado o rótulo sem tocar os eixos.
    // A chamada antiga com os mesmos eixos não pode desfazer isso em silêncio.
    if (sameAxes && JSON.stringify(t.combinedCategories || []) !== JSON.stringify(combinedCategories)) {
      throw new HttpsError('failed-precondition', 'Categorias foram editadas em outra tela. Recarregue antes de alterá-las.');
    }
    if (sameAxes && Array.isArray(t.categoryDefinitions) &&
        JSON.stringify(t.categoryDefinitions.map((def) => def && def.label)) === JSON.stringify(combinedCategories)) {
      return { ok:true, changed:false };
    }
    await _assertCategoryConfigBeforeDraw(tx, ref, t);
    if (canonical && !Array.isArray(data.expectedCategoryDefinitions)) {
      throw new HttpsError('failed-precondition', 'Atualize o aplicativo antes de editar as categorias deste torneio.');
    }
    if (canonical && (!Array.isArray(t.categoryDefinitions)
        || JSON.stringify(data.expectedCategoryDefinitions) !== JSON.stringify(t.categoryDefinitions))) {
      throw new HttpsError('failed-precondition', 'Categorias foram editadas em outra tela. Recarregue antes de alterá-las.');
    }
    if (!canonical) _assertLegacyRosterMutationAllowed(t, 'configuração legada de categorias');
    const categoryChange = canonical ? await _categoryDefinitionsForLabels(tx, ref, t, combinedCategories) : null;
    const antes = _antesDoMotor(t); t.genderCategories = genderCategories; t.skillCategories = skillCategories; t.combinedCategories = combinedCategories;
    if (canonical) {
      t.categoryDefinitions = categoryChange.definitions;
      _writeCategoryRemoval(tx, ref, t, categoryChange.removal, categoryChange.reservations);
    }
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

// ─── Entrada tardia da fase: decisão administrativa, nunca mutação da aba ───
exports.setPhaseLateEnrollment = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const mode = String(data.mode || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !['expand', 'closed', 'standby'].includes(mode)) throw new HttpsError('invalid-argument', 'Modo de entrada tardia inválido.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização altera a entrada tardia.', { tId, uid });
    if (t.rulesContractVersion >= 2 && t.status === 'finished') throw _drawFail('failed-precondition', 'O torneio já foi encerrado.', { tId });
    const current = Number.isInteger(t.currentPhaseIndex) ? t.currentPhaseIndex : 0;
    const phase = Array.isArray(t.phases) ? t.phases[current] : null;
    // Com inscrições fechadas, novos confrontos deixam de ser uma opção.
    const matchups = require('./phase-late-enrollment-core')
      .nextPhaseLateEnrollment(mode).newMatchups;
    if (t.lateEnrollment === mode && t.newMatchups === matchups &&
        (!phase || (phase.lateEnrollment === mode && phase.newMatchups === matchups))) return { ok: true, changed: false };
    const before = _antesDoMotor(t);
    t.lateEnrollment = mode;
    t.newMatchups = matchups;
    if (phase) { phase.lateEnrollment = mode; phase.newMatchups = matchups; }
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, tournament: b.clean };
  });
});

// O preflight CORS precisa alcançar a callable; login e permissão continuam
// obrigatórios dentro do comando, como nas demais edições administrativas.
exports.setTournamentBranding = onCall({ invoker: 'public' }, async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const logoData = String(data.logoData || '');
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !/^data:image\/(png|jpe?g|webp);base64,/i.test(logoData) || logoData.length > 2 * 1024 * 1024) throw new HttpsError('invalid-argument', 'Logo inválido.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização altera o logo.', { tId, uid });
    if (t.logoData === logoData && !t.logoUrl && t.logoLocked === true) return { ok:true, changed:false };
    const antes = _antesDoMotor(t); t.logoData = logoData; delete t.logoUrl; t.logoLocked = true;
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

exports.setTournamentFlyerPrefs = onCall({ invoker: 'public' }, async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const raw = data.prefs;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !raw || typeof raw !== 'object' || Array.isArray(raw)) throw new HttpsError('invalid-argument', 'Preferências inválidas.');
  const prefs = {
    content: String(raw.content || '').slice(0, 64), paper: String(raw.paper || '').slice(0, 32), color: String(raw.color || '').slice(0, 32),
    orient: String(raw.orient || '').slice(0, 32), sizes: Array.isArray(raw.sizes) ? raw.sizes.slice(0, 12).map(v => String(v).slice(0, 32)) : [], phrase: String(raw.phrase || '').slice(0, 280)
  };
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização altera as preferências.', { tId, uid });
    if (JSON.stringify(t.flyerPrintPrefs || null) === JSON.stringify(prefs)) return { ok:true, changed:false };
    const antes = _antesDoMotor(t); t.flyerPrintPrefs = prefs;
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

// ─── Edição da ficha: contrato explícito, sem snapshot do navegador ───────────
// L7.P1.34: a tela só pode propor campos declarativos da configuração. Qualquer
// detalhe de identidade, elenco, fila, jogos, resultados, fases materializadas ou
// ciclo de vida fica fora desta lista e só possui comandos próprios no servidor.
const _CAMPOS_CONFIG_TORNEIO = new Set([
  'name','testModeEnabled','preserveDrawOnTestReset','isPublic','membersOnly','organizerOnly','format','sport','startDate','endDate','endTimeEstimated','roundBounds','roundBoundsEditorEnabled','registrationOpenAt','registrationLimit',
  'enrollmentMode','registrationSettings','mixedPairingSeparated','manualPairing','teamSize','gameTypes',
  // A capacidade por categoria é declarativa; o total que a tela calcula continua
  // em maxParticipants para os fluxos legados de inscrição. Os dois precisam passar
  // pela mesma porta de edição, senão a ficha salva recusaria 16 × 6 = 96.
  'maxParticipants','maxParticipantsPerCategory','maxParticipantsByCategory','autoCloseOnFull','enrollmentLimitMode','targetSlots','callPolicy','waitlistCapacity','waitlistCallPolicy',
  'resultEntry','tvResultVisibility','woScope','lateEnrollment','newMatchups','venue','venueAccess','venueLat',
  'venueLon','venueAddress','venuePlaceId','venueCity','venueState','venueCountry',
  'venuePhotoUrl','coverUrl','coverMode','coverColor','coverGradientColor','coverGradientEnabled','coverGradientAngle','coverGradientBalance','coverGradientBlend','titleColor','dateCardColors','logoUrl','logoLocked','logoShape','logoRadius','logoAspect','courtCount',
  'courtNames','courtOrder','callTime','warmupTime','gameDuration','scoring','swissRounds',
  'drawFirstDate','drawFirstTime','drawIntervalDays','drawManual','superEight','superEightDrawMode','superEightRounds','partnerRotation','rotationRounds','setupScope','superEightSetupScope','temporada','equilibrado',
  'clusterSize','balanceBy','genderRatio','genderRatioDisabled','wlGroupBalance','ligaNewPlayerScore',
  'ligaInactivity','ligaInactivityX','allowSelfDeactivation','ligaOpenEnrollment',
  'ligaRoundFormat','ligaDrawMode','ligaTurnos','ligaRRSchedule','rankingRemainderPolicy','rankingSitOutScoring',
  'ligaSeasonMonths','elimRankingType','gruposCount','gruposClassified','gruposEqualOnly','turnos',
  'teamCompetition','categorySchedule','scheduleWindow','groupFormation',
  'gruposSeedVip','gruposSeedCategory','drawMode','reiRainhaGroupsBy','monarchAdvanceToElim',
  /* ⛔ COMO A CHAVE RESOLVE O RESTO (repescagem · folga · sobra única). É configuração declarativa
   * e escolha do organizador, então pertence a esta lista — sem ela, criar ou editar um torneio
   * com a escolha nova é RECUSADO pelo servidor. O valor é fechado no cliente e reconferido pelo
   * motor, que cai em `repescagem` diante de qualquer coisa que não reconheça. */
  'politicaDaChave',
  'phase1Name','rankingPrimary','tiebreakers','tiebreakersExcluded','advancedScoring','tvLayout','tvScreens','tvActiveScreen','tvRotation','genderCategories',
  'skillCategories','ageCategories','customCategories','combinedCategories','excludedCategories','rigor','rigorRequire',
  'fmt2','phases','officialGroupsByCategory','officialGroupNamesByCategory'
]);
/* ⛔ `roundBounds` NÃO É ESTRUTURA — É CALENDÁRIO. Relato do dono (12/set/2026, Confra com a
 * Fase 2 rodando): _"não consigo salvar alterações nas datas"_, e a recusa — depois de passar a
 * NOMEAR o campo — apontou o culpado: `roundBounds`.
 * Ele é a DIVISÃO DE PRAZOS das rodadas da fase 1: move data-limite, não cria nem apaga rodada,
 * não mexe em chave, grupo ou formato. A prova de que isto já era entendido está uma linha
 * abaixo: `_CONFIG_FASE_ATIVA` — a lista do que um torneio JÁ SORTEADO aceita mudar DENTRO de
 * `phases` — sempre incluiu `roundBounds`. O mesmo dado era editável dentro da fase e congelado
 * no espelho de topo; o formulário manda os dois, e o de topo derrubava o pedido inteiro.
 * ⚠️ E não há como ele recriar rodada: quem lê (`_normaliza`) confere o tamanho contra o número
 * de rodadas da fase e, se não bater, DESCARTA o arranjo e volta pra divisão igual.
 * Os demais campos desta lista continuam onde estavam — esses sim redesenham a chave. */
const _CONFIG_ESTRUTURAL = new Set([
  'format','sport','teamSize','gameTypes','drawMode','fmt2','phases','swissRounds','superEight','superEightDrawMode','superEightRounds','partnerRotation','rotationRounds','registrationSettings','genderRatioDisabled',
  'gruposCount','gruposClassified','gruposEqualOnly','gruposSeedVip','gruposSeedCategory',
  'teamCompetition','categorySchedule','turnos','categoryDefinitions','groupFormation',
  'ligaRoundFormat','ligaDrawMode','ligaTurnos','ligaRRSchedule','rankingRemainderPolicy','rankingSitOutScoring','monarchAdvanceToElim',
  /* ⛔⛔⛔ COMO A CHAVE RESOLVE O RESTO É ESTRUTURAL: ela decide quem espera a estreia, quem volta
   * depois de perder e onde cai a folga. Trocá-la com a chave já sorteada redesenha confrontos que as
   * pessoas já viram e muda quem está dentro e quem está fora.
   * ⇒ Estando nesta lista, o SERVIDOR recusa a alteração depois do sorteio — e é aqui que a trava tem
   * de morar. Eu a tinha posto no cliente, lendo o objeto do FORMULÁRIO em vez do torneio gravado:
   * ela nunca via que já havia chave, e ainda seria contornável. Trava de cliente não é trava. */
  'politicaDaChave'
]);
const _CONFIG_FASE_ATIVA = new Set(['name','startDate','endDate','roundBounds']);
function _clonaConfigDeclarativa(value, depth, path) {
  const d = depth || 0;
  const at = Array.isArray(path) ? path : [];
  if (d > 6) throw new HttpsError('invalid-argument', 'Configuração profunda demais.');
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new HttpsError('invalid-argument', 'Número de configuração inválido.');
    return value;
  }
  if (typeof value === 'string') {
    if (value.length > 8192) throw new HttpsError('invalid-argument', 'Texto de configuração grande demais.');
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > (['scheduleWindow.interleavedPlan.blocks','scheduleWindow.interleavedPlan.groupAssignments'].includes(at.join('.')) ? 400 : 128)) throw new HttpsError('invalid-argument', 'Lista de configuração grande demais.');
    return value.map(v => _clonaConfigDeclarativa(v, d + 1, at.concat('*')));
  }
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new HttpsError('invalid-argument', 'Objeto de configuração inválido.');
  }
  const keys = Object.keys(value);
  if (keys.length > 64) throw new HttpsError('invalid-argument', 'Objeto de configuração grande demais.');
  const out = {};
  const parent = at.join('.');
  const numericCategoryMap = parent === 'maxParticipantsByCategory' || ['pairsPerTeamByCategory', 'gamesPerPairByCategory'].some(map =>
    parent === 'teamCompetition.schedule.' + map ||
    parent === 'fmt2.teamCompetition.schedule.' + map ||
    parent === 'phases.*.teamCompetition.schedule.' + map);
  const categoryMap = numericCategoryMap || [
    'teamCompetition.schedule.groupFormationByCategory',
    'fmt2.teamCompetition.schedule.groupFormationByCategory',
    'phases.*.teamCompetition.schedule.groupFormationByCategory'
  ].includes(parent);
  keys.forEach(k => {
    const unsafe = ['__proto__', 'constructor', 'prototype'].includes(k);
    const allowed = categoryMap
      ? !!k.trim() && k.length <= 160 && !/[\x00-\x1f\x7f]/.test(k)
      : /^[A-Za-z0-9_-]{1,80}$/.test(k);
    if (unsafe || !allowed) throw new HttpsError('invalid-argument', 'Chave de configuração inválida.');
    if (numericCategoryMap && (typeof value[k] !== 'number' || !Number.isFinite(value[k]))) {
      throw new HttpsError('invalid-argument', 'Número de configuração inválido.');
    }
    out[k] = _clonaConfigDeclarativa(value[k], d + 1, at.concat(k));
  });
  return out;
}
function _fasesDeConfiguracaoAtualizaveis(atual, proposta) {
  if (!Array.isArray(proposta) || proposta.length !== atual.length) {
    throw new HttpsError('failed-precondition', 'A estrutura de fases já existe e não pode ser recriada.');
  }
  return atual.map((fase, i) => {
    const input = proposta[i];
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpsError('invalid-argument', 'Fase inválida.');
    const out = Object.assign({}, fase);
    Object.keys(input).forEach(k => {
      if (_CONFIG_FASE_ATIVA.has(k)) out[k] = _clonaConfigDeclarativa(input[k], 0, ['phases', '*', k]);
    });
    return out;
  });
}
// Pedidos de criação duram 24 horas. Recibos são temporários, não lápides de torneios.
exports.saveTournamentReplay = onCall(require('./tournament-replay').makeSaveTournamentReplay({
  db, HttpsError, readTournament: _leTorneio,
  findMatch: (t, id) => drawWindow._findMatch(t, id), isAdmin: _isTournamentAdmin,
  playerUids: m => _slotUidsOf(m, 'p1').concat(_slotUidsOf(m, 'p2'))
}));
exports.createTournament = onCall(require('./tournament-create').makeCreateTournament({
  db, HttpsError, FieldValue, fields: _CAMPOS_CONFIG_TORNEIO,
  cloneConfig: _clonaConfigDeclarativa,
  validateCapacity: config => require('./category-capacity-core').validateCapacityConfig(config, HttpsError),
  validatePolicy: require('./elimination-policy-config-core').validateAndCanonicalizeExplicitPolicy,
  validateIntent: require('./format-intent-validation-core').validateNewFormatIntent,
  isAdmin: _isTournamentAdmin, artBucket: () => getStorage().bucket().name,
  validateTvLayout: require('./tv-layout-core').normalize,
  compile: (cfg, ctx) => drawWindow.FORMAT2.compileToPhases(cfg, ctx),
  boundary: _applyWriteBoundary, readTournament: _leTorneio,
  summaryCore: _tourSummary, summaryHelpers: () => _tourSummary.helpersDe(drawWindow)
}));
exports.cleanupTournamentCreationRequests = onSchedule('every 24 hours', async () => {
  const expired = await db.collection('tournamentCreationRequests').where('expiresAt', '<', Date.now()).limit(400).get();
  if (expired.empty) return;
  const batch = db.batch();
  expired.docs.forEach(doc => batch.delete(doc.ref));
  await batch.commit();
});

// ─── Imagem do torneio: a Function autoriza, o servidor grava ─────────────────
// O upload direto do navegador dependia de uma regra de Storage que precisa cruzar
// Storage → Firestore para descobrir a organização. Em alguns projetos/importações
// esse cruzamento chegou como `storage/unauthorized` embora a mesma pessoa pudesse
// salvar a ficha pela callable. A fronteira canônica é esta: autentica, relê o
// torneio e aplica a mesma autorização UID-only das demais ações administrativas;
// só então o Admin SDK escreve no bucket.
exports.uploadTournamentImage = onCall({ timeoutSeconds: 60, memory: '512MiB' }, async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const tipo = String(data.type || '').trim();
  const dataUrl = String(data.dataUrl || '');
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const sandbox = tId.startsWith('sb_');
  if (data.sandbox !== undefined && data.sandbox !== sandbox) throw new HttpsError('not-found', 'Torneio não encontrado.');
  if (!tId || !['logo', 'cover','tvArt'].includes(tipo) || (tipo === 'tvArt' && !/^[A-Za-z0-9_-]{1,240}$/.test(tId))) throw new HttpsError('invalid-argument', 'Imagem inválida.');
  let art, match, bytes;
  if (tipo === 'tvArt') {
    art = require('./tournament-tv-art').readArt(dataUrl, HttpsError);
    bytes = art.bytes;
  } else {
    match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) throw new HttpsError('invalid-argument', 'Envie uma imagem JPG, PNG ou WebP.');
    bytes = Buffer.from(match[2], 'base64');
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) {
      throw new HttpsError('invalid-argument', 'A imagem final deve ter no máximo 5 MB.');
    }
  }
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (sandbox) await _assertSandboxDrawOwner(tx, snap, uid);
    if (!_isTournamentAdmin(snap.data(), uid)) {
      throw new HttpsError('permission-denied', 'Só a organização pode enviar a imagem do torneio.');
    }
  });
  const mime = art ? art.mime : match[1];
  const ext = art ? art.ext : mime === 'image/png' ? 'png' : (mime === 'image/webp' ? 'webp' : 'jpg');
  const bucket = getStorage().bucket();
  const file = bucket.file(art ? 'tournamentTvArt/' + tId + '/' + randomUUID() + '.' + ext :
    (sandbox ? 'sandboxes/' : 'tournaments/') + tId + '/' + tipo + '-' + Date.now() + '.' + ext);
  const token = randomUUID();
  await file.save(bytes, {
    ...(art ? { preconditionOpts:{ ifGenerationMatch:0 } } : {}),
    resumable: false,
    metadata: {
      contentType: mime,
      cacheControl: 'public, max-age=31536000, immutable',
      metadata: { firebaseStorageDownloadTokens: token }
    }
  });
  return { ok: true, url: 'https://firebasestorage.googleapis.com/v0/b/' + bucket.name + '/o/' + encodeURIComponent(file.name) + '?alt=media&token=' + token };
});

const _EDITOR_DRAFT_FIELDS = new Set([
  'name','sport','format','startDate','endDate','endTimeEstimated','roundBounds',
  'maxParticipants','maxParticipantsPerCategory','maxParticipantsByCategory','waitlistCapacity','waitlistEnabled','enrollmentLimitMode',
  'venue','venueAddress','venueCity','venueState','venueCountry','courtCount','courtNames','courtOrder',
  'callTime','warmupTime','gameDuration','categorySchedule','scheduleWindow','genderCategories',
  'skillCategories','ageCategories','customCategories','combinedCategories','excludedCategories',
  'groupFormation','teamCompetition','resultEntry','lateEnrollment','newMatchups','scoring',
  'phase1Name','rankingPrimary','tiebreakers','tiebreakersExcluded','rigor','rigorRequire'
]);
const _EDITOR_DRAFT_ISSUES = new Set(['group_cross_incomplete','schedule_incomplete','format_incomplete']);
exports.saveTournamentEditorDraft = onCall({ timeoutSeconds:60 }, async request => {
  const uid = request.auth?.uid;
  const input = request.data || {};
  const id = String(input.tournamentId || '');
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!/^tour_[A-Za-z0-9_-]+$/.test(id) || input.sandbox !== false)
    throw new HttpsError('invalid-argument', 'Rascunho permitido apenas em torneio real.');
  if (!['save','clear'].includes(input.action)) throw new HttpsError('invalid-argument', 'Ação inválida.');
  const ref = db.collection('tournaments').doc(id);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Torneio não encontrado.');
    const current = snap.data();
    if (!_isTournamentAdmin(current, uid)) throw new HttpsError('permission-denied', 'Só a organização salva o rascunho.');
    if (hasDrawnBracket(current) || Number(current._nJogos || 0) > 0 || current.status === 'finished' ||
        current.rehearsal?.state || _drawCheckpoint.locked(current))
      throw new HttpsError('failed-precondition', 'Não é possível guardar rascunho durante sorteio ou ensaio.');
    const previous = current.editorDraftV1 || null;
    if ((input.expectedRevision || null) !== (previous?.revision || null))
      throw new HttpsError('aborted', 'A ficha mudou em outra aba. Recarregue antes de salvar.');
    if (input.action === 'clear') {
      if (previous) tx.update(ref, { editorDraftV1:FieldValue.delete(), updatedAt:FieldValue.serverTimestamp() });
      return { ok:true, draft:null };
    }
    const rawFields = input.fields;
    if (!rawFields || typeof rawFields !== 'object' || Array.isArray(rawFields) ||
        Object.keys(rawFields).some(key => !_EDITOR_DRAFT_FIELDS.has(key)))
      throw new HttpsError('invalid-argument', 'Campos do rascunho inválidos.');
    const fields = {};
    Object.keys(rawFields).forEach(key => { fields[key] = _clonaConfigDeclarativa(rawFields[key], 0, [key]); });
    const fmt2 = _clonaConfigDeclarativa(input.fmt2, 0, ['fmt2']);
    const issues = input.issues;
    if (!fmt2 || typeof fmt2 !== 'object' || !Array.isArray(issues) ||
        issues.some(issue => !_EDITOR_DRAFT_ISSUES.has(issue)))
      throw new HttpsError('invalid-argument', 'Pendências do rascunho inválidas.');
    const draft = { version:1, revision:randomUUID(), savedAt:new Date().toISOString(), fields, fmt2, issues };
    if (Buffer.byteLength(JSON.stringify(draft), 'utf8') > 64 * 1024)
      throw new HttpsError('invalid-argument', 'Rascunho grande demais.');
    tx.update(ref, { editorDraftV1:draft, nextDrawAt:FieldValue.delete(), updatedAt:FieldValue.serverTimestamp() });
    return { ok:true, draft };
  });
});

exports.updateTournamentConfiguration = onCall({ timeoutSeconds:540, memory:'512MiB' }, async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const sandbox = tId.startsWith('sb_');
  if (data.sandbox !== undefined && data.sandbox !== sandbox) throw new HttpsError('not-found', 'Torneio não encontrado.');
  const raw = data.patch;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new HttpsError('invalid-argument', 'Configuração inválida.');
  }
  if (Object.hasOwn(raw,'camisOfficialGroups'))
    throw new HttpsError('failed-precondition','O espelho dos grupos oficiais é mantido pelo servidor. Recarregue a ficha.');
  const keys = Object.keys(raw).filter(key => key !== 'regulationUploadPolicy');
  if (!keys.length || keys.length > _CAMPOS_CONFIG_TORNEIO.size) {
    throw new HttpsError('invalid-argument', 'Nenhuma configuração válida foi informada.');
  }
  const patch = {};
  keys.forEach(key => {
    if (!_CAMPOS_CONFIG_TORNEIO.has(key)) {
      throw new HttpsError('permission-denied', 'Este campo não pode ser alterado pela ficha do torneio.');
    }
    if (key === 'tvResultVisibility') {
      try { patch[key] = _tvResultVisibility.normalize(raw[key]); }
      catch (error) { throw new HttpsError('invalid-argument', error.message); }
      return;
    }
    if (key === 'tvLayout') {
      try { patch[key] = require('./tv-layout-core').normalize(raw[key]); }
      catch (error) { throw new HttpsError('invalid-argument', error.message); }
    } else if (key === 'tvRotation') {
      // Validada após autorização contra o documento fresco, inclusive nos retries.
      return;
    } else if (key === 'tvScreens') {
      try { patch[key] = require('./tv-layout-core').normalizeScreens(raw[key]); }
      catch (error) { throw new HttpsError('invalid-argument', error.message); }
    } else if (key === 'tvActiveScreen') {
      if (!Number.isInteger(raw[key]) || raw[key] < 0 || raw[key] > 11)
        throw new HttpsError('invalid-argument', 'Tela No ar inválida.');
      patch[key] = raw[key];
    } else if (key === 'excludedCategories') {
      if (!Array.isArray(raw[key]) || raw[key].length > 128 || raw[key].some(label =>
        typeof label !== 'string' || !label.trim() || label.trim().length > 160 || /[\x00-\x1f\x7f]/.test(label))) {
        throw new HttpsError('invalid-argument', 'Categorias excluídas inválidas.');
      }
      patch[key] = raw[key].map(label => label.trim());
    } else patch[key] = _clonaConfigDeclarativa(raw[key], 0, [key]);
  });
  if (Object.hasOwn(patch,'officialGroupsByCategory')) {
    const groups=patch.officialGroupsByCategory;
    if (!groups || typeof groups!=='object' || Array.isArray(groups) || Object.keys(groups).length>128 ||
        Object.entries(groups).some(([category,rows])=>
          !category || category.length>160 || !Array.isArray(rows) || rows.length>128 ||
          rows.some(row=>!row || Array.isArray(row) || !Array.isArray(row.players) || row.players.length!==4 ||
            row.players.some(name=>typeof name!=='string' || !name.trim() || name.length>160 || /[\x00-\x1f\x7f]/.test(name)))))
      throw new HttpsError('invalid-argument','Grupos formados inválidos. Cada grupo precisa de quatro inscritos.');
    Object.values(groups).forEach(rows=>{
      const names=rows.flatMap(row=>row.players).map(name=>name.trim().normalize('NFKC').toLocaleLowerCase('pt-BR'));
      if (new Set(names).size!==names.length) throw new HttpsError('invalid-argument','Um inscrito aparece em dois grupos da mesma categoria.');
    });
  }
  if (Object.hasOwn(patch, 'officialGroupNamesByCategory')) {
    const names=patch.officialGroupNamesByCategory;
    if (!names || typeof names!=='object' || Array.isArray(names) || Object.keys(names).length>128 ||
        Object.entries(names).some(([category,rows])=>
          !category || category.length>160 || !Array.isArray(rows) || rows.length>128 ||
          rows.some(name=>typeof name!=='string' || !name.trim() || name.trim().length>48 || /[\x00-\x1f\x7f]/.test(name)) ||
          new Set(rows.map(name=>name.trim().normalize('NFKC').toLocaleLowerCase('pt-BR'))).size!==rows.length))
      throw new HttpsError('invalid-argument','Nomes dos grupos inválidos.');
  }
  if (patch.teamCompetition && Object.hasOwn(patch.teamCompetition, 'rankingDecisionVersion')) {
    const decision = patch.teamCompetition;
    if (decision.rankingDecisionVersion !== 1 || decision.enabled !== true ||
        !['overall', 'per_category'].includes(decision.aggregation) ||
        !['team', 'pair'].includes(decision.classificationUnit)) {
      throw new HttpsError('invalid-argument', 'Escolha de classificação por times inválida.');
    }
  }
  const groupFormationMirror = Object.hasOwn(patch, 'groupFormation');
  if (groupFormationMirror) {
    require('./format-intent-validation-core').validateNewFormatIntent({groupFormation:patch.groupFormation}, HttpsError);
  }
  if ('titleColor' in patch && (typeof patch.titleColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(patch.titleColor))) {
    throw new HttpsError('invalid-argument', 'Cor do título inválida.');
  }
  if ('endTimeEstimated' in patch && typeof patch.endTimeEstimated !== 'boolean') {
    throw new HttpsError('invalid-argument', 'Indicação do horário final inválida.');
  }
  if ('testModeEnabled' in patch && (uid !== TEST_DEVELOPER_UID || typeof patch.testModeEnabled !== 'boolean')) {
    throw new HttpsError('permission-denied', 'Só o desenvolvedor altera o modo de teste.');
  }
  if ('preserveDrawOnTestReset' in patch && (uid !== TEST_DEVELOPER_UID || typeof patch.preserveDrawOnTestReset !== 'boolean')) {
    throw new HttpsError('permission-denied', 'Só o desenvolvedor altera a preservação do sorteio.');
  }
  if ('dateCardColors' in patch) {
    try { require('./date-card-colors-core').validate(patch.dateCardColors); }
    catch (error) { throw new HttpsError('invalid-argument', error.message); }
  }
  if ('coverGradientBlend' in patch && patch.coverGradientBlend !== null &&
      (typeof patch.coverGradientBlend !== 'number' || !Number.isFinite(patch.coverGradientBlend) || patch.coverGradientBlend < 0 || patch.coverGradientBlend > 100)) {
    throw new HttpsError('invalid-argument', 'Largura da mistura inválida.');
  }
  // Este handler é definido aqui (não por factory); a criação injeta a mesma função
  // na factory para permitir exercitar o handler real com um banco falso nos testes.
  // O patch já é um clone. A validação efetiva acontece com o documento fresco
  // dentro da transação, preservando aliases históricos não alterados.
  const _policyConfig = require('./elimination-policy-config-core');
  const bytes = Buffer.byteLength(JSON.stringify(patch), 'utf8');
  if (bytes > 96 * 1024) throw new HttpsError('invalid-argument', 'Configuração grande demais.');
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId), agoraIso = new Date().toISOString();
  const fast8Input=JSON.parse(JSON.stringify(patch));
  const outcome = await db.runTransaction(async tx => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização atualiza a configuração.', { tId, uid });
    if (patch.fmt2 && Object.hasOwn(patch.fmt2, 'tieResolution') &&
        patch.fmt2.tieResolution !== (t.fmt2 && t.fmt2.tieResolution || 'draw_order')) {
      if (typeof data.expectedTieResolution !== 'string' ||
          data.expectedTieResolution !== (t.fmt2 && t.fmt2.tieResolution || 'draw_order'))
        throw new HttpsError('failed-precondition', 'A regra de desempate mudou. Recarregue o editor antes de salvar.');
    }
    if (data.clearEditorDraftRevision !== undefined &&
        (typeof data.clearEditorDraftRevision !== 'string' ||
          t.editorDraftV1?.revision !== data.clearEditorDraftRevision))
      throw new HttpsError('aborted', 'O rascunho mudou em outra aba. Recarregue a ficha.');
    if (t.testModeEnabled === true && uid !== TEST_DEVELOPER_UID) {
      throw new HttpsError('permission-denied', 'Torneio em teste.');
    }
    const fast8Prepared=require('./fast8-configuration-core').prepare(t,fast8Input,drawWindow,HttpsError,hasDrawnBracket(t));
    Object.keys(patch).forEach(key=>delete patch[key]);
    Object.assign(patch,fast8Prepared.patch);
    if (patch.fmt2 && patch.fmt2.tieResolution === 'referee_draw') {
      const cfg = patch.fmt2;
      const individual = cfg.disputa === 'individual' ||
        ['rei_rainha','sorteio_rodada','super_eight','rotation_groups_8','rotation_groups'].includes(cfg.parceria);
      const opening = !!(cfg.eliminatoria && cfg.eliminatoria.openReiRainha);
      const teams = !!((cfg.teamCompetition && cfg.teamCompetition.enabled) ||
        (patch.teamCompetition && patch.teamCompetition.enabled) ||
        (t.teamCompetition && t.teamCompetition.enabled));
      if (teams || (!individual && !opening))
        throw new HttpsError('failed-precondition', 'O sorteio presencial exige classificação individual ou abertura Rei/Rainha, sem competição por equipes.');
    }
    const turningTestOn = t.testModeEnabled !== true && patch.testModeEnabled === true;
    const turningTestOff = t.testModeEnabled === true && patch.testModeEnabled === false;
    const hasPreserveDrawPatch = Object.prototype.hasOwnProperty.call(patch, 'preserveDrawOnTestReset');
    const preserveDraw = hasPreserveDrawPatch
      ? patch.preserveDrawOnTestReset
      : turningTestOff ? false : t.preserveDrawOnTestReset === true;
    if (turningTestOff && !hasPreserveDrawPatch) patch.preserveDrawOnTestReset = false;
    const testEnabledAfter = Object.prototype.hasOwnProperty.call(patch, 'testModeEnabled')
      ? patch.testModeEnabled : t.testModeEnabled === true;
    if (preserveDraw && !testEnabledAfter) {
      throw new HttpsError('failed-precondition', '“Preservar sorteio” só pode ficar ativado em torneio de teste.');
    }
    let retiringRehearsal = null;
    if (t.rehearsal?.state === 'active' && !testEnabledAfter && !preserveDraw) {
      const baselineRef = db.collection('tournamentRehearsalBaselines').doc(tId);
      const summaryRef = db.collection('tournaments_summary').doc(tId);
      const [baseline, summary] = await Promise.all([tx.get(baselineRef), tx.get(summaryRef)]);
      const saved = baseline.exists ? baseline.data() : null;
      const slots = require('./vendor/participant-slot-core');
      const games = Array.isArray(t.matches) ? t.matches : [];
      if (sandbox || uid !== _rehearsal.OWNER_UID || t.creatorUid !== uid || !saved ||
          saved.state !== 'active' || saved.epoch !== t.rehearsal.epoch ||
          saved.hash !== t.rehearsal.hash || Number(t.currentPhaseIndex || 0) !== 0 ||
          games.some(game => slots.finished(game) || slots.scored(game) ||
            game.courtCalledAt || game.startedAt || game.gameStartedAt)) {
        throw new HttpsError('failed-precondition', 'Restaure os resultados do ensaio antes de entrar em produção.');
      }
      retiringRehearsal = { baselineRef, summaryRef, summaryExists: summary.exists };
    }
    if (_drawCheckpoint.locked(t)) throw new HttpsError('failed-precondition', 'A fotografia do sorteio está em andamento.');
    let existingCapture = null;
    if (preserveDraw && hasDrawnBracket(t) && !_drawCheckpoint.preserved(t)) {
      _drawCheckpoint.assertCanCaptureExisting(t, t.matches, HttpsError);
      if (sandbox || drawWindow._hasAnyMatchResult(t)) throw new HttpsError('failed-precondition', 'Preserve o sorteio antes de iniciar a simulação.');
      const [root, parts, manifest] = await Promise.all([
        tx.get(ref), tx.get(ref.collection('matches')), tx.get(db.collection('tournamentDrawCheckpoints').doc(tId))
      ]);
      if (manifest.exists && manifest.data().activeEpoch) throw new HttpsError('failed-precondition', 'Já há uma fotografia anterior; a base não será substituída.');
      existingCapture = { expectedGames:_drawCheckpoint.gamePins(root.data(),
        parts.docs.map(doc => ({path:'matches/' + doc.id, data:doc.data()}))), preserveBefore:t.preserveDrawOnTestReset === true };
    }
    const testVisibilityBefore = turningTestOn ? {
      isPublic: t.isPublic === true,
      membersOnly: t.membersOnly === true,
      organizerOnly: t.organizerOnly === true
    } : null;
    if (t.testModeEnabled === true && !turningTestOff &&
        ['isPublic', 'membersOnly', 'organizerOnly'].some(key =>
          Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== t[key])) {
      throw new HttpsError('failed-precondition', 'Desative o teste antes de mudar a visibilidade.');
    }
    if (Object.hasOwn(raw, 'tvRotation')) {
      const proposal = raw.tvRotation;
      // Uma aba anterior ao modo por quadra pode enviar um mapa completo sem conhecer placement.
      if (['court','group'].includes(t.tvRotation?.placement) && (!proposal || typeof proposal !== 'object' ||
          Array.isArray(proposal) || !Object.hasOwn(proposal, 'placement') || !['screen','court','group'].includes(proposal.placement))) {
        throw new HttpsError('failed-precondition', 'Atualize o aplicativo para editar o patrocínio deste torneio.');
      }
      try { patch.tvRotation = require('./tv-layout-core').normalizeRotation(proposal, tId, t.tvRotation, getStorage().bucket().name); }
      catch (error) { throw new HttpsError('invalid-argument', error.message); }
    }
    if ('tvActiveScreen' in patch || 'tvScreens' in patch) {
      const availableScreens = 'tvScreens' in patch ? patch.tvScreens : t.tvScreens;
      const activeScreen = 'tvActiveScreen' in patch ? patch.tvActiveScreen : t.tvActiveScreen;
      if (Number.isInteger(activeScreen) && activeScreen > 0 &&
          (!Array.isArray(availableScreens) || activeScreen >= availableScreens.length)) {
        throw new HttpsError('invalid-argument', 'A tela No ar selecionada não existe.');
      }
    }
    if (t.rulesContractVersion >= 2 && t.status === 'finished') {
      throw new HttpsError('failed-precondition', 'O torneio já foi encerrado; a configuração publicada não pode ser alterada.');
    }
    // Clientes antigos enviam só cinco cores e substituem o objeto inteiro.
    // Preserve a tipografia já publicada sem reescrever as cores escolhidas.
    if (patch.dateCardColors && !Object.prototype.hasOwnProperty.call(patch.dateCardColors, 'typography')) {
      try { patch.dateCardColors = require('./date-card-colors-core').mergeLegacyTypography(
        patch.dateCardColors, t.dateCardColors); }
      catch (error) { throw new HttpsError('invalid-argument', error.message); }
    }
    if ('membersOnly' in patch || 'organizerOnly' in patch) {
      const effective = {
        isPublic: 'isPublic' in patch ? patch.isPublic : t.isPublic === true,
        membersOnly: 'membersOnly' in patch ? patch.membersOnly : t.membersOnly === true,
        organizerOnly: 'organizerOnly' in patch ? patch.organizerOnly : t.organizerOnly === true
      };
      if (['isPublic', 'membersOnly', 'organizerOnly'].some(key => typeof effective[key] !== 'boolean')
        || Object.values(effective).filter(Boolean).length > 1) {
        throw new HttpsError('invalid-argument', 'Selecione uma única visibilidade para o torneio.');
      }
    }
    if ('isPublic' in patch && !('membersOnly' in patch) && !('organizerOnly' in patch)
      && (t.organizerOnly === true || t.membersOnly === true)) {
      throw new HttpsError('failed-precondition', 'Atualize o app para alterar a visibilidade deste torneio.');
    }
    const _policyBeforeShape = _policyConfig.policyShape(t);
    _policyConfig.canonicalizePolicyAliases(patch, t);
    require('./category-capacity-core').validateCapacityConfig(patch, HttpsError, t);
    if (patch.registrationSettings !== undefined) {
      try { patch.registrationSettings = require('./registration-settings-core').validate(
        patch.registrationSettings,
        patch.combinedCategories !== undefined ? patch.combinedCategories : t.combinedCategories
      ); } catch (error) { throw new HttpsError('invalid-argument', error.message); }
    }
    const billingSettingsChanged = patch.registrationSettings !== undefined
      && !_configAtiva.igual(t.registrationSettings, patch.registrationSettings);
    if (billingSettingsChanged && t.billingContract?.schema === 1 && !t.isSandbox) {
      // Uma inscrição já cobrada conserva preço e instruções do pagamento.
      // Alterá-los aqui deixaria o débito antigo apontando para meios novos.
      const charged = await tx.get(ref.collection('registrations')
        .where('paymentDueCents', '>', 0).limit(1));
      if (!charged.empty) {
        throw new HttpsError('failed-precondition',
          'Já existe inscrição com cobrança. Valor, repasse da taxa e meios de pagamento não podem mudar neste torneio.');
      }
    }
    const categoryKeys = ['genderCategories', 'skillCategories', 'ageCategories', 'customCategories', 'combinedCategories', 'excludedCategories'];
    const normalizeCategory = label => String(label || '').trim().normalize('NFKC').toLocaleLowerCase('pt-BR');
    const normalizedList = value => (Array.isArray(value) ? value : []).map(normalizeCategory).sort();
    const exclusionsBefore = normalizedList(t.excludedCategories);
    const exclusionsAfter = normalizedList(Object.prototype.hasOwnProperty.call(patch, 'excludedCategories') ? patch.excludedCategories : t.excludedCategories);
    const exclusionDrivenChange = exclusionsBefore.length !== exclusionsAfter.length || exclusionsBefore.some((label, i) => label !== exclusionsAfter[i]);
    const axesChanged = categoryKeys.slice(0, 4).some((key) => Object.prototype.hasOwnProperty.call(patch, key) &&
      JSON.stringify(patch[key]) !== JSON.stringify(t[key]));
    const gameTypesChanged = Object.prototype.hasOwnProperty.call(patch, 'gameTypes') && !_configAtiva.igual(patch.gameTypes, t.gameTypes);
    const safeExclusionEdit = exclusionDrivenChange && Object.prototype.hasOwnProperty.call(patch, 'combinedCategories') && !axesChanged && !gameTypesChanged;
    const categoryChanged = categoryKeys.slice(0, 5).some((key) => Object.prototype.hasOwnProperty.call(patch, key) &&
      JSON.stringify(patch[key]) !== JSON.stringify(t[key]));
    const categoryConfigChanged = categoryChanged || exclusionDrivenChange;
    let exclusionGuardChecked = false;
    if (exclusionDrivenChange) {
      if (!Object.prototype.hasOwnProperty.call(patch, 'combinedCategories')) {
        throw new HttpsError('failed-precondition', 'A lista de categorias ativas é obrigatória ao excluir uma categoria.');
      }
      if (patch.excludedCategories.length && !patch.combinedCategories.length) {
        throw new HttpsError('failed-precondition', 'Mantenha ao menos uma categoria ativa.');
      }
      const previousLabels = Array.isArray(t.combinedCategories) ? t.combinedCategories : [];
      const nextLabels = patch.combinedCategories;
      const nextSet = new Set(nextLabels.map(normalizeCategory));
      const removedLabels = previousLabels.filter(label => !nextSet.has(normalizeCategory(label)));
      const excludedSet = new Set(patch.excludedCategories.map(normalizeCategory));
      // Eixos/tipo editados recompõem os rótulos; zero exclui só a combinação atual.
      if (!axesChanged && !gameTypesChanged && removedLabels.some(label => !excludedSet.has(normalizeCategory(label)))) {
        throw new HttpsError('failed-precondition', 'Categoria removida sem exclusão explícita.');
      }
      await _assertCategoryConfigBeforeDraw(tx, ref, t);
      exclusionGuardChecked = true;
      const prices = t.registrationSettings && t.registrationSettings.pricing;
      const priced = prices && prices.mode === 'category' ? Object.keys(prices.centsByCategory || {}) : [];
      if (removedLabels.some(label => priced.some(name => normalizeCategory(name) === normalizeCategory(label)))) {
        throw new HttpsError('failed-precondition', 'Remova o preço específico antes de excluir a categoria.');
      }
      const removedIds = new Set();
      if (t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint) {
        (Array.isArray(t.categoryDefinitions) ? t.categoryDefinitions : []).forEach(def => {
          if (def && removedLabels.some(label => normalizeCategory(label) === normalizeCategory(def.label))) removedIds.add(def.id);
        });
        if ((Array.isArray(t.placeholderReservations) ? t.placeholderReservations : []).some(item => item && removedIds.has(item.categoryId))) {
          throw new HttpsError('failed-precondition', 'Remova ou reatribua as reservas antes de excluir a categoria.');
        }
      } else {
        if (!drawWindow || typeof drawWindow._getParticipantCategories !== 'function') {
          throw new HttpsError('failed-precondition', 'Não foi possível conferir as categorias dos participantes.');
        }
        const participants = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
        const removedSet = new Set(removedLabels.map(normalizeCategory));
        if (participants.some(person => drawWindow._getParticipantCategories(person).some(name => removedSet.has(normalizeCategory(name))))) {
          throw new HttpsError('failed-precondition', 'Reatribua os participantes antes de excluir a categoria.');
        }
        try {
          const legacy = require('./vendor/legacy-category-definition-core.js');
          const projected = legacy.projectedDefinitions({ combinedCategories:previousLabels }, []).definitions;
          projected.forEach(def => { if (removedLabels.some(label => normalizeCategory(label) === normalizeCategory(def.label))) removedIds.add(def.id); });
        } catch (error) { throw new HttpsError('failed-precondition', 'Não foi possível conferir as reservas da categoria.'); }
        if ((Array.isArray(t.placeholderReservations) ? t.placeholderReservations : []).some(item => item && removedIds.has(item.categoryId))) {
          throw new HttpsError('failed-precondition', 'Remova ou reatribua as reservas antes de excluir a categoria.');
        }
      }
    }
    let categoryChange = null;
    if (categoryConfigChanged && t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint) {
      // O seletor de tipo de jogo recompõe os rótulos combinados mesmo quando
      // gênero/habilidade não mudam. Isso é uma edição legítima da ficha.
      if (!safeExclusionEdit && !axesChanged && !Object.prototype.hasOwnProperty.call(patch, 'gameTypes') &&
          Object.prototype.hasOwnProperty.call(patch, 'combinedCategories')) {
        throw new HttpsError('failed-precondition', 'Categorias foram editadas em outra tela. Recarregue antes de alterá-las.');
      }
      if (!exclusionGuardChecked) await _assertCategoryConfigBeforeDraw(tx, ref, t);
      const finalLabels = Object.prototype.hasOwnProperty.call(patch, 'combinedCategories') ? patch.combinedCategories : t.combinedCategories;
      categoryChange = await _categoryDefinitionsForLabels(tx, ref, t, finalLabels || [], { rejectAssignedRemoval:exclusionDrivenChange });
      if (exclusionDrivenChange && ((categoryChange.removal && (categoryChange.removal.updates.length || categoryChange.removal.creates.length)) ||
          (categoryChange.reservations && JSON.stringify(categoryChange.reservations) !== JSON.stringify(t.placeholderReservations || [])))) {
        throw new HttpsError('failed-precondition', 'A exclusão alteraria inscrições ou reservas existentes.');
      }
      patch.categoryDefinitions = categoryChange.definitions;
    }
    const hasDraw = hasDrawnBracket(t);
    if (hasDraw && Object.hasOwn(patch,'officialGroupsByCategory') &&
        !_configAtiva.igual(t.officialGroupsByCategory || t.camisOfficialGroups || {},patch.officialGroupsByCategory))
      throw new HttpsError('failed-precondition','Os grupos ficam fixados após gerar os jogos.');
    if (hasDraw && Object.hasOwn(patch,'officialGroupNamesByCategory') &&
        !_configAtiva.igual(t.officialGroupNamesByCategory || {},patch.officialGroupNamesByCategory))
      throw new HttpsError('failed-precondition','Os nomes dos grupos ficam fixados após gerar os jogos.');
    if (Object.hasOwn(patch,'officialGroupNamesByCategory')) {
      const groups=patch.officialGroupsByCategory || t.officialGroupsByCategory || t.camisOfficialGroups || {};
      if (Object.entries(patch.officialGroupNamesByCategory).some(([category,names])=>
          !Array.isArray(groups[category]) || groups[category].length!==names.length))
        throw new HttpsError('invalid-argument','Os nomes não correspondem aos grupos formados.');
    }
    if (!hasDraw && Object.hasOwn(patch,'officialGroupsByCategory')) {
      const official=require('./vendor/official-groups-core');
      const patched=patch.officialGroupsByCategory;
      if (!patched || typeof patched!=='object' || Array.isArray(patched) ||
          official.hasLegacyGroups(patched) ||
          Object.values(patched).some(groups=>!Array.isArray(groups) || groups.some(group=>
            !group || typeof group!=='object' || !Array.isArray(group.players) || group.players.length!==4)))
        throw new HttpsError('invalid-argument','Os grupos oficiais devem conter quatro vagas no formato atual.');
      if(official.hasLegacyGroups(t.officialGroupsByCategory)||official.hasLegacyGroups(t.camisOfficialGroups))
        throw new HttpsError('failed-precondition','Grupos históricos são somente leitura até a migração autorizada.');
      let previous;
      try { previous=official.current(t); }
      catch (error) {
        throw new HttpsError('failed-precondition','Os mapas de grupos oficiais divergem ou são inválidos. Revise o torneio antes de editar.');
      }
      const identity=name=>String(name||'').trim().normalize('NFKC').toLocaleLowerCase('pt-BR');
      for (const [category,groups] of Object.entries(patch.officialGroupsByCategory)) {
        const planned=groups.map(group=>group.players);
        if (_configAtiva.igual(previous[category],planned)) continue;
        const available=drawWindow._computeStandings(t,category).map(row=>identity(row.name));
        const plannedNames=planned.flat().map(identity);
        if (!available.length || plannedNames.length!==available.length ||
            new Set(available).size!==available.length || new Set(plannedNames).size!==plannedNames.length ||
            plannedNames.some(name=>!available.includes(name)))
          throw new HttpsError('failed-precondition','Os grupos de '+category+' devem conter exatamente os inscritos confirmados dessa categoria. Confira também os placeholders.');
      }
    }
    if (hasDraw && patch.fmt2 && (
        patch.fmt2.rankingScoringCount !== t.fmt2?.rankingScoringCount ||
        (t.fmt2?.rankingScoringCount && (patch.fmt2.tieResolution || 'draw_order') !== (t.fmt2.tieResolution || 'draw_order')))) {
      throw new HttpsError('failed-precondition', 'Pontuação e desempates ficam definidos no primeiro sorteio.');
    }
    if (hasDraw) {
      const lockedStandings = ['advancedScoring', 'rankingPrimary', 'tiebreakers', 'tiebreakersExcluded'];
      const changedStandings = lockedStandings.filter(key =>
        Object.prototype.hasOwnProperty.call(patch, key) && !_configAtiva.igual(t[key], patch[key]));
      if (changedStandings.length) {
        throw new HttpsError('failed-precondition',
          'Pontuação e desempates ficam definidos no primeiro sorteio. (recusado: ' + changedStandings.join(', ') + ')');
      }
    }
    const existingV2=t.scheduleWindow?.interleavedPlan?.schema===2;
    const phaseTimes = phases => (Array.isArray(phases) ? phases : []).map(phase => [
      phase?.gameDuration || null, phase?.scoring?.setsToWin || null
    ]);
    const projectedInputsChanged = existingV2 && (
      ['fmt2','maxParticipants','setupScope','superEightSetupScope'].some(k =>
        Object.hasOwn(patch,k) && !_configAtiva.igual(patch[k],t[k])) ||
      (Object.hasOwn(patch,'scoring') && patch.scoring?.setsToWin !== t.scoring?.setsToWin) ||
      (Object.hasOwn(patch,'phases') && !_configAtiva.igual(phaseTimes(patch.phases),phaseTimes(t.phases)))
    );
    const planInputsChanged = projectedInputsChanged || categoryConfigChanged || ['courtCount', 'gameDuration', 'callTime', 'warmupTime',
      'maxParticipantsPerCategory', 'maxParticipantsByCategory'].some(key =>
      Object.prototype.hasOwnProperty.call(patch, key) && !_configAtiva.igual(patch[key], t[key]));
    if (patch.scheduleWindow !== undefined || planInputsChanged || patch.startDate !== undefined || patch.endDate !== undefined) {
      if (patch.scheduleWindow !== undefined &&
          (!patch.scheduleWindow || typeof patch.scheduleWindow !== 'object' || Array.isArray(patch.scheduleWindow))) {
        throw new HttpsError('invalid-argument', 'Agenda de jogos inválida.');
      }
      if (patch.scheduleWindow && Object.prototype.hasOwnProperty.call(patch.scheduleWindow, 'categoryWindows') &&
          patch.scheduleWindow.categoryWindows === null) {
        throw new HttpsError('invalid-argument', 'Horários por categoria inválidos.');
      }
      if (hasDraw && patch.scheduleWindow && patch.scheduleWindow.mode !== undefined &&
          patch.scheduleWindow.mode !== (t.scheduleWindow && t.scheduleWindow.mode)) {
        throw new HttpsError('failed-precondition', 'O modo de horários não pode mudar depois do sorteio.');
      }
      const existingCategoryWindows = (t.scheduleWindow && t.scheduleWindow.categoryWindows) || [];
      const existingCategoryDistribution = (t.scheduleWindow && t.scheduleWindow.categoryDistribution) || [];
      const existingCategoryTimingGroups = (t.scheduleWindow && t.scheduleWindow.categoryTimingGroups) || [];
      const existingCategoryTimingOrders = (t.scheduleWindow && t.scheduleWindow.categoryTimingOrders) || [];
      const existingCategoryCourts = (t.scheduleWindow && t.scheduleWindow.categoryCourts) || [];
      const existingCategoryOpenings = (t.scheduleWindow && t.scheduleWindow.categoryOpenings) || [];
      const existingAutoCourtPriority = t.scheduleWindow?.autoCourtPriority === true;
      const existingCategoryPriority = t.scheduleWindow?.categoryPriority || [];
      const existingCategoryAllocation = t.scheduleWindow?.categoryAllocation || [];
      const existingCategoryCourtLimits = t.scheduleWindow?.categoryCourtLimits || [];
      const daysChanged = patch.scheduleWindow !== undefined &&
        patch.scheduleWindow.days !== undefined &&
        !_configAtiva.igual((t.scheduleWindow && t.scheduleWindow.days) || [], patch.scheduleWindow.days);
      // Use a janela já mesclada tanto para validar a grade quanto para gravá-la.
      const validatedWindow = patch.scheduleWindow !== undefined
        ? Object.assign({}, t.scheduleWindow || {}, patch.scheduleWindow, {
          days: patch.scheduleWindow.days !== undefined ? patch.scheduleWindow.days : ((t.scheduleWindow && t.scheduleWindow.days) || []),
          categoryWindows: patch.scheduleWindow && patch.scheduleWindow.categoryWindows !== undefined
            ? patch.scheduleWindow.categoryWindows : existingCategoryWindows
        }) : t.scheduleWindow;
      if (hasDraw && patch.scheduleWindow !== undefined &&
          !_configAtiva.igual(existingCategoryTimingGroups, validatedWindow.categoryTimingGroups || []))
        throw new HttpsError('failed-precondition', 'O alinhamento de categorias não pode mudar depois do sorteio.');
      if (hasDraw && patch.scheduleWindow !== undefined &&
          !_configAtiva.igual(existingCategoryTimingOrders, validatedWindow.categoryTimingOrders || []))
        throw new HttpsError('failed-precondition', 'A ordem entre categorias não pode mudar depois do sorteio.');
      if (hasDraw && patch.scheduleWindow !== undefined &&
          !_configAtiva.igual(existingCategoryCourts, validatedWindow.categoryCourts || []))
        throw new HttpsError('failed-precondition', 'As quadras por categoria não podem mudar depois do sorteio.');
      if (hasDraw && patch.scheduleWindow !== undefined &&
          !_configAtiva.igual(existingCategoryOpenings, validatedWindow.categoryOpenings || []))
        throw new HttpsError('failed-precondition', 'As reservas de abertura não podem mudar depois do sorteio.');
      const original = t.scheduleWindow && t.scheduleWindow.interleavedPlan;
      const planSupplied = !!patch.scheduleWindow && patch.scheduleWindow.interleavedPlan !== undefined;
      if (planSupplied || (original && planInputsChanged) || (existingV2 && patch.scheduleWindow)) {
        const proposed = planSupplied ? patch.scheduleWindow.interleavedPlan : original;
        if (!_configAtiva.igual(original, proposed) || planInputsChanged || (existingV2 && (daysChanged ||
            !_configAtiva.igual(existingCategoryWindows,validatedWindow.categoryWindows || []) ||
            !_configAtiva.igual(existingCategoryDistribution,validatedWindow.categoryDistribution || []) ||
            !_configAtiva.igual(existingCategoryTimingGroups,validatedWindow.categoryTimingGroups || []) ||
            !_configAtiva.igual(existingCategoryTimingOrders,validatedWindow.categoryTimingOrders || []) ||
            !_configAtiva.igual(existingCategoryCourts,validatedWindow.categoryCourts || []) ||
            !_configAtiva.igual(existingCategoryOpenings,validatedWindow.categoryOpenings || []) ||
            existingAutoCourtPriority !== (validatedWindow.autoCourtPriority === true) ||
            !_configAtiva.igual(existingCategoryPriority,validatedWindow.categoryPriority || []) ||
            !_configAtiva.igual(existingCategoryAllocation,validatedWindow.categoryAllocation || [])))) {
          if (hasDraw && !fast8Prepared.futureOnly) throw new HttpsError('failed-precondition', 'A grade de jogos publicados não pode mudar depois do sorteio.');
          const effectiveTournament = Object.assign({}, t, patch,{scheduleWindow:validatedWindow});
          if (original?.groupAssignments?.length && !Object.hasOwn(proposed || {},'groupAssignments'))
            throw new HttpsError('failed-precondition','Atualize o aplicativo para editar a distribuição dos grupos nas quadras.');
          if(original?.timingVersion===2 && proposed?.timingVersion!==2) throw new HttpsError('failed-precondition','Atualize o aplicativo para preservar os tempos de preparação da grade.');
          if (existingV2 && proposed?.schema!==2) throw new HttpsError('failed-precondition','A grade salva exige uma ficha atualizada.');
          if (proposed?.schema===2) {
            try { _phaseGridPlan.assertPlan(effectiveTournament,proposed,validatedWindow.days,drawWindow); }
            catch(error) {throw new HttpsError('invalid-argument',error.message);}
          } else {
            if (!proposed || proposed.schema !== 1 || proposed.editorVersion !== 2 ||
                !Array.isArray(validatedWindow.days) || !validatedWindow.days.some(day => day.day === proposed.day) ||
                Number(proposed.courts) !== Number(effectiveTournament.courtCount) ||
                !Number.isSafeInteger(proposed.totalGames) || proposed.totalGames < 1 ||
                !Number.isSafeInteger(proposed.eliminationPlayMinutes) || proposed.eliminationPlayMinutes < 1 ||
                (planSupplied && !_configAtiva.igual(original, proposed) &&
                  Number(proposed.eliminationPlayMinutes) !== Number(effectiveTournament.gameDuration || 30)) ||
                Number(proposed.eliminationMinutes) !== Number(proposed.eliminationPlayMinutes) +
                  Number(effectiveTournament.callTime || 0) + Number(effectiveTournament.warmupTime || 0)) {
              throw new HttpsError('invalid-argument', 'A grade não corresponde à programação deste torneio.');
            }
            const proposedTiles = _phaseGridPlan.expand(proposed, effectiveTournament);
            let expected;
            // Quando os insumos não mudam, a referência da grade salva usa a ficha
            // salva. Se mudarem, a proposta precisa cobrir a nova ficha inteira.
            if (original && !planInputsChanged) expected = _phaseGridPlan.signatures(_phaseGridPlan.expand(original, t));
            else {
              const labels = effectiveTournament.combinedCategories;
              const capacity = effectiveTournament.maxParticipantsByCategory || {};
              const general = Number(effectiveTournament.maxParticipantsPerCategory);
              if (!Array.isArray(labels) || !labels.length ||
                  labels.some(label => !Number.isSafeInteger(Number(Object.prototype.hasOwnProperty.call(capacity, label) ?
                    capacity[label] : general)) || Number(Object.prototype.hasOwnProperty.call(capacity, label) ?
                    capacity[label] : general) < 8 || Number(Object.prototype.hasOwnProperty.call(capacity, label) ?
                    capacity[label] : general) % 4 !== 0)) {
                throw new HttpsError('invalid-argument', 'Defina vagas de quatro atletas por grupo antes de salvar a grade.');
              }
              expected = _phaseGridPlan.expectedSignatures(labels.map(label => ({ name:label,
                groups:Number(Object.prototype.hasOwnProperty.call(capacity, label) ? capacity[label] : general) / 4 })));
            }
            if (JSON.stringify(expected) !== JSON.stringify(_phaseGridPlan.signatures(proposedTiles))) {
              throw new HttpsError('invalid-argument', 'A grade não corresponde às categorias e vagas atuais. Gere uma nova proposta de horários.');
            }
            if (proposedTiles.reduce((total, tile) => total + (tile.kind === 'groups' ? 3 : 1), 0) !== Number(proposed.totalGames) ||
                _phaseGridPlan.validate(proposedTiles, proposed, validatedWindow.days)) {
              throw new HttpsError('invalid-argument', 'A grade contém conflito, jogo ausente ou horário fora da janela.');
            }
          }
        }
      }
      if (patch.scheduleWindow && patch.scheduleWindow.phaseCallOrder !== undefined) {
        const proposed = patch.scheduleWindow.phaseCallOrder;
        const canonical = _phaseCallOrder.stages({ scheduleWindow:validatedWindow });
        if (!Array.isArray(proposed) || !proposed.length || proposed.length !== canonical.length ||
            proposed.some((stage, index) => !stage || Object.keys(stage).sort().join(',') !== 'category,kind,parallel' ||
              stage.kind !== canonical[index].kind || stage.category !== canonical[index].category ||
              stage.parallel !== canonical[index].parallel)) {
          throw new HttpsError('invalid-argument', 'Ordem de chamada inválida para as fases deste torneio.');
        }
      }
      try {
        require('./category-window-core').validate({
          combinedCategories: patch.combinedCategories !== undefined ? patch.combinedCategories : t.combinedCategories,
          courtCount: patch.courtCount !== undefined ? patch.courtCount : t.courtCount,
          categorySchedule: patch.categorySchedule !== undefined ? patch.categorySchedule : t.categorySchedule,
          startDate: patch.startDate !== undefined ? patch.startDate : t.startDate,
          endDate: patch.endDate !== undefined ? patch.endDate : t.endDate,
          scheduleWindow: validatedWindow
        }, HttpsError);
      } catch (error) {
        if ((categoryChanged || daysChanged || patch.startDate !== undefined || patch.endDate !== undefined ||
            (patch.scheduleWindow !== undefined && patch.scheduleWindow.categoryWindows === undefined)) &&
            Array.isArray(existingCategoryWindows) && existingCategoryWindows.length) {
          throw new HttpsError('failed-precondition', error.message);
        }
        throw error;
      }
      const oldWindowForCompare = { days: (t.scheduleWindow && t.scheduleWindow.days) || [], categoryWindows: existingCategoryWindows,
        categoryDistribution:existingCategoryDistribution,categoryTimingGroups:existingCategoryTimingGroups,
        categoryTimingOrders:existingCategoryTimingOrders,categoryCourts:existingCategoryCourts,
        categoryOpenings:existingCategoryOpenings,autoCourtPriority:existingAutoCourtPriority,
        categoryPriority:existingCategoryPriority,categoryAllocation:existingCategoryAllocation,
        categoryCourtLimits:existingCategoryCourtLimits };
      const newWindowForCompare = { days: (validatedWindow && validatedWindow.days) || [], categoryWindows: (validatedWindow && validatedWindow.categoryWindows) || [],
        categoryDistribution:(validatedWindow && validatedWindow.categoryDistribution) || [],
        categoryTimingGroups:(validatedWindow && validatedWindow.categoryTimingGroups) || [],
        categoryTimingOrders:(validatedWindow && validatedWindow.categoryTimingOrders) || [],
        categoryCourts:(validatedWindow && validatedWindow.categoryCourts) || [],
        categoryOpenings:(validatedWindow && validatedWindow.categoryOpenings) || [],
        autoCourtPriority:validatedWindow?.autoCourtPriority === true,
        categoryPriority:validatedWindow?.categoryPriority || [],categoryAllocation:validatedWindow?.categoryAllocation || [],
        categoryCourtLimits:validatedWindow?.categoryCourtLimits || [] };
      if (hasDraw && patch.scheduleWindow !== undefined && !_configAtiva.igual(oldWindowForCompare, newWindowForCompare)) {
        throw new HttpsError('failed-precondition', 'Horários de jogos já publicados não podem mudar depois do sorteio.');
      }
      if (patch.scheduleWindow !== undefined) {
        // Uma aba anterior reenvia {version:1, days} mesmo quando a agenda já é
        // idêntica. A mescla acima pode acrescentar apenas metadados ausentes
        // (version/categoryWindows) e fazer a comparação genérica marcar mudança.
        // Conservar o documento fresco nesse caso evita uma escrita sem alteração
        // operacional; uma versão diferente de 1 continua sendo mudança explícita.
        const existingSchedule = t.scheduleWindow && typeof t.scheduleWindow === 'object' &&
          !Array.isArray(t.scheduleWindow) ? t.scheduleWindow : null;
        const sameSchedule = !!existingSchedule &&
          _configAtiva.igual(oldWindowForCompare, newWindowForCompare);
        const knownPatch = Object.keys(patch.scheduleWindow).every((key) =>
          key === 'version' || key === 'days' || key === 'categoryWindows' || key === 'categoryDistribution' ||
          key === 'categoryTimingGroups' || key === 'categoryTimingOrders' || key === 'categoryCourts' || key === 'categoryOpenings' ||
          key === 'autoCourtPriority' || key === 'categoryPriority' || key === 'categoryAllocation' || key === 'categoryCourtLimits');
        const sameVersion = patch.scheduleWindow.version === undefined ||
          (existingSchedule && patch.scheduleWindow.version === existingSchedule.version) ||
          (existingSchedule && existingSchedule.version === undefined && patch.scheduleWindow.version === 1);
        if (sameSchedule && knownPatch && sameVersion) delete patch.scheduleWindow;
        else patch.scheduleWindow = validatedWindow;
      }
    }
    // Pontos de folga podem mudar enquanto a classificatória de ranking ainda
    // decide a tabela. Depois do avanço, a mudança alteraria vagas já publicadas.
    const oldSitOutScoring = t.rankingSitOutScoring || { mode: 'average' };
    const fmt2SitOutScoring = patch.fmt2 && patch.fmt2.rankingSitOutScoring;
    if (fmt2SitOutScoring && patch.rankingSitOutScoring &&
        !_configAtiva.igual(fmt2SitOutScoring, patch.rankingSitOutScoring)) {
      throw new HttpsError('invalid-argument', 'Pontuação de folga divergente entre formato e torneio.');
    }
    const requestedSitOutScoring = fmt2SitOutScoring || patch.rankingSitOutScoring;
    const sitOutScoringChanged = requestedSitOutScoring &&
      !_configAtiva.igual(oldSitOutScoring, requestedSitOutScoring);
    const canEditRankingScoring = !hasDraw && _configAtiva.canEditRankingSitOutScoring(t);
    if (sitOutScoringChanged) {
      if (hasDraw && !canEditRankingScoring) {
        throw new HttpsError('failed-precondition', 'A pontuação de folga não pode mudar depois do avanço da classificatória.');
      }
      require('./format-intent-validation-core').validateNewFormatIntent(
        { rankingSitOutScoring: requestedSitOutScoring }, HttpsError);
      if (hasDraw && !t.fmt2) {
        throw new HttpsError('failed-precondition', 'Este torneio precisa de uma configuração de fases para alterar a pontuação de folga.');
      }
      if (t.fmt2 && !patch.fmt2) {
        patch.fmt2 = Object.assign({}, t.fmt2, { rankingSitOutScoring: requestedSitOutScoring });
      }
      patch.rankingSitOutScoring = requestedSitOutScoring;
    }
    // A ficha reenvia fmt2 mesmo quando só muda nome/prazo. Um envelope igual
    // não é intenção nova, mas a identidade de um individual histórico precisa
    // continuar protegida mesmo quando o patch não traz fmt2.
    const fmt2Present = Object.prototype.hasOwnProperty.call(patch, 'fmt2');
    if (fmt2Present && Array.isArray(t.fmt2?.titleRankingAwards) &&
        patch.fmt2 && !Object.hasOwn(patch.fmt2, 'titleRankingAwards')) {
      patch.fmt2.titleRankingAwards = JSON.parse(JSON.stringify(t.fmt2.titleRankingAwards));
    }
    if (hasDraw && fmt2Present &&
        !_configAtiva.igual(t.fmt2?.titleRankingAwards || null, patch.fmt2?.titleRankingAwards || null)) {
      throw new HttpsError('failed-precondition', 'Os títulos do ranking estão fixados após o sorteio.');
    }
    if (fmt2Present && Array.isArray(t.fmt2?.finalPairIndividualAwards) &&
        patch.fmt2 && !Object.hasOwn(patch.fmt2, 'finalPairIndividualAwards')) {
      patch.fmt2.finalPairIndividualAwards = JSON.parse(JSON.stringify(t.fmt2.finalPairIndividualAwards));
    }
    if (hasDraw && fmt2Present &&
        !_configAtiva.igual(t.fmt2?.finalPairIndividualAwards || null,
          patch.fmt2?.finalPairIndividualAwards || null)) {
      throw new HttpsError('failed-precondition', 'Os títulos individuais da final estão fixados após o sorteio.');
    }
    const requestedTeamSize = Object.prototype.hasOwnProperty.call(patch, 'teamSize') ? patch.teamSize : t.teamSize;
    const rotationRules = (t.fmt2 && t.fmt2.rotationCategoryRules) || (patch.fmt2 && patch.fmt2.rotationCategoryRules);
    const secondRules = t.fmt2?.eliminatoria?.formationCategoryRules || patch.fmt2?.eliminatoria?.formationCategoryRules ||
      patch.phases?.[1]?.classification?.rotationCategoryRules;
    const groupRules = t.fmt2?.groupCategoryRules?.length || patch.fmt2?.groupCategoryRules?.length;
    const repeatPolicy = [t.fmt2, patch.fmt2].some(cfg => cfg &&
      (typeof cfg.rotationAllowRepeatPartners === 'boolean' || typeof cfg.classificationSchedule?.allowRepeat === 'boolean'));
    if (hasDraw) {
      const quotaLists = cfg => [cfg?.qualificationCategoryRules || [],cfg?.eliminatoria?.formationQualificationCategoryRules || []];
      if ((fmt2Present && !_configAtiva.igual(quotaLists(t.fmt2),quotaLists(patch.fmt2))) ||
          (patch.phases && [1,2].some(i=>!_configAtiva.igual(t.phases?.[i]?.source?.qualificationCategoryRules || [],
            patch.phases[i]?.source?.qualificationCategoryRules || []))))
        throw new HttpsError('failed-precondition','Os classificados por grupo estão fixados pelo sorteio.');
    }
    const requestedClassification = patch.phases?.[0]?.classification;
    const phaseHasRepeatPolicy = typeof requestedClassification?.rotationAllowRepeatPartners === 'boolean' ||
      typeof requestedClassification?.schedule?.allowRepeat === 'boolean';
    if (hasDraw && patch.phases && (repeatPolicy || phaseHasRepeatPolicy) &&
        !_configAtiva.igual(t.phases?.[0]?.classification, requestedClassification)) {
      throw new HttpsError('failed-precondition', 'A política de repetição está fixada pelo sorteio.');
    }
    if (hasDraw && fmt2Present && (t.fmt2?.classificationSliderMode !== patch.fmt2?.classificationSliderMode ||
        t.fmt2?.eliminatoria?.formationSliderMode !== patch.fmt2?.eliminatoria?.formationSliderMode)) {
      throw new HttpsError('failed-precondition','A configuração comum ou por categoria está fixada pelo sorteio.');
    }
    const nextCategories = patch.combinedCategories || t.combinedCategories || [];
    if (hasDraw && groupRules && ((fmt2Present && !_configAtiva.igual(t.fmt2?.groupCategoryRules || [], patch.fmt2?.groupCategoryRules || [])) ||
        (patch.phases && !_configAtiva.igual(t.phases?.[0]?.classification?.groupCategoryRules || [],
          patch.phases[0]?.classification?.groupCategoryRules || [])) || !_configAtiva.igual(t.combinedCategories, nextCategories))) {
      throw new HttpsError('failed-precondition', 'Os grupos por categoria estão fixados pelo sorteio.');
    }
    if (rotationRules && hasDraw && ((fmt2Present && !_configAtiva.igual(t.fmt2 && t.fmt2.rotationCategoryRules || [], patch.fmt2 && patch.fmt2.rotationCategoryRules || [])) ||
        !_configAtiva.igual(t.combinedCategories, nextCategories))) {
      throw new HttpsError('failed-precondition', 'As regras por categoria estão fixadas pelo sorteio.');
    }
    if (hasDraw && secondRules && ((fmt2Present && !_configAtiva.igual(t.fmt2?.eliminatoria?.formationCategoryRules || [],
        patch.fmt2?.eliminatoria?.formationCategoryRules || [])) || (patch.phases && !_configAtiva.igual(t.phases?.[1]?.classification,
        patch.phases?.[1]?.classification)) || !_configAtiva.igual(t.combinedCategories, nextCategories))) {
      throw new HttpsError('failed-precondition', 'A formação dos classificados está fixada pelo sorteio.');
    }
    const population = cat => drawWindow.ScoreplaceSuperEight.categoryPopulation(Object.assign({}, t, patch), cat);
    const effectiveIntent=patch.fmt2 || t.fmt2;
    if (!hasDraw && (effectiveIntent?.qualificationCategoryRules?.length || effectiveIntent?.eliminatoria?.formationQualificationCategoryRules?.length)) {
      const error=drawWindow.FORMAT2.qualificationError(effectiveIntent,nextCategories,population,patch.sport || t.sport);
      if (error) throw new HttpsError('invalid-argument',error);
    }
    if ((rotationRules || groupRules || secondRules) && !hasDraw && patch.combinedCategories) {
      require('./format-intent-validation-core').validateNewFormatIntent(patch.fmt2 || t.fmt2, HttpsError, t, requestedTeamSize, nextCategories, population);
    }
    if (!hasDraw) {
      const formatGate = require('./format-intent-validation-core');
      if (fmt2Present) {
        if (_configAtiva.igual(t.fmt2, patch.fmt2)) {
          formatGate.validateHistoricalSinglesIdentity(t, requestedTeamSize, HttpsError);
          formatGate.validateCompletedMixedIdentity(t, requestedTeamSize, HttpsError);
          delete patch.fmt2;
        } else {
          formatGate.validateNewFormatIntent(patch.fmt2, HttpsError, t, requestedTeamSize, nextCategories, population);
        }
      } else {
        formatGate.validateHistoricalSinglesIdentity(t, requestedTeamSize, HttpsError);
        formatGate.validateCompletedMixedIdentity(t, requestedTeamSize, HttpsError);
      }
    }
    // O formulário envia também o espelho produzido pelo compilador. Ele nunca
    // pode contradizer o intent fresco nem autorizar alteração depois do sorteio.
    if (groupFormationMirror) {
      const intent = patch.fmt2 || t.fmt2;
      if (!intent) throw new HttpsError('invalid-argument', 'A formação dos grupos exige a configuração de formato.');
      const format = drawWindow.FORMAT2;
      const sport = patch.sport || t.sport;
      const mirror = format.normalize({groupFormation:patch.groupFormation}, sport).groupFormation;
      const effective = format.normalize(intent, sport).groupFormation;
      if (!_configAtiva.igual(mirror, effective)) {
        throw new HttpsError('invalid-argument', 'Formação dos grupos divergente entre formato e torneio.');
      }
      if (hasDraw) {
        const existing = t.fmt2 && format.normalize(t.fmt2, t.sport).groupFormation;
        if (!_configAtiva.igual(mirror, existing)) {
          throw new HttpsError('failed-precondition', 'A formação dos grupos está fixada pelo sorteio.');
        }
        delete patch.groupFormation;
      } else patch.groupFormation = mirror;
    }
    // Uma ficha antiga pode reenviar phases sem a extensão. O intent fresco
    // define a geometria; pontuação e datas continuam com a configuração da fase.
    const phaseRules = patch.phases?.[0]?.classification?.rotationCategoryRules;
    const quotaIntent=[patch.fmt2,t.fmt2].some(cfg=>cfg?.qualificationCategoryRules?.length || cfg?.eliminatoria?.formationQualificationCategoryRules?.length) ||
      patch.phases?.some(p=>p.source?.qualificationCategoryRules);

    if (!hasDraw && (require('./format-intent-validation-core').rotationTableRecompileNeeded(t.fmt2, patch.fmt2) || quotaIntent || groupFormationMirror || rotationRules || phaseRules || secondRules || groupRules || repeatPolicy || phaseHasRepeatPolicy || patch.phases?.[0]?.classification?.groupCategoryRules) && (groupFormationMirror || fmt2Present || patch.phases || patch.combinedCategories)) {
      const intent = patch.fmt2 || t.fmt2;
      if (!intent) throw new HttpsError('invalid-argument', 'As regras de rodízio exigem a configuração de formato.');
      const projected = drawWindow.FORMAT2.compileToPhases(intent, { sport:patch.sport || t.sport,
        categories:nextCategories, population:category=>drawWindow.ScoreplaceSuperEight.categoryPopulation(Object.assign({},t,patch),category), resultEntry:patch.resultEntry || t.resultEntry,
        lateEnrollment:patch.lateEnrollment || t.lateEnrollment, newMatchups:patch.newMatchups ?? t.newMatchups });
      // Criação persiste o fmt2 normalizado pelo mesmo compilador. A edição
      // deve gravar essa projeção quando recompila, não o envelope cru da tela.
      if (fmt2Present) patch.fmt2 = projected.cfg;
      if (quotaIntent && patch.phases && [1,2].some(i=>!_configAtiva.igual(projected.phases[i]?.source?.qualificationCategoryRules || [],
          patch.phases[i]?.source?.qualificationCategoryRules || [])))
        throw new HttpsError('invalid-argument','As cotas por categoria divergem da origem da fase seguinte.');
      if (secondRules && patch.phases && !_configAtiva.igual(projected.phases[1]?.classification?.rotationCategoryRules || [],
          patch.phases[1]?.classification?.rotationCategoryRules || [])) {
        throw new HttpsError('invalid-argument','As regras da formação dos classificados divergem da configuração da fase.');
      }
      const supplied = patch.phases || t.phases || [];
      patch.phases = projected.phases.map((phase, i) => {
        const copy = Object.assign({}, phase);
        const previous = supplied[i];
        if (previous && previous.kind === phase.kind) {
          for (const key of [..._CONFIG_FASE_ATIVA, 'scoring', 'advancedScoring', 'resultEntry'])
            if (Object.hasOwn(previous, key)) copy[key] = previous[key];
        }
        return copy;
      });
      Object.assign(patch, projected.topLevel);
    }
    if (!hasDraw && (fmt2Present || 'rankingPrimary' in patch || 'tiebreakers' in patch || 'tiebreakersExcluded' in patch)) {
      const effectiveTie = { fmt2: patch.fmt2 || t.fmt2, rankingPrimary: patch.rankingPrimary ?? t.rankingPrimary,
        tiebreakers: 'tiebreakers' in patch ? patch.tiebreakers : t.tiebreakers,
        tiebreakersExcluded: 'tiebreakersExcluded' in patch ? patch.tiebreakersExcluded : t.tiebreakersExcluded };
      try { _phaseTieCore.validateRankingCriteria(effectiveTie); }
      catch (error) { throw new HttpsError('invalid-argument', error.message); }
      _phaseTieCore.canonicalizeTieFallback(effectiveTie);
      if (Array.isArray(effectiveTie.tiebreakers)) patch.tiebreakers = effectiveTie.tiebreakers;
      if (Array.isArray(effectiveTie.tiebreakersExcluded)) patch.tiebreakersExcluded = effectiveTie.tiebreakersExcluded;
    }
    const teamRankingReader = drawWindow?.ScoreplaceTeamCompetition?.rankingConfigForTournament;
    if (typeof teamRankingReader === 'function' &&
        teamRankingReader(Object.assign({}, t, patch)).rankingDecisionError) {
      throw new HttpsError('failed-precondition', 'Classificação por times indisponível. Revise a configuração do torneio.');
    }
    const requestedOpeningAt = Date.parse(String(patch.registrationOpenAt || ''));
    // Mesmo que o horário já esteja gravado, uma edição precisa recuperar o estado
    // "aberto quando chegar a hora" se uma versão antiga o deixou status=closed.
    const scheduledOpeningRestoresState = !hasDraw && t.status === 'closed'
      && !require('./registration-settings-core').requiresClosedEnrollment(patch.registrationSettings || t.registrationSettings)
      && Number.isFinite(requestedOpeningAt) && requestedOpeningAt > Date.now();
    /* A URL vazia é o comando explícito de remover marca. Ela também precisa limpar
     * `coverPhotoData`/`logoData` legado; por isso continua sendo mudança mesmo se uma
     * fotografia antiga já tiver deixado a URL vazia no documento. */
    const removesLegacyBranding = (patch.coverUrl === '' && !!(t.coverUrl || t.coverPhotoData)) ||
      (patch.logoUrl === '' && !!(t.logoUrl || t.logoData));
    const changed = scheduledOpeningRestoresState || removesLegacyBranding || Object.keys(patch).some(key => JSON.stringify(t[key]) !== JSON.stringify(patch[key]));
    if (!changed) return { ok:true, changed:false, tournament:t, scheduleWindow:t.scheduleWindow || null };
    /* ⏱️ COM A CHAVE SORTEADA, O PRAZO AINDA SE CORRIGE. Relato do dono (12/set/2026, Confra
     * com a Fase 2 rodando): _"não consigo salvar alterações nas datas"_. Arrastar a régua da
     * eliminatória muda `fmt2.eliminatoria.roundBounds`, a tela manda `fmt2` inteiro, e `fmt2`
     * é campo ESTRUTURAL — a trava recusava o pedido inteiro por causa de um horário. Num
     * torneio em andamento era impossível mexer na data-limite de uma rodada, que é o ajuste
     * que a fase em andamento mais precisa.
     * ⛔ A TRAVA NÃO AFROUXOU: a pergunta mudou de "veio `fmt2`?" para "o que mudou DENTRO
     * dele?" — e o que se grava é a MESCLA construída aqui a partir do documento fresco, não o
     * objeto que veio da tela. Qualquer diferença fora dos prazos continua recusada, com a
     * mesma mensagem. */
    let _fmt2Mesclado = null;
    let _futurePlan = null;
    // Sorteio por rodada materializa apenas as rodadas já conhecidas. O total futuro
    // pode ser ajustado sem alterar jogos publicados; sorteio único fixa as sete.
    let _roundCountPlan = null;
    if (hasDraw && patch.fmt2 && t.fmt2 &&
        !_configAtiva.igual(t.fmt2.rodadas && t.fmt2.rodadas.n,
          patch.fmt2.rodadas && patch.fmt2.rodadas.n)) {
      const first = Array.isArray(t.phases) && t.phases[0];
      const n = Number(patch.fmt2.rodadas && patch.fmt2.rodadas.n);
      const published = Math.max(1, (t.rounds || []).reduce((max, round) =>
        Math.max(max, Number(round && round.round) || 0), 0),
        Array.isArray(t.swissRoundsData) ? t.swissRoundsData.length : 0,
        (t.matches || []).reduce((max, match) =>
          match && Number(match.phaseIndex || 0) === 0
            ? Math.max(max, Number(match.round) || 0) : max, 0));
      if (!first || first.formatCode !== 'classification_rounds' ||
          (t.currentPhaseIndex || 0) !== 0 || t.status === 'finished' ||
          (t.superEight === true && t.superEightDrawMode === 'single') ||
          !Number.isSafeInteger(n) || n < published || n > (t.superEight === true ? 7 : 30)) {
        throw new HttpsError('failed-precondition',
          'Ajuste apenas as rodadas futuras de um sorteio por rodada.');
      }
      const allowed = _configAtiva.CAMINHOS_ATIVOS_FMT2.concat('rodadas.n');
      const checked = _configAtiva.fmt2Atualizavel(t.fmt2, patch.fmt2, allowed);
      if (!checked.ok) {
        throw new HttpsError('failed-precondition',
          'O número de rodadas não pode alterar outras regras após o sorteio.');
      }
      _roundCountPlan = { n, fmt2: checked.valor };
    }
    if (hasDraw && patch.fmt2 && t.fmt2 &&
        !_roundCountPlan &&
        !_configAtiva.fmt2Atualizavel(t.fmt2, patch.fmt2).ok &&
        drawWindow && drawWindow.FORMAT2 && typeof drawWindow.FORMAT2.compileToPhases === 'function') {
      _futurePlan = require('./future-phase-config-core').plan(t, patch.fmt2,
        drawWindow.FORMAT2.compileToPhases,
        require('./format-intent-validation-core').validateNewFormatIntent, HttpsError);
    }
    const _futurePreviousHash = _futurePlan
      ? createHash('sha256').update(JSON.stringify(t.fmt2)).digest('hex') : null;
    const _recusados = [];
    if (hasDraw) {
      Object.keys(patch).forEach(key => {
        if (!_CONFIG_ESTRUTURAL.has(key) || key === 'phases') return;
        // ⛔ ORDEM DE CHAVE NÃO É MUDANÇA: o formulário recompila a configuração inteira a cada
        // save e ela volta com as chaves em outra ordem. Comparar por conteúdo evita recusar um
        // pedido em que o campo estrutural está IGUAL ao que já está gravado.
        if (_configAtiva.igualEstrutural(key, t[key], patch[key])) { delete patch[key]; return; }
        if (key === 'rankingSitOutScoring' && canEditRankingScoring) return;
        if (_futurePlan && key === 'gruposClassified' &&
            _configAtiva.igual(patch[key], _futurePlan.gruposClassified)) return;
        if (_futurePlan && key === 'politicaDaChave' &&
            _configAtiva.igual(patch[key], _futurePlan.politicaDaChave)) return;
        if (key === 'fmt2') {
          if (_roundCountPlan) { _fmt2Mesclado = _roundCountPlan.fmt2; return; }
          if (_futurePlan) { _fmt2Mesclado = _futurePlan.fmt2; return; }
          const v = _configAtiva.fmt2Atualizavel(t.fmt2, patch.fmt2);
          if (v.ok) { _fmt2Mesclado = v.valor; return; }
        }
        _recusados.push(key);
      });
      if (_recusados.length) {
        // ⭐ A RECUSA DIZ QUAIS CAMPOS. Sem isto, o organizador (e quem for depurar) só via "a
        // chave já existe" e não tinha como saber o que exatamente o pedido queria mudar.
        throw _drawFail('failed-precondition',
          'A chave já existe; altere apenas a configuração que não recria as rodadas. (recusado: ' + _recusados.join(', ') + ')',
          { tId, recusados: _recusados });
      }
    }
    const wasOrganizerOnly = t.organizerOnly === true;
    const antes = _antesDoMotor(t);
    // No ensaio CAMIS, o reset restaura a fotografia original. Uma correção
    // do nome deve acompanhá-la na mesma transação, senão o reset desfaz o nome.
    let camisNameRebase = null;
    if (tId === require('./camis-name-rebase-core').ID && patch.name !== undefined && patch.name !== t.name) {
      const baselineRef = db.collection('tournamentRehearsalBaselines').doc(tId);
      const summaryRef = db.collection('tournaments_summary').doc(tId);
      const [baselineSnap, summarySnap] = await Promise.all([tx.get(baselineRef), tx.get(summaryRef)]);
      try {
        camisNameRebase = require('./camis-name-rebase-core').prepare(t,
          baselineSnap.exists ? baselineSnap.data() : null,
          summarySnap.exists ? summarySnap.data() : null, patch.name);
      } catch (error) { throw new HttpsError('failed-precondition', error.message); }
      camisNameRebase.baselineRef = baselineRef;
      camisNameRebase.summaryRef = summaryRef;
      patch.name = camisNameRebase.root.name;
    }
    Object.keys(patch).forEach(key => {
      if (key === 'phases' && hasDraw) {
        if (_roundCountPlan) {
          if (!Array.isArray(patch.phases) || !patch.phases[0] ||
              Number(patch.phases[0].rounds) !== _roundCountPlan.n) {
            throw new HttpsError('failed-precondition', 'A fase sorteada só aceita mudar o total de rodadas futuras.');
          }
          t.phases[0] = Object.assign({},
            _fasesDeConfiguracaoAtualizaveis([t.phases[0]], [patch.phases[0]])[0],
            { rounds:_roundCountPlan.n });
        } else if (_futurePlan) {
          if (!Array.isArray(patch.phases) || !patch.phases[0]) throw new HttpsError('invalid-argument', 'Fase atual ausente.');
          t.phases[0] = _fasesDeConfiguracaoAtualizaveis([t.phases[0]], [patch.phases[0]])[0];
        } else t.phases = _fasesDeConfiguracaoAtualizaveis(Array.isArray(t.phases) ? t.phases : [], patch.phases);
      } else if (key === 'fmt2' && _fmt2Mesclado) {
        t.fmt2 = _fmt2Mesclado;   // a mescla conferida, nunca o objeto cru da tela
      } else if (key === 'coverUrl' && patch[key] === '') {
        // A capa é canônica na URL, mas torneios antigos podem carregar base64 legado.
        // Apagar só a URL deixaria `_tourCoverSrc` cair no legado e a imagem reaparecer.
        delete t.coverUrl;
        delete t.coverPhotoData;
      } else if (key === 'logoUrl' && patch[key] === '') {
        delete t.logoUrl;
        delete t.logoData;
      } else {
        t[key] = patch[key];
      }
    });
    if (turningTestOn) {
      t.testModeVisibilityBefore = testVisibilityBefore;
      if (!sandbox) t.testAudiencePreviewUid = TEST_AUDIENCE_PREVIEW_UID;
      t.isPublic = false;
      t.membersOnly = false;
      t.organizerOnly = true;
      t.memberUids = Array.from(new Set([t.creatorUid, ...(t.adminUids || [])].filter(Boolean)));
      tx.delete(db.collection('tournaments_summary').doc(tId));
      tx.delete(db.collection('discoveryFeed').doc(tId));
    } else if (turningTestOff) {
      delete t.testAudiencePreviewUid;
      const previous = t.testModeVisibilityBefore;
      if (!['isPublic', 'membersOnly', 'organizerOnly'].every(key => Object.prototype.hasOwnProperty.call(patch, key))) {
        if (!previous || typeof previous !== 'object') {
          throw new HttpsError('failed-precondition', 'Escolha a visibilidade ao desativar o teste.');
        }
        t.isPublic = previous.isPublic === true;
        t.membersOnly = previous.membersOnly === true;
        t.organizerOnly = previous.organizerOnly === true;
      }
      delete t.testModeVisibilityBefore;
      t.memberUids = Array.from(new Set([t.creatorUid, ...(t.adminUids || []),
        ...(t.participants || []).flatMap(person => [person.uid, person.p1Uid, person.p2Uid])].filter(Boolean)));
    }
    if (retiringRehearsal) {
      delete t.rehearsal;
      t.notificationsMuted = false;
    }
    if (turningTestOff || (Object.prototype.hasOwnProperty.call(patch, 'preserveDrawOnTestReset') &&
        patch.preserveDrawOnTestReset === false)) {
      // Uma captura antiga não pode reativar uma chave já removida nem apontar
      // para um sorteio posterior depois que a opção volta ao modo pré-sorteio.
      delete t.drawCheckpoint;
    }
    // O seletor geral da ficha controla a classificatória atual. Depois do
    // sorteio, a mescla de phases preserva sua estrutura; sem sincronizar esta
    // permissão, o topo dizia "jogadores" enquanto o servidor ainda exigia
    // "organização" na fase 0 e recusava o placar dos atletas.
    if (Object.prototype.hasOwnProperty.call(patch, 'resultEntry') && Array.isArray(t.phases) && t.phases[0]) {
      t.phases[0].resultEntry = patch.resultEntry;
    }
    if (camisNameRebase) t.rehearsal = { ...t.rehearsal, hash:camisNameRebase.hash };
    _writeCategoryRemoval(tx, ref, t, categoryChange && categoryChange.removal,
      categoryChange && categoryChange.reservations);
    if (_futurePlan) {
      t.phases = [t.phases[0]].concat(_futurePlan.phases);
      t.gruposClassified = _futurePlan.gruposClassified;
      t.politicaDaChave = _futurePlan.politicaDaChave;
      t.futureConfigRevisionsV2 = Array.isArray(t.futureConfigRevisionsV2) ? t.futureConfigRevisionsV2 : [];
      t.futureConfigRevisionsV2.push({ phaseIndex: 0, at: agoraIso, byUid: uid,
        previousHash: _futurePreviousHash,
        nextHash: createHash('sha256').update(JSON.stringify(t.fmt2)).digest('hex') });
    }
    if (sitOutScoringChanged && Array.isArray(t.phases) && t.phases[0]) {
      t.phases[0].rankingSitOutScoring = t.rankingSitOutScoring;
    }
    // Preço e meios de recebimento são condições materiais. Um aceite anterior
    // não autoriza cobrar sob outra configuração, mesmo que os termos gerais
    // do catálogo financeiro ainda tenham a mesma versão.
    if (billingSettingsChanged && t.billingContract && t.billingContract.schema === 1 && !t.isSandbox) {
      t.billingTermsAcceptance = null;
    }
    if (_policyBeforeShape !== _policyConfig.policyShape(t)) {
      // Apenas uma alteração da política ou de seu formato exige revalidar o
      // conjunto efetivo. Nome/prazo de fase e outros patches não são vetados
      // por uma combinação legada que já estava gravada e permanece intacta.
      // Ao mudar a política, o documento fresco completo continua sendo o gate.
      const effectivePolicy = JSON.parse(JSON.stringify({
        politicaDaChave: t.politicaDaChave,
        fmt2: t.fmt2,
        eliminatoria: t.eliminatoria,
        phases: t.phases
      }));
      _policyConfig.validateAndCanonicalizeExplicitPolicy(effectivePolicy, HttpsError);
    }
    /* Uma abertura futura é um comando declarativo: o status precisa estar apto a
     * abrir quando o relógio chegar, enquanto enrollmentOpen mantém a porta fechada
     * até lá. Não é bypass: só vale antes da chave e só a organização grava o campo.
     * Fechar manualmente depois limpa o agendamento e volta a prevalecer. */
    const openingAt = Date.parse(String(t.registrationOpenAt || ''));
    if (!hasDraw && t.status === 'closed' && !require('./registration-settings-core').requiresClosedEnrollment(t.registrationSettings) && Number.isFinite(openingAt) && openingAt > Date.now()) t.status = 'open';
    require('./fast8-configuration-core').validateIntent(t,HttpsError);
    t.updatedAt = agoraIso;
    if (!Array.isArray(t.history)) t.history = [];
    t.history.push({ date: agoraIso, message: _futurePlan
      ? 'Configuração da fase futura revisada antes de gerar seus jogos.' : 'Regras atualizadas pela organização.', byUid: uid });
    const extras = [];
    if (wasOrganizerOnly && t.organizerOnly !== true && !t.isSandbox && !turningTestOff) {
      const admins = new Set([t.creatorUid].concat(Array.isArray(t.adminUids) ? t.adminUids : []).map(String));
      // No modo restrito memberUids contém só admins. O elenco carregado de
      // registrations por _leTorneio é a fonte de quem deve receber a liberação.
      const participantUids = (Array.isArray(t.participants) ? t.participants : [])
        .flatMap(p => (typeof drawWindow._participantUids === 'function' ? drawWindow._participantUids(p) : [p && p.uid, p && p.p1Uid, p && p.p2Uid]))
        .map(String);
      const recipients = Array.from(new Set(participantUids))
        .filter(memberUid => memberUid && !admins.has(memberUid));
      if (recipients.length) extras.push({ colecao: 'notificationOutbox', chave: 'visibility-release-' + Date.parse(agoraIso), doc: {
        schema: 1, kind: 'tournament-notification', type: 'tournament_visible',
        title: '🏆 Torneio liberado', message: 'O torneio ' + String(t.name || '') + ' já está disponível para você.',
        tournamentId: tId, tournamentName: t.name || '', level: 'important', recipients,
        ctaLabel: 'Ver torneio', ctaUrl: 'https://scoreplace.app/#tournaments/' + encodeURIComponent(tId),
        createdAt: agoraIso, createdAtMs: Date.parse(agoraIso), dispatchStatus: 'pending'
      } });
    }
    let captureEpoch = null;
    if (existingCapture) {
      captureEpoch = _drawCheckpoint.prepareDraw(t);
      Object.assign(t.drawCheckpoint, existingCapture);
    }
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso, extras,
      clearEditorDraftRevision:data.clearEditorDraftRevision,
      finishingRehearsal: !!retiringRehearsal });
    if (retiringRehearsal) {
      tx.update(retiringRehearsal.baselineRef, { state: 'retired', finalize: true,
        retiredAt: FieldValue.serverTimestamp(), retiredReason: 'production-configuration' });
      const visibleSummary = { isPublic: t.isPublic === true, membersOnly: t.membersOnly === true,
        organizerOnly: t.organizerOnly === true, notificationsMuted: false, testModeEnabled: false };
      if (retiringRehearsal.summaryExists) tx.update(retiringRehearsal.summaryRef, visibleSummary);
      else tx.set(retiringRehearsal.summaryRef, { id: tId, requiresFullRead: true, ...visibleSummary });
    }
    if (camisNameRebase) {
      tx.update(camisNameRebase.baselineRef, {
        root:camisNameRebase.root, summary:camisNameRebase.summary, hash:camisNameRebase.hash
      });
      tx.update(camisNameRebase.summaryRef, { name:t.name });
    }
    return { ok:true, changed:true, tournament:b.clean, scheduleWindow:b.clean.scheduleWindow || null, ...(captureEpoch ? {captureEpoch} : {}) };
  });
  if (outcome.captureEpoch) {
    const epoch = outcome.captureEpoch;
    const service = _drawCheckpoint.makeService({db,HttpsError});
    try {
      await service.capture(tId, epoch);
    } catch (error) {
      const fresh = await ref.get();
      if (!(fresh.exists && _drawCheckpoint.preserved(fresh.data()) && fresh.data().drawCheckpoint.epoch === epoch)) {
        await service.abortExistingCapture(tId, epoch, error.code || 'capture-failed');
        throw error;
      }
    }
    outcome.tournament.drawCheckpoint = (await ref.get()).data().drawCheckpoint;
    delete outcome.captureEpoch;
  }
  return outcome;
});

// ─── Ciclo presencial: comandos estreitos, nunca mutadores da tela ───────────
function _assertContingencyPhase(t,envelope) {
  const before = envelope.precondition;
  if (envelope.matchId !== t.id || String(t.status || 'open') !== before.status ||
      Number(t.currentPhaseIndex || 0) !== before.phaseIndex) {
    throw new HttpsError('aborted','A fase do torneio mudou no servidor.',{reason:'phase-conflict'});
  }
}

exports.startTournament = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const sandbox = tId.startsWith('sb_');
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const offline = _contingency.parseCommand(data,'start',HttpsError);
  if (!tId || (data.sandbox !== undefined && data.sandbox !== sandbox) || (sandbox && data.sandbox !== true)) {
    throw new HttpsError('invalid-argument', 'Torneio inválido.');
  }
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId), agora = new Date(), agoraIso = agora.toISOString();
  const startLocal = agora.toLocaleString('sv-SE', { timeZone:'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false }).replace(' ', 'T');
  return db.runTransaction(async tx => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!sandbox && !_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização inicia o torneio.', { tId, uid });
    const operation = await _contingency.beginMutation(tx,db,ref,t,uid,offline,HttpsError);
    if (operation?.replay) return operation.replay;
    if (t.status === 'finished') throw _drawFail('failed-precondition', 'O torneio já foi encerrado.', { tId, uid });
    if (offline) _assertContingencyPhase(t,offline.envelope);
    if (t.tournamentStarted && t.status === 'in_progress') {
      return operation ? operation.commit({ok:true,changed:false,seq:offline.envelope.seq}) : {ok:true,changed:false};
    }
    if (!sandbox && !_tournamentOrganizerUids(t).includes(uid)) {
      const locks = await _offlineLocks.readOrganizerLocks(tx, db, [uid]);
      _offlineLocks.assertOrganizerCanOperate(locks, tId, HttpsError);
    }
    const antes = _antesDoMotor(t);
    if (!t.tournamentStarted) t.tournamentStarted = agora.getTime();
    // `startDate` já é uma data civil do torneio; não pode ganhar o fuso UTC do
    // servidor ao sair do navegador. O campo mantém o mesmo contrato BRT da UI.
    if (!t.startDate) t.startDate = startLocal;
    t.status = 'in_progress';
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return operation ? operation.commit({ok:true,changed:true,seq:offline.envelope.seq}) :
      { ok:true, changed:true, tournament:b.clean };
  });
});

exports.setTeamTieDrawOrder = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const sandbox = tId.startsWith('sb_');
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || (data.sandbox !== undefined && data.sandbox !== sandbox)) {
    throw new HttpsError('invalid-argument', 'Torneio inválido.');
  }
  const order = data.orderedTeamIds;
  if (!Array.isArray(order) || order.length > 128) {
    throw new HttpsError('invalid-argument', 'Ordem do sorteio inválida.');
  }
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId);
  const { validateTeamTieDrawOrder } = require('./team-tie-draw-order-core');
  return db.runTransaction(async tx => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização registra o sorteio.', { tId, uid });
    const problem = validateTeamTieDrawOrder(t, order);
    if (problem) throw new HttpsError(problem.code, problem.message);
    if (JSON.stringify(t.teamCompetition.tieDrawOrder || []) === JSON.stringify(order)) {
      return { ok: true, changed: false };
    }
    tx.update(ref, { 'teamCompetition.tieDrawOrder': order.slice() });
    return { ok: true, changed: true };
  });
});

exports.resetTournamentCheckIn = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const sandbox = tId.startsWith('sb_');
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || (data.sandbox !== undefined && data.sandbox !== sandbox) || (sandbox && data.sandbox !== true)) {
    throw new HttpsError('invalid-argument', 'Torneio inválido.');
  }
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!sandbox && !_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização limpa a chamada.', { tId, uid });
    if (!Object.keys(t.checkedIn || {}).length && !Object.keys(t.absent || {}).length && !Object.keys(t.checkedInConfirmed || {}).length) return { ok:true, changed:false };
    const antes = _antesDoMotor(t);
    t.checkedIn = {}; t.absent = {}; t.checkedInConfirmed = {};
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

exports.setDefaultTournamentScoring = onCall(async request=>{ const uid=request.auth&&request.auth.uid; if(!uid) throw new HttpsError('unauthenticated','Entre na sua conta.'); const tId=String((request.data&&request.data.tournamentId)||''); const scoring=request.data&&request.data.scoring; if(!tId||!scoring||scoring.type!=='sets') throw new HttpsError('invalid-argument','Formato inválido.'); const ref=db.collection('tournaments').doc(tId),agoraIso=new Date().toISOString(); return db.runTransaction(async tx=>{ const t=await _leTorneio(tx,ref,tId); if(!t) throw new HttpsError('not-found','Torneio não encontrado.'); if(!_isTournamentAdmin(t,uid)) throw _drawFail('permission-denied','Só a organização configura o formato.',{tId,uid}); if(t.scoring&&t.scoring.type==='sets') return {ok:true,changed:false}; const antes=_antesDoMotor(t); t.scoring=Object.assign({},scoring); const b=_gravaTorneio(tx,ref,t,antes,{agoraIso}); return {ok:true,changed:true,tournament:b.clean}; }); });


// Endpoint preservado para não excluir a Function durante a transição de clientes.
// Toda configuração nova ou editada passa pela ficha única do torneio.
exports.applyTournamentFormat = onCall(async () => {
  throw new HttpsError('failed-precondition', 'Atualize o aplicativo e edite o torneio pela ficha.');
});

function _buildPhaseTieRuntime(t, current, sourceGroups, currentCfg, phaseEngine, calculateStandings, tbOpts, tieRule) {
  // Keep every standings consumer (automatic result handling, interleaved
  // categories, and manual phase advance) on the same rule for stored formats.
  const tieConfig = _phaseTieCore.canonicalTieFallbackView(t);
  if (tbOpts) tbOpts.tiebreakers = tieConfig.tiebreakers;
  const nextCfg = phaseEngine && typeof phaseEngine.projectPhaseCfg === 'function'
    ? phaseEngine.projectPhaseCfg(t.phases[current + 1], t, current + 1) : null;
  if (!nextCfg || !nextCfg.source || nextCfg.source.type !== 'previous_phase') {
    throw new HttpsError('failed-precondition', 'Origem da próxima fase indisponível para o desempate.');
  }

  const customized = t.phases[0].classification && t.phases[0].classification.rotationCategoryRules;
  const eligibleGroups = customized ? sourceGroups.filter(group => !phaseEngine.categoryEndsInRanking(t, group.category)) : sourceGroups;
  const previousSingleMonarch = !!(phaseEngine.ehReiRainhaRodadaUnica &&
    phaseEngine.ehReiRainhaRodadaUnica(currentCfg));
  const overall = !!(phaseEngine.usaRankingGeral && phaseEngine.usaRankingGeral(
    nextCfg.source.scope || 'per_group',
    (nextCfg.source.mapping || []).length, eligibleGroups.length,
    nextCfg.source.flatOverall === true, previousSingleMonarch));
  const pools = overall
    ? [{ id: 'overall', rows: phaseEngine.globalStandings(eligibleGroups, calculateStandings) }]
    : eligibleGroups.map(g => ({ id: 'group-' + sourceGroups.indexOf(g), rows: calculateStandings(g), group: g }));
  for (const pool of pools) {
    if (nextCfg.source.qualificationCategoryRules && pool.group)
      pool.nextPhase = drawWindow.FORMAT2.qualificationForCategory(nextCfg,pool.group.category || '');
  }
  const criterionList = Array.isArray(tieConfig.tiebreakers) ? tieConfig.tiebreakers.filter(k => k !== 'sorteio') : null;
  const advanced = !!(phaseEngine.effectiveAdvancedScoring &&
    (phaseEngine.effectiveAdvancedScoring(t, current) || {}).enabled);
  const sourceMatches = pool => {
    const groupsToRead = pool.group ? [pool.group] : eligibleGroups;
    const seen = new Set(), out = [];
    groupsToRead.forEach(g => {
      (g.matches || []).concat((g.rounds || []).reduce((a, r) => a.concat((r && r.matches) || []), [])).forEach(m => {
        if (!m || (m.id && seen.has(String(m.id)))) return;
        if (m.id) seen.add(String(m.id));
        out.push(m);
      });
    });
    return out;
  };
  // A última rodada Rei/Rainha pode ter outros quartetos. O desempate final
  // usa a ordem da PRIMEIRA distribuição publicada, nunca a última rodada.
  const originalDrawMatches = typeof phaseEngine.phaseGames === 'function'
    ? _phaseTieCore.originalDrawMatches(phaseEngine.phaseGames(t, current)) : [];
  let numberedPhaseGames = [];
  if (['singles_then_draw', 'singles_draw_two'].includes(tieRule)) {
    if (typeof drawWindow._assignGlobalGameNumbers !== 'function' ||
        typeof phaseEngine.phaseGames !== 'function') {
      throw new HttpsError('failed-precondition', 'Numeração canônica dos jogos indisponível.');
    }
    // O numerador carimba _gameNum. Uma cópia impede que esse cálculo
    // regrave ou altere números dos jogos já publicados no torneio real.
    const numberSnapshot = JSON.parse(JSON.stringify(t));
    drawWindow._assignGlobalGameNumbers(numberSnapshot);
    numberedPhaseGames = phaseEngine.phaseGames(numberSnapshot, current);
  }
  const numberForPool = pool => {
    const matches = sourceMatches(pool);
    const referencedIds = pool.group && Array.isArray(pool.group.matchIds)
      ? pool.group.matchIds.map(id => ({ id })) : [];
    let base = _phaseTieCore.baseGameNumber(matches.concat(referencedIds), numberedPhaseGames);
    if (base || !pool.group) return base;
    // Fases posteriores podem fornecer apenas a classificação do grupo.
    // Nesse caso, a posição do grupo identifica seus jogos na fase numerada.
    const groupIndex = pool.group.groupIdx != null
      ? Number(pool.group.groupIdx) : sourceGroups.indexOf(pool.group);
    const groupGames = numberedPhaseGames.filter(entry => {
      const match = entry && entry.match;
      const index = entry && entry.groupIdx != null ? entry.groupIdx : match && match.groupIdx;
      return sourceGroups.length === 1 || (index != null && Number(index) === groupIndex);
    });
    base = _phaseTieCore.baseGameNumber(groupGames.map(entry => entry.match), groupGames);
    return base;
  };
  const compareForPool = pool => {
    const slotKeys = (match, side) => {
      const uids = typeof drawWindow._slotUids === 'function' ? drawWindow._slotUids(match, side) : null;
      if (uids && uids.length) return uids;
      const names = side === 'p1' ? match.team1 : match.team2;
      if (Array.isArray(names) && names.length) return names.filter(Boolean);
      const one = side === 'p1' ? match.p1 : match.p2;
      return one ? [String(one)] : [];
    };
    const matches = sourceMatches(pool);
    const originalOrder = (typeof drawWindow._standingsOrdemChave === 'function'
      ? drawWindow._standingsOrdemChave : _standingsAdapter.buildOrdemChave)(
        originalDrawMatches.length ? originalDrawMatches : matches, slotKeys);
    if (!criterionList) {
      const legacyCompare = (a, b) => (typeof drawWindow._standingsCompare === 'function'
        ? drawWindow._standingsCompare : _standingsAdapter.standingsCompare)(a, b, advanced);
      legacyCompare.originalOrder = originalOrder;
      return legacyCompare;
    }
    const h2h = (typeof drawWindow._standingsBuildH2H === 'function'
      ? drawWindow._standingsBuildH2H : _standingsAdapter.buildH2H)(matches, slotKeys);
    const opts = { tiebreakers: criterionList,
      primaryField: ['games_diff', 'wins', 'criteria'].includes(tieConfig.rankingPrimary) ? tieConfig.rankingPrimary : 'points',
      adv: advanced, h2h, birth: tbOpts.birthByName || {} };
    const compare = (a, b) => (typeof drawWindow._standingsCompareConfig === 'function'
      ? drawWindow._standingsCompareConfig : _standingsAdapter.standingsCompareConfig)(a, b, opts);
    compare.originalOrder = originalOrder;
    return compare;
  };
  return { nextCfg, overall, pools, numberForPool, compareForPool };
}

// O mesmo motor de desempate usado no avanço roda quando o último placar do
// quarteto é confirmado. Nenhum horário ou quadra é reservado no sorteio.
function _refreshAutomaticPhaseTies(t, matchId, nowIso) {
  if (!t || !t.fmt2 || !['singles_then_draw', 'singles_draw_two', 'referee_draw'].includes(t.fmt2.tieResolution) ||
      !Array.isArray(t.phases)) return;
  const sourceMatch = t.phaseBracketPlanVersion === 1 && drawWindow &&
    typeof drawWindow._findMatch === 'function' ? drawWindow._findMatch(t, matchId) : null;
  if (t.phaseBracketPlanVersion === 1 && !sourceMatch) {
    t.phaseTieAutoError = { phaseIndex:Number(t.currentPhaseIndex || 0),
      message:'Partida do desempate não encontrada na chave oficial.', at:nowIso };
    return;
  }
  const current = sourceMatch ? Number(sourceMatch.phaseIndex || 0) : Number(t.currentPhaseIndex || 0);
  if (!t.phases[current + 1]) {
    delete t.phaseTieAutoError;
    return;
  }
  const phaseEngine = drawWindow && drawWindow._phasesEngine;
  if (!phaseEngine || typeof phaseEngine.phaseGames !== 'function') return;
  const currentCfg = typeof phaseEngine.projectPhaseCfg === 'function'
    ? phaseEngine.projectPhaseCfg(t.phases[current], t, current) : null;
  if (!currentCfg || currentCfg.kind !== 'classification') {
    delete t.phaseTieAutoError;
    return;
  }
  const nextCfg = phaseEngine.projectPhaseCfg(t.phases[current + 1], t, current + 1);
  if (!nextCfg || !nextCfg.source || nextCfg.source.type !== 'previous_phase') return;
  const games = phaseEngine.phaseGames(t, current);
  const touched = games.find(entry => entry.match && String(entry.match.id) === String(matchId));
  if (!touched) return;
  const sourceGroups = current === 0 && typeof phaseEngine.prevPhaseGroups === 'function'
    ? phaseEngine.prevPhaseGroups(t) : typeof phaseEngine.bracketPhaseGroups === 'function'
      ? phaseEngine.bracketPhaseGroups(t, current) : [];
  if (!sourceGroups.length) return;
  const previousSingleMonarch = !!(phaseEngine.ehReiRainhaRodadaUnica &&
    phaseEngine.ehReiRainhaRodadaUnica(currentCfg));
  const overall = !!(phaseEngine.usaRankingGeral && phaseEngine.usaRankingGeral(
    nextCfg.source.scope || 'per_group', (nextCfg.source.mapping || []).length,
    sourceGroups.length, nextCfg.source.flatOverall === true, previousSingleMonarch));
  const monarchRounds = current === 0 ? (t.rounds || []).filter(r =>
    r && Array.isArray(r.monarchGroups) && r.monarchGroups.length) : [];
  const plannedMonarchRounds = Number.parseInt((t.phases[current] || {}).rounds, 10) || 1;
  const resolved = entry => !!(entry.match && (entry.match.winner ||
    (entry.match.isBye && !entry.match.sobraAguardaDecisao) || entry.match.isSitOut));
  const customized = currentCfg.classification && currentCfg.classification.rotationCategoryRules;
  const groupIdx = !customized && touched.groupIdx != null ? Number(touched.groupIdx)
    : sourceGroups.findIndex(group => (group.matches || []).some(match =>
      match && String(match.id) === String(matchId)));
  const poolId = 'group-' + groupIdx;
  const groupMatchIds = new Set(((sourceGroups[groupIdx] || {}).matches || [])
    .filter(match => match && match.id != null).map(match => String(match.id)));
  const groupGames = games.filter(entry => !customized && entry.groupIdx != null
    ? Number(entry.groupIdx) === groupIdx
    : entry.match && groupMatchIds.has(String(entry.match.id)));
  if (monarchRounds.length && monarchRounds.length < plannedMonarchRounds) {
    _phaseTieCore.archivePoolDecisions(t, current, overall ? 'overall' : poolId, nowIso);
    delete t.phaseTieAutoError;
    return;
  }
  if (overall && !phaseCompleteFn(t)) {
    _phaseTieCore.archivePoolDecisions(t, current, 'overall', nowIso);
    delete t.phaseTieAutoError;
    return;
  }
  if (!overall && Number.isInteger(groupIdx) && groupGames.length && !groupGames.every(resolved)) {
    _phaseTieCore.archivePoolDecisions(t, current, poolId, nowIso);
    delete t.phaseTieAutoError;
    return;
  }
  if (!overall && (!Number.isInteger(groupIdx) || !groupGames.length)) {
    delete t.phaseTieAutoError;
    return;
  }
  // O placar é a autoridade. Se uma configuração antiga impedir gerar o jogo
  // extra, o resultado permanece gravado e o erro fica visível à organização.
  const before = {
    decisions: t.phaseTieDecisions && JSON.parse(JSON.stringify(t.phaseTieDecisions)),
    suffix: t.phaseTieNextSuffix && JSON.parse(JSON.stringify(t.phaseTieNextSuffix)),
    history: t.history && JSON.parse(JSON.stringify(t.history))
  };
  try {
    const hasMonarch = current === 0
      ? (t.rounds || []).some(r => r && Array.isArray(r.monarchGroups) && r.monarchGroups.length) ||
        sourceGroups.some(g => (g.matches || []).some(m => m && m.isMonarch))
      : !!(phaseEngine.isMonarchDraw && phaseEngine.isMonarchDraw(currentCfg));
    const tbOpts = { tiebreakers: t.tiebreakers, rankingPrimary: t.rankingPrimary,
      birthByName: typeof drawWindow._tbBirthByName === 'function' ? drawWindow._tbBirthByName(t) : {} };
    const calculateStandings = g => current > 0 && Array.isArray(g.rankingRows)
      ? g.rankingRows : phaseStandingsFn(g, t, tbOpts, hasMonarch);
    const tieRule = t.fmt2.tieResolution;
    const runtime = _buildPhaseTieRuntime(t, current, sourceGroups, currentCfg,
      phaseEngine, calculateStandings, tbOpts, tieRule);
    const pools = overall ? runtime.pools : runtime.pools.filter(pool => pool.id === poolId);
    if (!pools.length) {
      delete t.phaseTieAutoError;
      return;
    }
    _phaseTieCore.resolvePhaseTies(t, current, pools, runtime.nextCfg,
      runtime.compareForPool, null, 1, false, tieRule === 'referee_draw' ? null : runtime.numberForPool, nowIso,
      { autoPlay: tieRule === 'singles_then_draw', retainOtherDecisions: !overall,
        persistRefereeDraw: tieRule === 'referee_draw',
        randomInt: max => randomInt(0, max) });
    delete t.phaseTieAutoError;
  } catch (err) {
    if (before.decisions) t.phaseTieDecisions = before.decisions; else delete t.phaseTieDecisions;
    if (before.suffix) t.phaseTieNextSuffix = before.suffix; else delete t.phaseTieNextSuffix;
    if (before.history) t.history = before.history; else delete t.history;
    t.phaseTieAutoError = { phaseIndex: current, poolId: overall ? 'overall' : poolId,
      message: String(err && err.message || err).slice(0, 240), at: nowIso };
  }
}

// Categorias da agenda intercalada avançam no mesmo commit do último resultado.
// A fase global só muda depois de todas as categorias terem materializado a chave.
function _applyProjectedSchedule(t) {
  if (t.scheduleWindow?.interleavedPlan?.schema!==2) return;
  const proposal=drawWindow._schGradeEstimada(t);
  if (!proposal || (!proposal.cabe && !(proposal.complete && proposal.allowOverflow)) || !proposal.interleaved)
    throw new HttpsError('failed-precondition','A nova rodada diverge da grade salva: '+(proposal?.reason || 'programação indisponível'));
  drawWindow._schAplicarGrade(t);
}

function _canPromoteInstalledInterleavedPhase(t) {
  return Number(t.currentPhaseIndex || 0) === 0 && t.scheduleWindow?.interleavedPlan?.schema === 2 &&
    t.phaseBracketPlanVersion === 1 && t.phaseBracketPlanV1?.phaseIndex === 1 && !!t.phases?.[1];
}

function _interleavedPhaseContext(t) {
  const plan = t && t.scheduleWindow && t.scheduleWindow.interleavedPlan;
  // Na grade v2, a chave oficial foi planejada no sorteio, mas sua ativação
  // por chamada é desabilitada. Os resultados precisam instalar os jogos.
  if (t && t.phaseBracketPlanVersion === 1 && plan?.schema !== 2) return null;
  if (plan?.schema===2 && !drawWindow.ScoreplacePhaseGridPlan.canInterleave(t)) return null;
  if (!plan || Number(t.currentPhaseIndex || 0) !== 0 || (t.phases?.[0]?.classification?.rotationCategoryRules && !t.phases[1])) return null;
  const phaseEngine = drawWindow && drawWindow._phasesEngine;
  if (!phaseEngine || typeof phaseEngine.prevPhaseGroups !== 'function' ||
      typeof phaseEngine.materializeNextPhase !== 'function' ||
      typeof drawWindow._schGradeEstimada !== 'function' ||
      typeof drawWindow._schAplicarGrade !== 'function') {
    throw new HttpsError('failed-precondition', 'Motor da agenda intercalada indisponível.');
  }
  const sourceGroups = phaseEngine.prevPhaseGroups(t);
  const categoryOf = group => String(group && (group.category || group.categoryName) ||
    (group && group.matches && group.matches[0] && group.matches[0].category) || '');
  const currentCfg = phaseEngine.projectPhaseCfg(t.phases[0], t, 0);
  const tbOpts = { tiebreakers:t.tiebreakers, rankingPrimary:t.rankingPrimary,
    birthByName:typeof drawWindow._tbBirthByName === 'function' ? drawWindow._tbBirthByName(t) : {} };
  const standings = group => phaseStandingsFn(group,t,tbOpts,plan.schema!==2 || !!(currentCfg.reiRainha || currentCfg.classification?.partnerRotation));
  const tieRuntime = _buildPhaseTieRuntime(t, 0, sourceGroups, currentCfg,
    phaseEngine, standings, tbOpts, t.fmt2 && t.fmt2.tieResolution);
  if (tieRuntime.overall) throw new HttpsError('failed-precondition', 'A agenda intercalada exige classificação por grupo.');
  const expectedGroups = {}, expectedGames = new Map();
  (plan.blocks || []).filter(block => block.kind === 'groups' && !block.phaseIndex).forEach(block => {
    const category=String(block.category);
    if (plan.schema===2) {
      const key=JSON.stringify([category,block.groupNumber]);
      if (!expectedGames.has(key)) expectedGroups[category]=(expectedGroups[category] || 0)+1;
      expectedGames.set(key,(expectedGames.get(key) || 0)+block.games);
    } else expectedGroups[category]=(expectedGroups[category] || 0)+(block.courts || []).length;
  });
  const poolsForCategory = category => tieRuntime.pools.filter(pool => categoryOf(pool.group) === category);
  const rotation = currentCfg.classification && ['groups','unique_8'].includes(currentCfg.classification.partnerRotation) &&
    currentCfg.classification.rotationCategoryRules;
  const groupsMatchSchedule = (pools, category) => {
    const rule = rotation && drawWindow.FORMAT2.rotationRuleForCategory(currentCfg.classification, category);
    if (!pools.length || (!rotation && (!expectedGroups[category] || pools.length !== expectedGroups[category]))) return false;
    return pools.every((pool,index) => {
      const matches = (pool.group && pool.group.matches) || [];
      const expected = plan.schema === 2 ? expectedGames.get(JSON.stringify([category, Number(matches[0]?.groupIdx ?? matches[0]?.monarchGroup ?? index)+1])) :
        currentCfg.classification?.partnerRotation === 'groups' && rule
        ? (pool.group?.players || []).length * rule.rounds / 4
        : rotation ? 2 * (rule ? rule.rounds : currentCfg.classification.rotationRounds) : 3;
      return matches.length === expected && matches.every(m => m && (m.winner || m.isBye));
    });
  };
  const nextPhaseMatches = (games, category) => (games || []).filter(m => m &&
    String(m.category) === category && Number(m.phaseIndex) === 1 && !m.isBye && !m.isSitOut && !m.isTieBreak);
  const scheduledGame = match => {
    const number = Number(match._gameNum || match.scheduledGameNumber);
    return !!match.id && Number.isFinite(Date.parse(match.scheduledAt)) && Number.isInteger(number) && number > 0;
  };
  const exactScheduledBracket = (planned, existing) => {
    const ids = new Set(planned.map(m => String(m.id)));
    const actual = new Set(existing.map(m => String(m.id)));
    return planned.length > 0 && ids.size === planned.length && actual.size === existing.length &&
      actual.size === ids.size && [...ids].every(id => actual.has(id)) && existing.every(scheduledGame);
  };
  const coversSchedule = (category, existing) => {
    if (!existing.length || new Set(existing.map(m => String(m.id))).size !== existing.length ||
        !existing.every(scheduledGame)) return false;
    const planned = (plan.blocks || []).filter(block => block.phaseIndex === 1 &&
      block.category === category && block.kind === 'elimination');
    const expected = new Map(planned.map(block => [_phaseGridPlan.positionKey(block), block]));
    if (expected.size !== planned.length || !planned.some(block => block.optional !== true)) return false;
    const positions = _phaseGridPlan.technicalPositions(t, existing, drawWindow);
    const actual = new Map(positions.map(position => [_phaseGridPlan.positionKey(position), position.games]));
    return actual.size === positions.length &&
      planned.every(block => {
        const count = actual.get(_phaseGridPlan.positionKey(block));
        return (block.optional === true && count === undefined) || count === block.games;
      }) &&
      [...actual.keys()].every(key => expected.has(key));
  };
  return { plan, phaseEngine, currentCfg, standings, tieRuntime, rotation, poolsForCategory, groupsMatchSchedule,
    categoryOf, nextPhaseMatches, exactScheduledBracket, coversSchedule };
}

function _promoteInstalledInterleavedPhase(t, nowIso, context) {
  if (!context || !_canPromoteInstalledInterleavedPhase(t)) return false;
  const { phaseEngine, groupsMatchSchedule, poolsForCategory, nextPhaseMatches,
    exactScheduledBracket, coversSchedule } = context;
  if (!phaseEngine.phaseComplete(t) ||
      phaseEngine.phaseGames(t, 0).some(entry => entry.match?.pendingResult) ||
      Object.values(t.phaseTieDecisions?.['0'] || {}).some(decision => decision && decision.status !== 'complete')) return false;
  return phaseEngine.promoteInterleavedElimination(t, 1, nowIso, category => {
    if (!groupsMatchSchedule(poolsForCategory(category), category)) return false;
    const planned = nextPhaseMatches(t.phaseBracketPlanV1.matches, category);
    const existing = nextPhaseMatches(t.matches, category);
    try {
      const valid = planned.length ? exactScheduledBracket(planned, existing) :
        !phaseEngine.officialBracketForCategory(t.phases[1], category) && coversSchedule(category, existing);
      if (valid) return true;
    } catch (_) {
      // O resultado continua válido se o leitor técnico não conseguir provar a cobertura da fase seguinte.
    }
    console.warn('interleaved-phase-schedule-unverified');
    return false;
  });
}

function _reconcileInstalledPhaseForFinish(t, nowIso) {
  if (!_canPromoteInstalledInterleavedPhase(t)) return;
  // A prova não pode alterar a chave ou interferir no encerramento legado.
  try {
    const candidate = structuredClone(t);
    if (!_promoteInstalledInterleavedPhase(candidate, nowIso, _interleavedPhaseContext(candidate))) return;
    t.currentPhaseIndex = candidate.currentPhaseIndex;
    t._phaseMaterialized = candidate._phaseMaterialized;
    if (!t.phaseStartedAt?.['1']) t.phaseStartedAt = { ...t.phaseStartedAt, '1':candidate.phaseStartedAt['1'] };
  } catch (_) {
    console.warn('installed-phase-reconciliation-failed');
    // Sem prova de avanço, a validação canônica de encerramento permanece responsável pela recusa.
  }
}

function _materializeInterleavedReadyCategories(t, tId, nowIso) {
  const context = _interleavedPhaseContext(t);
  if (!context) return [];
  const { plan, phaseEngine, currentCfg, standings, tieRuntime, rotation, poolsForCategory, groupsMatchSchedule,
    categoryOf, nextPhaseMatches, exactScheduledBracket } = context;
  const materialized = [];
  for (const category of (t.combinedCategories || []).map(String)) {
    if ((currentCfg.classification && currentCfg.classification.rotationCategoryRules && phaseEngine.categoryEndsInRanking(t, category)) || (t.phaseCategoryMaterialized && t.phaseCategoryMaterialized[category])) continue;
    const formedOpening = t.phaseBracketPlanVersion === 1 && plan.schema === 2 &&
      t.fmt2?.eliminatoria?.openingGroupSource === 'formed' &&
      t.fmt2?.eliminatoria?.openReiRainha === true &&
      !t.teamCompetition?.enabled && !t.teamCompetition?.schedule?.enabled;
    const plannedCategoryMatches = formedOpening && Array.isArray(t.phaseBracketPlanV1?.matches)
      ? nextPhaseMatches(t.phaseBracketPlanV1.matches, category)
      : [];
    const preinstalledPlan = plannedCategoryMatches.length > 0;
    // Uma chave oficial pode ter sido instalada pela operação antes do último
    // placar classificatório. Se seus jogos já ocupam todos os slots publicados,
    // reparar o marcador em vez de tentar gerar a chave outra vez: a segunda
    // geração falha no cálculo da agenda e aborta até placares da semifinal.
    const officialBracket = phaseEngine.officialBracketForCategory(t.phases?.[1], category);
    const expectedOfficial = (plan.blocks || []).filter(block => block.kind === 'elimination' &&
      String(block.category) === category).reduce((count, block) =>
      count + (Array.isArray(block.courts) ? block.courts.length : 0), 0);
    const existingOfficial = officialBracket ? (t.matches || []).filter(m => m &&
      m.category === category && Number(m.phaseIndex) === 1 && m.officialGroupBracket && !m.isBye) : [];
    if (!preinstalledPlan && expectedOfficial > 0 && existingOfficial.length === expectedOfficial &&
        new Set(existingOfficial.map(m => String(m.id))).size === expectedOfficial &&
        existingOfficial.every(m => m.id && m.scheduledAt && Number.isInteger(Number(m._gameNum || m.scheduledGameNumber)))) {
      t.phaseCategoryMaterialized = t.phaseCategoryMaterialized || {};
      t.phaseCategoryMaterialized[category] = { at:nowIso, count:existingOfficial.length };
      materialized.push(category);
      continue;
    }
    const pools = poolsForCategory(category);
    if (!groupsMatchSchedule(pools, category)) continue;
    if (preinstalledPlan) {
      const plannedIds = new Set(plannedCategoryMatches.map(m => String(m.id)));
      const existing = nextPhaseMatches(t.matches, category);
      const existingIds = new Set(existing.map(m => String(m.id)));
      const installed = [...plannedIds].filter(id => existingIds.has(id)).length;
      if (installed === 0 && existing.length) {
        console.warn('[interleavedOfficialBracket] IDs divergentes', {
          tournamentId:tId, category, phaseIndex:1, planned:plannedIds.size,
          installed, actual:existingIds.size
        });
        continue;
      }
      if (installed > 0) {
        const complete = exactScheduledBracket(plannedCategoryMatches, existing);
        if (!complete) {
          console.warn('[interleavedOfficialBracket] chave parcial', {
            tournamentId:tId, category, phaseIndex:1, planned:plannedIds.size,
            installed, actual:existingIds.size
          });
          continue;
        }
        const officialFinal = t.externalOfficialDraw?.finalReservations?.find(item => item.category === category);
        if (officialFinal) {
          if (existing.length === 1) existing[0].officialGameNumber = officialFinal.officialGameNumber;
          else console.warn('[interleavedOfficialBracket] final ainda não única', {
            tournamentId:tId, category, phaseIndex:1, actual:existing.length
          });
        }
        _applyProjectedSchedule(t);
        if (typeof drawWindow._assignGlobalGameNumbers === 'function') drawWindow._assignGlobalGameNumbers(t);
        t.phaseCategoryMaterialized = t.phaseCategoryMaterialized || {};
        t.phaseCategoryMaterialized[category] = { at:nowIso, count:existing.length };
        materialized.push(category);
        continue;
      }
      // Sem nenhum ID instalado, conservar a materialização legada. Ela também
      // atende planos preparados na retomada do sorteio, sem chave pré-instalada.
    }
    // A planilha oficial já fixou as duplas desta categoria. Uma simples
    // automática da classificação não pode voltar a bloquear suas oitavas.
    const tieRule = t.fmt2 && t.fmt2.tieResolution;
    const useConfiguredTie = ['draw_order', 'singles_then_draw', 'singles_draw_two', 'referee_draw'].includes(tieRule);
    const flow = officialBracket || (rotation && !useConfiguredTie)
      ? { status:'ready', orderedPools:pools.map(pool => ({ id:pool.id, rows:standings(pool.group) })) }
      : _phaseTieCore.resolvePhaseTies(t, 0, pools, tieRuntime.nextCfg,
        tieRuntime.compareForPool, null, 1, !!rotation && tieRule === 'draw_order', tieRule === 'referee_draw' ? null : tieRuntime.numberForPool, nowIso,
        { autoPlay:!rotation || tieRule === 'singles_then_draw', retainOtherDecisions:true,
          persistRefereeDraw:tieRule === 'referee_draw' });
    if (flow.status !== 'ready') continue;
    const byPool = new Map(flow.orderedPools.map(pool => [pool.id, pool.rows]));
    // materializeNextPhase lê os grupos de novo. A identidade do objeto muda,
    // então a ordem decidida pela simples precisa ser procurada por grupo estável.
    const groupKey = group => categoryOf(group) + '\u0000' + String(group && group.name || '');
    const byGroup = new Map(pools.map(pool => [groupKey(pool.group), byPool.get(pool.id)]));
    const categoryIndex = (t.combinedCategories || []).map(String).indexOf(category);
    const prefix = 'ph-' + tId + '-1-c' + categoryIndex;
    const result = phaseEngine.materializeNextPhase(t,
      group => byGroup.get(groupKey(group)) || standings(group), prefix,
      { agoraIso:nowIso }, { category });
    if (!result || !result.ok) {
      throw new HttpsError('failed-precondition', 'Não foi possível gerar a eliminatória de ' + category + '.');
    }
    const officialFinal = t.externalOfficialDraw?.finalReservations?.find(item => item.category === category);
    if (officialFinal) {
      const finals = (t.matches || []).filter(match => match && match.category === category &&
        Number(match.phaseIndex) === 1 && !match.isBye && !match.isSitOut);
      if (finals.length !== 1) throw new HttpsError('failed-precondition',
        'A final oficial reservada não corresponde à fase materializada.');
      finals[0].officialGameNumber = officialFinal.officialGameNumber;
    }
    if (plan.schema === 2) {
      // As simples de desempate são extras. O validador da grade confere todas
      // as posições esportivas materializadas sem incluí-las na contagem.
      _applyProjectedSchedule(t);
      if (typeof drawWindow._assignGlobalGameNumbers === 'function') drawWindow._assignGlobalGameNumbers(t);
      materialized.push(category);
      continue;
    }
    const schedule = drawWindow._schGradeEstimada(t);
    const scheduledMatches = typeof drawWindow._collectAllMatches === 'function'
      ? drawWindow._collectAllMatches(t) : t.matches || [];
    const realIds = new Set(scheduledMatches.filter(m => m && !m.isBye && !m.isSitOut && m.id != null)
      .map(m => String(m.id)));
    // A capacidade é uma previsão, não uma condição para aceitar um resultado
    // real. Se a etapa avançou além da janela planejada, conserve os horários
    // já publicados e deixe os confrontos novos sem estimativa individual:
    // a operação ainda pode chamá-los manualmente em quadras livres.
    if (schedule && schedule.cabe && schedule.interleaved &&
        schedule.slots.length === realIds.size) {
      drawWindow._schAplicarGrade(t);
    } else {
      console.warn('Eliminatória materializada fora da capacidade estimada da agenda',
        { tId, category, plannedSlots:schedule && schedule.slots && schedule.slots.length,
          matches:realIds.size });
    }
    if (typeof drawWindow._assignGlobalGameNumbers === 'function') drawWindow._assignGlobalGameNumbers(t);
    materialized.push(category);
  }
  // Uma chave pré-instalada pode ter todos os marcadores sem passar por materializeNextPhase.
  _promoteInstalledInterleavedPhase(t, nowIso, context);
  return materialized;
}

// A chamada de fase é usada pelo navegador. O transporte precisa aceitar o
// preflight CORS; a operação continua exigindo Auth e organizador logo abaixo.
exports.advanceTournamentPhase = onCall({ invoker: 'public' }, async (request) => {
  const uid = request.auth && request.auth.uid;
  const input = request.data || {};
  const offline = _contingency.parseCommand(input,'phase-advance',HttpsError);
  if (offline) request = { ...request, data: {
    tournamentId:_contingency.idOrThrow(input.tournamentId,HttpsError)
  } };
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  const phaseChoices = Array.isArray(request.data && request.data.phaseChoices) ? request.data.phaseChoices : [];
  const requestedOperationId = request.data && request.data.operationId;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !materializePhaseFn || !phaseStandingsFn || !phaseCompleteFn) {
    throw new HttpsError('failed-precondition', 'Motor de fases indisponível.');
  }
  const ref = db.collection('tournaments').doc(tId);
  const pre = await ref.get();
  if (!pre.exists) throw new HttpsError('not-found', 'Torneio não encontrado.');
  if (!_isTournamentAdmin(pre.data(), uid)) throw _drawFail('permission-denied', 'Só a organização avança a fase.', { tId, uid });
  await _preloadDrawNames(pre.data());
  const agoraIso = new Date().toISOString();
  // Apps nativos já publicados não enviam operationId nesta porta. A semente
  // de compatibilidade nasce uma vez por chamada, fora da transação, para
  // continuar idêntica se o Firestore repetir o callback.
  const compatOperationId = offline?.envelope.operationId || (requestedOperationId == null ? randomUUID() : requestedOperationId);
  const requestedTieAction = request.data && request.data.tieAction;
  const phaseDecision = request.data && request.data.phaseDecision;
  let advanceReceipt = null, advanceReceiptRef = null;
  if (phaseDecision && !(requestedTieAction && requestedTieAction.type === 'choice')) {
    try {
      advanceReceipt = _operationReceipt.prepare({operationId:requestedOperationId, actorUid:uid,
        parentPath:ref.path, kind:'phase-advance', target:String(phaseDecision.from),
        action:'advance', payload:phaseDecision});
      advanceReceiptRef = ref.collection('operationReceipts').doc(advanceReceipt.id);
    } catch (_) { throw new HttpsError('invalid-argument', 'Identificador de avanço inválido.'); }
  }
  let choiceReceipt = null, choiceReceiptRef = null;
  if (requestedTieAction && requestedTieAction.type === 'choice') {
    try {
      choiceReceipt = _operationReceipt.prepare({ operationId:compatOperationId, actorUid:uid,
        parentPath:ref.path, kind:'phase-tie-choice', target:String(requestedTieAction.decisionId || ''),
        action:'choice', payload: Object.assign(
          Array.isArray(requestedTieAction.chosenKeys)
            ? {chosenKeys:requestedTieAction.chosenKeys.map(String)}
            : {chosenKey:String(requestedTieAction.chosenKey || '')},
          phaseDecision ? {phaseDecision} : {}) });
    } catch (_) { throw new HttpsError('invalid-argument', 'A confirmação do desempate precisa de um identificador de operação válido.'); }
    choiceReceiptRef = ref.collection('operationReceipts').doc(choiceReceipt.id);
  }
  const out = await db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização avança a fase.', { tId, uid });
    const operation = await _contingency.beginMutation(tx,db,ref,t,uid,offline,HttpsError,input.contingencyOnline);
    if (operation?.replay) return operation.replay;
    if (offline) _assertContingencyPhase(t,offline.envelope);
    const advanceReceiptSnap = advanceReceiptRef ? await tx.get(advanceReceiptRef) : null;
    if (advanceReceiptSnap && advanceReceiptSnap.exists) {
      if (!_operationReceipt.matches(advanceReceiptSnap.data(), advanceReceipt))
        throw new HttpsError('failed-precondition', 'operationId já pertence a outra ação.');
      return _operationReceipt.replay(advanceReceiptSnap.data());
    }
    const choiceReceiptSnap = choiceReceiptRef ? await tx.get(choiceReceiptRef) : null;
    if (choiceReceiptSnap && choiceReceiptSnap.exists) {
      if (!_operationReceipt.matches(choiceReceiptSnap.data(), choiceReceipt))
        throw new HttpsError('failed-precondition', 'operationId já pertence a outra ação.');
      return _operationReceipt.replay(choiceReceiptSnap.data());
    }
    const courtStateSnap = await tx.get(ref.collection('courtState').doc('main'));
    const courtState = courtStateSnap.exists ? courtStateSnap.data() || {} : {};
    const released = courtState.released && typeof courtState.released === 'object' ? courtState.released : {};
    const antes = _antesDoMotor(t);
    _hidrataGrupos(t, 'advanceTournamentPhase', tId);
    const phaseEngine = drawWindow && drawWindow._phasesEngine;
    // Valida o eco sobre uma cópia. A decisão só é aplicada ao documento
    // que será materializado, depois de resolver pendências e desempates.
    require('./phase-advance-choice-core').apply(
      Object.assign({}, t, {phases:(t.phases || []).map(p => Object.assign({}, p))}),
      phaseChoices, phaseDecision, HttpsError);
    if (offline && (!phaseCompleteFn(t) || offline.envelope.precondition.unresolved.length)) {
      throw new HttpsError('aborted','A fase ainda tem partidas pendentes.',{reason:'phase-conflict'});
    }
    const earlyTieAction = !!(request.data && request.data.tieAction && !phaseCompleteFn(t));
    const pendingDecision = earlyTieAction ? { ok: true, ignoredPendingIds: [], seedChoiceAccepted: false }
      : _phasePendingDecision.decide(t, phaseCompleteFn(t), phaseEngine,
        request.data && request.data.acceptedPendingMatchIds);
    if (pendingDecision.reason === 'invalid-argument') {
      throw new HttpsError('invalid-argument', 'Seleção de jogos pendentes inválida.');
    }
    if (!pendingDecision.ok) return pendingDecision;
    const ignoredPending = pendingDecision.ignoredPendingIds;
    const seedAccepted = pendingDecision.seedChoiceAccepted;
    const current = t.currentPhaseIndex || 0;
    if (request.data && request.data.tieAction && request.data.tieAction.type === 'choice' &&
        (!Array.isArray(t.phases) || current + 1 >= t.phases.length))
      return { ok:false, reason:'last-phase' };
    if (!Array.isArray(t.phases) || current + 1 >= t.phases.length) return { ok: false, reason: 'no-next-phase' };
    if (current === 0 && t.phaseBracketPlanVersion === 1 && !(request.data && request.data.tieAction)) {
      return { ok:false, reason:'prepared-phase-advances-on-calls' };
    }
    if (current === 0 && t.scheduleWindow && t.scheduleWindow.interleavedPlan &&
        (t.scheduleWindow.interleavedPlan.schema!==2 || drawWindow.ScoreplacePhaseGridPlan.canInterleave(t)) &&
        !(request.data && request.data.tieAction)) {
      return { ok:false, reason:'interleaved-categories-advance-on-results' };
    }
    _enrichParticipantsFromProfiles(t);
    const sourceGroups = current === 0
      ? (phaseEngine && typeof phaseEngine.prevPhaseGroups === 'function' ? phaseEngine.prevPhaseGroups(t) : [])
      : (phaseEngine && typeof phaseEngine.bracketPhaseGroups === 'function' ? phaseEngine.bracketPhaseGroups(t, current) : []);
    if (!sourceGroups.length) return { ok: false, reason: 'no-groups' };
    const currentCfg = phaseEngine && typeof phaseEngine.projectPhaseCfg === 'function'
      ? phaseEngine.projectPhaseCfg(t.phases[current], t, current) : null;
    const isGroupsCfg = !!(currentCfg && phaseEngine && typeof phaseEngine.phaseIsGroups === 'function' && phaseEngine.phaseIsGroups(currentCfg));
    const hasMonarch = current === 0
      ? (t.rounds || []).some(r => r && Array.isArray(r.monarchGroups) && r.monarchGroups.length) ||
        sourceGroups.some(g => {
          const ms = (g.matches || []).concat((g.rounds || []).reduce((a, r) => a.concat((r && r.matches) || []), []));
          return ms.some(m => m && m.isMonarch);
        })
      : !!(phaseEngine && typeof phaseEngine.isMonarchDraw === 'function' && phaseEngine.isMonarchDraw(currentCfg)) ||
        (t.matches || []).some(m => m && Number(m.phaseIndex || 0) === current && (m.bracket === 'monarch' || m.isMonarch)) ||
        (((t.phaseRounds || [])[current] || {}).rounds || []).some(r => (r && r.matches || []).some(m => m && (m.bracket === 'monarch' || m.isMonarch)));
    const tbOpts = { tiebreakers: t.tiebreakers, rankingPrimary: t.rankingPrimary,
      birthByName: typeof drawWindow._tbBirthByName === 'function' ? drawWindow._tbBirthByName(t) : {} };
    let calculateStandings = g => (current > 0 && Array.isArray(g.rankingRows))
      ? g.rankingRows : phaseStandingsFn(g, t, tbOpts, hasMonarch);
    let phaseTieOrder = null;
    const tieRule = t.fmt2 && t.fmt2.tieResolution;
    const tieRuleEnabled = !!(currentCfg && currentCfg.kind === 'classification') &&
      (tieRule === 'singles_then_draw' || tieRule === 'singles_draw_two' || tieRule === 'draw_order' || tieRule === 'referee_draw');
    if (request.data && request.data.tieAction && (!tieRuleEnabled || tieRule === 'draw_order')) {
      throw new HttpsError('failed-precondition', 'Este torneio não prevê partidas extras de desempate.');
    }
    if (tieRule === 'referee_draw' && request.data && request.data.tieAction) {
      const action = request.data.tieAction;
      const validDraw = action.type === 'draw' && Array.isArray(action.orderedKeys);
      const validChoice = action.type === 'choice' && (
        (typeof action.chosenKey === 'string' && !!action.chosenKey) ||
        (Array.isArray(action.chosenKeys) && action.chosenKeys.length > 0 &&
          action.chosenKeys.every(key => typeof key === 'string' && !!key)));
      if (!String(action.decisionId || '') || (!validDraw && !validChoice))
        throw new HttpsError('failed-precondition', 'Registre a escolha confirmada ou a ordem completa do sorteio presencial.');
    }
    if (offline && tieRuleEnabled && tieRule !== 'draw_order') {
      throw new HttpsError('failed-precondition','O desempate exige validação online.');
    }
    if (tieRuleEnabled) {
      const { nextCfg, overall, pools, numberForPool, compareForPool } = _buildPhaseTieRuntime(
        t, current, sourceGroups, currentCfg, phaseEngine, calculateStandings, tbOpts, tieRule);
      const requestedTieAction = request.data && request.data.tieAction;
      if (requestedTieAction && ['court', 'call', 'restore', 'clock'].includes(requestedTieAction.type)) {
        const declared = Array.isArray(t.courtNames) && t.courtNames.length
          ? t.courtNames.map(String) : Array.from({ length: Math.max(0, Number(t.courtCount) || 0) }, (_, i) => 'Quadra ' + (i + 1));
        const phaseDecisions = (t.phaseTieDecisions || {})[String(current)] || {};
        const decision = phaseDecisions[String(requestedTieAction.decisionId || '')];
        const target = decision && (decision.matches || []).find(m => m.id === requestedTieAction.matchId);
        if (!target || decision.status !== 'pending') throw new HttpsError('failed-precondition', 'Jogo extra não está aguardando chamada.');
        const court = ['call', 'restore'].includes(requestedTieAction.type)
          ? String(target.court || '').trim() : String(requestedTieAction.court || '').trim();
        if (court && !declared.includes(court)) throw new HttpsError('failed-precondition', 'Quadra não cadastrada no torneio.');
        if (requestedTieAction.type === 'call' && !court) throw new HttpsError('failed-precondition', 'Escolha uma quadra antes da chamada.');
        if (court && ['call', 'restore'].includes(requestedTieAction.type)) {
          const regular = typeof drawWindow._collectAllMatches === 'function' ? drawWindow._collectAllMatches(t) : [];
          const activeRegular = (regular || []).filter(m => m && !released[String(m.id)] && _courtOccupancy.occupiesCourt(m));
          const otherTieMatches = Object.values(t.phaseTieDecisions || {}).flatMap(book =>
            Object.values(book || {}).flatMap(d => d && d.matches || []))
            .filter(m => m && m.id !== target.id && m.courtCalledAt && !m.courtReleasedAt && !m.winnerKey);
          if (activeRegular.some(m => String(m.court || '') === court) ||
              otherTieMatches.some(m => String(m.court || '') === court)) {
            throw new HttpsError('failed-precondition', 'Quadra ocupada por outro jogo.');
          }
          if (!drawWindow.ScoreplaceNextMatch ||
              drawWindow.ScoreplaceNextMatch.conflictsWithActive(
                _courtOccupancy.normalizeTieMatch(target), activeRegular)) {
            throw new HttpsError('failed-precondition', 'Um dos atletas já está em quadra.');
          }
          const playerKeys = [target.p1 && target.p1.key, target.p2 && target.p2.key].filter(Boolean);
          if (otherTieMatches.some(m => playerKeys.includes(m.p1 && m.p1.key) || playerKeys.includes(m.p2 && m.p2.key))) {
            throw new HttpsError('failed-precondition', 'Um dos atletas já está em quadra.');
          }
        }
        if (requestedTieAction.type === 'clock') {
          if (!target.courtCalledAt || target.courtReleasedAt || target.winnerKey ||
              !['next', 'restart'].includes(requestedTieAction.direction))
            throw new HttpsError('failed-precondition', 'Relógio do desempate indisponível.');
          const anchor = Date.parse(String(target.courtClockBaseAt || target.courtCalledAt));
          if (!Number.isFinite(anchor)) throw new HttpsError('failed-precondition', 'Horário da chamada inválido.');
          const shifted = _matchTiming.adjust(anchor, _matchTiming.config(t), Date.parse(agoraIso), requestedTieAction.direction);
          requestedTieAction.clockBaseAt = new Date(shifted.start).toISOString();
        }
      }
      let tieFlow;
      try {
        const scoring = (currentCfg && currentCfg.scoring) || t.scoring || {};
        const setsToWin = Number(scoring.setsToWin) || 1;
        if (requestedTieAction && ['call', 'score', 'confirm', 'point', 'wo', 'postpone', 'cancel-call', 'release', 'restore', 'clock'].includes(requestedTieAction.type)) {
          requestedTieAction.at = agoraIso;
        }
        const actionPools = requestedTieAction && !String(requestedTieAction.decisionId || '').startsWith('wildcards:')
          ? pools.filter(pool => String(requestedTieAction.decisionId || '').startsWith(pool.id + ':')) : pools;
        if (requestedTieAction && !String(requestedTieAction.decisionId || '').startsWith('wildcards:') &&
            !actionPools.length) throw new Error('Desempate deste grupo não encontrado.');
        tieFlow = _phaseTieCore.resolvePhaseTies(t, current, actionPools, nextCfg,
          compareForPool, requestedTieAction && String(requestedTieAction.decisionId || '').startsWith('wildcards:')
            ? null : requestedTieAction, setsToWin,
          tieRule === 'draw_order', ['singles_then_draw', 'singles_draw_two'].includes(tieRule) ? numberForPool : null, agoraIso,
          { autoPlay: tieRule === 'singles_then_draw', retainOtherDecisions: !!requestedTieAction,
            persistRefereeDraw:tieRule === 'referee_draw',
            randomInt: max => randomInt(0, max) });
      } catch (err) {
        throw new HttpsError('failed-precondition', 'Desempate não aplicado: ' + String(err.message || err));
      }
      if (tieFlow.changed && request.data && request.data.tieAction) {
        const action = request.data.tieAction;
        const tieMessages = { draw: 'Desempate residual: organização aplicou a ordem do sorteio original.',
          play: 'Desempate residual: organização escolheu disputar a simples/triangular.',
          court: 'Desempate residual: quadra da partida extra definida.',
          call: 'Desempate residual: partida extra chamada para a quadra.',
          score: 'Desempate residual: placar da partida extra registrado ou corrigido.',
          point: 'Desempate residual: ponto da partida extra registrado.',
          wo: 'Desempate residual: W.O. da partida extra aplicado.',
          postpone: 'Desempate residual: partida extra adiada dentro da fase.',
          'cancel-call': 'Desempate residual: chamada da partida extra cancelada.',
          release: 'Desempate residual: quadra da partida extra liberada.',
          restore: 'Desempate residual: partida extra restaurada na quadra.',
          clock: 'Desempate residual: relógio da partida extra ajustado.',
          confirm: 'Desempate residual: resultados revisados e confirmados.' };
        const message = tieMessages[action.type] || 'Desempate residual atualizado.';
        if (!Array.isArray(t.history)) t.history = [];
        t.history.push({ date: agoraIso, message, byUid: uid });
      }
      if (tieFlow.status !== 'ready') {
        const saved = tieFlow.changed ? _gravaTorneio(tx, ref, t, antes, { agoraIso }) : null;
        // Uma escolha manual pode resolver este empate e revelar outro no mesmo
        // grupo/fase. Confirme a escolha de forma idempotente; o novo empate
        // permanece como outra decisão pendente no snapshot atualizado.
        if (requestedTieAction && requestedTieAction.type === 'choice' && tieFlow.changed) {
          const reply = { ok:true, reason:'tie-updated', tournament:saved && saved.clean,
            nextDecision:tieFlow.tie || null };
          if (choiceReceipt) tx.create(choiceReceiptRef,
            _operationReceipt.document(choiceReceipt, { ok:true, reason:'tie-updated' }, Date.parse(agoraIso)));
          return reply;
        }
        const reply = { ok: false, reason: tieFlow.status === 'choice' ? 'tie-choice-required' :
          tieFlow.status === 'review' ? 'tie-match-review' : 'tie-match-pending',
          tie: tieFlow.tie, decision: tieFlow.decision || null, tournament: saved && saved.clean };
        if (choiceReceipt && tieFlow.changed) tx.create(choiceReceiptRef,
          _operationReceipt.document(choiceReceipt, { ok:reply.ok, reason:reply.reason,
            tie:reply.tie || null, decision:reply.decision || null }, Date.parse(agoraIso)));
        return reply;
      }
      if (requestedTieAction && !String(requestedTieAction.decisionId || '').startsWith('wildcards:')) {
        const newCategories = t.scheduleWindow && t.scheduleWindow.interleavedPlan
          ? _materializeInterleavedReadyCategories(t, tId, agoraIso) : [];
        const advanced = Number(t.currentPhaseIndex || 0) !== current;
        const saved = tieFlow.changed || newCategories.length || advanced
          ? _gravaTorneio(tx, ref, t, antes, { agoraIso }) : null;
        const reply = { ok: true, reason: 'tie-updated', tournament: saved && saved.clean };
        if (choiceReceipt && tieFlow.changed) tx.create(choiceReceiptRef,
          _operationReceipt.document(choiceReceipt, { ok:true, reason:'tie-updated' }, Date.parse(agoraIso)));
        return reply;
      }
      if (overall) {
        phaseTieOrder = {};
        (tieFlow.orderedPools[0].rows || []).forEach((row, rank) => {
          phaseTieOrder[_phaseTieCore.key(row)] = { decisionId: 'overall-order-' + current, rank };
        });
      } else {
        const byName = new Map();
        const byPool = new Map(pools.map(pool => [pool.id, pool.group]));
        tieFlow.orderedPools.forEach(pool => {
          const g = byPool.get(pool.id);
          if (g) byName.set(String(g.name || ''), pool.rows);
        });
        calculateStandings = g => byName.get(String(g && g.name || '')) || phaseStandingsFn(g, t, tbOpts, hasMonarch);
      }
      const bestNext = !overall && nextCfg.source.bestNextByGroup;
      if (bestNext && Number(bestNext.count) > 0) {
        const rank = Number(nextCfg.source.qualifyTopN || 0);
        const wildcardRows = pools.map(pool => (calculateStandings(pool.group) || [])[rank]).filter(Boolean);
        if (wildcardRows.length < Number(bestNext.count)) {
          throw new HttpsError('failed-precondition', 'Não há colocados seguintes suficientes para as vagas extras.');
        }
        const played = wildcardRows.map(row => Number(row.played || 0));
        if (bestNext.metric === 'total_points' && played.some(n => n !== played[0])) {
          throw new HttpsError('failed-precondition', 'Pontos totais entre grupos exigem o mesmo número de jogos disputados.');
        }
        const baseCompare = compareForPool({ id: 'wildcards' });
        const metric = row => {
          const games = Number(row.played || 0);
          if (bestNext.metric === 'win_rate') return games ? Number(row.wins || 0) / games : 0;
          const points = Number(row.points != null ? row.points : (row.advancedPoints != null ? row.advancedPoints : row.wins || 0));
          return bestNext.metric === 'total_points' ? points : (games ? points / games : 0);
        };
        const wildcardCompare = (a, b) => (metric(b) - metric(a)) || baseCompare(a, b);
        wildcardCompare.originalOrder = baseCompare.originalOrder;
        const wildcardNext = { source: { mapping: [{ dest: bestNext.dest || 'main', rankFrom: 1,
          rankTo: Number(bestNext.count) }] } };
        let wildcardFlow;
        try {
          wildcardFlow = _phaseTieCore.resolvePhaseTies(t, current,
            [{ id: 'wildcards', rows: wildcardRows }], wildcardNext, () => wildcardCompare,
            requestedTieAction && String(requestedTieAction.decisionId || '').startsWith('wildcards:')
              ? requestedTieAction : null, Number(((currentCfg && currentCfg.scoring) || t.scoring || {}).setsToWin) || 1,
            tieRule === 'draw_order', ['singles_then_draw', 'singles_draw_two'].includes(tieRule) ? numberForPool : null, agoraIso,
            { randomInt: max => randomInt(0, max), persistRefereeDraw:tieRule === 'referee_draw' });
        } catch (err) {
          throw new HttpsError('failed-precondition', 'Desempate das vagas extras não aplicado: ' + String(err.message || err));
        }
        if (wildcardFlow.changed && requestedTieAction) {
          if (!Array.isArray(t.history)) t.history = [];
          t.history.push({ date: agoraIso, message: 'Vagas extras: decisão de desempate atualizada (' +
            String(requestedTieAction.type || '') + ').', byUid: uid });
        }
        if (wildcardFlow.status !== 'ready') {
          const saved = wildcardFlow.changed ? _gravaTorneio(tx, ref, t, antes, { agoraIso }) : null;
          return { ok: false, reason: wildcardFlow.status === 'choice' ? 'tie-choice-required' :
            wildcardFlow.status === 'review' ? 'tie-match-review' : 'tie-match-pending',
            tie: wildcardFlow.tie, decision: wildcardFlow.decision || null, tournament: saved && saved.clean };
        }
        phaseTieOrder = {};
        (wildcardFlow.orderedPools[0].rows || []).forEach((row, order) => {
          phaseTieOrder[_phaseTieCore.key(row)] = { decisionId: 'wildcards-order-' + current, rank: order };
        });
      }
    }
    // A fase comum recebe um retrato apenas quando a mesma classificação que
    // criará a próxima chave pôde ser consolidada no documento fresco.
    let groupCapture = null;
    if (isGroupsCfg && !hasMonarch && phaseEngine && typeof phaseEngine.capturePhaseGroupStandings === 'function') {
      try {
        const hasResolvedTie = !!(t.phaseTieDecisions && t.phaseTieDecisions[String(current)] &&
          Object.keys(t.phaseTieDecisions[String(current)]).length);
        const captureGroups = hasResolvedTie
          ? sourceGroups.map(g => Object.assign({}, g, { classifCongelada: null })) : sourceGroups;
        groupCapture = phaseEngine.capturePhaseGroupStandings(t,
          current > 0 && !tieRuleEnabled ? g => g.rankingRows || [] : calculateStandings,
          agoraIso, captureGroups, current);
      } catch (err) {
        console.error('[advanceTournamentPhase] classificação não consolidada', err && err.message);
        throw new HttpsError('failed-precondition', 'Não foi possível consolidar a classificação desta fase.');
      }
    }
    if (current > 0 && isGroupsCfg && !hasMonarch && !groupCapture) return { ok: false, reason: 'no-groups' };
    const frozenEntrants = g => {
      const rows = groupCapture.standingsForGroup(g);
      if (current === 0) return rows;
      const byName = new Map((g.standings || []).map(team => [team.displayName || team.name, team]));
      return rows.map(row => {
        const team = byName.get(row.name);
        if (!team) throw new HttpsError('failed-precondition', 'Classificação e equipes da fase não correspondem.');
        return team;
      });
    };
    const standings = groupCapture ? frozenEntrants : calculateStandings;
    require('./phase-advance-choice-core').apply(t, phaseChoices, phaseDecision, HttpsError);
    const next = current + 1;
    const nextPhaseConfig = t.phases[next] || {};
    const randomSeeding = nextPhaseConfig.bracketSeeding === 'draw' ||
      ['draw_among', 'seed'].includes(nextPhaseConfig.pairingStrategy);
    let drawStamp = null, operationId = null, det = null;
    if (randomSeeding) {
      try { operationId = _advanceDet.validaOperationId(compatOperationId); }
      catch (_) { throw new HttpsError('invalid-argument', 'Identificador do sorteio inválido. Atualize o app e tente novamente.'); }
      drawStamp = _advanceDet.stampDe(operationId, tId, next);
      det = { ts: _advanceDet.tsDe(drawStamp), rnd: _advanceDet.prngDe(drawStamp), agoraIso };
    }
    const materializeOpts = current > 0 && groupCapture
      ? { usarClassificacaoCongelada: true, sourceGroups, standingsForGroup: frozenEntrants } : {};
    if (current>0 && hasMonarch && tieRuleEnabled && t.phases[next]?.source?.qualificationCategoryRules) {
      materializeOpts.usarClassificacaoCongelada=true;
      materializeOpts.sourceGroups=sourceGroups;
      materializeOpts.standingsForGroup=standings;
    }
    if (phaseTieOrder) materializeOpts.tieOrder = phaseTieOrder;
    const materialize = () => materializePhaseFn(t, standings, 'ph-' + tId + '-' + next, det, materializeOpts);
    const res = randomSeeding ? _drawSeed.withSeed(drawStamp, materialize) : materialize();
    if (!res || !res.ok) return { ok: false, reason: (res && res.error) || 'phase-not-materialized' };
    if (randomSeeding) {
      t.phaseDrawAudit = Object.assign({}, t.phaseDrawAudit || {});
      t.phaseDrawAudit[String(next)] = { operationId, seed: drawStamp,
        algorithm: 'xorshift128-fisher-yates-v1',
        fallbackAlgorithm: 'fnv1a-xorshift32-fisher-yates-v1',
        seedingMode: nextPhaseConfig.pairingStrategy || nextPhaseConfig.bracketSeeding,
        createdAt: agoraIso };
    }
    if (groupCapture) {
      t.phaseGroupStandings = Object.assign({}, t.phaseGroupStandings || {});
      t.phaseGroupStandings[String(current)] = groupCapture.snapshot;
    }
    if (res.incrementalLeague && typeof drawWindow._phaseGenNextLeagueRound === 'function') drawWindow._phaseGenNextLeagueRound(t, res.phaseIndex);
    if (res.built && res.built.needsDoubleElim && typeof drawWindow._buildDoubleElimBracket === 'function') {
      const deCategories = (res.built.categoryBuilds || []).filter(part => part.built && part.built.needsDoubleElim);
      if (Array.isArray(t.combinedCategories) && t.combinedCategories.length > 1) deCategories.forEach(part =>
        drawWindow._buildDoubleElimBracket(t, { phaseIndex: t.currentPhaseIndex, category: part.category }));
      else drawWindow._buildDoubleElimBracket(t, { phaseIndex: t.currentPhaseIndex });
    }
    if (res.built && res.built.needsRepechageDoubleElim && typeof drawWindow._buildRepechageDoubleElim === 'function') {
      const metas = res.built.repMetaByCat && res.built.repMetaByCat.length ? res.built.repMetaByCat : [res.built.repMeta];
      metas.forEach(meta => drawWindow._buildRepechageDoubleElim(t, meta, { phaseIndex: t.currentPhaseIndex }));
    }
    _applyProjectedSchedule(t);
    if (ignoredPending.length) {
      if (!Array.isArray(t.history)) t.history = [];
      t.history.push({ date: agoraIso, byUid: uid,
        message: seedAccepted
          ? 'Organização confirmou avanço com jogos pendentes que podem alterar apenas a ordem dos classificados; classificação congelada na ordem atual.'
          : 'Fase avançada com jogos pendentes sem impacto matemático nas vagas ou na ordem dos classificados.',
        ignoredPendingMatchIds: ignoredPending, seedChoiceAccepted: seedAccepted });
    }
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    if (advanceReceipt) tx.create(advanceReceiptRef, _operationReceipt.document(advanceReceipt,
      {ok:true, changed:true, phaseIndex:t.currentPhaseIndex}, Date.parse(agoraIso)));
    if (choiceReceipt) tx.create(choiceReceiptRef, _operationReceipt.document(choiceReceipt,
      {ok:true, changed:true, phaseIndex:t.currentPhaseIndex}, Date.parse(agoraIso)));
    if (operation) operation.commit({ok:true, seq:offline.envelope.seq, phaseIndex:t.currentPhaseIndex});
    return { ok: true, changed: true, phaseIndex: t.currentPhaseIndex,
      ignoredPendingCount: ignoredPending.length, seedChoiceAccepted: seedAccepted,
      tournament: b.clean };
  });
  if (out.ok && out.tournament) await _notifyAdvancedPhase(out.tournament, tId, out.phaseIndex, agoraIso);
  if (offline && out.ok) return {ok:true, seq:offline.envelope.seq, phaseIndex:out.phaseIndex};
  return out;
});

async function _notifyAdvancedPhase(t, tId, phaseIndex, nowIso) {
  if (!t || t.testModeEnabled === true || t.isSandbox || t.notificationsMuted || t.organizerOnly) return;
  const ids = new Set();
  // A fase pode armazenar jogos em matches, rounds ou phaseRounds. A novidade é do
  // torneio e deve chegar aos inscritos mesmo se o formato ainda não expõe um match plano.
  (t.participants || []).forEach(p => [p && p.uid, p && p.p1Uid, p && p.p2Uid].forEach(u => u && ids.add(String(u))));
  const { profByUid } = await _loadLiveNames(ids);
  const mailed = new Set();
  for (const participantUid of ids) {
    const profile = profByUid[participantUid]; if (!profile) continue;
    const message = '🏆 Nova fase do torneio ' + (t.name || '') + ' disponível. Confira seus jogos.';
    if (profile.notifyPlatform !== false) await db.collection('users').doc(participantUid).collection('notifications').doc('phase-' + tId + '-' + phaseIndex).set({ type:'new_phase', fromUid:'system', fromName:'scoreplace.app', fromPhoto:'', tournamentId:tId, tournamentName:t.name || '', message, createdAt:nowIso, read:false }, { merge:true });
    await _queueDrawEmail(profile, _drawEmailOpts(t, tId, message), mailed);
  }
}



// Reconcilia desempates pendentes quando a organização abre uma chave antiga.
// Assim placares concluídos antes da ativação do fluxo novo também ganham o
// mesmo registro que seria criado ao salvar o último resultado.
exports.refreshPhaseTies = onCall({ invoker: 'public' }, async request => {
  const uid=request.auth&&request.auth.uid;
  const tId=String(request.data&&request.data.tournamentId||'').trim();
  if(!uid) throw new HttpsError('unauthenticated','Entre na sua conta.');
  if(!tId) throw new HttpsError('invalid-argument','Torneio obrigatório.');
  const ref=db.collection('tournaments').doc(tId);
  const pre=await ref.get();
  if(!pre.exists) throw new HttpsError('not-found','Torneio não encontrado.');
  if(!_isTournamentAdmin(pre.data(),uid)) throw new HttpsError('permission-denied','Só a organização pode reconciliar a classificação.');
  await _preloadDrawNames(pre.data());
  return db.runTransaction(async tx=>{
    const t=await _leTorneio(tx,ref,tId);
    if(!t) throw new HttpsError('not-found','Torneio não encontrado.');
    if(!_isTournamentAdmin(t,uid)) throw new HttpsError('permission-denied','Só a organização pode reconciliar a classificação.');
    if(!t.fmt2||t.fmt2.tieResolution!=='referee_draw'||!Array.isArray(t.phases))
      return {ok:true,changed:false};
    _hidrataGrupos(t,'refreshPhaseTies',tId);
    const engine=drawWindow&&drawWindow._phasesEngine;
    if(!engine||typeof engine.phaseGames!=='function') return {ok:true,changed:false};
    const current=Number(t.currentPhaseIndex||0);
    if(!t.phases[current+1]) return {ok:true,changed:false};
    const before=_antesDoMotor(t);
    const fingerprint=JSON.stringify([t.phaseTieDecisions||{},t.phaseTieAutoError||null,t.history||[]]);
    const seen=new Set();
    engine.phaseGames(t,current).forEach(entry=>{
      const match=entry&&entry.match;
      if(!match||match.id==null||seen.has(String(match.id))) return;
      seen.add(String(match.id));
      if(match.winner||(match.isBye&&!match.sobraAguardaDecisao)||match.isSitOut)
        _refreshAutomaticPhaseTies(t,String(match.id),new Date().toISOString());
    });
    const changed=fingerprint!==JSON.stringify([t.phaseTieDecisions||{},t.phaseTieAutoError||null,t.history||[]]);
    if(!changed) return {ok:true,changed:false};
    const saved=_gravaTorneio(tx,ref,t,before,{agoraIso:new Date().toISOString()});
    return {ok:true,changed:true,tournament:saved.clean};
  });
});


exports.reopenTournament = onCall(async request=>{const uid=request.auth&&request.auth.uid,d=request.data||{},tId=String(d.tournamentId||''),ini=String(d.startDate||''),fim=String(d.endDate||'');if(!uid)throw new HttpsError('unauthenticated','Entre na sua conta.');if(!tId||!ini||!fim||fim<ini)throw new HttpsError('invalid-argument','Datas inválidas.');const ref=db.collection('tournaments').doc(tId),agoraIso=new Date().toISOString();return db.runTransaction(async tx=>{const t=await _leTorneio(tx,ref,tId);if(!t)throw new HttpsError('not-found','Torneio não encontrado.');if(!_isTournamentAdmin(t,uid))throw _drawFail('permission-denied','Só a organização reabre o torneio.',{tId,uid});const antes=_antesDoMotor(t),has=!!((t.matches||[]).length||(t.rounds||[]).length||(t.groups||[]).length);t.startDate=ini;t.endDate=fim;t.status=has?'in_progress':'open';['autoClosed','autoClosedAt','autoCloseReason','autoCloseWarnedAt','autoCloseDueAt'].forEach(k=>delete t[k]);const b=_gravaTorneio(tx,ref,t,antes,{agoraIso});return {ok:true,tournament:b.clean};});});


// ─── Entrada tardia Rei/Rainha: espera e grupo são decisão do servidor ───────────
exports.reconcileMonarchEnrollment = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const participantUid = String(data.participantUid || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !participantUid) throw new HttpsError('invalid-argument', 'Torneio e participante são obrigatórios.');
  if (!drawWindow || typeof drawWindow._onParticipantAddedToMonarchRound !== 'function') throw new HttpsError('failed-precondition', 'Motor Rei/Rainha indisponível.');
  const ref = db.collection('tournaments').doc(tId);
  const pre = await ref.get();
  if (!pre.exists) throw new HttpsError('not-found', 'Torneio não encontrado.');
  if (!_isTournamentAdmin(pre.data(), uid)) throw _drawFail('permission-denied', 'Só a organização confirma uma inscrição Rei/Rainha.', { tId, uid });
  await _preloadDrawNames(pre.data());
  const agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização confirma uma inscrição Rei/Rainha.', { tId, uid });
    _enrichParticipantsFromProfiles(t);
    const entrant = (t.participants || []).find(p => p && String(p.uid || '') === participantUid);
    if (!entrant) return { ok: true, changed: false, reason: 'participant-not-found' };
    const name = typeof drawWindow._entryDisplayName === 'function' ? drawWindow._entryDisplayName(entrant) : (entrant.displayName || entrant.name || '');
    const category = (entrant.categories && entrant.categories[0]) || entrant.category || null;
    const before = _antesDoMotor(t);
    const result = drawWindow._onParticipantAddedToMonarchRound(t, name, category) || { added: false, formed: 0 };
    if (!result.added) return { ok: true, changed: false, formed: 0 };
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso });
    return { ok: true, changed: true, formed: result.formed || 0, tournament: b.clean };
  });
});

// ─── Publicação/anulação de sorteio em revisão: intenção server-side ──────────────
exports.resolvePendingDraw = onCall(async (request) => {
  const uid=request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated','Entre na sua conta.');
  const tId=String((request.data&&request.data.tournamentId)||'').trim();
  const sandbox=request.data&&request.data.sandbox===true;
  const action=String((request.data&&request.data.action)||'').trim();
  if (!tId || !['publish','annul'].includes(action)) throw new HttpsError('invalid-argument','Ação de sorteio inválida.');
  if (tId.startsWith('sb_') !== sandbox) throw new HttpsError('not-found','Torneio não encontrado.');
  const ref=db.collection(sandbox?'sandboxes':'tournaments').doc(tId), agoraIso=new Date().toISOString();
  return db.runTransaction(async tx=>{
    if(sandbox) await _assertSandboxDrawOwner(tx,await tx.get(ref),uid);
    const t=await _leTorneio(tx,ref,tId); if(!t) throw new HttpsError('not-found','Torneio não encontrado.');
    if(!_isTournamentAdmin(t,uid)) throw _drawFail('permission-denied','Só a organização altera o sorteio em revisão.',{tId,uid});
    let pd=t.pendingDraw; if(!pd) return {ok:true,changed:false};
    if (!sandbox && action === 'publish') {
      const locks = _offlineOrganizerReads.get(tx)?.get(ref.path);
      if (!locks) throw new HttpsError('internal', 'Leitura das travas da organização ausente.');
      _offlineLocks.assertOrganizerCanOperate(locks, tId, HttpsError);
      if (!_tournamentOrganizerUids(t).includes(uid)) {
        const locks = await _offlineLocks.readOrganizerLocks(tx, db, [uid]);
        _offlineLocks.assertOrganizerCanOperate(locks, tId, HttpsError);
      }
    }
    if (action === 'publish' && pd.kind === 'initial' && hasDrawnBracket(t) && _drawCheckpoint.protectedDraw(t)) {
      throw new HttpsError('failed-precondition', 'O sorteio preservado não pode ser substituído.');
    }
    const billingSnapshot = _billingSnapshots.get(tx)?.get(ref.path);
    _tournamentBilling.assertCanPublishPendingDraw(action, t,
      billingSnapshot?.fingerprint, billingSnapshot?.unreviewedProofCount,
      billingSnapshot?.unsettledPaymentCount, billingSnapshot?.participantCount);
    const refPrivado = pd.kind === 'initial' ? _refRascunhoInicialPrivado(ref) : null;
    if (refPrivado && pd.private === true) {
      const secreto = await tx.get(refPrivado);
      /* Anular é uma operação de limpeza: se uma versão antiga já apagou o
       * cofre e deixou o marcador público para trás, NÃO pode aprisionar a
       * organização num "sorteio em revisão" impossível de anular. Publicar,
       * ao contrário, exige o pacote íntegro porque materializa a chave. */
      if (!secreto.exists) {
        if (action === 'publish') throw new HttpsError('failed-precondition','O rascunho privado não foi encontrado.');
      } else {
        const privado = secreto.data() || null;
        if ((!privado || privado.kind !== 'initial' || !privado.draft) && action === 'publish') {
          throw new HttpsError('failed-precondition','O rascunho privado está inválido.');
        }
        // Em anulação de cofre corrompido, preserva o marcador original em `pd`
        // apenas para retornar metadados; a transação abaixo o remove de qualquer
        // modo. Nunca deixar `pd=null` chegar ao retorno e derrubar a limpeza.
        if (privado && privado.kind === 'initial' && privado.draft) pd = privado;
      }
    }
    const antes=_antesDoMotor(t);
    if(action==='annul') {
      // O rascunho inicial nunca materializa times, jogos ou agenda no torneio.
      // Portanto a restauração correta é retirar apenas o marcador e o cofre,
      // sem zerar lastAutoDrawAt nem outro estado que já existia antes do sorteio.
      t.pendingDraw=null;
      if(refPrivado) tx.delete(refPrivado);
    }
    else {
      const publicRelease = _drawCanBePublishedPublicly(t);
      if (pd.kind === 'initial') {
        if (_pendingInitialScheduleExceedsWindow(t, pd.draft)) {
          throw new HttpsError('failed-precondition',
            'Há jogos fora dos horários configurados. Ajuste a agenda do rascunho antes de publicar.');
        }
        /* [[regression_pending_draw_draft_materializes_matches_call]]
         * A publicação consome o mesmo rascunho validado pelo organizador,
         * inclusive `matches`; sem esta chamada a chave perderia R2–R4.
         */
        _aplicaRascunhoDoSorteioInicial(t, pd.draft);
        t.status = (pd.draft && pd.draft.status) || 'active';
        // A chave sempre é materializada; só é exposta fora da organização se pública.
        t.drawVisibility = publicRelease ? 'public' : 'private';
        if (!t.tournamentStarted) {
          const ms=Date.parse(pd.generatedAt||'');
          t.tournamentStarted=Number.isFinite(ms)&&ms>0?ms:Date.now();
        }
        t.pendingDraw=null; if(refPrivado) tx.delete(refPrivado);
      } else {
        t.rounds=Array.isArray(pd.rounds)?pd.rounds:[];
        if (Array.isArray(pd.drawOperationsV2)) t.drawOperationsV2 = pd.drawOperationsV2;
        ['standings','sitOutHistory','opponentHistory','monarchWaitlist'].forEach(k=>{ if(pd[k]) t[k]=pd[k]; });
        t.status=pd.status||'active'; t.drawVisibility=publicRelease ? 'public' : 'private';
        if(t.drawManual!==true&&!t.tournamentStarted) { const ms=Date.parse(pd.generatedAt||''); t.tournamentStarted=Number.isFinite(ms)&&ms>0?ms:Date.now(); }
        t.lastAutoDrawAt=pd.generatedAt||t.lastAutoDrawAt||agoraIso; t.pendingDraw=null;
      }
    }
    if (action==='publish') _applyProjectedSchedule(t);
    const checkpointEpoch = action === 'publish' ? _drawCheckpoint.prepareDraw(t) : null;
    const b=_gravaTorneio(tx,ref,t,antes,{agoraIso});
    return {ok:true,changed:true,action,roundIndex:pd.roundIndex,firstDraw:!!pd.firstDraw,
      publishedPublicly:action==='publish' && _drawCanBePublishedPublicly(t),checkpointEpoch,tournament:b.clean};
  }).then(async out=>{
    if (out.changed && out.checkpointEpoch) {
      const captured = await _drawCheckpoint.makeService({ db, HttpsError }).capture(tId, out.checkpointEpoch);
      out.tournament = { ...out.tournament, drawCheckpoint:{ state:'active', epoch:captured.epoch, hash:captured.hash } };
    }
    // A publicação deixa o servidor, e não o navegador, responsável pela entrega.
    // `publishedPublicly` nasceu dentro da mesma transação que decidiu a visibilidade.
    // Não derive a entrega do retrato retornado: a agenda privada deve permanecer
    // silenciosa mesmo se um chamador futuro reduzir os campos de `tournament`.
    if(out.changed && action==='publish' && out.publishedPublicly === true) await _notifyPublishedPendingDraw(out.tournament,tId,out.roundIndex,agoraIso);
    return out;
  });
});

// ─── Agenda do rascunho inicial: organiza antes de tornar a chave pública ───
// A agenda de produção vive em `functions.setMatchSchedule`, onde os jogos já são
// registros canônicos. No rascunho inicial eles ainda pertencem exclusivamente ao
// pacote `pendingDraw.draft`; escrever no torneio aqui seria publicar sem querer.
// Esta porta aceita somente a lista completa calculada pelo planejador e grava a
// intenção no próprio rascunho, dentro de uma transação e só para a organização.
// Horários excedentes são aceitos aqui para aparecerem zebrados na prévia;
// resolvePendingDraw impede que esse rascunho vire chave publicada.
exports.setPendingInitialSchedule = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const sandbox = data.sandbox === true;
  const raw = Array.isArray(data.jogos) ? data.jogos : null;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !raw || !raw.length || raw.length > 300) {
    throw new HttpsError('invalid-argument', 'Agenda do rascunho inválida.');
  }
  if (tId.startsWith('sb_') !== sandbox) throw new HttpsError('not-found','Torneio não encontrado.');
  const itens = raw.map((item) => {
    if (!item || item.matchId == null) throw new HttpsError('invalid-argument', 'Cada jogo precisa de identidade.');
    const matchId = String(item.matchId);
    const court = String(item.court || '').trim().slice(0, 80);
    const scheduledAt = String(item.scheduledAt || '');
    if (!court || !scheduledAt || !Number.isFinite(Date.parse(scheduledAt))) {
      throw new HttpsError('invalid-argument', 'Cada jogo precisa de quadra e horário válidos.');
    }
    if (item.scheduleLocked !== undefined && typeof item.scheduleLocked !== 'boolean') {
      throw new HttpsError('invalid-argument', 'A trava manual da agenda é inválida.');
    }
    return { matchId, court, scheduledAt, scheduleLocked: item.scheduleLocked === true };
  });
  if (new Set(itens.map((item) => item.matchId)).size !== itens.length) {
    throw new HttpsError('invalid-argument', 'Há jogo repetido na agenda.');
  }
  const ref = db.collection(sandbox?'sandboxes':'tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização reorganiza este rascunho.', { tId, uid });
    const marcador = t.pendingDraw;
    if (!marcador || marcador.kind !== 'initial') {
      throw new HttpsError('failed-precondition', 'Não há sorteio inicial em revisão.');
    }
    const refPrivado = _refRascunhoInicialPrivado(ref);
    const secreto = await tx.get(refPrivado);
    const pd = secreto.exists ? secreto.data() : null;
    if (!pd || pd.kind !== 'initial' || !pd.draft || !Array.isArray(pd.draft.matches)) {
      throw new HttpsError('failed-precondition', 'Não há rascunho privado em revisão.');
    }
    const byId = new Map(pd.draft.matches.filter((m) => m && !m.isBye && !m.isSitOut).map((m) => [String(m.id), m]));
    if (itens.length !== byId.size || itens.some((item) => !byId.has(item.matchId))) {
      throw new HttpsError('invalid-argument', 'A agenda precisa cobrir exatamente os jogos do rascunho.');
    }
    // ⛔ Uma dupla da sexta não pode receber horário de quinta (ou vice-versa),
    // inclusive quando a agenda é reordenada na prévia antes da publicação.
    itens.forEach((item) => {
      const requiredDay = String(byId.get(item.matchId).requiredDay || '');
      if (requiredDay && _scheduleLocalDay(item.scheduledAt) !== requiredDay) {
        throw new HttpsError('failed-precondition', `Jogo ${item.matchId} deve ocorrer em ${requiredDay}.`);
      }
    });
    const antes = _antesDoMotor(t);
    const courtNames = Array.isArray(t.courtNames) ? t.courtNames.filter(Boolean).map(String) : [];
    const courtCount = Math.max(1, Number.parseInt(t.courtCount, 10) || courtNames.length || 1);
    while (courtNames.length < courtCount) courtNames.push(`Quadra ${courtNames.length + 1}`);
    const declaredCourts = courtNames.slice(0, courtCount);
    const preferredCourts = Array.isArray(t.courtOrder) ? t.courtOrder.map(String) : [];
    const courtOrder = preferredCourts.filter((court, index) => declaredCourts.includes(court) && preferredCourts.indexOf(court) === index);
    declaredCourts.forEach(court => { if (!courtOrder.includes(court)) courtOrder.push(court); });
    const courtRank = new Map(courtOrder.map((court, index) => [court, index]));
    // O jogo é numerado pela agenda final, nunca pelo ID de geração. Assim a troca
    // de dois slots antes da publicação preserva uma única sequência contínua.
    const categoryGrid = t.scheduleWindow?.interleavedPlan?.schema === 2 &&
      t.scheduleWindow.interleavedPlan.categoryPlacement === 'grid';
    const categoryPriority = new Map((t.scheduleWindow?.categoryPriority || [])
      .flatMap(row => row.categories || []).map((category, index) => [category, index]));
    const numbered = itens.slice().sort((a, b) => {
      if (categoryGrid) {
        const ma = byId.get(a.matchId), mb = byId.get(b.matchId);
        const category = (categoryPriority.get(ma.category) ?? Infinity) -
          (categoryPriority.get(mb.category) ?? Infinity);
        if (category) return category;
        const phase = Number(ma.phaseIndex || 0) - Number(mb.phaseIndex || 0);
        if (phase) return phase;
        const group = Number(ma.groupIdx ?? ma.monarchGroup ?? 0) -
          Number(mb.groupIdx ?? mb.monarchGroup ?? 0);
        if (phase === 0 && group) return group;
        const round = Number(ma.round || 0) - Number(mb.round || 0);
        if (phase > 0 && round) return round;
      }
      return (Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt)) ||
        ((courtRank.get(a.court) ?? courtOrder.length) - (courtRank.get(b.court) ?? courtOrder.length)) || a.matchId.localeCompare(b.matchId);
    });
    const scheduledGameNumber = new Map(numbered.map((item, index) => [item.matchId, index + 1]));
    itens.forEach((item) => {
      const match = byId.get(item.matchId);
      match.court = item.court;
      match.scheduledAt = item.scheduledAt;
      match.scheduledKind = 'estimate';
      /* ⛔ CONTRATO DA PRÉVIA → CHAVE: salvar a grade de revisão confirma a
       * agenda inteira escolhida pela organização. Não existe segundo sorteio
       * nem replanejamento silencioso ao publicar: categoria, quadra, horário e
       * Jogo N desta lista devem reaparecer idênticos na chave pública.
       * [[regression_preview_schedule_is_published_schedule]] */
      // A grade inteira é o contrato da prévia, mas somente uma troca feita
      // manualmente pelo organizador vira trava contra o próximo planejamento.
      // Marcar tudo como manual congelava slots automáticos e desperdiçava quadras.
      match.scheduleLocked = item.scheduleLocked === true;
      match.scheduleSource = item.scheduleLocked === true ? 'organizer' : 'estimate';
      match.scheduledGameNumber = scheduledGameNumber.get(item.matchId);
      match.scheduledCourt = item.court;
    });
    pd.scheduleRevision = Number(pd.scheduleRevision || 0) + 1;
    pd.scheduleUpdatedAt = agoraIso;
    tx.set(refPrivado, pd);
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok: true, changed: true, scheduleRevision: pd.scheduleRevision, tournament: b.clean };
  });
});

// A única leitura do conteúdo pré-publicação. Regras do Firestore bloqueiam o
// subdocumento inclusive para participantes; a Function rele o torneio fresco e
// decide organização por UID. Também migra, quando encontrado, um rascunho legado
// que tenha sido criado antes do cofre existir.
exports.getPendingInitialDraw = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  const sandbox = request.data && request.data.sandbox === true;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  if (tId.startsWith('sb_') !== sandbox) throw new HttpsError('not-found','Torneio não encontrado.');
  const ref = db.collection(sandbox?'sandboxes':'tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização vê este rascunho.', { tId, uid });
    const marcador = t.pendingDraw;
    if (!marcador || marcador.kind !== 'initial') throw new HttpsError('failed-precondition', 'Não há sorteio inicial em revisão.');
    const refPrivado = _refRascunhoInicialPrivado(ref);
    const secreto = await tx.get(refPrivado);
    if (secreto.exists) return { ok:true, pendingDraw:secreto.data() };
    // Migração preguiçosa e transacional de rascunhos feitos pela versão anterior.
    if (!marcador.draft) throw new HttpsError('failed-precondition', 'O rascunho privado não foi encontrado.');
    const legado = JSON.parse(JSON.stringify(marcador));
    const antes = _antesDoMotor(t);
    t.pendingDraw = _marcadorPublicoDoRascunhoInicial(legado);
    tx.set(refPrivado, legado);
    _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, pendingDraw:legado, migrated:true };
  });
});

// Marcador mínimo da revisão. O cliente usa esta porta ao entrar no detalhe do
// torneio porque o snapshot pode ainda representar o instante anterior ao draw.
// Não devolve times, confrontos nem agenda: esses continuam no subdocumento privado.
// ⛔ É o export `getPendingDrawReviewState` de tests/contrato-callables.js.
// Mantê-los juntos impede que o cliente chame uma porta não inventariada/publicada.
exports.getPendingDrawReviewState = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  const sandbox = request.data && request.data.sandbox === true;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  if (tId.startsWith('sb_') !== sandbox) throw new HttpsError('not-found','Torneio não encontrado.');
  const ref = db.collection(sandbox?'sandboxes':'tournaments').doc(tId);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Torneio não encontrado.');
  const t = Object.assign({ id:tId }, snap.data() || {});
  if (sandbox) {
    const originalSnap = await db.collection('tournaments').doc(String(t.sandboxOf || '')).get();
    const original = originalSnap.exists ? originalSnap.data() || {} : {};
    const cohost = Array.isArray(original.coHosts) && original.coHosts.some(c =>
      c && c.uid === uid && c.status === 'active');
    if (t.isSandbox !== true || t.sbState !== 'ready' || t.notificationsMuted !== true ||
        t.sandboxOwnerUid !== uid || !originalSnap.exists || (!_isTournamentAdmin(original,uid) && !cohost)) {
      throw new HttpsError('not-found','Torneio não encontrado.');
    }
  }
  /* Autorização UID-only, declarada aqui para esta leitura estreita: é exatamente
   * o contrato de `_isTournamentAdmin` (creatorUid ou adminUids), sem e-mail/nome.
   * A Function usa Admin SDK; portanto este gate não pode depender das rules. */
  const canReview = t.creatorUid === uid || (Array.isArray(t.adminUids) && t.adminUids.indexOf(uid) !== -1);
  if (!canReview) throw new HttpsError('permission-denied', 'Só a organização revisa este sorteio.');
  return { ok:true, pendingDraw:t.pendingDraw || null };
});

// ─── DECISÃO DO ORGANIZADOR SOBRE TARDIO EM CHAVE DE FOLGA ──────────────────
// ⛔⛔ POR QUE ESTA PORTA EXISTE: no desenho de FOLGA a rodada de entrada é dimensionada pela
// potência de 2 abaixo do número de inscritos. Mudar esse número muda QUEM estreia — medido em
// 60 dos 60 incrementos entre 4 e 64. Com 36→37, `D29×D30 … D35×D36` vira `D28×D29 … D36×D37`:
// confronto que as pessoas já viram, trocado sem ninguém pedir. Por isso a inscrição tardia NÃO
// redesenha nada sozinha; ela grava uma pendência, e refazer a chave é um gesto explícito da
// organização. Esta é a única porta que executa esse gesto.
//
// ⛔ E É TRANSACIONAL DE PROPÓSITO, porque o que está em jogo é chave publicada:
//   ① relê o torneio pelo mesmo caminho do resto (inclusive torneio dividido) — decidir sobre o
//      retrato que a aba tinha é decidir sobre o que já mudou;
//   ② exige organização: nem o inscrito nem terceiro redesenham a chave de ninguém;
//   ③ exige que a pendência AINDA EXISTA e que a REVISÃO bata. Se a chave mudou por outro caminho
//      desde que a proposta nasceu, a proposta é velha e a decisão é recusada em vez de redesenhar
//      por cima de outra coisa. É isto que torna duas confirmações simultâneas seguras: a segunda
//      relê, vê que a pendência sumiu (ou que a revisão mudou) e para;
//   ④ exige que nenhum confronto afetado já tenha resultado ou resultado esperando. Redesenhar por
//      cima de jogo disputado apagaria resultado — e "promover é ganho, tirar de jogar é proibido".
// ⚠️ Cancelar também PERSISTE: a pendência sai do documento. Decisão que não fica gravada faz a
// mesma pergunta voltar amanhã.
exports.resolvePendingLateBye = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const d = request.data || {};
  const tId = String(d.tournamentId || '').trim();
  const linha = String(d.linha == null ? '' : d.linha);
  const revisao = String(d.revisaoDaChave || '').trim();
  const acao = String(d.acao || '').trim();
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  if (acao === 'confirmar' && typeof integrateLateFn !== 'function') {
    throw new HttpsError('failed-precondition', 'Motor de chave indisponível.');
  }
  const ref = db.collection('tournaments').doc(tId);
  /* ⛔ instante estável FORA da transação: ela é repetida quando há disputa, e hora criada lá dentro
   * faz cada tentativa produzir um documento diferente. */
  const agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId, null, true);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) {
      throw _drawFail('permission-denied', 'Só a organização decide sobre a chave.', { tId, uid });
    }
    const names = t._canonicalLateSource ? await _preloadDrawNames(t, tx) : null;
    const decide = () => {
    const antes = _antesDoMotor(t);
    /* ⛔⛔ TODA A REGRA MORA NO MOTOR (`decidirTardioNaFolga`), não aqui. Enquanto ela morava dentro
     * desta callable, a única forma de conferi-la era LER o texto do arquivo — e teste que lê texto
     * dá verde com o comportamento quebrado. Aqui ficou só a casca: autenticar, abrir a transação,
     * reler e gravar. */
    if (typeof decidirTardioNaFolgaFn !== 'function') {
      throw new HttpsError('failed-precondition', 'Motor de decisão indisponível.');
    }
    const out = decidirTardioNaFolgaFn(t, {
      linha, revisao, acao, agoraIso, integrar: integrateLateFn
    });
    if (!out.ok) throw _drawFail(out.codigo, out.mensagem, { tId, linha });
    if (!out.mudou) return { ok: true, changed: false, motivo: out.motivo || null };
    const promoted = _promoteCanonicalLateEntries(tx, ref, antes, t, agoraIso);
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    if (t._canonicalLateSource && acao === 'confirmar' && out.aplicados > 0 && !promoted.length) {
      throw new HttpsError('failed-precondition', 'Decisão tardia sem inscrição canônica colocada; nenhuma alteração foi gravada.');
    }
    if (b.clean && t._canonicalLateSource) Object.assign(b.clean, _canonicalLateResponseRoster(t, promoted));
    return { ok: true, changed: true, acao: out.acao, aplicados: out.aplicados || 0, tournament: b.clean };
    };
    return names ? drawWindow._spRodaComNomes(names.nameByUid, names.profByUid, decide) : decide();
  });
});


// ─── Cancelamento da preparação de sorteio: intenção server-side ─────────────
// Antes do sorteio efetivo, os painéis podem suspender o torneio/fechar inscrição
// enquanto a organização escolhe como resolver elenco, grupos ou potência de 2.
// Cancelar volta somente esse estado transitório. A Function lê o documento fresco,
// recusa uma chave ou revisão já materializada e limpa os mesmos flags canônicos do
// motor; o navegador não reenfileira um retrato da aba. O snapshot de prévia do
// navegador nunca é dado canônico: antes do sorteio ele não foi persistido, portanto
// a transação preserva o elenco que acabou de reler em vez de aceitar um roster enviado.
exports.cancelDrawPreparation = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  if (!drawWindow || typeof drawWindow._clearDrawRuntimeFlags !== 'function') {
    throw new HttpsError('failed-precondition', 'Motor de preparação indisponível.');
  }
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização cancela a preparação do sorteio.', { tId, uid });
    if (hasDrawnBracket && hasDrawnBracket(t)) throw _drawFail('failed-precondition', 'A chave já foi sorteada; esta preparação não pode mais ser cancelada.', { tId, uid });
    if (t.pendingDraw) throw _drawFail('failed-precondition', 'Há um sorteio em revisão; anule-o pelo controle de revisão.', { tId, uid });
    const hadPreparation = !!(t._suspendedByPanel || t._reopenIfDrawCancelled || t._drawDecisions || t.currentStage);
    if (!hadPreparation) return { ok:true, changed:false, tournament:t };
    const antes = _antesDoMotor(t);
    if (t._suspendedByPanel) t.status = t._previousStatus || 'open';
    else if (t._reopenIfDrawCancelled) t.status = 'open';
    drawWindow._clearDrawRuntimeFlags(t);
    const nextIdx = (t.currentPhaseIndex || 0) + 1;
    if (Array.isArray(t.phases) && t.phases[nextIdx]) {
      delete t.phases[nextIdx]._promoteAsked;
      delete t.phases[nextIdx]._promoteLines;
    }
    // No navegador `_clearPhaseResInfo` também remove apenas este campo do doc; o
    // registro auxiliar por id é memória da tela e não existe no processo da Function.
    delete t._phaseResInfo;
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

// ─── L7: inscrição e sorteio de vagas são intenções, nunca mutações da aba ───
function _entriesOf(t, key) {
  const raw = t && t[key];
  return Array.isArray(raw) ? raw.slice() : (raw && typeof raw === 'object' ? Object.values(raw) : []);
}
function _entryIdentityKeys(entry) {
  if (!entry) return [];
  const canonical = drawWindow && typeof drawWindow._participantIdentityKeys === 'function'
    ? drawWindow._participantIdentityKeys(entry) : [];
  if (canonical.length) return canonical;
  // Documentos realmente antigos, sem UID nem manualParticipantId, continuam legíveis
  // até a migração explícita. Nome não se mistura com nenhuma identidade de conta.
  if (typeof entry === 'string') return ['legacy-name:' + entry.trim().toLowerCase()];
  const name = String(entry.displayName || entry.name || '').trim();
  return name ? ['legacy-name:' + name.toLowerCase()] : [];
}
function _isSameEnrollment(a, b) {
  const seen = new Set(_entryIdentityKeys(a));
  return _entryIdentityKeys(b).some(key => seen.has(key));
}
function _promoteWaitlists(t) {
  const participants = _entriesOf(t, 'participants');
  const pending = _entriesOf(t, 'standbyParticipants').concat(_entriesOf(t, 'waitlist'));
  const monarch = t && t.monarchWaitlist && typeof t.monarchWaitlist === 'object' ? Object.values(t.monarchWaitlist) : [];
  let promoted = 0;
  pending.concat(monarch).forEach(entry => {
    if (entry == null || participants.some(existing => _isSameEnrollment(existing, entry))) return;
    participants.push(entry); promoted++;
  });
  t.participants = participants;
  t.standbyParticipants = [];
  t.waitlist = [];
  t.monarchWaitlist = {};
  return promoted;
}
/* A fonte do elenco já é `registrations` nos torneios migrados. Abrir as
 * inscrições não pode tentar regravar a projeção histórica para promover uma
 * espera que não existe no documento pai: a reabertura só muda a janela para
 * as próximas inscrições. Nos documentos anteriores à migração, preservamos
 * a promoção histórica na íntegra. */
function _promoteWaitlistsWhenOpeningEnrollment(t) {
  const migration = t && t.canonicalRegistrationMigration;
  if (migration && migration.fingerprint) return 0;
  _assertLegacyRosterMutationAllowed(t, 'promoção legada da lista de espera');
  return _promoteWaitlists(t);
}
function _hasTournamentDraw(t) {
  return !!((_entriesOf(t, 'matches').length) || (_entriesOf(t, 'rounds').length) || (_entriesOf(t, 'groups').length));
}
function _enqueueEnrollmentNotice(tx, ref, t, type, title, message, nowIso) {
  const recipients = _seasonRecipientUids(t);
  if (!recipients.length || t.testModeEnabled === true || t.isSandbox || t.notificationsMuted || t.organizerOnly) return;
  tx.set(ref.collection('notificationOutbox').doc(type + '-' + String(Date.parse(nowIso))), {
    schema: 1, kind: 'tournament-notification', type, title, message,
    tournamentId: String(t.id || ref.id), tournamentName: String(t.name || ''),
    level: 'important', recipients, ctaLabel: 'Ver torneio',
    ctaUrl: 'https://scoreplace.app/#tournaments/' + String(t.id || ref.id),
    createdAt: nowIso, createdAtMs: Date.parse(nowIso), dispatchStatus: 'pending'
  }, { merge: true });
}

exports.setTournamentEnrollmentStatus = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const d = request.data || {}, tId = String(d.tournamentId || '').trim();
  const sandbox = d.sandbox === true;
  const action = String(d.action || '').trim();
  const forDraw = d.forDraw === true;
  const nowIso = new Date().toISOString();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !['open', 'close', 'late-open', 'late-close'].includes(action)) throw new HttpsError('invalid-argument', 'Ação de inscrição inválida.');
  if (tId.startsWith('sb_') !== sandbox) throw new HttpsError('not-found', 'Torneio não encontrado.');
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tId);
  return db.runTransaction(async tx => {
    if (sandbox) await _assertSandboxDrawOwner(tx, await tx.get(ref), uid);
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização altera as inscrições.', { tId, uid });
    if (t.status === 'finished') throw new HttpsError('failed-precondition', 'O torneio já foi encerrado.');
    if ((action === 'open' || action === 'late-open') && t.registrationSettings) {
      const settings = t.registrationSettings;
      if (settings.source === 'external') throw new HttpsError('failed-precondition', 'Inscrições externas não podem ser abertas no Scoreplace.');
      const paid = require('./registration-settings-core').isPaidRegistration(settings);
      if (paid) {
        if (sandbox || action === 'late-open' || !require('./registration-settings-core').paidDirectReady(t)) {
          throw new HttpsError('failed-precondition', 'Configure o recebimento direto e aceite as condições financeiras antes de abrir inscrições pagas.');
        }
        const billingCfg = (await tx.get(db.collection('billingAdminConfig').doc('active'))).data() || {};
        const billing = require('./tournament-billing-service');
        if (!billing.termsAccepted(t, billing.termsCatalog(billingCfg, t))) {
          throw new HttpsError('failed-precondition', 'Aceite as condições financeiras atuais antes de abrir inscrições pagas.');
        }
      }
    }
    const hasDraw = _hasTournamentDraw(t);
    const late = (drawWindow && typeof drawWindow._effectiveLateEnrollment === 'function')
      ? ['standby', 'expand'].includes(drawWindow._effectiveLateEnrollment(t))
      : (t.lateEnrollment === 'standby' || t.lateEnrollment === 'expand');
    if ((action === 'late-open' || action === 'late-close') && (!hasDraw || !late)) throw new HttpsError('failed-precondition', 'A inscrição tardia não está disponível neste torneio.');
    if ((action === 'open' || action === 'close') && hasDraw) throw new HttpsError('failed-precondition', 'Depois da chave, use a inscrição tardia.');
    const before = _antesDoMotor(t);
    let promoted = 0, changed = false;
    if (action === 'open') {
      // REGRESSÃO: abrir manualmente é uma decisão explícita do organizador; não pode
      // ficar refém de uma abertura futura que ele mesmo configurou antes. O prazo de
      // fechamento permanece, para que "abrir agora e fechar em tal dia" siga valendo.
      if (t.status !== 'open' || t.registrationOpenAt != null || t.activePollId) changed = true;
      t.status = 'open'; t.registrationOpenAt = null; delete t._pollSuspended;
      if (drawWindow && typeof drawWindow._clearDrawRuntimeFlags === 'function') drawWindow._clearDrawRuntimeFlags(t);
      if (t.enrollmentLimitMode === 'draw') { t.drawSelectionDone = false; t.waitlistOrder = null; }
      if (t.activePollId && Array.isArray(t.polls)) {
        t.polls.forEach(p => { if (p && p.id === t.activePollId && p.status === 'active') { p.status = 'closed'; p.deadline = Date.now(); } });
        t.activePollId = null;
      }
      promoted = _promoteWaitlistsWhenOpeningEnrollment(t);
      _enqueueEnrollmentNotice(tx, ref, t, 'enrollments-reopened', '📋 Inscrições reabertas', 'As inscrições de ' + String(t.name || 'seu torneio') + ' foram reabertas.', nowIso);
    } else if (action === 'close' || action === 'late-close') {
      if (t.status !== 'closed') { t.status = 'closed'; changed = true; }
      // Fechamento manual cancela somente uma abertura automática ainda pendente.
      // Sem isto, editar depois podia parecer que o torneio reabria "sozinho" contra
      // a última decisão explícita do organizador.
      if (action === 'close' && t.registrationOpenAt != null) { t.registrationOpenAt = null; changed = true; }
      if (forDraw && !t._reopenIfDrawCancelled) { t._reopenIfDrawCancelled = true; changed = true; }
      if (action === 'late-close' && drawWindow && typeof drawWindow._maybeFinishElimination === 'function') {
        const beforeFinish = t.status; drawWindow._maybeFinishElimination(t); if (t.status !== beforeFinish) changed = true;
      }
      _enqueueEnrollmentNotice(tx, ref, t, 'enrollments-closed', '🔒 Inscrições encerradas', 'As inscrições de ' + String(t.name || 'seu torneio') + ' foram encerradas.', nowIso);
    } else {
      if (t.status !== 'active') { t.status = 'active'; changed = true; }
      _enqueueEnrollmentNotice(tx, ref, t, 'late-enrollments-reopened', '📋 Inscrições tardias reabertas', 'Novos inscritos entram na lista de espera de ' + String(t.name || 'seu torneio') + '.', nowIso);
    }
    if (!changed && !promoted) return { ok:true, changed:false, tournament:t };
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso:nowIso });
    return { ok:true, changed:true, promoted, tournament:b.clean };
  });
});

exports.runEnrollmentSlotsDraw = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  const nowIso = new Date().toISOString();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  if (!drawWindow || typeof drawWindow._entryHasVip !== 'function' || typeof drawWindow._entryTeamMembers !== 'function') throw new HttpsError('failed-precondition', 'Motor do sorteio indisponível.');
  const ref = db.collection('tournaments').doc(tId);
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização realiza o sorteio de vagas.', { tId, uid });
    if (_hasTournamentDraw(t)) throw new HttpsError('failed-precondition', 'A chave já foi sorteada.');
    if (t.enrollmentLimitMode !== 'draw') throw new HttpsError('failed-precondition', 'Este torneio não usa sorteio de vagas.');
    if (t.drawSelectionDone) return { ok:true, changed:false, tournament:t };
    _assertLegacyRosterMutationAllowed(t, 'sorteio legado de vagas');
    const slots = Number.parseInt(t.targetSlots, 10);
    if (!Number.isFinite(slots) || slots < 1) throw new HttpsError('failed-precondition', 'Defina o número de vagas antes do sorteio.');
    const before = _antesDoMotor(t), entries = _entriesOf(t, 'participants');
    const teamSize = Math.max(1, Number.parseInt(t.teamSize, 10) || 1);
    const vips = [], pool = [];
    entries.forEach(entry => (drawWindow._entryHasVip(t, entry) ? vips : pool).push(entry));
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp; }
    const playersOf = entry => drawWindow._entryTeamMembers(entry) ? teamSize : 1;
    const target = slots * teamSize;
    let used = vips.reduce((sum, entry) => sum + playersOf(entry), 0);
    const kept = [], overflow = [];
    pool.forEach(entry => { const size = playersOf(entry); if (used + size <= target) { kept.push(entry); used += size; } else overflow.push(entry); });
    const order = overflow.map((entry, index) => {
      if (entry && typeof entry === 'object') entry.drawOrder = index;
      return String((entry && (entry.displayName || entry.name)) || entry || '');
    });
    t.preDrawEnrollees = entries;
    t.participants = vips.concat(kept);
    t.standbyParticipants = _entriesOf(t, 'standbyParticipants').concat(overflow);
    t.waitlistOrder = order; t.standbyPick = 'random'; t.standbyMode = teamSize > 1 ? 'teams' : 'individual';
    t.drawSelectionDone = true; t.status = 'closed';
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso:nowIso });
    return { ok:true, changed:true, selected:t.participants.length, standby:overflow.length, tournament:b.clean };
  });
});

// ─── Encerramento manual: status, classificação e aviso server-side ─────────
function _resolveFinalClassificationTie(t, action, nowIso, releasedMatches) {
  const released = releasedMatches && typeof releasedMatches === 'object' ? releasedMatches : {};
  const tieConfig = _phaseTieCore.canonicalTieFallbackView(t);
  const current = t.currentPhaseIndex || 0;
  const phase = Array.isArray(t.phases) && t.phases[current];
  const rule = t.fmt2 && t.fmt2.tieResolution;
  const archiveObsoleteFinalTies = () => {
    const book = t.phaseTieDecisions && t.phaseTieDecisions[String(current)];
    if (!book || !Object.keys(book).length) return false;
    if (!Array.isArray(t.history)) t.history = [];
    Object.keys(book).forEach(id => {
      t.history.push({ date: String(nowIso || new Date().toISOString()),
        message: 'Decisão de desempate do título arquivada após mudança na configuração da fase ' + (current + 1),
        phaseTieDecision: JSON.parse(JSON.stringify(book[id])) });
    });
    delete t.phaseTieDecisions[String(current)];
    return true;
  };
  const customized = t.phases && t.phases[0] && t.phases[0].classification?.rotationCategoryRules;
  const rankingPools = customized ? drawWindow._phasesEngine.rotationRankingPools(t) : [];
  if (!phase || (!rankingPools.length && phase.kind !== 'classification') || current !== t.phases.length - 1 ||
      !['draw_order', 'singles_then_draw', 'singles_draw_two', 'referee_draw'].includes(rule)) {
    if (action) throw new HttpsError('failed-precondition', 'Este torneio não prevê desempate extra no encerramento.');
    return { status: 'ready', changed: phase && phase.kind === 'classification' &&
      current === t.phases.length - 1 ? archiveObsoleteFinalTies() : false };
  }
  const teamCore = drawWindow && drawWindow.ScoreplaceTeamCompetition;
  const teamConfig = teamCore && teamCore.rankingConfigForTournament &&
    teamCore.rankingConfigForTournament(t);
  if (teamConfig && teamConfig.rankingDecisionError) {
    throw new HttpsError('failed-precondition', 'Classificação por times indisponível. Revise a configuração do torneio.');
  }
  if (teamConfig && teamConfig.enabled) {
    if (action) throw new HttpsError('failed-precondition', 'Desempate individual não se aplica à tabela de times.');
    return { status: 'ready', changed: archiveObsoleteFinalTies() };
  }
  if (!phaseCompleteFn || !phaseCompleteFn(t)) {
    throw new HttpsError('failed-precondition', 'Conclua os jogos da classificatória antes do desempate pelo título.');
  }
  const engine = drawWindow && drawWindow._phasesEngine;
  const standings = drawWindow && drawWindow._computeStandings;
  const compareConfig = drawWindow && drawWindow._standingsCompareConfig;
  const compareLegacy = drawWindow && drawWindow._standingsCompare;
  const originalOrderFn = drawWindow && drawWindow._standingsOrdemChave;
  if (!engine || !standings || !compareConfig || !compareLegacy || !originalOrderFn ||
      typeof engine.phaseGames !== 'function') {
    throw new HttpsError('failed-precondition', 'Motor de desempate indisponível para o encerramento.');
  }
  const grouped = !rankingPools.length && phase.classification && phase.classification.structure === 'groups' &&
    Number(phase.gruposCount || t.gruposCount || 1) > 1;
  const groups = grouped ? engine.prevPhaseGroups(t) : [];
  if (grouped && groups.length !== Number(phase.gruposCount || t.gruposCount)) {
    throw new HttpsError('failed-precondition', 'Grupos incompletos para definir os títulos.');
  }
  const pools = rankingPools.length ? rankingPools : grouped ? groups.map((g, index) => ({
    id: 'group-' + index, group: g,
    rows: engine.groupTeamStandings(g, t.rankingPrimary === 'criteria'
      ? { tournament:t, rankingPrimary:t.rankingPrimary, tiebreakers:tieConfig.tiebreakers }
      : { tiebreakers:tieConfig.tiebreakers })
  })) : [{ id: 'overall', rows: standings(Object.assign({}, t, { tiebreakers: tieConfig.tiebreakers })) }];
  if (pools.some(pool => !Array.isArray(pool.rows) || !pool.rows.length)) {
    throw new HttpsError('failed-precondition', 'Classificação indisponível para definir o título.');
  }
  // Simples/triangular desempata atletas individuais. Para duplas ou times,
  // a última regra continua sendo a ordem do sorteio original.
  const individualRows = pools.every(pool => pool.rows.every(row =>
    row && !row.fixedPair && !row.p1Uid &&
    !(Array.isArray(row.participants) && row.participants.length > 1) &&
    !String(row.uid || '').startsWith('pair:')));
  const useDrawOrder = rule === 'draw_order' || (rule !== 'referee_draw' && !individualRows);
  if (rule === 'referee_draw' && !individualRows)
    throw new HttpsError('failed-precondition', 'O sorteio presencial exige classificação individual.');
  if (action && useDrawOrder) {
    throw new HttpsError('failed-precondition', 'Esta classificação usa a ordem do sorteio original.');
  }
  const rankingPhase = rankingPools.length ? 0 : current;
  const phaseGames = engine.phaseGames(t, rankingPhase);
  const originalGames = _phaseTieCore.originalDrawMatches(phaseGames);
  const slotKeys = (match, side) => {
    const ids = typeof drawWindow._slotUids === 'function' ? drawWindow._slotUids(match, side) : [];
    if (ids && ids.length) return ids;
    const names = match[side === 'p1' ? 'team1' : 'team2'];
    if (Array.isArray(names) && names.length) return names.filter(Boolean);
    return match[side] ? [String(match[side])] : [];
  };
  const originalOrder = originalOrderFn(originalGames, slotKeys);
  originalGames.forEach((match, index) => {
    ['p1', 'p2'].forEach((side, sideIndex) => {
      const label = String(match[side] || '');
      if (label && originalOrder[label] == null) originalOrder[label] = index * 2 + sideIndex;
    });
  });
  const criterionList = Array.isArray(tieConfig.tiebreakers)
    ? tieConfig.tiebreakers.filter(key => key !== 'sorteio') : null;
  const compareForPool = pool => {
    const ownMatches = pool.group
      ? (pool.group.matches || []).concat((pool.group.rounds || []).flatMap(round => round.matches || []))
      : phaseGames.map(entry => entry.match);
    const h2h = typeof drawWindow._standingsBuildH2H === 'function'
      ? drawWindow._standingsBuildH2H(ownMatches, slotKeys) : {};
    const compare = criterionList
      ? (a, b) => compareConfig(a, b, {
        tiebreakers: criterionList,
        primaryField: ['games_diff', 'wins', 'criteria'].includes(t.rankingPrimary) ? t.rankingPrimary : 'points',
        h2h, birth: typeof drawWindow._tbBirthByName === 'function' ? drawWindow._tbBirthByName(t) : {}
      })
      : (a, b) => compareLegacy(a, b, false);
    compare.originalOrder = originalOrder;
    return compare;
  };
  let numberedGames = [];
  if (!useDrawOrder && rule !== 'referee_draw') {
    if (typeof drawWindow._assignGlobalGameNumbers !== 'function') {
      throw new HttpsError('failed-precondition', 'Numeração dos jogos indisponível para o desempate.');
    }
    const snapshot = JSON.parse(JSON.stringify(t));
    drawWindow._assignGlobalGameNumbers(snapshot);
    numberedGames = engine.phaseGames(snapshot, rankingPhase);
  }
  const numberForPool = pool => {
    const ids = pool.group
      ? new Set((pool.group.matches || []).concat((pool.group.rounds || []).flatMap(round => round.matches || []))
        .map(match => String(match.id || ''))) : null;
    const own = ids ? numberedGames.filter(entry => ids.has(String(entry.match && entry.match.id || ''))) : numberedGames;
    return _phaseTieCore.baseGameNumber(own.map(entry => entry.match), own);
  };
  // Os cortes de desempate seguem exatamente as posições premiadas no ranking.
  const titleResolver = drawWindow && drawWindow.ScoreplaceTournamentTitles;
  if (rankingPools.length && (!titleResolver || typeof titleResolver.rankingAwards !== 'function')) {
    throw new HttpsError('failed-precondition', 'Política de títulos indisponível para o desempate.');
  }
  const configuredRankingAwards = rankingPools.length ? titleResolver.rankingAwards(t) : null;
  const next = configuredRankingAwards
    && (configuredRankingAwards.length > 1 || Array.isArray(t.fmt2?.titleRankingAwards))
    ? { source: { lineAssignment: 'rank_ranges', mapping: configuredRankingAwards.map(spec => ({
      dest: spec.rank === 1 ? 'champion' : 'runner-up', rankFrom: spec.rank, rankTo: spec.rank
    })) } }
    : { source: { mapping: [{ dest: 'title', rankFrom: 1, rankTo: 1 }] } };
  if (action && ['court', 'call', 'restore', 'clock'].includes(action.type)) {
    const book = (t.phaseTieDecisions || {})[String(current)] || {};
    const decision = book[String(action.decisionId || '')];
    const match = decision && (decision.matches || []).find(item => item.id === action.matchId);
    if (!match || decision.status !== 'pending') {
      throw new HttpsError('failed-precondition', 'Jogo extra não está aguardando chamada.');
    }
    const courts = Array.isArray(t.courtNames) && t.courtNames.length
      ? t.courtNames.map(String)
      : Array.from({ length: Math.max(0, Number(t.courtCount) || 0) }, (_, i) => 'Quadra ' + (i + 1));
    const court = ['call', 'restore'].includes(action.type)
      ? String(match.court || '').trim() : String(action.court || '').trim();
    if (court && !courts.includes(court)) throw new HttpsError('failed-precondition', 'Quadra não cadastrada no torneio.');
    if (action.type === 'call' && !court) throw new HttpsError('failed-precondition', 'Escolha uma quadra antes da chamada.');
    if (['call', 'restore'].includes(action.type)) {
      const occupied = typeof drawWindow._collectAllMatches === 'function'
        ? drawWindow._collectAllMatches(t).filter(item => item && !released[String(item.id)] && _courtOccupancy.occupiesCourt(item)) : [];
      const otherExtras = Object.values(t.phaseTieDecisions || {}).flatMap(phaseBook =>
        Object.values(phaseBook || {}).flatMap(item => item && item.matches || []))
        .filter(item => item && item.id !== match.id && item.courtCalledAt && !item.courtReleasedAt && !item.winnerKey);
      if (occupied.some(item => String(item.court || '') === court) ||
          otherExtras.some(item => String(item.court || '') === court)) {
        throw new HttpsError('failed-precondition', 'Quadra ocupada por outro jogo.');
      }
      if (!drawWindow.ScoreplaceNextMatch ||
          drawWindow.ScoreplaceNextMatch.conflictsWithActive(
            _courtOccupancy.normalizeTieMatch(match), occupied)) {
        throw new HttpsError('failed-precondition', 'Um dos atletas já está em quadra.');
      }
      const athletes = [match.p1 && match.p1.key, match.p2 && match.p2.key].filter(Boolean);
      if (otherExtras.some(item => athletes.includes(item.p1 && item.p1.key) ||
          athletes.includes(item.p2 && item.p2.key))) {
        throw new HttpsError('failed-precondition', 'Um dos atletas já está em quadra.');
      }
    }
    if (action.type === 'clock') {
      if (!match.courtCalledAt || match.courtReleasedAt || match.winnerKey ||
          !['next', 'restart'].includes(action.direction))
        throw new HttpsError('failed-precondition', 'Relógio do desempate indisponível.');
      const anchor = Date.parse(String(match.courtClockBaseAt || match.courtCalledAt));
      if (!Number.isFinite(anchor)) throw new HttpsError('failed-precondition', 'Horário da chamada inválido.');
      const shifted = _matchTiming.adjust(anchor, _matchTiming.config(t), Date.parse(nowIso), action.direction);
      action.clockBaseAt = new Date(shifted.start).toISOString();
    }
  }
  if (action && ['call', 'score', 'confirm', 'point', 'wo', 'postpone', 'cancel-call', 'release', 'restore', 'clock'].includes(action.type)) action.at = nowIso;
  try {
    return _phaseTieCore.resolvePhaseTies(t, current, pools, next, compareForPool,
      action || null, Number((phase.scoring || t.scoring || {}).setsToWin) || 1,
      useDrawOrder, !useDrawOrder && rule !== 'referee_draw' ? numberForPool : null, nowIso,
      { randomInt: max => randomInt(0, max), persistRefereeDraw:rule === 'referee_draw' });
  } catch (error) {
    throw new HttpsError('failed-precondition', 'Desempate do título não aplicado: ' + String(error.message || error));
  }
}

function _assertContingencyBilling(tx, ref, t) {
  const billing = _billingSnapshots.get(tx)?.get(ref.path);
  try {
    _tournamentBilling.assertCanPublishPendingDraw('publish',t,billing?.fingerprint,
      billing?.unreviewedProofCount,billing?.unsettledPaymentCount,billing?.participantCount);
  } catch (error) {
    throw new HttpsError('failed-precondition','Há uma cobrança do torneio a regularizar antes de encerrar.',
      {reason:'billing-pending'});
  }
}

exports.regularizeTournamentContingency = onCall(async request => {
  const uid = request.auth?.uid;
  if (uid !== _rehearsal.OWNER_UID) throw new HttpsError('permission-denied','A regularização precisa da administração da plataforma.');
  const data = request.data || {};
  const tId = _contingency.idOrThrow(data.tournamentId,HttpsError);
  const sessionId = String(data.sessionId || '').toLowerCase();
  const reason = typeof data.reason === 'string' ? data.reason.trim() : '';
  const action = data.action;
  if (!_operationReceipt.UUID_V4_RE.test(sessionId) || !_operationReceipt.UUID_V4_RE.test(data.operationId || '') ||
      typeof data.financialReference !== 'string' || !/^[A-Za-z0-9_-]{2,120}$/.test(data.financialReference) ||
      !['archive-finished','close-without-title'].includes(action) || reason.length < 8 || reason.length > 500) {
    throw new HttpsError('invalid-argument','Informe sessão, referência financeira e motivo da regularização.');
  }
  const ref = db.collection('tournaments').doc(tId);
  const lock = _contingency.lockRef(db,tId);
  const archive = db.collection('offlineTournamentArchives').doc(sessionId);
  const prepared = _operationReceipt.prepare({ operationId:data.operationId, actorUid:uid,
    parentPath:ref.path,kind:'offline-regularization',target:sessionId,action,
    payload:{ reason, financialReference:data.financialReference } });
  const receipt = ref.collection('operationReceipts').doc(prepared.id);
  const nowIso = new Date().toISOString();
  return db.runTransaction(async tx => {
    const earlier = (await tx.get(receipt)).data();
    if (earlier) {
      if (!_operationReceipt.matches(earlier,prepared)) throw new HttpsError('failed-precondition','O recibo pertence a outra regularização.');
      return _operationReceipt.replay(earlier);
    }
    const t = await _leTorneio(tx,ref,tId);
    if (!t?.creatorUid) throw new HttpsError('not-found','Torneio não encontrado.');
    const owner = db.collection('offlineOrganizerLocks').doc(t.creatorUid);
    const [bound, ownerBound, archived] = await Promise.all([tx.get(lock),tx.get(owner),tx.get(archive)]);
    if (archived.exists || bound.data()?.sessionId !== sessionId || bound.data()?.ownerUid !== t.creatorUid ||
        ownerBound.data()?.sessionId !== sessionId || ownerBound.data()?.tournamentId !== tId ||
        bound.data()?.handoffUntil === null) {
      throw new HttpsError('failed-precondition','A sessão atual precisa estar congelada para regularização.');
    }
    _assertContingencyBilling(tx,ref,t);
    if (action === 'archive-finished' && (t.status !== 'finished' || t.autoClosed ||
        (t.rulesContractVersion >= 2 && !t.titleAwards?.length))) {
      throw new HttpsError('failed-precondition','O encerramento precisa ser confirmado antes de arquivar.');
    }
    if (action === 'close-without-title') {
      if (t.titleAwards?.length || (t.status === 'finished' && !t.autoClosed)) {
        throw new HttpsError('failed-precondition','O torneio já tem um encerramento confirmado.');
      }
      const before = _antesDoMotor(t);
      t.status = 'finished';
      t.autoClosed = true;
      t.autoCloseReason = 'contingency-audited';
      t.autoClosedAt = nowIso;
      _gravaTorneio(tx,ref,t,before,{agoraIso:nowIso});
    }
    const reply = {ok:true,sessionId,action};
    const receiptData = _operationReceipt.document(prepared,reply);
    delete receiptData.expireAt;
    tx.create(receipt,receiptData);
    tx.create(archive,{ schema:1,sessionId,tournamentId:tId,ownerUid:t.creatorUid,actorUid:uid,
      cursor:bound.data().cursor,operationId:prepared.id,action,reason,financialReference:data.financialReference,
      at:new Date(nowIso) });
    tx.delete(lock);
    tx.delete(owner);
    return reply;
  });
});

exports.finishTournament = onCall(async request => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {};
  const tId = String(data.tournamentId || '').trim();
  const nowIso = new Date().toISOString();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  const ref = db.collection('tournaments').doc(tId);
  const pre = await ref.get();
  if (!pre.exists) throw new HttpsError('not-found', 'Torneio não encontrado.');
  if (!_isTournamentAdmin(pre.data(), uid)) throw _drawFail('permission-denied', 'Só a organização encerra o torneio.', { tId, uid });
  await _preloadDrawNames(pre.data());
  const offline = _contingency.parseCommand(data,'finish',HttpsError);
  const tieAction = data.tieAction || null;
  if (offline && tieAction) throw new HttpsError('invalid-argument','Resolva o desempate pelo painel de classificação.');
  let choiceReceipt = null, choiceReceiptRef = null;
  if (tieAction && tieAction.type === 'choice') {
    try {
      choiceReceipt = _operationReceipt.prepare({ operationId:data.operationId, actorUid:uid,
        parentPath:ref.path, kind:'phase-tie-choice', target:String(tieAction.decisionId || ''),
        action:'choice', payload:Array.isArray(tieAction.chosenKeys)
          ? {chosenKeys:tieAction.chosenKeys.map(String)}
          : {chosenKey:String(tieAction.chosenKey || '')} });
    } catch (_) { throw new HttpsError('invalid-argument', 'A confirmação do desempate precisa de um identificador de operação válido.'); }
    choiceReceiptRef = ref.collection('operationReceipts').doc(choiceReceipt.id);
  }
  return db.runTransaction(async tx => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização encerra o torneio.', { tId, uid });
    const operation = await _contingency.beginMutation(tx,db,ref,t,uid,offline,HttpsError);
    if (operation?.replay) return operation.replay;
    if (offline) {
      _assertContingencyPhase(t,offline.envelope);
      _assertContingencyBilling(tx,ref,t);
      _hidrataGrupos(t,'finishContingency',tId);
      const matches = drawWindow._collectAllMatches(t).filter(match => !match.isBye && !match.isSitOut);
      const finalPhase = Math.max(0,(t.phases?.length || 1) - 1);
      if (Number(t.currentPhaseIndex || 0) < finalPhase || !matches.length ||
          matches.some(match => !_courtOccupancy.isFinished(match) || match.pendingResult)) {
        throw new HttpsError('failed-precondition','Ainda há fases ou jogos por confirmar.',{reason:'finish-conflict'});
      }
    }
    const choiceReceiptSnap = choiceReceiptRef ? await tx.get(choiceReceiptRef) : null;
    if (choiceReceiptSnap && choiceReceiptSnap.exists) {
      if (!_operationReceipt.matches(choiceReceiptSnap.data(), choiceReceipt))
        throw new HttpsError('failed-precondition', 'operationId já pertence a outra ação.');
      return _operationReceipt.replay(choiceReceiptSnap.data());
    }
    if (t.status === 'finished') {
      if (operation) {
        if (t.autoClosed || (t.rulesContractVersion >= 2 && !Array.isArray(t.titleAwards))) {
          throw new HttpsError('failed-precondition','A classificação ainda precisa ser confirmada.',{reason:'finish-conflict'});
        }
        return operation.commit({ok:true,changed:false,seq:offline.envelope.seq},true);
      }
      return { ok: true, changed: false, tournament: t };
    }
    const before = _antesDoMotor(t);
    if (t.rulesContractVersion >= 2) {
      _hidrataGrupos(t, 'finishTournament', tId);
      _reconcileInstalledPhaseForFinish(t, nowIso);
      const courtStateSnap = await tx.get(ref.collection('courtState').doc('main'));
      const courtState = courtStateSnap.exists ? courtStateSnap.data() || {} : {};
      const tieFlow = _resolveFinalClassificationTie(t, request.data && request.data.tieAction, nowIso, courtState.released);
      if (tieFlow.status !== 'ready') {
        if (operation) throw new HttpsError('failed-precondition','Resolva o desempate antes de encerrar.',
          {reason:'finish-conflict'});
        const saved = tieFlow.changed ? _gravaTorneio(tx, ref, t, before, { agoraIso: nowIso }) : null;
        if (tieAction && tieAction.type === 'choice' && tieFlow.changed) {
          const reply = { ok:true, reason:'tie-updated', tournament:saved && saved.clean,
            nextDecision:tieFlow.tie || null };
          if (choiceReceipt) tx.create(choiceReceiptRef,
            _operationReceipt.document(choiceReceipt, { ok:true, reason:'tie-updated' }, Date.parse(nowIso)));
          return reply;
        }
        const reply = { ok: false, reason: tieFlow.status === 'choice' ? 'tie-choice-required' :
          tieFlow.status === 'review' ? 'tie-match-review' : 'tie-match-pending',
          tie: tieFlow.tie, decision: tieFlow.decision || null, tournament: saved && saved.clean };
        if (choiceReceipt && tieFlow.changed) tx.create(choiceReceiptRef,
          _operationReceipt.document(choiceReceipt, { ok:reply.ok, reason:reply.reason,
            tie:reply.tie || null, decision:reply.decision || null }, Date.parse(nowIso)));
        return reply;
      }
      const resolver = drawWindow && drawWindow.ScoreplaceTournamentTitles;
      if (!resolver || typeof resolver.resolve !== 'function') {
        throw new HttpsError('internal', 'O resolvedor de títulos está indisponível.');
      }
      const result = resolver.resolve(t, {
        rotationTiesChecked:true,
        engine: drawWindow._phasesEngine,
        teamCore: drawWindow.ScoreplaceTeamCompetition,
        standings: drawWindow._computeStandings
      });
      if (!result.ok) {
        throw new HttpsError('failed-precondition',
          result.reason === 'more-phases' ? 'Ainda há uma fase por disputar.' :
          result.reason === 'phase-incomplete' ? 'Há jogos ou rodadas pendentes.' :
          result.reason === 'tie-pending' ? 'Há desempate extra aguardando resultado ou confirmação.' :
          result.reason === 'tie-order-invalid' ? 'A ordem confirmada do desempate não corresponde à classificação atual.' :
          result.reason === 'team-tie-unresolved' ? 'Há empate na liderança dos times. Registre a ordem do sorteio prevista no regulamento.' :
          'Não foi possível determinar o título pelas regras do torneio.');
      }
      t.titleAwards = result.titles.map(title => Object.assign({ rulesContractVersion: 2 }, title));
      t.titleAwardsAt = nowIso;
    }
    t.status = 'finished';
    if (!t.finishedAt) t.finishedAt = nowIso;
    if (Array.isArray(t.rounds) && t.rounds.length && drawWindow && typeof drawWindow._poeStandings === 'function') {
      drawWindow._poeStandings(t);
    }
    const recipients = _seasonRecipientUids(t);
    const b = _gravaTorneio(tx, ref, t, before, { agoraIso: nowIso });
    if (recipients.length && t.testModeEnabled !== true && !t.isSandbox && !t.notificationsMuted) {
      tx.set(ref.collection('notificationOutbox').doc('manual-finished'), {
        schema: 1, kind: 'tournament-notification', type: 'tournament_finished',
        title: '🏁 Torneio encerrado', message: 'O torneio ' + String(t.name || '') + ' foi encerrado.',
        tournamentId: tId, tournamentName: t.name || '', level: 'important', recipients,
        ctaLabel: 'Ver torneio', ctaUrl: 'https://scoreplace.app/#tournaments/' + tId,
        createdAt: nowIso, createdAtMs: Date.parse(nowIso), dispatchStatus: 'pending'
      }, { merge: true });
    }
    if (operation) return operation.commit({ok:true,changed:true,seq:offline.envelope.seq},true);
    const reply = { ok: true, changed: true, tournament: b.clean };
    if (choiceReceipt) tx.create(choiceReceiptRef,
      _operationReceipt.document(choiceReceipt, { ok:true, changed:true }, Date.parse(nowIso)));
    return reply;
  });
});

// ─── Escolha para entradas tardias antes do sorteio: intenção server-side ────
// A tela apenas apresenta repescagem, BYE ou lista de espera. A escolha muda a
// regra que será usada pelo motor e ainda pode reabrir inscrições que o painel
// suspendeu; por isso a Function relê o torneio dentro da transação e devolve o
// documento canônico, sem receber qualquer retrato de elenco do navegador.
exports.setLateDrawDecision = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {}, tId = String(data.tournamentId || '').trim();
  const mode = String(data.mode || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !['repescagem', 'bye', 'standby'].includes(mode)) {
    throw new HttpsError('invalid-argument', 'Decisão de entrada tardia inválida.');
  }
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização decide a entrada tardia.', { tId, uid });
    if (hasDrawnBracket && hasDrawnBracket(t)) throw _drawFail('failed-precondition', 'A chave já foi sorteada; a regra para tardios não pode mais mudar.', { tId, uid });
    if (t.pendingDraw) throw _drawFail('failed-precondition', 'Há um sorteio em revisão; conclua-o antes de alterar esta regra.', { tId, uid });
    const antes = _antesDoMotor(t);
    t._lateResolutionAck = mode;
    if (mode === 'standby') {
      const phase = (Array.isArray(t.phases) && t.phases[t.currentPhaseIndex || 0]) || null;
      if (phase) phase.lateEnrollment = 'standby';
      t.lateEnrollment = 'standby';
    } else {
      t.p2Resolution = mode === 'bye' ? 'bye' : 'playin';
    }
    if (t._suspendedByPanel) {
      t.status = t._previousStatus || 'open';
      delete t._suspendedByPanel;
      delete t._previousStatus;
    }
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

// ─── Suspensão temporária durante a preparação: intenção server-side ─────────
// Um painel não é estado canônico. Se ele precisa fechar inscrições enquanto uma decisão
// está pendente, a transição acontece aqui, sobre a leitura fresca, e a aba recebe o
// documento resultante. Assim fechar/reabrir não pode sobrescrever outra alteração.
exports.setDrawPreparationSuspension = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {}, tId = String(data.tournamentId || '').trim();
  const action = String(data.action || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !['suspend', 'resume'].includes(action)) throw new HttpsError('invalid-argument', 'Ação de preparação inválida.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização prepara o sorteio.', { tId, uid });
    if (hasDrawnBracket && hasDrawnBracket(t)) throw _drawFail('failed-precondition', 'A chave já foi sorteada; a preparação não pode mais mudar.', { tId, uid });
    if (t.pendingDraw) throw _drawFail('failed-precondition', 'Há um sorteio em revisão; conclua-o antes de alterar a preparação.', { tId, uid });
    if (action === 'suspend' && t.status === 'closed' && t._suspendedByPanel) return { ok:true, changed:false, tournament:t };
    if (action === 'resume' && !t._suspendedByPanel) return { ok:true, changed:false, tournament:t };
    const antes = _antesDoMotor(t);
    if (action === 'suspend') {
      t._previousStatus = t.status;
      t.status = 'closed';
      t._suspendedByPanel = true;
    } else {
      t.status = t._previousStatus || 'open';
      delete t._suspendedByPanel;
      delete t._previousStatus;
    }
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

// ─── Reabertura e dissolução de elenco na preparação: server-side ────────────
exports.reopenDrawEnrollment = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {}, tId = String(data.tournamentId || '').trim();
  const reason = String(data.reason || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !['incomplete', 'odd'].includes(reason)) throw new HttpsError('invalid-argument', 'Motivo de reabertura inválido.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização reabre as inscrições.', { tId, uid });
    if (hasDrawnBracket && hasDrawnBracket(t)) throw _drawFail('failed-precondition', 'A chave já foi sorteada; reabra pela ferramenta do torneio.', { tId, uid });
    if (t.pendingDraw) throw _drawFail('failed-precondition', 'Há um sorteio em revisão; conclua-o antes de reabrir.', { tId, uid });
    const antes = _antesDoMotor(t);
    t.status = 'open';
    if (reason === 'incomplete') t.enrollmentStatus = 'open';
    delete t._suspendedByPanel;
    delete t._previousStatus;
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

exports.dissolveIncompleteTeams = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  if (!drawWindow || typeof drawWindow._dissolveIncompleteTeams !== 'function') throw new HttpsError('failed-precondition', 'Motor de equipes indisponível.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização dissolve times incompletos.', { tId, uid });
    if (hasDrawnBracket && hasDrawnBracket(t)) throw _drawFail('failed-precondition', 'A chave já foi sorteada; os times não podem mais ser dissolvidos.', { tId, uid });
    if (t.pendingDraw) throw _drawFail('failed-precondition', 'Há um sorteio em revisão; conclua-o antes de dissolver os times.', { tId, uid });
    _assertLegacyRosterMutationAllowed(t, 'dissolução legada de times incompletos');
    const outcome = drawWindow._dissolveIncompleteTeams(t);
    if (!outcome || !outcome.dissolved) return { ok:true, changed:false, dissolved:0, tournament:t };
    const antes = _antesDoMotor(t);
    t.participants = outcome.participants;
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, dissolved:outcome.dissolved, tournament:b.clean };
  });
});

// ─── Fechamento de enquete de preparação: intenção server-side ─────────────
// A enquete suspende inscrições e altera o fluxo do sorteio. O navegador só pode pedir
// seu encerramento: a Function relê a enquete fresca, valida o autor e devolve o recibo.
// Participante só encerra após o prazo; organização pode encerrar antes.
exports.closeDrawPoll = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {}, tId = String(data.tournamentId || '').trim();
  const pollId = String(data.pollId || '').trim(), early = data.early === true;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !pollId) throw new HttpsError('invalid-argument', 'Enquete obrigatória.');
  const ref = db.collection('tournaments').doc(tId), agora = Date.now(), agoraIso = new Date(agora).toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    const polls = Array.isArray(t.polls) ? t.polls : [];
    const poll = polls.find((item) => item && String(item.id) === pollId);
    if (!poll) throw new HttpsError('not-found', 'Enquete não encontrada.');
    if (poll.status === 'closed') return { ok:true, changed:false, tournament:t };
    if (poll.status !== 'active') throw new HttpsError('failed-precondition', 'Esta enquete não está ativa.');
    if (early) {
      if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização encerra a enquete antes do prazo.', { tId, uid, pollId });
    } else {
      if (!_isTournamentAdmin(t, uid) && !_isTournamentParticipant(t, uid)) throw _drawFail('permission-denied', 'Só participantes do torneio encerram a enquete vencida.', { tId, uid, pollId });
      if (!Number.isFinite(Number(poll.deadline)) || agora < Number(poll.deadline)) throw new HttpsError('failed-precondition', 'O prazo da enquete ainda não terminou.');
    }
    const antes = _antesDoMotor(t);
    poll.status = 'closed';
    if (early) poll.deadline = agora;
    t.activePollId = null;
    if (t._pollSuspended) {
      t.status = 'open';
      delete t._pollSuspended;
    }
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

// ─── Voto em enquete de preparação: intenção server-side ────────────────────
// O voto é identidade e decisão de sorteio. A Function usa apenas o UID autenticado,
// relê prazo/opções no documento fresco e retorna o torneio canônico à tela.
exports.castDrawPollVote = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  // Só para apagar a chave legada DO PRÓPRIO token; nunca é identidade de voto.
  const legacyEmail = request.auth && request.auth.token && typeof request.auth.token.email === 'string' ? request.auth.token.email.trim().toLowerCase() : '';
  const data = request.data || {}, tId = String(data.tournamentId || '').trim();
  const pollId = String(data.pollId || '').trim(), optionKey = String(data.optionKey || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !pollId || !optionKey) throw new HttpsError('invalid-argument', 'Voto inválido.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid) && !_isTournamentParticipant(t, uid)) throw _drawFail('permission-denied', 'Só participantes do torneio votam nesta enquete.', { tId, uid, pollId });
    const poll = (Array.isArray(t.polls) ? t.polls : []).find((item) => item && String(item.id) === pollId);
    if (!poll) throw new HttpsError('not-found', 'Enquete não encontrada.');
    if (poll.status !== 'active') throw new HttpsError('failed-precondition', 'Esta enquete já foi encerrada.');
    if (!Number.isFinite(Number(poll.deadline)) || Date.now() >= Number(poll.deadline)) throw new HttpsError('failed-precondition', 'O prazo da enquete terminou.');
    if (!(Array.isArray(poll.options) && poll.options.some((option) => option && String(option.key) === optionKey))) throw new HttpsError('invalid-argument', 'Opção de voto inválida.');
    if (!poll.votes || typeof poll.votes !== 'object') poll.votes = {};
    const hasLegacyOwnVote = !!(legacyEmail && legacyEmail !== uid && poll.votes[legacyEmail] != null);
    if (poll.votes[uid] === optionKey && !hasLegacyOwnVote) return { ok:true, changed:false, tournament:t };
    const antes = _antesDoMotor(t);
    poll.votes[uid] = optionKey;
    // Migra só a chave e-mail pertencente ao token autenticado; nenhum payload escolhe
    // qual voto legado será removido e o valor persistido permanece exclusivamente UID.
    if (hasLegacyOwnVote) delete poll.votes[legacyEmail];
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

// ─── Leitura de aviso de enquete: intenção server-side ───────────────────────
// Receber o aviso não dá à tela permissão para alterar notificações de outras pessoas.
// A Function deriva o destinatário do token e marca apenas avisos daquele UID (ou e-mail
// legado do mesmo token) para a enquete indicada.
exports.markDrawPollNotificationsRead = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const legacyEmail = request.auth && request.auth.token && typeof request.auth.token.email === 'string' ? request.auth.token.email.trim().toLowerCase() : '';
  const data = request.data || {}, tId = String(data.tournamentId || '').trim(), pollId = String(data.pollId || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !pollId) throw new HttpsError('invalid-argument', 'Aviso de enquete inválido.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    const poll = (Array.isArray(t.polls) ? t.polls : []).find((item) => item && String(item.id) === pollId);
    if (!poll) throw new HttpsError('not-found', 'Enquete não encontrada.');
    const notifications = Array.isArray(t.pollNotifications) ? t.pollNotifications : [];
    const unread = notifications.filter((notification) => notification && !notification.read && String(notification.pollId || '') === pollId && (
      (notification.targetUid && notification.targetUid === uid) || (!notification.targetUid && legacyEmail && String(notification.targetEmail || '').toLowerCase() === legacyEmail)
    ));
    if (!unread.length) return { ok:true, changed:false, tournament:t };
    const antes = _antesDoMotor(t);
    unread.forEach((notification) => { notification.read = true; });
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

// ─── Apuração de enquete de preparação: intenção server-side ────────────────
// Só a organização pode aplicar a decisão. O servidor conta os votos do documento
// fresco, fixa o vencedor uma vez e devolve a próxima intenção ao cliente sem aceitar
// vencedor, votos ou retrato de torneio no payload.
exports.applyDrawPollResult = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {}, tId = String(data.tournamentId || '').trim(), pollId = String(data.pollId || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !pollId) throw new HttpsError('invalid-argument', 'Enquete obrigatória.');
  const ref = db.collection('tournaments').doc(tId), resolvedAt = Date.now(), agoraIso = new Date(resolvedAt).toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização aplica o resultado da enquete.', { tId, uid, pollId });
    const poll = (Array.isArray(t.polls) ? t.polls : []).find((item) => item && String(item.id) === pollId);
    if (!poll) throw new HttpsError('not-found', 'Enquete não encontrada.');
    if (poll.resolved) return { ok:true, changed:false, winnerKey:String(poll.resolvedOption || ''), context:String(poll.context || ''), tournament:t };
    if (poll.status !== 'closed') throw new HttpsError('failed-precondition', 'Encerre a enquete antes de aplicar o resultado.');
    const counts = {}, options = Array.isArray(poll.options) ? poll.options : [];
    options.forEach((option) => { if (option && option.key != null) counts[String(option.key)] = 0; });
    Object.keys(poll.votes || {}).forEach((voter) => { const key = String(poll.votes[voter]); if (Object.prototype.hasOwnProperty.call(counts, key)) counts[key]++; });
    let winnerKey = '', winnerCount = 0;
    options.forEach((option) => { const key = option && String(option.key); if (key && counts[key] > winnerCount) { winnerKey = key; winnerCount = counts[key]; } });
    if (!winnerKey) throw new HttpsError('failed-precondition', 'A enquete não recebeu votos válidos.');
    const antes = _antesDoMotor(t);
    poll.resolved = true;
    poll.resolvedOption = winnerKey;
    poll.resolvedAt = resolvedAt;
    t.activePollId = null;
    if (t._pollSuspended) { t.status = 'open'; delete t._pollSuspended; }
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, winnerKey, context:String(poll.context || ''), tournament:b.clean };
  });
});

// ─── Reabertura de enquete: decisão, suspensão e aviso pelo servidor ─────────
exports.reopenDrawPoll = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {}, tId = String(data.tournamentId || '').trim(), pollId = String(data.pollId || '').trim();
  const hours = Math.max(1, Math.min(168, Math.trunc(Number(data.hours) || 48)));
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !pollId) throw new HttpsError('invalid-argument', 'Enquete obrigatória.');
  const ref = db.collection('tournaments').doc(tId), now = Date.now(), deadline = now + hours * 3600000, agoraIso = new Date(now).toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização reabre a enquete.', { tId, uid, pollId });
    const poll = (Array.isArray(t.polls) ? t.polls : []).find((item) => item && String(item.id) === pollId);
    if (!poll) throw new HttpsError('not-found', 'Enquete não encontrada.');
    if (poll.status === 'active' && Number(poll.deadline) > now) throw new HttpsError('failed-precondition', 'A enquete ainda está aberta.');
    const antes = _antesDoMotor(t);
    poll.status = 'active'; poll.deadline = deadline; poll.resolved = false;
    poll.resolvedOption = null; poll.resolvedAt = null;
    t.activePollId = poll.id;
    if (t.status === 'open' || !t.status) { t._pollSuspended = true; t.status = 'closed'; }
    const recipients = Array.isArray(t.memberUids) ? Array.from(new Set(t.memberUids.map(String).filter(Boolean))) : [];
    if (!Array.isArray(t.pollNotifications)) t.pollNotifications = [];
    recipients.forEach((recipientUid) => t.pollNotifications.push({ targetUid:recipientUid, pollId:poll.id, timestamp:now, read:false }));
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    tx.set(ref.collection('notificationOutbox').doc('poll-reopened-' + _outboxDocIdPart(poll.id) + '-' + deadline), {
      schema:1, kind:'tournament-notification', type:'poll', title:'🗳️ Enquete reaberta',
      message:'A enquete foi reaberta pelo organizador. Vote novamente! Novo prazo: ' + hours + ' horas.',
      tournamentId:tId, tournamentName:t.name || '', level:'important', recipients,
      ctaLabel:'📊 Responder enquete', ctaUrl:'https://scoreplace.app/#tournaments/' + tId,
      createdAt:agoraIso, createdAtMs:now, dispatchStatus:'pending'
    });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

// ─── Criação de enquete: configuração declarativa, estado e aviso server-side ─
exports.createDrawPoll = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {}, tId = String(data.tournamentId || '').trim(), context = String(data.context || '').trim();
  const hours = Math.max(1, Math.min(168, Math.trunc(Number(data.hours) || 48)));
  const rawOptions = Array.isArray(data.options) ? data.options : [];
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !['incomplete', 'p2', 'odd'].includes(context)) throw new HttpsError('invalid-argument', 'Contexto de enquete inválido.');
  if (rawOptions.length < 2 || rawOptions.length > 8) throw new HttpsError('invalid-argument', 'Escolha entre duas e oito opções.');
  const options = rawOptions.map((option) => ({ key:String(option && option.key || '').trim(), icon:String(option && option.icon || '').slice(0, 16), title:String(option && option.title || '').trim().slice(0, 140), desc:String(option && option.desc || '').trim().slice(0, 500), isNash:option && option.isNash === true }));
  if (options.some((option) => !option.key || !option.title) || new Set(options.map((option) => option.key)).size !== options.length) throw new HttpsError('invalid-argument', 'Opções de enquete inválidas.');
  const ref = db.collection('tournaments').doc(tId), now = Date.now(), deadline = now + hours * 3600000, agoraIso = new Date(now).toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização cria a enquete.', { tId, uid });
    if (Array.isArray(t.polls) && t.polls.some((poll) => poll && poll.status === 'active' && Number(poll.deadline) > now)) throw new HttpsError('failed-precondition', 'Já existe uma enquete aberta.');
    const antes = _antesDoMotor(t), pollId = 'poll_' + now + '_' + Math.random().toString(36).slice(2, 8);
    const poll = { id:pollId, context, status:'active', options, votes:{}, deadline, createdAt:now, nashRecommendation:(options.find((option) => option.isNash) || {}).key || '' };
    if (!Array.isArray(t.polls)) t.polls = t.polls ? Object.values(t.polls) : [];
    t.polls.push(poll); t.activePollId = pollId;
    if (t.status === 'open' || !t.status) { t._pollSuspended = true; t.status = 'closed'; }
    const recipients = Array.isArray(t.memberUids) ? Array.from(new Set(t.memberUids.map(String).filter(Boolean))) : [];
    if (!Array.isArray(t.pollNotifications)) t.pollNotifications = [];
    recipients.forEach((recipientUid) => t.pollNotifications.push({ targetUid:recipientUid, pollId, timestamp:now, read:false }));
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    tx.set(ref.collection('notificationOutbox').doc('poll-created-' + pollId), { schema:1, kind:'tournament-notification', type:'poll', title:'🗳️ Nova enquete', message:'Há uma enquete aberta. Vote nas próximas ' + hours + ' horas.', tournamentId:tId, tournamentName:t.name || '', level:'important', recipients, ctaLabel:'📊 Responder enquete', ctaUrl:'https://scoreplace.app/#tournaments/' + tId, createdAt:agoraIso, createdAtMs:now, dispatchStatus:'pending' });
    return { ok:true, changed:true, pollId, tournament:b.clean };
  });
});

// ─── Reabertura para completar vagas: intenção server-side ──────────────────
exports.reopenEnrollmentForTarget = onCall(async (request) => {
  const uid=request.auth&&request.auth.uid, data=request.data||{}, tId=String(data.tournamentId||'').trim();
  const target=Math.trunc(Number(data.target)||0), autoClose=data.autoClose===true;
  if(!uid) throw new HttpsError('unauthenticated','Entre na sua conta.');
  if(!tId||target<2||target>10000) throw new HttpsError('invalid-argument','Meta de vagas inválida.');
  const ref=db.collection('tournaments').doc(tId), agoraIso=new Date().toISOString();
  return db.runTransaction(async tx=>{const t=await _leTorneio(tx,ref,tId);if(!t)throw new HttpsError('not-found','Torneio não encontrado.');if(!_isTournamentAdmin(t,uid))throw _drawFail('permission-denied','Só a organização reabre inscrições.',{tId,uid});if(_hasTournamentDraw(t))throw _drawFail('failed-precondition','A chave já foi sorteada; reabra pelas ferramentas do torneio.',{tId,uid});const currentCount=(Array.isArray(t.participants)?t.participants:Object.values(t.participants||{})).length;if(target<currentCount)throw new HttpsError('invalid-argument','Meta menor que o elenco atual.');const antes=_antesDoMotor(t);t.status='open';t.maxParticipants=target;t.autoCloseOnFull=autoClose;const b=_gravaTorneio(tx,ref,t,antes,{agoraIso});return{ok:true,changed:true,tournament:b.clean};});
});

// ─── Decisões entre fases: somente a Function altera elenco e promoção ───────
// O painel mostra os inativos/W.O. e a possível linha extra, mas não pode aplicar
// essas escolhas sobre um snapshot que talvez já esteja atrasado.
exports.resolvePhaseInactives = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {}, tId = String(data.tournamentId || '').trim();
  const choice = String(data.choice || '').trim();
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId || !['keep', 'remove'].includes(choice)) throw new HttpsError('invalid-argument', 'Decisão inválida.');
  if (!drawWindow || typeof drawWindow._phaseNonEntrants !== 'function' || typeof drawWindow._purgePersonFromMaps !== 'function') {
    throw new HttpsError('failed-precondition', 'Motor de fases indisponível.');
  }
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização decide os participantes da próxima fase.', { tId, uid });
    const nextIdx = (t.currentPhaseIndex || 0) + 1;
    if (t._inactiveResolvedPhase === nextIdx) return { ok:true, changed:false, tournament:t };
    if (choice === 'remove') _assertLegacyRosterMutationAllowed(t, 'remoção legada entre fases');
    const antes = _antesDoMotor(t);
    if (choice === 'remove') {
      const fora = drawWindow._phaseNonEntrants(t);
      const all = Array.isArray(t.participants) ? t.participants.slice() : Object.values(t.participants || {});
      t.participants = all.filter((p) => fora.indexOf(p) === -1);
      fora.forEach((p) => {
        if (!p || typeof p !== 'object') return;
        drawWindow._purgePersonFromMaps(t, p.uid || null, p.displayName || p.name || '');
      });
    }
    t._inactiveResolvedPhase = nextIdx;
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

exports.setPhasePromotion = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  const data = request.data || {}, tId = String(data.tournamentId || '').trim();
  const promote = data.promote === true;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (!tId) throw new HttpsError('invalid-argument', 'Torneio obrigatório.');
  const ref = db.collection('tournaments').doc(tId), agoraIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const t = await _leTorneio(tx, ref, tId);
    if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
    if (!_isTournamentAdmin(t, uid)) throw _drawFail('permission-denied', 'Só a organização decide a promoção entre fases.', { tId, uid });
    const idx = (t.currentPhaseIndex || 0) + 1;
    if (!Array.isArray(t.phases) || !t.phases[idx]) throw new HttpsError('failed-precondition', 'Próxima fase indisponível.');
    const antes = _antesDoMotor(t);
    t.phases[idx]._promoteLines = promote ? 1 : 0;
    t.phases[idx]._promoteAsked = true;
    delete t._phaseResInfo;
    const b = _gravaTorneio(tx, ref, t, antes, { agoraIso });
    return { ok:true, changed:true, tournament:b.clean };
  });
});

async function _notifyPublishedPendingDraw(t,tId,roundIndex,nowIso) {
  // ⛔ A finalização privada nunca comunica jogadores: só torneio explicitamente público.
  if(t.testModeEnabled === true || !_drawCanBePublishedPublicly(t) || t.notificationsMuted || t.organizerOnly) return;
  const ids=new Set(); (t.participants||[]).forEach(p=>[p&&p.uid,p&&p.p1Uid,p&&p.p2Uid].forEach(u=>u&&ids.add(String(u))));
  const {profByUid}=await _loadLiveNames(ids); const mailed=new Set();
  for(const uid of ids){ const profile=profByUid[uid]; if(!profile) continue; const msg='🔄 Chave e horários estimados publicados no torneio '+(t.name||'')+'. Confira seus jogos: os horários podem mudar conforme o andamento.';
    if(profile.notifyPlatform!==false) try { await db.collection('users').doc(uid).collection('notifications').doc('pending-draw-'+tId+'-'+roundIndex).set({type:'draw',fromUid:'system',fromName:'scoreplace.app',fromPhoto:'',tournamentId:tId,tournamentName:t.name||'',message:msg,createdAt:nowIso,read:false},{merge:true}); } catch(e){console.warn('pending draw notif',e&&e.message);}
    await _queueDrawEmail(profile,_drawEmailOpts(t,tId,msg),mailed);
  }
}

// ─── Reconciliação idempotente da chave: repescagem nunca é decidida pelo render ──
// Um torneio criado ou pontuado por um bundle antigo pode conter uma vaga de repescagem
// legada. A tela pode pedir esta intenção, mas não calcula nem grava: a Function relê a
// chave inteira, aplica o motor canônico e só escreve se o documento fresco realmente mudou.
exports.reconcileBracket = onCall(async (request) => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const tId = String((request.data && request.data.tournamentId) || '').trim();
  if (!tId) throw new HttpsError('invalid-argument', 'tournamentId é obrigatório.');
  if (!drawWindow || typeof drawWindow._reassignBestLosersToRepechage !== 'function') {
    throw _drawFail('internal', 'Motor de chave indisponível no servidor.', { tId });
  }

  const ref = db.collection('tournaments').doc(tId);
  const pre = await ref.get();
  if (!pre.exists) throw _drawFail('not-found', 'Torneio não encontrado.', { tId, uid });
  if (!_isTournamentParticipant(pre.data(), uid) && !_isTournamentAdmin(pre.data(), uid)) {
    throw _drawFail('permission-denied', 'Só quem participa do torneio pode reconciliar a chave.', { tId, uid });
  }

  const agoraIso = new Date().toISOString();
  try {
    return await db.runTransaction(async (tx) => {
      const t = await _leTorneio(tx, ref, tId);
      if (!t) throw new HttpsError('not-found', 'Torneio não encontrado.');
      if (!_isTournamentParticipant(t, uid) && !_isTournamentAdmin(t, uid)) {
        throw _drawFail('permission-denied', 'Sem permissão (doc fresco).', { tId, uid });
      }
      const antes = _antesDoMotor(t);
      const statusAntes = t.status;
      const trocas = drawWindow._reassignBestLosersToRepechage(t) || 0;
      const futuras = (typeof drawWindow._ensureFutureRounds === 'function')
        ? !!drawWindow._ensureFutureRounds(t, false, { now: Date.parse(agoraIso), thirdPlaceLabel: 'Disputa de 3º lugar' }) : false;
      // Reparos legados da Liga também pertencem à mesma leitura fresca. Abrir a chave ou
      // deixar o poller do navegador rodar não pode mais limpar rodada/folga por conta própria.
      const ligaPrematura = (typeof drawWindow._healPrematureLigaRounds === 'function')
        ? !!drawWindow._healPrematureLigaRounds(t) : false;
      const folgaLegada = (typeof drawWindow._healSitOutWinners === 'function')
        ? !!drawWindow._healSitOutWinners(t) : false;
      // Os dois heals abaixo já foram disparados pelo render. Agora a tela apenas pede
      // reconciliação: a decisão e qualquer escrita acontecem neste documento fresco.
      const folgaReativada = (typeof drawWindow._sanitizeSitOutsVsRoster === 'function')
        ? (drawWindow._sanitizeSitOutsVsRoster(t) || 0) : 0;
      const sobraMonarca = (typeof drawWindow._healMonarchRemainderToWaitlist === 'function')
        ? !!drawWindow._healMonarchRemainderToWaitlist(t) : false;
      if (typeof drawWindow._maybeFinishElimination === 'function') drawWindow._maybeFinishElimination(t);
      const mudou = trocas > 0 || futuras || ligaPrematura || folgaLegada || folgaReativada > 0 || sobraMonarca || t.status !== statusAntes;
      if (!mudou) return { ok: true, changed: false };
      const b = _gravaTorneio(tx, ref, t, antes, { agoraIso: agoraIso });
      return { ok: true, changed: true, changes: trocas, futureRoundsRepaired: futuras, ligaPrematureRepaired: ligaPrematura, sitOutRepaired: folgaLegada, reactivatedSitOutsRepaired: folgaReativada, monarchRemainderRepaired: sobraMonarca, tournament: b.clean };
    });
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    console.error(`reconcileBracket EXPLODIU em ${tId} (uid ${uid}):`, e && e.stack || e);
    throw new HttpsError('internal', 'Falha ao reconciliar chave: ' + String((e && e.message) || e).slice(0, 300));
  }
});

// Instala uma chave externa já aprovada pela organização. Esta porta existe só
// para o operador do MOVEER nesta primeira versão; não executa drawInitial.
exports.importExternalOfficialDraw = onCall({ invoker: 'public' }, async (request) => {
  const uid = request.auth && request.auth.uid;
  const input = request.data || {};
  const tId = String(input.tournamentId || '');
  const target = 'tour_1795032904592_b767e74d477070775d1086045c6bfe12';
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (uid !== _rehearsal.OWNER_UID || tId !== target ||
      !/^tour_(\d{13})_([a-f0-9]{32})$/.test(tId))
    throw new HttpsError('permission-denied', 'Importação externa não autorizada para este alvo.');
  if (!Array.isArray(input.rows) || !input.aliases || !/^[a-f0-9]{64}$/.test(input.sourceHash || '') ||
      !/^[a-f0-9]{64}$/.test(input.manifestHash || '') || input.importSchemaVersion !== 2 ||
      Buffer.byteLength(JSON.stringify(input), 'utf8') > 512 * 1024)
    throw new HttpsError('invalid-argument', 'Arquivo ou manifesto inválido.');
  const parsed = _externalOfficialDraw.parseExport(input.rows, Object.keys(input.rows[0] || {}),
    { expected: { games:116, finals:3, categories:7, athletes:80 } });
  const ref = db.collection('tournaments').doc(tId);
  const nowIso = new Date().toISOString();
  const stamp = snap => snap.updateTime &&
    [snap.updateTime.seconds, snap.updateTime.nanoseconds];
  const digestDocs = snap => snap.docs.map(doc => [doc.id, stamp(doc)])
    .sort((a,b) => a[0].localeCompare(b[0]));
  return db.runTransaction(async tx => {
    const [root, registrations, matches, groups] = await Promise.all([
      tx.get(ref), tx.get(ref.collection('registrations')),
      tx.get(ref.collection(_tSplit.colecaoDaParte('matches'))),
      tx.get(ref.collection(_tSplit.colecaoDaParte('grupos')))
    ]);
    if (!root.exists || matches.size || groups.size || registrations.size !== 80)
      throw new HttpsError('failed-precondition', 'Torneio ou inscrições mudaram desde a prévia.');
    const stateHash = _rehearsal.fingerprint({ root:stamp(root), registrations:digestDocs(registrations),
      matches:digestDocs(matches), groups:digestDocs(groups) });
    const manifestHash = _rehearsal.fingerprint({ importSchemaVersion:2, tournamentId:tId, sourceHash:input.sourceHash,
      stateHash, rows:input.rows, aliases:input.aliases });
    if (stateHash !== input.stateHash || manifestHash !== input.manifestHash)
      throw new HttpsError('failed-precondition', 'Manifesto mudou; gere outra prévia.');
    const t = await _leTorneio(tx, ref, tId);
    if (!t || !_isTournamentAdmin(t, uid) || t.isSandbox || t.pendingDraw ||
        t._canonicalDraw || (t.matches || []).length || (t.rounds || []).length ||
        t.rehearsal?.state || _drawCheckpoint.locked(t) || t.status !== 'closed')
      throw new HttpsError('failed-precondition', 'Torneio não está pronto para a chave oficial.');
    const roster = _externalOfficialDraw.assignRoster(parsed, t.categoryDefinitions || [],
      registrations.docs.map(doc => doc.data()), input.aliases);
    const before = _antesDoMotor(t);
    t.matches = _externalOfficialDraw.buildMatches(parsed, roster.byName);
    const officialCallOrder = _externalOfficialDraw.scheduleOfficialCallOrder(t, t.matches,
      drawWindow.ScoreplacePhaseGridPlan, drawWindow, t.scheduleWindow?.officialCallPolicy);
    const estimate = drawWindow && drawWindow._schGradeEstimada(t);
    if (!estimate?.interleaved || !estimate.complete || estimate.slots?.length !== 116 ||
        !_externalOfficialDraw.assertNoManualConflicts(t.matches, estimate.slots, 80))
      throw new HttpsError('failed-precondition', 'A grade oficial não cabe nas seis quadras.');
    if (Number(drawWindow._schAplicarGrade(t)) !== 116 ||
        t.matches.some(match => !match.scheduledAt || !match.court ||
          !Number.isSafeInteger(match.scheduledGameNumber)))
      throw new HttpsError('failed-precondition', 'A agenda não cobriu todos os jogos.');
    const finalReservations = _externalOfficialDraw.callOrderNumbers(t, t.matches,
      estimate.slots, drawWindow.ScoreplacePhaseGridPlan, officialCallOrder);
    t._canonicalDraw = true;
    t._phaseMaterialized = 0;
    t.currentPhaseIndex = 0;
    t.drawManual = true;
    if (t.phases?.[0]) t.phases[0].drawManual = true;
    t.phaseStartedAt = { ...(t.phaseStartedAt || {}), 0:nowIso };
    t.drawVisibility = 'private';
    t.externalOfficialDraw = { schema:2, sourceSha256:input.sourceHash, manifestHash,
      importedAt:nowIso, operatorUid:uid, games:116, athletes:80,
      finalReservations };
    delete t.nextDrawAt;
    t.history = Array.isArray(t.history) ? t.history : [];
    t.history.push({ date:nowIso, message:'Sorteio oficial externo importado da planilha da organização.' });
    const patches = roster.allocations.filter(item => item.before !== item.after);
    const writePlan = _planejaEscrita(t, before, { agoraIso:nowIso,
      phaseReadProof:!!_phaseReadProofs.get(tx)?.get(ref.path) });
    if (writePlan.ops.length + patches.length > _wp.TETO_OPERACOES ||
        writePlan.ops.length + patches.length >= 500)
      throw new HttpsError('resource-exhausted', 'Importação excede o limite atômico de escrita.');
    const saved = _gravaTorneio(tx, ref, t, before, { agoraIso:nowIso });
    if (saved.writtenMatchIds.length !== 116)
      throw new HttpsError('internal', 'Plano de escrita não incluiu todos os jogos.');
    for (const item of patches) {
      tx.update(ref.collection('registrations').doc(item.registrationId), {
        manualDisplayName:item.after, manualNameKey:_manualRegistrationNameKey(item.after),
        isPlaceholder:false, updatedAt:FieldValue.serverTimestamp()
      });
    }
    return { ok:true, manifestHash, games:116, changedNames:patches.length,
      scheduled:estimate.slots.length };
  }, { maxAttempts:1 });
});

// ─── Auto-Draw: runs every hour, checks for pending draws ───────────────────
// v2.6.74: sorteio NA HORA + custo baixo. Cadência de 1 minuto, mas em vez de
// varrer a coleção inteira a cada tick, consulta só os torneios com `nextDrawAt`
// (ms do slot devido — ver _nextOwedDrawMs) <= agora. Quando nada está vencendo,
// a query devolve ~0 docs → leituras quase nulas. O dedup por lastAutoDrawAt
// (abaixo) e os checks em memória continuam como autoridade/rede de segurança.
// `nextDrawAt` é mantido por: saveTournament (cliente, todo save), este autoDraw
// (após sortear) e autoDrawReconcile (varredura 30min — backfill de docs legados
// sem o campo + cura de drift). Sem o reconciliador, docs sem nextDrawAt seriam
// excluídos da range query (Firestore ignora docs com campo ausente).
exports.autoDraw = onSchedule('every 1 minutes', async (event) => {
  const now = new Date();
  const snap = await db.collection('tournaments').where('nextDrawAt', '<=', now.getTime()).get();

  for (const doc of snap.docs) {
    let t = doc.data();   // reatribuído pelo torneio MONTADO quando a rodada nasce
    const tId = doc.id;
    if (t.editorDraftV1) { await doc.ref.update({ nextDrawAt:FieldValue.delete() }); continue; }
    if (_rehearsal.enrollmentFrozen(t)) continue; // ensaio é sorteado apenas sob comando

    // v3.1.14 (brick 4 etapa 4): Liga incremental "Pontos Corridos rodada a rodada" de
    // FASE POSTERIOR tem agenda PRÓPRIA por fase. Num multi-fase t.format NÃO é 'Liga' →
    // o filtro isLiga abaixo pularia; trata ANTES, à parte. nextDrawAt (computado pelo
    // mesmo _nextOwedDrawMs, agora ciente da fase) já filtrou esses docs na query.
    if (drawWindow && typeof drawWindow._isIncrementalLigaPhase === 'function' &&
        drawWindow._isIncrementalLigaPhase(t)) {
      if (t.pendingDraw || t.stagedDraw) { console.log(`Auto-draw phase: ${tId} em revisão — skip`); continue; }
      try { t.id = tId; await _autoDrawIncrementalPhaseRound(t, tId, now); }
      catch (err) { console.error(`Auto-draw phase error for ${tId}:`, err); }
      continue;
    }

    /* ── L6.R1 · FUSO DO EVENTO, JANELA DE 1 MINUTO E TORNEIO DIVIDIDO ──────────────────
     * O que havia aqui errava três coisas de uma vez, e as três foram medidas:
     *   ① montava o horário com offset FIXO (`-03:00`) — o horário de Brasília de hoje, não
     *      o do EVENTO: erra Manaus, erra o Acre, erra qualquer torneio fora do Brasil e
     *      voltaria a errar no dia em que o horário de verão voltar;
     *   ② decidia o elenco no documento CRU. Num torneio DIVIDIDO o elenco mora em
     *      `inscritos` e o documento traz `participants: []` — a guarda `< 2` matava o
     *      sorteio EM SILÊNCIO. Medido em 31/ago: 1 torneio, 10 inscritos na subcoleção,
     *      166 min vencido, ZERO linha de log (L6.P1 na auditoria);
     *   ③ gravava `rounds` direto no doc, o que devolveria os jogos ao documento e desfaria
     *      a divisão.
     * Agora: fuso IANA do local do evento, janela do MESMO MINUTO local, montagem por
     * `_leTorneio` DENTRO da transação e persistência exclusivamente por `_gravaTorneio`. */
    // A fase atual é a autoridade. O resolvedor é o mesmo do cliente e só usa
    // o topo como ponte de documento sem `phases[]`; uma eliminatória nunca
    // recebe a agenda da classificatória que a precedeu.
    const _agendaAtual = _agendaDaFaseAtual(t);
    if (!_agendaAtual || _agendaAtual.phaseIndex !== 0) continue;
    const _fonteAgenda = _agendaAtual.schedule;
    if (_fonteAgenda.drawManual === true) continue;
    if (!_fonteAgenda.drawFirstDate) continue;
    if (t.status === 'finished') continue;
    // v2.4.12: temporada acabou (endDate ou ligaSeasonMonths) → não gerar mais rodadas.
    if (_ligaSeasonEnded(t, now, _fonteAgenda)) { console.log(`Auto-draw: ${tId} — temporada encerrada, skip`); continue; }
    // v2.3.96: já há um sorteio em revisão aguardando o organizador publicar/anular.
    if (t.pendingDraw) { console.log(`Auto-draw: ${tId} tem pendingDraw em revisão — skip`); continue; }

    /* (1) O FUSO DO EVENTO. Sem fuso seguro NÃO se sorteia — e o documento sai da agenda,
     * senão o diagnóstico se repetiria a cada minuto pra sempre. `autoDrawReconcile`
     * reavalia a cada 30 min e devolve o agendamento sozinho quando a origem existir. */
    const _fuso = await _fusoDoEvento(t);
    if (!_fuso.tz) {
      console.warn(`[autoDraw] ${tId} SEM FUSO — não sorteio automaticamente: ${_fuso.motivo}`);
      if (typeof t.nextDrawAt === 'number') {
        try { await doc.ref.update({ nextDrawAt: FieldValue.delete() }); }
        catch (e) { console.error(`[autoDraw] ${tId} ao tirar da agenda:`, e && e.message); }
      }
      continue;
    }

    /* (2) A JANELA. A rodada automática só nasce no MESMO MINUTO LOCAL do horário
     * agendado; o Scheduler pode entrar alguns segundos depois e isso vale. */
    const _cfg = _agenda.cfgDeAgenda(_fonteAgenda);
    const _nowMs = now.getTime();
    const _devido = _agenda.slotDevido(_cfg, _nowMs, _fuso.tz);
    const _futuro = _agenda.proximoSlotFuturo(_cfg, _nowMs, _fuso.tz);

    if (_devido == null || !_agenda.mesmoMinuto(_nowMs, _devido)) {
      /* JANELA PERDIDA (ou ainda não chegou). ⛔ Não gera rodada atrasada, ⛔ não desliga o
       * auto-sorteio, e reagenda pro próximo horário de CALENDÁRIO — nunca `agora +
       * intervalo`, que deslocaria o ciclo pra sempre. O organizador segue podendo sortear
       * a rodada perdida na mão. */
      const _quer = (typeof _futuro === 'number') ? _futuro : null;
      const _tem = (typeof t.nextDrawAt === 'number') ? t.nextDrawAt : null;
      if (_quer !== _tem) {
        try {
          await doc.ref.update({ nextDrawAt: _quer != null ? _quer : FieldValue.delete() });
          if (_devido != null) {
            console.log(`Auto-draw: ${tId} — janela do slot perdida (fuso ${_fuso.tz}, fonte ${_fuso.fonte});` +
              ` reagendado pro próximo slot de calendário: ${_quer != null ? new Date(_quer).toISOString() : '(nenhum)'}`);
          }
        } catch (e) { console.error(`[autoDraw] ${tId} ao reagendar:`, e && e.message); }
      }
      continue;
    }

    // Motor indisponível → NUNCA improvisar; o organizador sorteia pelo app.
    if (typeof generateLigaRound !== 'function') {
      console.error(`Auto-draw: draw-core indisponível — pulando ${tId}`);
      continue;
    }

    /* (3) DENTRO DA JANELA. O bloco abaixo fecha junto com o `catch` que já existia — a
     * geração inteira continua sendo defense-in-depth: falhar aqui não escreve nada. */
    {
      try {
        const _refT = doc.ref;
        /* Nomes vivos são N leituras em `users/` e a transação os releria a cada retry, então
         * ficam FORA dela — e saem do torneio MONTADO, senão num torneio dividido não haveria
         * uid nenhum pra buscar (era outro efeito de decidir no documento cru). */
        try {
          const _tNomes = await _leTorneio(_TX_LEITURA, _refT, tId);
          if (_tNomes) { _tNomes.id = tId; await _preloadDrawNames(_tNomes); }
        } catch (e) { console.warn(`[autoDraw] ${tId} pré-carga de nomes falhou:`, e && e.message); }

        /* ⛔ INSTANTE ESTÁVEL DA OPERAÇÃO — calculado UMA VEZ, FORA do callback.
         * O Firestore RE-EXECUTA o callback no retry; um `new Date()` lá dentro faria
         * cada tentativa produzir espelho e plano diferentes. */
        const _agoraIsoTx = new Date().toISOString();
        const _out = await db.runTransaction(async (tx) => {
          // ⭐ MONTA das subcoleções DENTRO da transação: é a única forma de decidir elenco
          // com o dado real e ainda ser clobber-free.
          const tf = await _leTorneio(tx, _refT, tId);
          if (!tf) return { pulou: 'torneio-sumiu' };
          if (tf.editorDraftV1) return { pulou: 'rascunho-de-configuracao' };
          tf.id = tId;
          const _tAntes = _antesDoMotor(tf);
          if (tf.status === 'finished') return { pulou: 'finished' };
          if (tf.pendingDraw) return { pulou: 'pendingDraw' };
          // A configuração pode ter mudado entre a consulta do cron e esta
          // transação. Relê-la no documento fresco antes de reivindicar o slot:
          // jamais sorteamos com a data antiga de uma aba ou de um cron atrasado.
          const _agendaFresca = _agendaDaFaseAtual(tf);
          if (!_agendaFresca || _agendaFresca.phaseIndex !== 0) return { pulou: 'fase-sem-agenda', nextDrawAt: null };
          const _fonteFresca = _agendaFresca.schedule;
          if (_fonteFresca.drawManual === true || !_fonteFresca.drawFirstDate) return { pulou: 'agenda-alterada', nextDrawAt: null };
          if (_ligaSeasonEnded(tf, now, _fonteFresca)) return { pulou: 'temporada-encerrada', nextDrawAt: null };
          const _devidoFresco = _agenda.slotDevido(_agenda.cfgDeAgenda(_fonteFresca), _nowMs, _fuso.tz);
          if (_devidoFresco == null || !_agenda.mesmoMinuto(_nowMs, _devidoFresco)) {
            return {
              pulou: 'agenda-alterada',
              nextDrawAt: _agenda.agendamentoCanonico(_agenda.cfgDeAgenda(_fonteFresca), tf, _nowMs, _fuso.tz)
            };
          }
          if (drawWindow && typeof drawWindow._suppressAutoDrawForPhases === 'function' &&
              drawWindow._suppressAutoDrawForPhases(tf)) return { pulou: 'fase-classificatoria-completa' };

          const _parts = Array.isArray(tf.participants) ? tf.participants : [];
          if (_parts.length < 2) return { pulou: 'menos-de-2-inscritos', n: _parts.length };

          /* ⛔ A TRAVA: a rodada de um slot nasce UMA vez. Manual e automático passam pela
           * mesma marca (`drawSlotAt`), gravada na MESMA transação que grava a rodada — é o
           * Firestore que serializa: quem perder a corrida re-executa, relê a marca e
           * desiste. Não é estado local, não é listener, não é timeout. */
          if (!_agenda.reivindicarSlot(tf, _devidoFresco)) return { pulou: 'slot-ja-sorteado' };

          _enrichParticipantsFromProfiles(tf); // gênero/skill/e-mail por uid
          const _automaticSeed = tId + ':slot:' + _devidoFresco + ':round:' + (tf.rounds || []).length;
          const _res = _drawSeed.withSeed(_automaticSeed, () => generateLigaRound(tf, new Date(_devidoFresco)));
          if (!_res || !_res.ok) return { pulou: (_res && _res.reason) || 'no-round-generated' };
          const generatedRound = Array.isArray(tf.rounds) ? tf.rounds[tf.rounds.length - 1] : null;
          const roundConflict = _duplicatePersonInMatches(generatedRound && generatedRound.matches);
          if (roundConflict) {
            console.error(`[autoDraw] ${tId}: mesma pessoa repetida no confronto ${generatedRound.id || ''}`);
            return { pulou:'confronto-com-participante-duplicado' };
          }
          const _windowCheck = require('./category-window-core').assessGenerated(
            tf, drawWindow && drawWindow._schGradeEstimada, HttpsError);
          if (_windowCheck) {
            if (_windowCheck.error) console.error(`Auto-draw: agenda por categoria inválida em ${tId}:`, _windowCheck.error.message);
            return { pulou: _windowCheck.pulou };
          }
          _applyProjectedSchedule(tf);
          _recordSeededDraw(tf, { seed: _automaticSeed, operationId: 'slot:' + _devidoFresco, at: _agoraIsoTx });

          // o motor também mexe em lastAutoDrawAt; a marca do slot é a nossa e fica.
          tf.drawSlotAt = _devidoFresco;
          tf.lastAutoDrawAt = new Date(_devidoFresco).toISOString();
          tf.updatedAt = new Date().toISOString();

          if (tf.stagedDraw) {
            /* REDE DE SEGURANÇA (v2.3.96): o sorteio fica EM REVISÃO e o documento público
             * não pode mudar. Persiste-se uma cópia do estado ANTERIOR ao motor com só os
             * campos de agenda e o pacote em `pendingDraw` — assim `_gravaTorneio` vê diff
             * ZERO nas partes divididas e toca apenas o documento. */
            const tEspera = _tAntes ? JSON.parse(JSON.stringify(_tAntes)) : Object.assign({}, tf);
            tEspera.pendingDraw = {
              rounds: tf.rounds || [], standings: tf.standings || null,
              sitOutHistory: tf.sitOutHistory || null, opponentHistory: tf.opponentHistory || null,
              monarchWaitlist: tf.monarchWaitlist || null, drawOperationsV2: tf.drawOperationsV2 || null, status: 'active',
              roundIndex: _res.roundIndex, roundNumber: _res.roundNumber, firstDraw: !!_res.firstDraw,
              generatedAt: new Date().toISOString(), source: 'autoDraw'
            };
            tEspera.drawSlotAt = tf.drawSlotAt;
            tEspera.lastAutoDrawAt = tf.lastAutoDrawAt;
            tEspera.updatedAt = tf.updatedAt;
            _gravaTorneio(tx, _refT, tEspera, _tAntes, { agoraIso: _agoraIsoTx });
            return { pulou: 'staged', roundNumber: _res.roundNumber };
          }

          _gravaTorneio(tx, _refT, tf, _tAntes, { agoraIso: _agoraIsoTx });
          return { ok: true, t: tf, res: _res };
        });

        if (!_out || !_out.ok) {
          const _m = (_out && _out.pulou) || 'sem-resultado';
          if (_m === 'staged') {
            // o próprio `_gravaTorneio` já reagendou pela fronteira canônica
            console.log(`Auto-draw STAGED (review): round ${_out.roundNumber} held in pendingDraw for ${tId} — no public, no notify`);
            continue;
          }
          console.log(`Auto-draw: skip ${tId} (${_m}${(_out && _out.n !== undefined) ? ' n=' + _out.n : ''})` +
            ` · fuso ${_fuso.tz} (${_fuso.fonte})`);
          /* ⭐ O SLOT FOI CONSUMIDO DE QUALQUER JEITO — inclusive quando quem gerou foi o
           * MANUAL (`slot-ja-sorteado`), que é literalmente a regra: o automático reconhece
           * a geração e apenas agenda o próximo. Sem isto o documento voltaria à consulta a
           * cada minuto com o mesmo horário vencido, que foi o defeito da L6.P1. */
          // Se a transação viu uma agenda mais nova, só ela pode decidir o
          // próximo slot. Reaplicar `_futuro` calculado antes da transação
          // recolocaria no banco a data que a organização acabou de trocar.
          const _q2 = (_m === 'agenda-alterada' || _m === 'fase-sem-agenda' || _m === 'temporada-encerrada')
            ? (typeof (_out && _out.nextDrawAt) === 'number' ? _out.nextDrawAt : null)
            : ((typeof _futuro === 'number') ? _futuro : null);
          const _t2 = (typeof t.nextDrawAt === 'number') ? t.nextDrawAt : null;
          if (_q2 !== _t2) {
            try { await doc.ref.update({ nextDrawAt: _q2 != null ? _q2 : FieldValue.delete() }); }
            catch (e) { console.error(`[autoDraw] ${tId} ao reagendar após skip:`, e && e.message); }
          }
          continue;
        }
        t = _out.t;
        const res = _out.res;

        console.log(`Auto-draw: round ${res.roundNumber} created with ${res.matchCount} match(es)` +
          ` [${res.firstDraw ? 'first draw' : 'next round'}] for ${tId} · fuso ${_fuso.tz} (${_fuso.fonte})`);

        // Notify participants (push/in-app personalizado). IDENTIDADE = uid (não
        // email). Cada participante carrega seu(s) uid(s); duplas têm p1Uid/p2Uid.
        // Notificamos TODOS os uids (espelha window._participantUids do app).
        // v2.4.80: notificação PERSONALIZADA com o jogo específico do jogador
        // (igual ao _notifyDrawPersonalized do cliente). Antes era uma mensagem
        // genérica "Nova rodada sorteada!" — agora cada membro da dupla recebe
        // o seu confronto. O sendPushNotification usa notifData.message como
        // corpo do push, então o push também fica personalizado.

        // Matches da rodada recém-sorteada (Liga padrão/Suíço/Rei-Rainha → flat .matches).
        const _newRound = (Array.isArray(t.rounds) && t.rounds[res.roundIndex]) || null;
        const roundMatches = [];
        if (_newRound && Array.isArray(_newRound.matches)) {
          _newRound.matches.forEach(m => {
            if (m && !m.isSitOut && !m.isBye) {
              // v4.5.73: carrega os uids do slot pra resolver nome vivo + casar "meu jogo".
              roundMatches.push({ p1: m.p1 || '', p2: m.p2 || '', label: m.label || '',
                p1Uids: _slotUidsOf(m, 'p1'), p2Uids: _slotUidsOf(m, 'p2') });
            }
          });
        }

        const activePlayers = (Array.isArray(t.participants) ? t.participants : [])
          .filter(p => p && typeof p === 'object' && p.ligaActive !== false);

        // v4.5.73: nomes exibidos resolvidos pela CONTA (uid), não pelo nome gravado
        // no slot — o motor grava m.p1 a partir de p.displayName de participants, que
        // sem o reconcile de nomes envelhece. Junta os uids da rodada + dos participantes
        // e busca o nome VIVO em lote (reaproveitado pra checar notifyPlatform sem re-ler).
        const _allUids = new Set();
        roundMatches.forEach(m => { m.p1Uids.forEach(u => _allUids.add(u)); m.p2Uids.forEach(u => _allUids.add(u)); });
        activePlayers.forEach(p => {
          [p.uid, p.p1Uid, p.p2Uid].forEach(u => { if (u) _allUids.add(String(u)); });
          if (Array.isArray(p.participants)) p.participants.forEach(sp => { if (sp && sp.uid) _allUids.add(String(sp.uid)); });
        });
        const { profByUid: _profByUid, nameByUid: _nameByUid } = await _loadLiveNames(_allUids);

        // Prazo p/ lançar resultados = próximo sorteio (data + hora). Formatado em
        // UTC pra ecoar o wall-clock pretendido (drawFirstTime é interpretado como
        // hora local; no servidor=UTC, formatar em UTC devolve a hora original).
        let deadlineLabel = '';
        try {
          if (drawWindow && typeof drawWindow._calcNextDrawDate === 'function') {
            const nd = drawWindow._calcNextDrawDate(t);
            if (nd && !isNaN(nd.getTime())) {
              deadlineLabel = nd.toLocaleDateString('pt-BR', { timeZone: 'UTC' }) + ' às ' +
                nd.toLocaleTimeString('pt-BR', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' });
            }
          }
        } catch (e) { /* best-effort: sem prazo se o helper falhar */ }

        // Monta o texto personalizado pro jogo(s) deste participante/time. "Meu jogo"
        // por INTERSEÇÃO DE UID (uids do participante ∩ uids do slot) — não por nome.
        // Nomes exibidos = nome vivo do perfil por uid (fallback pro gravado só p/ guest).
        const buildPlayerMsg = (myUidSet) => {
          const mine = roundMatches.filter(m =>
            m.p1Uids.some(u => myUidSet.has(u)) || m.p2Uids.some(u => myUidSet.has(u)));
          if (!mine.length) return null;
          const gamesText = mine.map((pm, i) =>
            (pm.label || ('Jogo ' + (i + 1))) + ':\n' +
            _sideDisplayName(pm.p1Uids, _nameByUid, pm.p1) + '\nvs\n' +
            _sideDisplayName(pm.p2Uids, _nameByUid, pm.p2)
          ).join('\n\n');
          return '🔄 Nova rodada no torneio ' + (t.name || '') + '!' +
            '\n\n' + gamesText +
            (t.venue ? '\n\n📍 ' + t.venue : '') +
            (deadlineLabel ? '\n⏰ Lance os resultados até ' + deadlineLabel : '');
        };

        // Sandbox/killswitch: o SB SORTEIA na mesma CF (fidelidade), mas NÃO notifica.
        const _sbMuteAuto = (t.testModeEnabled === true || t.isSandbox === true || t.notificationsMuted === true || t.organizerOnly === true);
        if (_sbMuteAuto) console.log(`Auto-draw: ${tId} é sandbox/mudo — sorteio feito, notificações suprimidas`);
        const notifiedUids = new Set();
        const _mailedTo = new Set();   // dedup de E-MAIL da rodada (a mesma pessoa por 2 uids)
        let _mailed = 0;
        for (const p of activePlayers) {
          if (_sbMuteAuto) break;
          const uids = [];
          [p.uid, p.p1Uid, p.p2Uid].forEach(u => { if (u) uids.push(String(u)); });
          if (Array.isArray(p.participants)) {
            p.participants.forEach(sp => { if (sp && sp.uid) uids.push(String(sp.uid)); });
          }
          const personalMsg = buildPlayerMsg(new Set(uids));
          const message = personalMsg || 'Nova rodada sorteada! Confira seus jogos.';
          for (const uid of uids) {
            if (notifiedUids.has(uid)) continue;
            notifiedUids.add(uid);
            const profile = _profByUid[uid]; // já carregado no batch acima
            if (!profile) continue;           // perfil inexistente → pula (igual !userDoc.exists)
            // notifyPlatform (in-app) e notifyEmail (e-mail) são opt-outs INDEPENDENTES —
            // como no cliente. Quem desliga o in-app continua recebendo o e-mail, e o
            // contrário também. Por isso o e-mail sai FORA do gate de notifyPlatform.
            if (profile.notifyPlatform !== false) {
              try {
                await db.collection('users').doc(uid).collection('notifications').add({
                  type: 'draw',
                  fromUid: 'system',
                  fromName: 'scoreplace.app',
                  fromPhoto: '',
                  tournamentId: tId,
                  tournamentName: t.name || '',
                  message: message,
                  createdAt: now.toISOString(),
                  read: false
                });
              } catch (e) {
                console.warn(`Notification error for uid ${uid}:`, e.message);
              }
            }
            _mailed += await _queueDrawEmail(profile, _drawEmailOpts(t, tId, message), _mailedTo);
          }
        }
        if (!_sbMuteAuto) console.log(`Auto-draw: ${tId} — notificações in-app: ${notifiedUids.size} uid(s) | e-mails enfileirados: ${_mailed}`);

        // v1.2.9: o enfileiramento de grupos de WhatsApp da rodada saiu. Os grupos
        // automáticos dependiam do Evolution/Groups API — número banido, apelação
        // negada, portfólio Meta morto. O grupo agora é criado pelo PRÓPRIO usuário
        // no WhatsApp dele e colado no app (js/views/wa-group.js), sem API nenhuma.
        // Ver project_whatsapp_meta_2fa_block.
      } catch (err) {
        // Falha no sorteio NUNCA escreve dados parciais/errados — apenas loga e
        // deixa o cliente (organizador) sortear. Defense-in-depth.
        console.error(`Auto-draw error for ${tId}:`, err);
      }
    }
  }
});

// v3.1.14 (brick 4 etapa 4): gera UMA rodada agendada da Liga incremental (Pontos
// Corridos rodada a rodada) da FASE POSTERIOR atual, server-side. Espelha o poller do
// cliente (_firePhaseLigaAutoDrawIfDue): só dispara se o slot da fase está devido; usa
// o motor canônico _phaseGenNextLeagueRound (vendor) que monta o faux e chama
// _generateNextRoundForPlayers INTOCADO; persiste só os campos mutados; notifica o POOL
// da fase (uid). Round 1 sai no avanço manual; aqui só rodadas 2+.
async function _autoDrawIncrementalPhaseRound(t, tId, now) {
  if (!drawWindow || typeof drawWindow._nextOwedDrawMs !== 'function' ||
      typeof drawWindow._phaseGenNextLeagueRound !== 'function') {
    console.error(`Auto-draw phase: draw-core indisponível — pulando ${tId}`);
    return;
  }
  const nowMs = now.getTime();
  const _ref = db.collection('tournaments').doc(tId);
  /* ── L6.R1 · MESMA DOUTRINA DA FASE 0 ───────────────────────────────────────────────
   * ① monta das subcoleções (num torneio dividido o elenco/pool não está no documento);
   * ② fuso do EVENTO e janela do MESMO MINUTO local; janela perdida reagenda o calendário;
   * ③ trava de slot compartilhada com o manual; ④ persistência só por `_gravaTorneio`. */
  try {
    const _mont = await _leTorneio(_TX_LEITURA, _ref, tId);
    if (_mont) { _mont.id = tId; t = _mont; }
  } catch (e) { console.warn(`Auto-draw phase: montagem falhou em ${tId}:`, e && e.message); }

  const _fzF = await _fusoDoEvento(t);
  if (!_fzF.tz) {
    console.warn(`[autoDraw phase] ${tId} SEM FUSO — não sorteio: ${_fzF.motivo}`);
    if (typeof t.nextDrawAt === 'number') {
      try { await _ref.update({ nextDrawAt: FieldValue.delete() }); } catch (e) { /* nada */ }
    }
    return;
  }
  const cur = t.currentPhaseIndex || 0;
  const _cfgF = _agenda.cfgDeAgenda((t.phases && t.phases[cur]) || {});
  const owed = _agenda.slotDevido(_cfgF, nowMs, _fzF.tz);
  const _futF = _agenda.proximoSlotFuturo(_cfgF, nowMs, _fzF.tz);
  if (owed == null || !_agenda.mesmoMinuto(nowMs, owed)) {
    const _q = (typeof _futF === 'number') ? _futF : null;
    const _h = (typeof t.nextDrawAt === 'number') ? t.nextDrawAt : null;
    if (_q !== _h) {
      try {
        await _ref.update({ nextDrawAt: _q != null ? _q : FieldValue.delete() });
        if (owed != null) console.log(`Auto-draw phase: ${tId} — janela perdida (${_fzF.tz}); próximo slot ${_q != null ? new Date(_q).toISOString() : '(nenhum)'}`);
      } catch (e) { console.error(`[autoDraw phase] ${tId} ao reagendar:`, e && e.message); }
    }
    return;
  }
  if (_agenda.slotReivindicado(t, owed)) {
    console.log(`Auto-draw phase: skip ${tId} (slot-ja-sorteado) — quem gerou foi o manual`);
    return;
  }
  await _preloadDrawNames(t); // v4.5.85: nomes vivos por uid antes do motor de fase
  /* ⭐ O MOTOR RODA DENTRO DA TRANSAÇÃO, sobre o torneio montado FRESCO. Antes ele rodava
   * sobre uma leitura de fora e gravava com `.update()` seletivo — sem releitura, portanto
   * last-write-wins contra qualquer coisa que tivesse acontecido na quadra no meio. E a
   * trava de slot é reivindicada aqui, na mesma transação que grava a rodada. */
  /* ⛔ INSTANTE ESTÁVEL DA OPERAÇÃO — calculado UMA VEZ, FORA do callback.
   * O Firestore RE-EXECUTA o callback no retry; um `new Date()` lá dentro faria
   * cada tentativa produzir espelho e plano diferentes. */
  const _agoraIsoTx = new Date().toISOString();
  const _outF = await db.runTransaction(async (tx) => {
    const tf = await _leTorneio(tx, _ref, tId);
    if (!tf) return { pulou: 'torneio-sumiu' };
    if (tf.editorDraftV1) return { pulou: 'rascunho-de-configuracao' };
    tf.id = tId;
    const _tAntesF = _antesDoMotor(tf);
    if (tf.status === 'finished') return { pulou: 'finished' };
    if (!_agenda.reivindicarSlot(tf, owed)) return { pulou: 'slot-ja-sorteado' };
    _enrichParticipantsFromProfiles(tf); // v1.3.52: gênero/skill/email por uid
    if (typeof drawWindow._rehydrateEntryNames === 'function') drawWindow._rehydrateEntryNames(tf);
    const ok = drawWindow._phaseGenNextLeagueRound(tf, cur);
    if (!ok) return { pulou: 'gen-falhou-ou-jogadores-insuficientes' };
    const phaseRounds = tf.phaseRounds && tf.phaseRounds[cur] && tf.phaseRounds[cur].rounds;
    const generatedPhaseRound = Array.isArray(phaseRounds) ? phaseRounds[phaseRounds.length - 1] : null;
    const phaseConflict = _duplicatePersonInMatches(generatedPhaseRound && generatedPhaseRound.matches);
    if (phaseConflict) {
      console.error(`[autoDraw phase] ${tId}: mesma pessoa repetida no confronto ${generatedPhaseRound.id || ''}`);
      return { pulou:'confronto-com-participante-duplicado' };
    }
    const _windowCheck = require('./category-window-core').assessGenerated(
      tf, drawWindow && drawWindow._schGradeEstimada, HttpsError);
    if (_windowCheck) {
      if (_windowCheck.error) console.error(`Auto-draw phase: agenda por categoria inválida em ${tId}:`, _windowCheck.error.message);
      return { pulou: _windowCheck.pulou };
    }
    // v3.1.16 (inc 8): a rodada da fase mora em `phaseRounds[cur]`; o dedup por slot é o
    // `lastAutoDrawAt` da própria fase, e a marca canônica é `drawSlotAt` (topo).
    _applyProjectedSchedule(tf);
    tf.phaseRounds[cur].lastAutoDrawAt = owed;
    tf.drawSlotAt = owed;
    tf.lastAutoDrawAt = new Date(owed).toISOString();
    tf.updatedAt = now.toISOString();
    // v4.4.70 FONTE ÚNICA Rei/Rainha: normaliza os grupos antes de gravar (a mesma
    // função canônica vendored que o cliente usa).
    if (drawWindow && typeof drawWindow._foldMonarchGroups === 'function') {
      try { drawWindow._foldMonarchGroups({ phaseRounds: tf.phaseRounds }); } catch (e) { /* best-effort */ }
    }
    _gravaTorneio(tx, _ref, tf, _tAntesF, { agoraIso: _agoraIsoTx });
    return { ok: true, t: tf };
  });
  if (!_outF || !_outF.ok) {
    console.log(`Auto-draw phase: skip ${tId} (${(_outF && _outF.pulou) || 'sem-resultado'})`);
    const _q = (typeof _futF === 'number') ? _futF : null;
    const _h = (typeof t.nextDrawAt === 'number') ? t.nextDrawAt : null;
    if (_q !== _h) {
      try { await _ref.update({ nextDrawAt: _q != null ? _q : FieldValue.delete() }); }
      catch (e) { console.error(`[autoDraw phase] ${tId} ao reagendar após skip:`, e && e.message); }
    }
    return;
  }
  t = _outF.t;
  const _slotRounds = (t.phaseRounds[cur] && t.phaseRounds[cur].rounds) || [];
  const newMax = _slotRounds.reduce((mx, r) => Math.max(mx, (r && r.round) || 1), 0);
  // v4.5.73: carrega uids do slot (resolve nome vivo + casa "meu jogo" por uid).
  const roundMatches = ((_slotRounds.find(r => ((r && r.round) || 1) === newMax) || {}).matches || [])
    .filter(m => !m.isSitOut && !m.isBye)
    .map(m => ({ p1: m.p1 || '', p2: m.p2 || '', label: m.label || '',
      p1Uids: _slotUidsOf(m, 'p1'), p2Uids: _slotUidsOf(m, 'p2') }));
  console.log(`Auto-draw phase: fase ${cur + 1} rodada ${newMax} (${roundMatches.length} jogos) para ${tId}`);

  // Notifica o POOL da fase (subconjunto classificado), por uid. Nome exibido =
  // nome vivo do perfil por uid; "meu jogo" por interseção de uid (não por nome).
  const pool = (t.phaseRounds[cur] && Array.isArray(t.phaseRounds[cur].pool)) ? t.phaseRounds[cur].pool : [];
  const _allUids = new Set();
  roundMatches.forEach(m => { m.p1Uids.forEach(u => _allUids.add(u)); m.p2Uids.forEach(u => _allUids.add(u)); });
  pool.forEach(p => { [p && p.uid, p && p.p1Uid, p && p.p2Uid].forEach(u => { if (u) _allUids.add(String(u)); }); });
  const { profByUid: _profByUid, nameByUid: _nameByUid } = await _loadLiveNames(_allUids);
  const buildMsg = (myUidSet) => {
    const mine = roundMatches.filter(m =>
      m.p1Uids.some(u => myUidSet.has(u)) || m.p2Uids.some(u => myUidSet.has(u)));
    if (!mine.length) return null;
    const gamesText = mine.map((pm, i) => (pm.label || ('Jogo ' + (i + 1))) + ':\n' +
      _sideDisplayName(pm.p1Uids, _nameByUid, pm.p1) + '\nvs\n' +
      _sideDisplayName(pm.p2Uids, _nameByUid, pm.p2)).join('\n\n');
    return '🔄 Nova rodada no torneio ' + (t.name || '') + '!\n\n' + gamesText + (t.venue ? '\n\n📍 ' + t.venue : '');
  };
  // Sandbox/killswitch: SB sorteia na mesma CF, mas não notifica.
  const _sbMuteAuto = (t.testModeEnabled === true || t.isSandbox === true || t.notificationsMuted === true || t.organizerOnly === true);
  const notified = new Set();
  const _mailedToPh = new Set();   // dedup de e-mail desta rodada de fase
  let _mailedPh = 0;
  for (const p of pool) {
    if (_sbMuteAuto) break;
    const uids = [];
    [p && p.uid, p && p.p1Uid, p && p.p2Uid].forEach(u => { if (u) uids.push(String(u)); });
    const message = buildMsg(new Set(uids)) || 'Nova rodada sorteada! Confira seus jogos.';
    for (const uid of uids) {
      if (notified.has(uid)) continue;
      notified.add(uid);
      const profile = _profByUid[uid]; // já carregado no batch acima
      if (!profile) continue;
      // in-app e e-mail são opt-outs independentes (mesma regra do cliente).
      if (profile.notifyPlatform !== false) {
        try {
          await db.collection('users').doc(uid).collection('notifications').add({
            type: 'draw', fromUid: 'system', fromName: 'scoreplace.app', fromPhoto: '',
            tournamentId: tId, tournamentName: t.name || '', message, createdAt: now.toISOString(), read: false
          });
        } catch (e) { console.warn(`Notif phase error uid ${uid}:`, e.message); }
      }
      _mailedPh += await _queueDrawEmail(profile, _drawEmailOpts(t, tId, message), _mailedToPh);
    }
  }
  if (!_sbMuteAuto) console.log(`Auto-draw phase: ${tId} — in-app: ${notified.size} uid(s) | e-mails enfileirados: ${_mailedPh}`);
}

// Notificação de rodada incremental manual/automática: uma única entrega server-side.
async function _notifyIncrementalPhaseRound(t, tId, phaseIdx, nowIso) {
  if (t.testModeEnabled === true || t.organizerOnly === true) return;
  const slot = (t.phaseRounds && t.phaseRounds[phaseIdx]) || {};
  const rounds = slot.rounds || [];
  const maxR = rounds.reduce((mx, r) => Math.max(mx, (r && r.round) || 1), 0);
  const matches = ((rounds.find(r => ((r && r.round) || 1) === maxR) || {}).matches || [])
    .filter(m => m && !m.isSitOut && !m.isBye)
    .map(m => ({ p1: m.p1 || '', p2: m.p2 || '', label: m.label || '', p1Uids: _slotUidsOf(m, 'p1'), p2Uids: _slotUidsOf(m, 'p2') }));
  const pool = Array.isArray(slot.pool) ? slot.pool : [];
  const uids = new Set(); matches.forEach(m => { m.p1Uids.forEach(u => uids.add(u)); m.p2Uids.forEach(u => uids.add(u)); });
  pool.forEach(p => [p && p.uid, p && p.p1Uid, p && p.p2Uid].forEach(u => { if (u) uids.add(String(u)); }));
  const { profByUid, nameByUid } = await _loadLiveNames(uids);
  const mailed = new Set(), notified = new Set();
  for (const p of pool) {
    const mine = [p && p.uid, p && p.p1Uid, p && p.p2Uid].filter(Boolean).map(String);
    const mineSet = new Set(mine);
    const games = matches.filter(m => m.p1Uids.some(u => mineSet.has(u)) || m.p2Uids.some(u => mineSet.has(u)));
    const message = games.length ? ('🔄 Nova rodada no torneio ' + (t.name || '') + '!\n\n' + games.map((m,i) => (m.label || ('Jogo '+(i+1))) + ':\n' + _sideDisplayName(m.p1Uids,nameByUid,m.p1) + '\nvs\n' + _sideDisplayName(m.p2Uids,nameByUid,m.p2)).join('\n\n')) : 'Nova rodada sorteada! Confira seus jogos.';
    for (const uid of mine) {
      if (notified.has(uid)) continue; notified.add(uid);
      const profile=profByUid[uid]; if (!profile) continue;
      if (t.testModeEnabled !== true && !t.isSandbox && !t.notificationsMuted && profile.notifyPlatform !== false) {
        try {
          // ID determinístico: retry da callable não duplica o aviso da mesma rodada.
          await db.collection('users').doc(uid).collection('notifications').doc('phase-round-' + tId + '-' + phaseIdx + '-' + maxR).set({ type:'draw', fromUid:'system', fromName:'scoreplace.app', fromPhoto:'', tournamentId:tId, tournamentName:t.name||'', message, createdAt:nowIso, read:false }, { merge:true });
        } catch (e) { console.warn(`Notif phase manual error uid ${uid}:`, e && e.message); }
      }
      if (t.testModeEnabled !== true && !t.isSandbox && !t.notificationsMuted) await _queueDrawEmail(profile,_drawEmailOpts(t,tId,message),mailed);
    }
  }
}

exports.closePhaseLeagueRound = onCall(async (request) => {
  const uid=request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated','Entre na sua conta.');
  const tId=String((request.data&&request.data.tournamentId)||'').trim();
  const phaseIdx=parseInt(request.data&&request.data.phaseIdx,10); const force=!!(request.data&&request.data.force);
  if (!tId || !Number.isInteger(phaseIdx) || phaseIdx<0) throw new HttpsError('invalid-argument','Torneio e fase são obrigatórios.');
  if (!drawWindow || typeof drawWindow._phaseGenNextLeagueRound!=='function' || typeof drawWindow._phaseRoundRng!=='function') throw _drawFail('internal','Motor de Liga indisponível no servidor.',{tId});
  const ref=db.collection('tournaments').doc(tId), nowMs=Date.now(), nowIso=new Date(nowMs).toISOString();
  // Perfis são uma leitura auxiliar; nunca faça I/O externo dentro de uma transação
  // que o Firestore pode repetir.
  const seed=await ref.get();
  if (seed.exists) await _preloadDrawNames(seed.data());
  const out=await db.runTransaction(async tx=>{
    const t=await _leTorneio(tx,ref,tId); if(!t) throw new HttpsError('not-found','Torneio não encontrado.');
    if (!_isTournamentAdmin(t,uid)) throw _drawFail('permission-denied','Só a organização encerra a rodada.',{tId,uid});
    const slot=(t.phaseRounds&&t.phaseRounds[phaseIdx])||null; if(!slot) return {ok:false,reason:'phase-not-found'};
    const rounds=slot.rounds||[]; const maxR=rounds.reduce((mx,r)=>Math.max(mx,(r&&r.round)||1),0);
    const current=[]; rounds.filter(r=>((r&&r.round)||1)===maxR).forEach(r=>(r.matches||[]).forEach(m=>current.push(m)));
    if (!force && current.some(m=>!m.winner&&!m.isBye&&!m.isSitOut)) return {ok:false,reason:'round-incomplete'};
    const before=_antesDoMotor(t); _enrichParticipantsFromProfiles(t); if (typeof drawWindow._rehydrateEntryNames==='function') drawWindow._rehydrateEntryNames(t);
    const made=drawWindow._phaseGenNextLeagueRound(t,phaseIdx,{ts:nowMs,rnd:drawWindow._phaseRoundRng(tId+':'+phaseIdx+':'+(maxR+1)+':'+nowMs)});
    if(!made) return {ok:false,reason:'round-not-generated'};
    _applyProjectedSchedule(t);
    _gravaTorneio(tx,ref,t,before,{agoraIso:nowIso}); return {ok:true,tournament:t};
  });
  if(out.ok) await _notifyIncrementalPhaseRound(out.tournament,tId,phaseIdx,nowIso);
  return out;
});

// ─── Reconciliador de nextDrawAt (v2.6.74) ──────────────────────────────────
// O autoDraw (acima) consulta por `nextDrawAt` pra ser barato + na hora. Mas:
//  (a) torneios LEGADOS (criados antes deste campo) não têm nextDrawAt → a range
//      query os EXCLUI (Firestore ignora docs com o campo ausente) → nunca seriam
//      sorteados. (b) drift: se algum caminho mutar o agendamento sem recalcular.
// Este reconciliador varre a coleção a cada 30min e grava o nextDrawAt correto
// (via o MESMO _nextOwedDrawMs) onde está ausente/desatualizado — backfill + cura.
// NÃO sorteia (isso é só do autoDraw) → zero risco de disparo duplo. Custo: 48
// varreduras/dia (barato), escrevendo só quando o valor muda.
// ─── A FILA DE ESPERA FORMA GRUPO SOZINHA (v1.7.61) ─────────────────────────
// PEDIDO DO DONO (07/ago/2026): _"automatize esse motor de criar novo grupo respeitando a
// proporção estipulada pelo organizador e garanta que na próxima vez que acumular o
// necessário isso aconteça automaticamente pelo motor sem eu precisar ficar dando prompts"_.
//
// MEDIDO — por que virou prompt: o único gatilho da integração tardia é do CLIENTE
// (`_triggerLateIntegration`, bracket.js), roda **só quando o ORGANIZADOR abre a chave**
// (`if (isOrg && …)`) e ainda é filtrado por uma assinatura em memória. No Confra a CF
// `integrateLateEntries` foi chamada pela última vez em 06/ago 15:05 UTC, quando a fila
// tinha 3 pessoas; ela chegou a 4 às 18:19 UTC e NADA rodou depois — a formação ficou
// esperando alguém abrir uma tela. Automação que depende de um humano abrir tela não é
// automação.
//
// Aqui a varredura que JÁ existe (a cada 30 min, e que já lê todos os torneios pro
// nextDrawAt) passa a fechar os grupos que a fila permitir. Custo ~zero: é o mesmo doc já
// carregado. Só toca torneio que precisa: Liga em Rei/Rainha, fase 0, com fila não-vazia.
// A decisão de FORMAR continua inteira no motor vendorado — aqui só há o disparo e a
// persistência, iguais às da callable `integrateLateEntries` (txn + write-boundary).
// TODO GRUPO NOVO AVISA OS ENVOLVIDOS (ordem do dono, 07/ago/2026: _"toda vez que criar
// grupo novo precisa disparar notificação para os envolvidos"_).
//
// Antes disto o único aviso de grupo formado era um TOAST do cliente — quem não estava com
// a tela aberta não sabia de nada. E com a formação passando pro servidor não haveria nem
// toast: a pessoa ganhava 3 jogos e ninguém contava.
//
// Usa os MESMOS canais do sorteio automático, não um paralelo: in-app em
// `users/{uid}/notifications` + fila `notif_email_queue` (que o flushNotifEmailDigest
// consolida). in-app e e-mail são opt-outs INDEPENDENTES — quem desligou o sininho
// continua querendo o e-mail —, então o e-mail fica FORA do gate de notifyPlatform.
// Nível `fundamental`: é o mesmo peso de um sorteio, chega até a quem só quer o essencial.
// A mensagem é PERSONALIZADA: cada um lê "você" e os nomes dos outros três.
async function _avisarGrupoFormado(tId, tName, novos, profiles) {
  if (!Array.isArray(novos) || !novos.length) return 0;
  const current = await db.collection('tournaments').doc(String(tId)).get();
  if (!current.exists || (current.data() || {}).testModeEnabled === true) return 0;
  const prof = profiles || {};
  const nomeDe = (uid, fallback) => {
    const d = prof[uid];
    return (d && (d.displayName || d.name)) || fallback || '';
  };
  const agora = new Date().toISOString();
  const avisados = new Set(), mailedTo = new Set();
  let inApp = 0, mails = 0;
  for (const g of novos) {
    const uids = (g.uids || []).filter(Boolean);
    for (let i = 0; i < uids.length; i++) {
      const uid = String(uids[i]);
      if (avisados.has(uid)) continue;
      avisados.add(uid);
      const perfil = prof[uid];
      if (!perfil) continue;
      // os outros três, pelo UID e na ordem do grupo; o nome gravado só como reserva
      const outros = [];
      uids.forEach((u, j) => {
        if (j === i) return;
        const n = nomeDe(u, (g.players || [])[j]);
        if (n) outros.push(n);
      });
      const comQuem = outros.length === 3
        ? outros[0] + ', ' + outros[1] + ' e ' + outros[2]
        : outros.join(', ');
      const message = 'Saiu da lista de espera: você está no ' + (g.name || 'novo grupo') +
        (comQuem ? ' com ' + comQuem : '') + '. São 3 jogos, em duplas rotativas.';
      if (perfil.notifyPlatform !== false) {
        try {
          await db.collection('users').doc(uid).collection('notifications').add({
            type: 'draw', fromUid: 'system', fromName: 'scoreplace.app', fromPhoto: '',
            tournamentId: tId, tournamentName: tName || '', message, createdAt: agora, read: false
          });
          inApp++;
        } catch (e) { console.warn(`[espera→grupo] notif in-app falhou uid ${uid}:`, e && e.message); }
      }
      mails += await _queueDrawEmail(perfil, _drawEmailOpts({ name: tName }, tId, message), mailedTo);
    }
  }
  console.log(`[espera→grupo] avisos: ${inApp} in-app, ${mails} e-mail(s) enfileirado(s)`);
  return inApp;
}

async function _formarGruposDaEspera(doc) {
  const t0 = doc.data();
  if (!drawWindow || typeof integrateLateFn !== 'function') return 0;
  // A fila de espera é uma operação da FASE atual. Consultar o rótulo histórico
  // do torneio fazia uma classificatória canônica Rei/Rainha ser ignorada quando
  // o topo descrevia o torneio inteiro (por exemplo, "Grupos + Eliminatórias").
  // Sem phases[] os helpers preservam exatamente o contrato legado: Liga +
  // ligaRoundFormat. Esta rotina ainda atende só a fase 0 porque as fases
  // posteriores usam `phaseRounds`, não `rounds`/`monarchGroups` deste fluxo.
  const _rotativa = drawWindow._faseCorrenteUsaEntradasRotativas
    ? drawWindow._faseCorrenteUsaEntradasRotativas(t0)
    : (drawWindow._isLigaFormat ? drawWindow._isLigaFormat(t0) : (t0.format === 'Liga' || t0.format === 'Ranking'));
  const _reiRainha = drawWindow._motorDaFaseUsaReiRainha
    ? drawWindow._motorDaFaseUsaReiRainha(t0)
    : t0.ligaRoundFormat === 'rei_rainha';
  if (!_rotativa || !_reiRainha) return 0;
  if ((t0.currentPhaseIndex || 0) !== 0) return 0;
  if (t0.status === 'finished' || t0.status === 'closed') return 0;
  const _fila = (Array.isArray(t0.standbyParticipants) ? t0.standbyParticipants.length : 0) +
                (Array.isArray(t0.waitlist) ? t0.waitlist.length : 0);
  const canonical = !!t0.canonicalRegistrationMigration?.fingerprint;
  if (!canonical && _fila < 4) return 0;   // em canônico, a espera mora nos registrations
  if (canonical) {
    // O agendador varre todos os torneios a cada 30 minutos. Uma consulta curta
    // evita remontar todos os jogos/grupos de torneios sem quatro pessoas à
    // espera; a transação abaixo relê a fonte inteira antes de decidir.
    try {
      const waiting = await doc.ref.collection('registrations').where('status', '==', 'waitlisted').limit(4).get();
      if (waiting.size < 4) return 0;
    } catch (error) {
      console.error(`[espera→grupo] ${doc.id}: consulta canônica falhou:`, error && error.message);
      return 0;
    }
  }

  // nome VIVO e gênero por uid ANTES do motor: a entrada da espera é strippada (só uid),
  // e sem isto o gênero não resolve e a proporção travada recusa todo mundo.
  const preloaded = !canonical ? await _preloadDrawNames(t0) : null;
  try {
    /* ⛔ INSTANTE ESTÁVEL DA OPERAÇÃO — calculado UMA VEZ, FORA do callback.
     * O Firestore RE-EXECUTA o callback no retry; um `new Date()` lá dentro faria
     * cada tentativa produzir espelho e plano diferentes. */
    const _agoraIsoTx = new Date().toISOString();
    const res = await db.runTransaction(async (tx) => {
      // A query da varredura traz só o documento de configuração. Para torneio dividido,
      // grupos e jogos vivem nas subcoleções: montar aqui é obrigatório antes de deixar o
      // motor alterar a fila, senão a gravação posterior não tem como comparar/escrever
      // as partes canônicas. É o mesmo caminho de drawRound/integrateLateEntries.
      const t = await _leTorneio(tx, doc.ref, doc.id, null, canonical);
      if (!t) return { changed: false };
      if (t.externalOfficialDraw) return { changed: false };
      const names = canonical ? await _preloadDrawNames(t, tx) : null;
      const integrate = () => {
      const _tAntes = _antesDoMotor(t);
      _hidrataGrupos(t, 'formarGruposDaEspera', doc.id);
      _enrichParticipantsFromProfiles(t);
      // nomes dos grupos ANTES, pra saber depois quais nasceram agora (e avisar só eles)
      const antes = new Set();
      (t.rounds || []).forEach((r) => (r.monarchGroups || []).forEach((g) => { if (g && g.name) antes.add(g.name); }));
      const r = integrateLateFn(t, { agora: _agoraIsoTx });
      if (!r || !r.ok || !r.changed) return { changed: false };
      const novos = [];
      (t.rounds || []).forEach((rr) => (rr.monarchGroups || []).forEach((g) => {
        if (g && g.name && !antes.has(g.name)) {
          novos.push({ name: g.name, players: (g.players || []).slice(), uids: (g.playersUids || []).slice() });
        }
      }));
      // `_gravaTorneio` preserva o marcador e grava apenas os registros que mudaram em
      // cada subcoleção. Nunca usar `tx.set` direto: ele recolocaria os pesados no doc ou
      // descartaria mudanças de grupos/jogos ao formar a espera.
      const promoted = _promoteCanonicalLateEntries(tx, doc.ref, _tAntes, t, _agoraIsoTx);
      _gravaTorneio(tx, doc.ref, t, _tAntes, { agoraIso: _agoraIsoTx });
      if (canonical && r.monarch > 0 && t._canonicalLateSource?.eligible.length && !promoted.length) {
        throw new HttpsError('failed-precondition', 'Grupo tardio sem inscrição canônica comprovada.');
      }
      return { changed: true, monarch: r.monarch || 0, wlClean: r.wlClean || 0,
        novos: novos, nome: t.name || '', noticeProfiles: (names || preloaded || {}).profByUid || {} };
      };
      return names ? drawWindow._spRodaComNomes(names.nameByUid, names.profByUid, integrate) : integrate();
    });
    if (res.changed) {
      console.log(`[espera→grupo] ${doc.id}: ${res.monarch} grupo(s) formado(s) da lista de espera`);
      await _avisarGrupoFormado(doc.id, res.nome, res.novos || [], res.noticeProfiles);
      return res.monarch || 0;
    }
  } catch (e) {
    // Best-effort POR TORNEIO: um doc problemático não pode derrubar a varredura inteira.
    console.error(`[espera→grupo] ${doc.id} falhou:`, (e && e.message) || e);
  }
  return 0;
}

exports.autoDrawReconcile = onSchedule('every 30 minutes', async (event) => {
  const now = Date.now();
  let scanned = 0, fixed = 0, gruposDaEspera = 0;
  if (!drawWindow || typeof drawWindow._nextOwedDrawMs !== 'function') {
    console.error('[autoDrawReconcile] _nextOwedDrawMs indisponível — abortando');
    return;
  }
  const snap = await db.collection('tournaments').get();
  let semFuso = 0;
  for (const doc of snap.docs) {
    scanned++;
    const t = doc.data();
    if (t.editorDraftV1) {
      if (t.nextDrawAt != null) await doc.ref.update({ nextDrawAt:FieldValue.delete() });
      continue;
    }
    if (t.externalOfficialDraw) continue;
    if (_rehearsal.enrollmentFrozen(t)) continue;
    /* ── L6.R1 · A MESMA DECISÃO CANÔNICA DO `autoDraw` ────────────────────────────────
     * ⛔ Este reconciliador JAMAIS pode recolocar no banco um `nextDrawAt` já vencido: era
     * assim que o documento ficava preso na consulta do cron pra sempre. `_nextOwedDrawMs`
     * segue decidindo SE há sorteio previsto (formato, manual, temporada, fase); o QUANDO
     * vem do calendário no FUSO DO EVENTO, e nunca do passado. Sem fuso seguro o campo sai
     * — e sai CONTADO, pra o diagnóstico existir sem virar uma linha por minuto. */
    let want = null;
    try {
      const owed = drawWindow._nextOwedDrawMs(t, now);
      if (typeof owed === 'number') {
        const fz = await _fusoDoEvento(t);
        if (!fz.tz) { semFuso++; }
        else {
          const inc = !!(drawWindow._isIncrementalLigaPhase && drawWindow._isIncrementalLigaPhase(t));
          const cur = t.currentPhaseIndex || 0;
          const agendaAtual = _agendaDaFaseAtual(t);
          const fonte = inc ? ((t.phases && t.phases[cur]) || {}) : (agendaAtual && agendaAtual.schedule);
          const q = fonte ? _agenda.agendamentoCanonico(_agenda.cfgDeAgenda(fonte), t, now, fz.tz) : null;
          if (typeof q === 'number') want = q;
        }
      }
    } catch (e) { /* doc malformado: trata como sem sorteio devido */ }
    const have = (typeof t.nextDrawAt === 'number') ? t.nextDrawAt : null;
    if (want !== have) {
      try {
        await doc.ref.update({ nextDrawAt: want != null ? want : FieldValue.delete() },
          { lastUpdateTime: doc.updateTime });
        fixed++;
      } catch (e) { console.error(`[autoDrawReconcile] falha ao atualizar ${doc.id}:`, e && e.message); continue; }
    }
    // …e, no mesmo doc já carregado, fecha os grupos que a lista de espera permitir.
    gruposDaEspera += await _formarGruposDaEspera(doc);
  }
  console.log(`[autoDrawReconcile] ${scanned} torneios varridos, ${fixed} nextDrawAt atualizados, ` +
    `${gruposDaEspera} grupo(s) formado(s) da lista de espera` +
    (semFuso ? `, ${semFuso} SEM FUSO resolvível (fora da agenda automática — o organizador ainda sorteia na mão)` : ''));
});

// ─── Push Notifications via FCM ─────────────────────────────────────────────
exports.sendPushNotification = onDocumentCreated('users/{userId}/notifications/{notifId}', async (event) => {
  const snap = event.data;
  if (!snap) return;

  const userId = event.params.userId;
  const notifData = snap.data();
  if (notifData && notifData.tournamentId) {
    const tournamentSnap = await db.collection('tournaments').doc(String(notifData.tournamentId)).get();
    const tournament = tournamentSnap.exists ? (tournamentSnap.data() || {}) : {};
    if (tournament.testModeEnabled === true) return;
    if (tournament.organizerOnly === true && !_isTournamentAdmin(tournament, userId)) return;
  }

  const userDoc = await db.collection('users').doc(userId).get();
  if (!userDoc.exists) return;

  const userData = userDoc.data();
  const fcmToken = userData.fcmToken;
  if (!fcmToken) return;

  // ⚠️ CONTRATO DATA-ONLY (NÃO REGREDIR) — ver memória notificacoes-dedup.
  // A mensagem NÃO pode conter NENHUM payload `notification` (nem top-level,
  // nem `webpush.notification`). Se contiver, o navegador exibe uma cópia
  // AUTOMÁTICA *além* da que o `sw.js onBackgroundMessage` já mostra via
  // showNotification → notificação DUPLICADA (chega 2x). Histórico: corrigido
  // em v2.1.92, regrediu quando este codebase (functions-autodraw) foi
  // re-deployado por cima do fix isolado, e voltou a duplicar em produção.
  // Tudo (title/body/link/type/tournamentId/tag) vai em `data` e o sw.js
  // renderiza a partir de `payload.data`. `tag` estável (inclui notifId) faz
  // entregas repetidas do MESMO doc (at-least-once do onCreate) colapsarem.
  const link = notifData.tournamentId
    ? `https://scoreplace.app/#tournaments/${notifData.tournamentId}`
    : 'https://scoreplace.app/#notifications';
  const tag = 'scoreplace|' + String(notifData.type || '') + '|' +
    String(notifData.tournamentId || '') + '|' + String(event.params.notifId || '');
  const message = {
    token: fcmToken,
    data: {
      title: notifData.tournamentName || 'scoreplace.app',
      body: notifData.message || 'Você tem uma nova notificação.',
      link: link,
      type: String(notifData.type || ''),
      tournamentId: String(notifData.tournamentId || ''),
      tag: tag
    },
    webpush: {
      fcmOptions: { link: link }
    }
  };

  // ⚠️ TOKENS NATIVOS (Capacitor iOS/Android) — exceção AO contrato data-only.
  // O contrato data-only acima existe SÓ por causa da WEB (o navegador exibe uma
  // cópia automática do payload `notification` além da que o sw.js mostra → 2x).
  // No app NATIVO não há sw.js: data-only NÃO gera notificação na bandeja em
  // background/killed (o SO não auto-exibe sem `notification`). Por isso, e SÓ
  // pros tokens nativos (fcmTokenPlatform começa com 'native-'; a web grava
  // 'web' ou nada → nunca entra aqui → segue data-only intocada), adicionamos o
  // payload `notification`. Validado no emulador Android (v4.3.29-beta): com
  // notification+data, background → bandeja do SO, foreground → toast in-app
  // (o plugin não auto-exibe em foreground; iOS usa presentationOptions:[]).
  const _isNativeToken = String(userData.fcmTokenPlatform || '').indexOf('native') === 0;
  if (_isNativeToken) {
    message.notification = {
      title: notifData.tournamentName || 'scoreplace.app',
      body: notifData.message || 'Você tem uma nova notificação.'
    };
    // Android: colapsa entregas do mesmo doc pelo tag; o tap abre via data.link
    // (o app trata notificationActionPerformed → navega pro #tournaments/<id>).
    message.android = { collapseKey: tag, notification: { tag: tag } };
  }

  try {
    await getMessaging().send(message);
    console.log(`Push sent to ${userId}`);
  } catch (err) {
    console.warn(`Push failed for ${userId}:`, err.message);
    if (err.code === 'messaging/invalid-registration-token' ||
        err.code === 'messaging/registration-token-not-registered') {
      await db.collection('users').doc(userId).update({ fcmToken: require('firebase-admin/firestore').FieldValue.delete() });
    }
  }
});


// ══════════════════════════════════════════════════════════════════════════════
// ⭐ RESUMO DO TORNEIO — o documento leve que a TELA INICIAL lê, sempre em dia
//
// DESENHO (ordem do dono, 25/ago/2026): _"na dashboard precisamos da versão
// reduzida sempre e clicando no torneio traz os detalhes. esse sempre foi o
// desenho."_ A implementação tinha derivado: a tela inicial baixava o documento
// INTEIRO de cada torneio (chave, inscritos, placares, histórico) pra desenhar um
// cartão. MEDIDO na base real: 420 KB → 44 KB (89,6% menor).
//
// ⛔ POR QUE ESTA FUNÇÃO MORA NO CODEBASE DO AUTODRAW, e não no principal:
// é AQUI que existe o shim com o código REAL da tela (`draw-core.js` monta o
// `window` e carrega o vendor). Os números do cartão — competidores, espera,
// progresso — saem das MESMAS funções que o app usa
// (`_countCompetitors`, `_waitlistPeopleCount`, `_getTournamentProgress`).
// MEDIDO em 25/ago/2026: uma reimplementação minha divergia em 10 dos 28 torneios
// da base real (Confra 143 contra 146 competidores; "Misto FUTVOLEI" 0/7 contra
// 12/19 de progresso). Número errado no cartão é pior que cartão lento.
// Com os helpers do app: 28 de 28 batem exatamente.
//
// ⚠️ EM TEMPO REAL, e sem escrever à toa: o gatilho é `onDocumentWritten`, então o
// resumo acompanha qualquer mudança no ato — mas `summaryMudou` compara o resumo
// ANTES e DEPOIS e só grava quando muda algo que o cartão mostra. Sem isso, um
// torneio ao vivo geraria uma escrita de resumo a cada ponto marcado.
// ⛔ O resumo é DERIVADO, nunca fonte da verdade: é regenerado INTEIRO a cada
// mudança relevante, então qualquer divergência se corrige na escrita seguinte.
// ══════════════════════════════════════════════════════════════════════════════
const _summaryReconcile = require('./tournament-summary-reconcile');
const _REQUIRES_FULL_READ_WRITER = true; // leitor publicado antes deste release
const _SUMMARY_TRANSIENT_CODES = new Set(['aborted', 'unavailable', 'deadline-exceeded',
  'internal', 'resource-exhausted', '10', '14', '4', '8']);
function _summaryTransient(error) {
  return !!(error && _SUMMARY_TRANSIENT_CODES.has(String(error.code || '')));
}
function _matchPayload(snapshot) {
  if (!snapshot || !snapshot.exists) return null;
  const data = snapshot.data() || {};
  return data.jogo && typeof data.jogo === 'object' ? data.jogo : data;
}
function _summarySourceChanged(collection, event) {
  const before = event.data && event.data.before;
  const after = event.data && event.data.after;
  const b = before && before.exists ? before.data() : null;
  const a = after && after.exists ? after.data() : null;
  if (collection === 'matches') return _summaryReconcile.matchAffectsSummary(_matchPayload(before), _matchPayload(after));
  if (collection === 'inscritos') return JSON.stringify(b && b.item || null) !== JSON.stringify(a && a.item || null);
  if (collection === 'registrations') return JSON.stringify(b) !== JSON.stringify(a);
  return !!(b || a); // grupos físicos existem apenas em alguns torneios legados
}
async function _markSummaryFullRead(id, cause) {
  if (!_REQUIRES_FULL_READ_WRITER) return;
  const db = getFirestore();
  const result = await db.runTransaction(async (tx) => {
    return _summaryReconcile.markRequiresFullRead({ tx, db, tournamentId: id, rehearsal: _rehearsal,
      summaryCore: _tourSummary, helpers: _tourSummary.helpersDe(drawWindow) });
  });
  console.error('[tournamentSummary] excedeu teto de leitura; fallback canônico:',
    id, result.action, cause && cause.message);
}
async function _reconcileTournamentSummary(event, id) {
  const db = getFirestore();
  const H = _tourSummary.helpersDe(drawWindow);
  _tourSummary.validarHelpers(H);
  try {
    return await _summaryReconcile.reconcile({
      db, tournamentId: id, split: _tSplit, summaryCore: _tourSummary, helpers: H,
      eventTime: event && event.time, rehearsal: _rehearsal,
      eventBefore: event && event.data && event.data.before && event.data.before.exists ? event.data.before.data() : null,
      eventAfter: event && event.data && event.data.after && event.data.after.exists ? event.data.after.data() : null
    });
  } catch (error) {
    if (error && error.code === 'SUMMARY_READ_BUDGET') {
      await _markSummaryFullRead(id, error);
      return { action: 'requires-full-read' };
    }
    console.error('[tournamentSummary] falhou', id, error);
    if (_summaryTransient(error)) throw error;
    return { action: 'failed' };
  }
}

exports.tournamentSummary = onDocumentWritten(
  { document: 'tournaments/{tournamentId}', region: 'us-central1', memory: '512MiB', timeoutSeconds: 120, retry: true },
  async (event) => {
    const id = String(event.params && event.params.tournamentId || '');
    if (!id) return;
    const before = event.data && event.data.before && event.data.before.exists ? event.data.before.data() : null;
    const after = event.data && event.data.after && event.data.after.exists ? event.data.after.data() : null;
    const fingerprinted = !!((before && before.canonicalRegistrationMigration && before.canonicalRegistrationMigration.fingerprint) ||
      (after && after.canonicalRegistrationMigration && after.canonicalRegistrationMigration.fingerprint));
    const rootRosterChanged = fingerprinted && _tourSummary.summaryRootBucketsMudaram(before, after);
    if (before && after && before.testModeEnabled === after.testModeEnabled && after.testModeEnabled !== true &&
        !_tourSummary.summaryMudou(before, after, id, _tourSummary.helpersDe(drawWindow)) &&
        JSON.stringify(before.canonicalRegistrationMigration || null) === JSON.stringify(after.canonicalRegistrationMigration || null) &&
        !rootRosterChanged) return;
    return _reconcileTournamentSummary(event, id);
  }
);

exports.tournamentSummaryMatch = onDocumentWritten(
  { document: 'tournaments/{tournamentId}/matches/{matchId}', region: 'us-central1', memory: '512MiB', timeoutSeconds: 120, retry: true },
  async (event) => {
    const id = String(event.params && event.params.tournamentId || '');
    if (id && _summarySourceChanged('matches', event)) return _reconcileTournamentSummary(event, id);
  }
);
exports.tournamentSummaryParticipant = onDocumentWritten(
  { document: 'tournaments/{tournamentId}/inscritos/{participantId}', region: 'us-central1', memory: '512MiB', timeoutSeconds: 120, retry: true },
  async (event) => {
    const id = String(event.params && event.params.tournamentId || '');
    if (id && _summarySourceChanged('inscritos', event)) return _reconcileTournamentSummary(event, id);
  }
);
exports.tournamentSummaryRegistration = onDocumentWritten(
  { document: 'tournaments/{tournamentId}/registrations/{registrationId}', region: 'us-central1', memory: '512MiB', timeoutSeconds: 120, retry: true },
  async (event) => {
    const id = String(event.params && event.params.tournamentId || '');
    if (id && _summarySourceChanged('registrations', event)) return _reconcileTournamentSummary(event, id);
  }
);
exports.tournamentSummaryLegacyGroup = onDocumentWritten(
  { document: 'tournaments/{tournamentId}/grupos/{groupId}', region: 'us-central1', memory: '512MiB', timeoutSeconds: 120, retry: true },
  async (event) => {
    const id = String(event.params && event.params.tournamentId || '');
    if (id && _summarySourceChanged('grupos', event)) return _reconcileTournamentSummary(event, id);
  }
);

// ══ ⭐ ESPELHO PRO BANCO NOVO (2.0.89) ═══════════════════════════════════════
// Ordem do dono: "cria o banco novo, lê o banco atual, grava no banco novo e refaz as
// ligações para gravarem também no banco novo… nada da Confra pode mudar no que as
// pessoas veem e como ela funciona".
//
// ⭐ POR QUE UM GATILHO, E NÃO ESCRITA DUPLA NO CLIENTE:
// o torneio é gravado por MUITOS caminhos — inscrição, sorteio, placar, W.O., lista
// de espera — alguns em TRANSAÇÃO, alguns por Cloud Function. Interceptar um por um é
// exatamente onde uma migração quebra: basta esquecer um e o banco novo diverge em
// silêncio. O gatilho vê TODA escrita, venha de onde vier, e **nenhuma linha do
// cliente muda** — então inscrição, sorteio, placar, W.O., ativo/inativo, espera e
// classificação congelada seguem no caminho de sempre, byte por byte.
//
// ⛔ O banco velho continua sendo a VERDADE. Isto aqui só ESPELHA. Trocar a leitura é
// uma decisão separada, depois de o conferidor ficar verde por dias.
//
// Idempotente e incremental: grava só o que mudou e apaga o que deixou de existir —
// um torneio ao vivo escreve muito, e reescrever 112 jogos a cada ponto seria trocar
// um problema de custo por outro.
// ⛔ COMPARA O DOCUMENTO ANTES × DEPOIS — NÃO LÊ O ESPELHO.
// A 1ª versão desta função fazia `col.get()` pra saber o que mudou. No Confra isso
// seriam ~456 LEITURAS por lançamento de placar (112 jogos + 144 inscritos + 200
// eventos), num torneio ao vivo que escreve o dia inteiro. Seria trocar um problema
// de peso por um de custo. O gatilho JÁ RECEBE o antes e o depois: o diff sai daí,
// de graça, e só as linhas que mudaram de fato são gravadas.
function _diffEspelho(antes, depois, chaveDe) {
  const mapa = (lista) => {
    const m = new Map();
    (lista || []).forEach((it) => m.set(String(chaveDe(it)), it));
    return m;
  };
  const A = mapa(antes), D = mapa(depois);
  const gravar = [], apagar = [];
  D.forEach((item, k) => {
    const a = A.get(k);
    if (!a || JSON.stringify(a) !== JSON.stringify(item)) gravar.push({ k, item });
  });
  A.forEach((_, k) => { if (!D.has(k)) apagar.push(k); });
  return { gravar, apagar };
}

/* `soDeixaCrescer`: o espelho ACRESCENTA e nunca apaga. É o modo certo pro HISTÓRICO,
 * que é um log de auditoria — linha escrita não some, e o documento pode ser podado sem
 * que o espelho perca o que foi podado (é justamente pra isso que a poda existe).
 * ⛔ NÃO usar em `matches`/`participants`: lá o desaparecimento é informação real (jogo
 * removido, inscrito que saiu) e não apagar deixaria fantasma na tela. */
async function _espelhaColecao(db, id, nome, antes, depois, chaveDe, soDeixaCrescer) {
  const d0 = _diffEspelho(antes, depois, chaveDe);
  const gravar = d0.gravar;
  const apagar = soDeixaCrescer ? [] : d0.apagar;
  if (!gravar.length && !apagar.length) return { gravados: 0, apagados: 0, total: (depois || []).length };
  const col = db.collection('tournaments').doc(id).collection(nome);
  let lote = db.batch(), n = 0;
  const solta = async () => { if (n) { await lote.commit(); lote = db.batch(); n = 0; } };
  for (const g of gravar) { lote.set(col.doc(g.k), g.item); if (++n >= 400) await solta(); }
  for (const k of apagar) { lote.delete(col.doc(k)); if (++n >= 400) await solta(); }
  await solta();
  return { gravados: gravar.length, apagados: apagar.length, total: (depois || []).length };
}

exports.tournamentMirror = onDocumentWritten(
  { document: 'tournaments/{tournamentId}', region: 'us-central1', memory: '512MiB', timeoutSeconds: 300 },
  async (event) => {
    const id = event.params && event.params.tournamentId;
    try {
      const db = getFirestore();
      const depois = (event.data && event.data.after && event.data.after.exists) ? event.data.after.data() : null;
      if (await _rehearsalRootEventBlocked(event, id)) return;

      // torneio apagado ⇒ o espelho some junto (senão sobra fantasma no banco novo)
      if (!depois) {
        // ⭐ `resultQueue` entra aqui e NÃO na lista do cliente: ele pode CRIAR intenção
        // (é o ponto da fila) mas a regra nega `delete` — o item é recibo do que a pessoa
        // mandou. Quem pode apagar é quem tem admin SDK. Quem limpa é decidido por quem
        // pode APAGAR, não por quem pode escrever.
        // ⚠️ pelo NOME DA COLEÇÃO, não da parte — senão a limpeza deixaria `inscritos`
        // órfão e apagaria `participants`, que é de outro dono.
        /* ⛔ A LISTA MANDA, E A LISTA NÃO É MINHA. Era escrita à mão aqui, e à mão ela
         * esqueceu QUATRO: `grupos`, `checkedIn`, `woLog` e `woClaims` nunca eram varridos —
         * apagar um torneio dividido deixava as quatro vivas e sem dono, que é o mesmo
         * estrago dos 151 `results` órfãos de 01/ago. Agora sai de `_tSplit` (PESADOS,
         * traduzidos por `colecaoDaParte` — senão limpa `participants` e deixa `inscritos`),
         * mais as que não são "parte": `matches`, `grupos`, a fila do placar e as duas do
         * avanço e o registro canônico, que nasceram com `read, write: if false` e
         * portanto SÓ o servidor apaga. */
        const _partes = (_tSplit && Array.isArray(_tSplit.PESADOS))
          ? _tSplit.PESADOS.map((n) => (typeof _tSplit.colecaoDaParte === 'function' ? _tSplit.colecaoDaParte(n) : n))
          : ['inscritos', 'history', 'opponentHistory', 'checkedIn', 'woClaims', 'woLog', 'categoryNotifications'];
        const _limpar = _partes.concat(['matches', 'grupos', 'resultQueue', 'advanceReceipts', 'outbox', 'registrations'])
          .filter((n, idx, a) => n && a.indexOf(n) === idx);
        for (const nome of _limpar) {
          const col = db.collection('tournaments').doc(id).collection(nome);
          const snap = await col.get();
          let lote = db.batch(), n = 0;
          for (const d of snap.docs) { lote.delete(d.ref); if (++n >= 400) { await lote.commit(); lote = db.batch(); n = 0; } }
          if (n) await lote.commit();
        }
        return;
      }

      const antes = (event.data && event.data.before && event.data.before.exists) ? event.data.before.data() : null;
      /* ⛔⛔ TORNEIO JÁ DIVIDIDO: O ESPELHO NÃO ENCOSTA NOS JOGOS.
       * Este gatilho deriva do DOCUMENTO. Quando os jogos saem dele (`_semPesados`), o doc
       * passa a ter `rounds` com `matches` vazio — e `_espelhaColecao` veria "nenhum jogo
       * agora" e APAGARIA a subcoleção inteira. Que é justamente onde os jogos passaram a
       * viver: o espelho deixa de ser cópia e vira a fonte VIVA, escrita pelas CFs.
       * Seria o gatilho apagando o dado de verdade por achar que estava limpando cópia. */
      /* ⛔ E VALE PRA QUALQUER PARTE QUE TENHA SAÍDO, não só os jogos.
       * Eu tinha travado só `matches` — e o ENSAIO pegou o resto antes de produção: ao
       * dividir também os INSCRITOS, o gatilho viu o documento com `participants: []`,
       * concluiu "não há mais ninguém" e APAGOU a subcoleção inteira. O elenco sumia.
       * Mesmo estrago, campo diferente, e eu tinha acabado de escrever o aviso pro outro.
       * ⇒ A trava passa a ser derivada da LISTA CANÔNICA, não de um marcador legado nem de
       * uma lista escrita aqui. */
      /* ⛔ ESPELHO NÃO TRATA AUSÊNCIA DO MARCADOR COMO TORNEIO INTEIRO. As partes
       * canônicas seguem fora; espelhá-las do documento magro apagaria a fonte viva.
       * [[project_torneio_nasce_dividido]] */
      const _pulados = _tSplit.partesDe(depois);
      /* ⛔ `_pula` NASCE COLADO NO MARCADOR — e não lá embaixo, junto do primeiro espelho.
       * Ele estava declarado DEPOIS do alerta de `playerUids` que o consulta. `const` tem
       * zona morta: no caso EXATO que o alerta existe pra denunciar (jogos jogáveis sem
       * uid), a condição lançava ReferenceError e o gatilho MORRIA ali — matches, inscritos
       * e history não eram espelhados, e o alerta nunca chegava ao log. O aviso derrubava
       * o espelho justamente quando tinha algo a avisar.
       * ⛔ E `_pulados` não tinha declaração NESTA função: a `let` estava perdida dentro de
       * `tournamentSummary`, onde ninguém a lê. Sem `use strict` isso virava uma GLOBAL
       * implícita, viva entre invocações no mesmo contêiner quente. Agora nasce aqui, junto
       * de quem a usa. ⭐ A regra: quem decide sobre `_pulados` nasce colado nele. */
      const _pula = (nome) => _pulados.indexOf(nome) !== -1;
      const pDepois = _tSplit.dividir(depois);
      if (!pDepois) return;
      // ⚠️ Sem `antes` (torneio novo, ou 1ª passada) o diff grava TUDO — que é o
      // certo: espelho vazio precisa nascer inteiro.
      const pAntes = antes ? _tSplit.dividir(antes) : { matches: [], participants: [], history: [] };

      /* ⛔ `playerUids` NÃO PODE FALTAR EM SILÊNCIO (Fase 2b).
       * É ele que sustenta a regra "só quem joga ESTE jogo escreve" — sem o campo, o
       * participante leva permission-denied e o jogo só anda pelo organizador. A derivação
       * vem de `window._matchPlayerUids` (vendor/bracket-logic, carregado pelo draw-core
       * no topo deste arquivo) — e esse require está num try/catch que SEGUE em frente se
       * falhar. Ou seja: dá pra espelhar 115 jogos sem o campo e não perceber.
       * Aqui a ausência vira LINHA DE LOG. Hoje (25/ago) três defeitos custaram caro
       * justamente por falharem sem deixar rastro. */
      const _comUid = pDepois.matches.filter((m) => Array.isArray(m.playerUids) && m.playerUids.length).length;
      const _jogaveis = pDepois.matches.filter((m) => {
        const j = m && m.jogo;
        return j && !j.isBye && !j.isSitOut && j.p1 && j.p2 && j.p1 !== 'BYE' && j.p2 !== 'BYE' && j.p1 !== 'TBD';
      }).length;
      if (_jogaveis && !_comUid && !_pula('matches')) {
        console.error('[tournamentMirror]', id, '⛔ NENHUM jogo com playerUids em', _jogaveis,
          'jogáveis — a derivação não carregou (vendor/bracket-logic). A escrita por jogador fica NEGADA.');
      }

      const r1 = _pula('matches')
        ? { gravados: 0, apagados: 0, total: 0 }
        : await _espelhaColecao(db, id, 'matches', pAntes.matches, pDepois.matches, (m) => m._chave);
  /* ⛔ INSCRITO CHAVEADO POR IDENTIDADE, NÃO POR POSIÇÃO (2.0.108).
   * Era `'p' + _idx`. Quando alguém sai do MEIO da lista, todos os índices depois dele
   * andam — e o diff via cada um deles como "mudou", reescrevendo o registro de A por
   * cima do de B. Mesma família do estrago que a poda do histórico ia causar.
   * ⭐ A chave segue o cânone do dono: uid → uids da dupla → nome (só pra quem NÃO tem
   * uid, que são as 75 de 240 entradas digitadas pelo organizador).
   * ⚠️ E aqui o espelho PODE apagar: inscrito que sai da lista saiu de verdade — ao
   * contrário do histórico, sumir daqui é informação, não poda. */
  const r2 = _pula('participants')
    ? { gravados: 0, apagados: 0, total: 0 }
    : await _espelhaColecao(db, id, _tSplit.colecaoDaParte('participants'), pAntes.participants, pDepois.participants,
        (p) => (p._k || ('p' + p._idx)));
      /* ⛔ O HISTÓRICO ERA ESPELHADO POR POSIÇÃO — e posição é o que a poda muda.
   * Medido antes de mexer: Confra com 218 eventos no doc e 218 no espelho. Podar o doc
   * pras últimas 30 faria este diff ver `h0..h29` com conteúdo NOVO e `h30..h217`
   * ausentes ⇒ reescrevia 30 linhas erradas e APAGAVA 188. O log inteiro, destruído pela
   * economia de 37 KB. Agora a chave sai do CONTEÚDO (`_k`, ver chaveDoEvento no
   * split-core) e o espelho SÓ CRESCE. `_idx` segue no registro: chave é QUEM, índice é
   * ONDE — o bug nasceu de usar um como o outro. */
  /* ⛔ E O `_idx` NÃO VAI PRO ESPELHO DO HISTÓRICO — ele também anda com a poda.
   * Medido contra o documento real do Confra: com `_idx` no registro, podar 218→30 dava
   * 30 GRAVAÇÕES de linhas que não mudaram (só o índice tinha mudado) — e, pior, deixava
   * a ORDEM ambígua: as 30 repodadas viravam _idx 0..29, colidindo com as 188 antigas que
   * guardam 0..187. Sem o índice, a poda fica INERTE (0 gravações, 0 apagados), que é o
   * comportamento certo pra um log que só cresce.
   * A ordem sai de `item.date`, que toda linha carrega e que não muda de lugar nunca.
   * ⚠️ Por isso `history` NÃO pode entrar em `_semPesados` enquanto o leitor
   * (`_montaDeSubcolecoes` → `remontar`) ainda ordenar por `_idx`. É o próximo passo. */
  const _hist = (pDepois.history || []).map((h) => ({ _k: h._k, item: h.item }));
  const _histAntes = (pAntes.history || []).map((h) => ({ _k: h._k, item: h.item }));
  /* ⛔ E o histórico também PULA quando sai do documento. Hoje ele não sai (não está em
   * `_semPesados`) — mas o dia em que sair, o doc vem com `history: []`, o espelho é a
   * única cópia e este diff passaria por cima dele. `soDeixaCrescer` impede o APAGAR, não
   * o gravar por cima. Deixar isto pra "quando for a hora" é como o `participants` ficou
   * de fora e o ensaio pegou o elenco sumindo. */
  const r3 = _pula('history')
    ? { gravados: 0, apagados: 0, total: 0 }
    : await _espelhaColecao(db, id, 'history', _histAntes, _hist, (h) => h._k, true);

      /* ── A PODA: a cauda do log sai do DOCUMENTO, depois de estar no espelho ──────
       * O doc do torneio tem teto de 1 MB e `history` é o único campo que cresce PRA
       * SEMPRE (medido 26/ago: 37 KB dos 245 KB do Confra; `rounds` para quando o torneio
       * acaba, o log não).
       *
       * ⭐ POR QUE A PODA MORA AQUI, e não no `saveTournament` do cliente:
       * ① só aqui dá pra saber que o espelho JÁ TEM o que vai ser jogado fora — é a linha
       *    de cima, no mesmo disparo. No cliente eu estaria podando na esperança;
       * ② o cliente tem uma proteção que RECONSTRÓI histórico encolhido (um save atrasado
       *    apagando o rastro custou uma tarde). Podar de lá seria brigar com ela;
       * ③ é a ordem do dono: _"tudo na cf"_.
       *
       * ⛔ EM TRANSAÇÃO, relendo o documento: entre este gatilho e a escrita, alguém pode
       * ter lançado um placar e acrescentado linha. Um `update` cego com a lista que eu li
       * lá em cima engoliria essa linha — e seria eu recriando exatamente o bug de save
       * atrasado que o item ② descreve.
       * ⭐ E só a PONTA MAIS VELHA sai: as últimas ALVO ficam. O que sai foi espelhado há
       * muito tempo; o que acabou de chegar está na cauda que fica.
       *
       * `historyPodados` é CUMULATIVO em vez de "total": total ficaria velho a cada linha
       * nova e a tela deixaria de ir buscar o resto. Com o contador, total = podados +
       * o que está no doc, e isso continua certo sozinho.
       */
      /* ── APONTAMENTOS DE CATEGORIA: espelho completo + cauda no documento ─────────
       * Mesmo desenho do histórico, e pelo mesmo motivo: é um LOG que só cresce, e o
       * CLIENTE escreve nele (`_addCategoryNotification` faz push). Tirar do documento
       * faria o apontamento novo se perder na próxima gravação — foi por isso que o
       * histórico também ficou com cauda em vez de sair inteiro.
       * ⚠️ A tela que lia isto está DESLIGADA desde 31/jul (ordem do dono: _"por ora isso
       * não funciona e não ajuda"_), mas ele mandou GUARDAR o registro. Guardar é o que
       * este espelho faz; o documento fica só com a cauda.
       * ⭐ Chave por CONTEÚDO (pra quem, quando, qual categoria) — e marcar como LIDO não
       * muda a chave, então é o MESMO documento que se atualiza, não um novo. */
      const _apts = Array.isArray(depois.categoryNotifications) ? depois.categoryNotifications : [];
      const _aptsAntes = (antes && Array.isArray(antes.categoryNotifications)) ? antes.categoryNotifications : [];
      const _regApt = (a) => ({ _k: _tSplit.chaveDoApontamento(a), item: a });
      const r4 = (!_apts.length && !_aptsAntes.length)
        ? { gravados: 0, apagados: 0, total: 0 }
        : await _espelhaColecao(db, id, 'categoryNotifications',
            _aptsAntes.map(_regApt), _apts.map(_regApt), (x) => x._k, true);

      const TETO_APT = 40, ALVO_APT = 20;
      if (_apts.length > TETO_APT) {
        try {
          const cortados = await db.runTransaction(async (tx) => {
            const fresco = await tx.get(db.collection('tournaments').doc(id));
            if (!fresco.exists) return 0;
            const d2 = fresco.data() || {};
            const arr = Array.isArray(d2.categoryNotifications) ? d2.categoryNotifications : [];
            if (arr.length <= TETO_APT) return 0;
            const cauda = arr.slice(-ALVO_APT);
            tx.update(fresco.ref, {
              categoryNotifications: cauda,
              categoryNotificationsPodados: (Number(d2.categoryNotificationsPodados) || 0) + (arr.length - cauda.length)
            });
            return arr.length - cauda.length;
          });
          if (cortados) {
            console.log('[tournamentMirror]', id, 'apontamentos de categoria PODADOS:', cortados,
              '(ficaram', ALVO_APT + '); o log inteiro segue no espelho');
          }
        } catch (eA) { console.error('[tournamentMirror] poda dos apontamentos falhou', id, eA); }
      }

      const TETO_HIST = 120, ALVO_HIST = 80;
      if ((pDepois.history || []).length > TETO_HIST) {
        try {
          const podados = await db.runTransaction(async (tx) => {
            const fresco = await tx.get(db.collection('tournaments').doc(id));
            if (!fresco.exists) return 0;
            const d = fresco.data() || {};
            const h = Array.isArray(d.history) ? d.history : [];
            if (h.length <= TETO_HIST) return 0;        // outro disparo já podou
            const cauda = h.slice(-ALVO_HIST);
            const fora = h.length - cauda.length;
            tx.update(fresco.ref, {
              history: cauda,
              historyPodados: (Number(d.historyPodados) || 0) + fora
            });
            return fora;
          });
          if (podados) {
            console.log('[tournamentMirror]', id, 'histórico PODADO:', podados,
              'evento(s) saíram do documento (ficaram', ALVO_HIST + '); o log inteiro segue no espelho');
          }
        } catch (ePoda) {
          // ⛔ Nunca derruba o espelho: sem poda o doc só fica gordo; com espelho quebrado
          // o log some. A ordem de gravidade é essa.
          console.error('[tournamentMirror] poda do histórico falhou', id, ePoda);
        }
      }

      if (r1.gravados || r1.apagados || r2.gravados || r2.apagados || r3.gravados || r3.apagados) {
        console.log('[tournamentMirror]', id,
          'jogos', r1.gravados + '/' + r1.total, '(-' + r1.apagados + ')',
          'comUid', _comUid + '/' + _jogaveis,
          'inscritos', r2.gravados + '/' + r2.total, '(-' + r2.apagados + ')',
          'histórico', r3.gravados + '/' + r3.total, '(-' + r3.apagados + ')');
      }
    } catch (e) {
      // ⛔ NUNCA derruba a escrita original: o espelho é secundário até a troca de
      // leitura. Falha aqui vira alarme no log, não erro pro usuário.
      console.error('[tournamentMirror] falhou', id, e);
    }
  }
);
