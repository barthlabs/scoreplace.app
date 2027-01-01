/**
 * scoreplace.app — Cloud Functions (local source)
 *
 * NOTE: This file intentionally contains ONLY the cleanup functions deployed
 * from this workspace. Other production functions (autoDraw, stripeWebhook,
 * sendPushNotification, createCheckoutSession, ext-firestore-send-email-*)
 * live in Firebase production and were deployed from a different source.
 * They are NOT touched by deploys from here — always use
 * `firebase deploy --only functions:NAME` to target specific functions.
 *
 * v1.2.9: a integração de WhatsApp foi REMOVIDA por inteiro (Evolution API e
 * Meta Cloud API). O número foi banido, a apelação negada e o portfólio Meta
 * está morto — não volta. O que restou de WhatsApp no produto não passa por
 * aqui: é 100% cliente (link wa.me pra abrir conversa e o grupo criado pelo
 * próprio usuário, js/views/wa-group.js). Ver project_whatsapp_meta_2fa_block.
 *
 * Scheduled jobs currently deployed from here:
 *
 * 1) cleanupOldNotifications: daily at 03:00 BRT, deletes read notifications
 *    older than 90 days across all users via a collection-group query.
 *
 * 2) cleanupOldCasualMatches: daily at 03:30 BRT, deletes finished
 *    casualMatches older than 30 days. Per-player stats persist separately
 *    on user profiles so the room doc is disposable.
 */

const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentCreated, onDocumentWritten, onDocumentDeleted } = require("firebase-functions/v2/firestore");
const { defineSecret } = require("firebase-functions/params");
const { FieldValue: _ResultFenceFieldValue, FieldPath: _PresenceFieldPath } = require('firebase-admin/firestore');
const admin = require("firebase-admin");
const crypto = require("crypto");
const _operationReceipt = require("./operation-receipt-core");
const _casualSeriesStore = require("./casual-series-store");
const _casualLinkStore = require("./casual-link-store");
const _testMode = require('./test-mode-core');
const _operationProbeReply = () => ({
  ok: true,
  region: String(process.env.SP_OPERATION_REGION || ""),
  revision: String(process.env.K_REVISION || ""),
  sourceDigest: String((process.env.SP_OPERATION_REGION && process.env.SP_OPERATION_COMPAT_DIGEST) || process.env.SP_SOURCE_DIGEST || ''),
  ...(process.env.SP_OPERATION_REGION && process.env.SP_OPERATION_COMPAT_DIGEST
    ? {writerSourceDigest:String(process.env.SP_SOURCE_DIGEST || '')} : {})
});
const _mergeRules = require("./merge-rules");
const _mergeSweep = require("./merge-sweep-core");
const _profileMerge = require("./profile-merge-core");
const _uidSweep = require("./uid-sweep");
const _mergeCols = require("./merge-collections-core");
const { isOwnedCasualHistory, isSocialProjectionOnly, migrateCasualMatches, undoCasualHistories } = require("./casual-account-merge");
const _dupPerson = require("./duplicate-person-core");
const _casualStats = require("./casual-stats-core");
const _pendingMail = require("./pending-mail-core");
const _profilePreferences = require("./profile-preferences-core");
const _pushToken = require("./push-token-core");
const _profileLocations = require("./profile-locations-core");
const _profileNotifications = require("./profile-notifications-core");
const _profilePresence = require("./profile-presence-core");
const _profileTerms = require("./profile-terms-core");
const _profileSession = require("./profile-session-core");
const _ownLibrary = require("./own-library-core");
const _profileTournamentPreferences = require("./profile-tournament-preferences-core");
const _profileFriendRequests = require("./profile-friend-requests-core");
const _profileContactPrivacy = require("./profile-contact-privacy-core");
const _profileLiveAlerts = require("./profile-live-alerts-core");
const _casualRoomPointer = require("./casual-room-pointer-core");
const _liveScorePreferences = require("./live-score-preferences-core");
const _casualLastPreferences = require("./casual-last-preferences-core");
const _casualScoringPreferences = require("./casual-scoring-preferences-core");
const _blockedUsers = require("./blocked-users-core");
const _phoneVerificationAttempt = require("./phone-verification-attempt-core");
const _casualMatchHistory = require("./casual-match-history-core");
const _identityState = require("./identity-state-core");
const _letzplayWrite = require("./letzplay-write-core");
const _notificationAuthority = require("./notification-authority-core");
const _resultHistoryPage = require("./result-history-page-core");
const RESULT_HISTORY_CURSOR_KEY = defineSecret("RESULT_HISTORY_CURSOR_KEY");

// v1.8.38 — RARIDADE DO TOKEN, em UM lugar só (os dois caminhos de detecção usam este).
// O subconjunto de 1 token só vira sinal quando o token existe SÓ nas duas contas
// comparadas: "betania" está em 2 contas, "fabio" em 4 — e é isso que impede
// "Fabio" × "Fábio Simão". Conta apenas os tokens de nomes que TÊM um token só, dos dois
// lados. Falha na contagem devolve {} e a exceção simplesmente não dispara (fail-closed:
// erro de consulta NUNCA vira sinal, e o comportamento volta a ser o de antes).
async function _freqDosTokensSoltos(db, dup, nomeMeu, pessoas) {
  const out = {};
  try {
    const aContar = new Set();
    const meus = dup.tokensNome(nomeMeu || "");
    if (meus.length === 1) aContar.add(meus[0]);
    (pessoas || []).forEach((p) => {
      const t = dup.tokensNome((p && p.nome) || "");
      if (t.length === 1) aContar.add(t[0]);
    });
    await Promise.all(Array.from(aContar).map(async (tk) => {
      // user-vivo:isento — CONTAGEM de raridade do token, não resolução de pessoa. Devolve
      // um número (count()), nunca um uid, e ninguém age sobre conta nenhuma a partir dele.
      const c = await db.collection("users").where("displayName_tokens", "array-contains", tk).count().get();
      out[tk] = c.data().count;
    }));
  } catch (e) {
    console.error("[dup] contagem de token falhou (sinal de 1 token desligado):", e && e.message);
    return {};
  }
  return out;
}
const _enrollCore = require("./enroll-core");
/* ⛔ Classificação da falha de e-mail: transitória (4xx) x permanente (5xx). Ver o bloco no
 * relatório de comunicado — 128 docs em erro na fila eram TODOS transitórios. */
const _emailFail = require("./email-failure-core");
const _categoryEligibility = require("./category-eligibility-core");
const _registrationCategoryBridge = require("./registration-category-bridge-core");
const _legacyCategoryDefinitions = require("./legacy-category-definition-core");
const _registrationCore = require("./registration-core");
const _placeholderCategoryBatch = require("./placeholder-category-batch-core");
const _registrationMigration = require("./registration-migration-core");
const _registrationBatchPlan = require("./registration-batch-plan-core");
const _registrationBatchApply = require("./registration-batch-apply-core");
const _registrationMutations = require("./registration-mutations-core");
const _registrationGender = require("./registration-gender-core");
const _reservationWithdraw = require("./reservation-withdraw-core");
const _registrationClaim = require("./registration-claim-core");
const _editCanonicalSlot = require("./edit-canonical-slot-core");
const _publishedSlotEdit = require("./published-slot-edit-core");
const _manualClaimLink = require("./manual-claim-link-core");
const _historicalAthleteClaim = require("./historical-athlete-claim-core");
const _publishedClaim = require("./published-claim-core");
const _canonicalRegistrationBoundary = require("./canonical-registration-boundary-core");
const _registrationRosterProjection = require("./vendor/registration-roster.js");
const _canonicalEnrollment = require("./canonical-enrollment-core");
const _registrationPaymentService = require("./registration-payment-service");
const _registrationPayment = require("./registration-payment-core");
const _billingTerms = require("./billing-terms-core");
const _tournamentImport = require("./tournament-import-core");
const _manualNameUnique = require("./manual-name-unique-core");
const _registrationLifecycle = require("./registration-lifecycle-core");
const _tournamentVip = require("./tournament-vip-core");
const _splitParts = require("./split-parts.js");   // torneio dividido: elenco na subcoleção
const _refereeRoster = require("./vendor/referee-roster.js"); // escala de arbitragem: contrato puro e sem contato

// A materialização só é liberada quando TODAS as mutações de elenco
// (inscrever, sair, formar e desfazer dupla) escrevem `registrations` pela
// mesma fronteira transacional. Esse contrato agora é coberto pelo núcleo puro,
// pelas quatro callables, pelo leitor da tela e pelo sorteador. A flag continua
// no servidor — não é uma decisão do navegador — para que uma regressão volte
// a falhar fechada se uma dessas portas deixar de existir.
//
// A liberação NÃO é migração em massa: cada torneio continua exigindo prévia
// assinada, confirmação explícita da organização, recibo fresco e aborta sem
// escrever se houver conflito, entrada sem suporte ou mudança no elenco.
const _CANONICAL_REGISTRATION_MUTATIONS_READY = true;

/* ═══ QUEM PERGUNTA "ESTA PESSOA ESTÁ INSCRITA?" TEM QUE LER O ELENCO ONDE ELE MORA ═══
 *
 * ⛔ O BURACO, MEDIDO EM PRODUÇÃO (02/set/2026, Confra `tour_1780009816637`):
 *   _semPesados = ["matches","participants","opponentHistory"]
 *   computeMemberUids(doc CRU)  →   5 uids
 *   computeMemberUids(hidratado) → 153 uids
 * Num torneio DIVIDIDO o campo `participants` do documento é `[]` — o elenco mora na
 * subcoleção. Três portas liam o doc cru e decidiam com um elenco de 5 pessoas:
 *   · setParticipantContactPhone → "Essa pessoa não está inscrita neste torneio." pra
 *     quem está inscrita há meses (relato do dono, com print: a 153ª do Confra);
 *   · setParticipantLetzplay     → a MESMA recusa, pelo mesmo motivo;
 *   · sendOrgCommunication       → PIOR, porque é silenciosa: a lista de destinatários
 *     saía vazia e o comunicado do organizador chegava só nele mesmo.
 *
 * ⭐ Hidrata SÓ `participants`: estas portas não decidem chave nem lotação, e arrastar
 * `matches`/`opponentHistory` de um torneio de 150 pessoas dentro de um callable de 30s
 * seria pagar pedágio por dado que ninguém vai olhar.
 * ⛔ E `hidratar` LANÇA quando a parte não remonta — de propósito. Decidir "está inscrita?"
 * contra um elenco que não veio é o defeito que isto conserta; falhar a pessoa vê.
 * [[project_dividir_exige_todo_escritor_ciente]] [[project_grupo_e_documento_e_dividir_seletivo]]
 */
async function _lerTorneioComElenco(db, tournamentId) {
  const ref = db.collection("tournaments").doc(tournamentId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  return await _splitParts.hidratar(null, ref, snap.data() || {}, ["participants"]);
}
// Sandbox é uma coleção privada, não um ID com prefixo especial. Toda callable
// que o lê/escreve deve validar também o ORIGINAL: sandboxes antigos e donos que
// perderam a função de organizador não podem continuar acessando dados reais.
async function _sandboxAutorizado(db, snap, callerUid, read) {
  const t = snap.exists ? snap.data() || {} : {};
  if (t.isSandbox !== true || t.sbState !== "ready" ||
      t.notificationsMuted !== true || !String(t.sandboxOf || "") ||
      t.sandboxOwnerUid !== callerUid) {
    throw new HttpsError("not-found", "torneio não existe");
  }
  const source = await read(db.collection("tournaments").doc(String(t.sandboxOf)));
  if (!source.exists || !_isTournamentOrgCaller(source.data() || {}, callerUid)) {
    // Mesmo erro de sandbox ausente/dono diferente: não revelar a existência
    // nem o estado de uma cópia privada a quem perdeu autorização no original.
    throw new HttpsError("not-found", "torneio não existe");
  }
  return t;
}
const _partesPerm = require("./partes-permissao.js");   // allowlist: quem pode mexer em que
const _tSplitFn = require("./vendor/tournament-split-core.js"); // colecaoDaParte
const _resultVisibilityFence = require("./result-visibility-fence-core.js");
const _woReconcile = require("./wo-split-reconcile-core.js"); // W.O. chega nas subcoleções
const _secEmail = require("./secondary-email-core.js");       // e-mail secundário: decisões puras
const _secReserva = require("./secondary-email-reserva.js"); // e-mail secundário: reserva ATÔMICA
const _tInvCore = require("./tournament-invite-core.js");     // convite avulso: decisões puras
const _invEmail = require("./invite-email-core.js");         // convite de dupla / co-org: decisões puras
const _tInvReserva = require("./tournament-invite-reserva.js"); // convite avulso: reserva ATÔMICA
const _teamEmailInvite = require("./team-role-invite-core.js");
const _amizadeAuth = require("./amizade-authority-core");   // a AUTORIDADE: pairId, transições, merge, exclusão
/* ⚠️ FieldValue pelo SUBPATH, não por `admin.firestore.FieldValue`. MEDIDO em 29/ago/2026:
 * dentro do runtime do emulador de Functions o namespace vem sem `.FieldValue`, e a
 * transação morria com "Cannot read properties of undefined (reading 'arrayUnion')" — o
 * teste ponta-a-ponta (tests/amizade/run.js) pegou. O subpath é o caminho documentado e
 * funciona nos dois runtimes. O resto do arquivo segue no padrão antigo de propósito:
 * trocar tudo é outra leva. */
const { FieldValue: _FV } = require("firebase-admin/firestore");
/* ═══ AMIZADE (v2.1.48) — requires no TOPO, e isso não é estilo ═══════════════
 * `_executeMerge` (~linha 424) e `_mergeAccountsKeepOlder` (~845) usam estes módulos.
 * Enquanto os `const` ficaram no FIM do arquivo, funcionavam por acaso: a chamada é em
 * runtime, então a zona morta já tinha passado. Bastava alguém mover uma dessas chamadas
 * pro tempo de carga pra derrubar calado — a armadilha que já custou caro neste projeto.
 *   amizade-service   → as 5 operações (transação: relação + projeção + cache)
 *   amizade-lock      → exclusão mútua de ciclo de vida (aquisição transacional, ownership)
 *   amizade-fase      → fase da migração + manutenção (o backend congela junto do cliente)
 *   amizade-lifecycle → projeção do cânone em merge/exclusão + a guarda de merge
 */
const _amizadeSvc = require("./amizade-service");
const _amizadeLock = require("./amizade-lock");
const _amizadeFase = require("./amizade-fase");
const _amizadeVida = require("./amizade-lifecycle");
const _contingency = require("./tournament-contingency-session");
// Os 4 campos de cache social: quem os escreve é SÓ o amizade-lifecycle (e o backfill).
const _AMIZADE_CACHE_CAMPOS = new Set(["friends", "friendRequestsSent", "friendRequestsReceived", "friendRequestsSentAt"]);
const _nameUnique = require("./name-unique-core");
const _profileUpdate = require("./profile-update-core");
const _profileEligibility = require("./profile-eligibility-core");
/* A marca da categoria (`skillBySportSource`) é apagada pela MESMA regra em toda porta que
 * muda `skillBySport`. Sem isso, categoria digitada por cima de apurada mantinha o selo e o
 * perfil dizia "apurada" sobre valor escrito à mão. Viaja para o autodraw pelo vendor. */
const _skillSource = require("./skill-source-core");
// v1.7.36: vigia estrutural — quem troca jogadores de um jogo que JÁ EXISTE sem ter
// autoridade pra isso. Pendurado no syncMatchRosters (mesmo gatilho, custo zero).
const _rosterWatch = require("./roster-watch-core");
const _rosterMirror = require("./roster-mirror-core");
const _delGuard = require("./delete-account-guard-core");
const _passkey = require("./passkey-core");   // decisões puras: origem, desafio, contador
// A PORTA DA CONTA VIVA. Toda busca ampla em users/ por campo de identidade (email /
// email_lower / phone / displayName / letzplayHandle) que resolva UMA pessoa e AJA sobre ela
// passa por aqui — a lápide de fusão fica com o MESMO contato do sobrevivente, então
// `snap.docs[0]` pode ser o uid morto. Espelha window._userVivo do cliente (v1.9.33).
const _userVivo = require("./user-vivo-core");
// v1.9.97 — CAMADA 3 do celular: número registrado pelo ORGANIZADOR, com procedência.
// `isIdentityPhone` é a porta que impede esse número de virar identidade (recuperação
// de senha, dedup, fusão). Ver functions/contact-phone-core.js.
const _contactPhone = require("./contact-phone-core");
const _tournamentContacts = require("./tournament-contact-core");
const _enrollmentProfiles = require("./tournament-enrollment-profile-core");
const _desfazer = require("./desfazer-fusao-core");
const fetch = require("node-fetch");

admin.initializeApp();

// CORS unificado pros callables/onRequest do frontend: produção, os esquemas do app
// nativo e localhost de dev. Centralizado pra evitar drift entre as ~23 functions.
// (Até a 1.8.3 listava também scoreplace-staging.web.app/.firebaseapp.com; o ambiente
// foi deletado em 19/jul/2026 e nenhum cliente pode originar de um host que não
// resolve — as duas entradas saíram.)
// ORIGENS que podem chamar as CFs. O APP NATIVO NÃO fala "https://scoreplace.app": o WKWebView
// PROÍBE registrar handler pra http/https, então o Capacitor descarta iosScheme:"https" e cai no
// default → a origem no iPhone é "capacitor://scoreplace.app" (CAPInstanceDescriptor: se
// WKWebView.handlesURLScheme(scheme) o esquema é inválido → InstanceDescriptorDefaults.scheme).
// Sem essa origem aqui, o preflight volta 204 SEM Access-Control-Allow-Origin → o WebKit barra e o
// POST nunca sai: erro "Load failed" (TypeError) em TODA CF sem fallback — o que o dono viu ao
// desfazer dupla no TestFlight. O Android usa androidScheme:"https" → já casava.
// (CORS não é fronteira de segurança aqui: toda CF exige ID token no Authorization.)
const APP_ORIGINS = [
  "https://scoreplace.app",
  "https://scoreplace-app.firebaseapp.com", // Hosting oficial de contingência quando o domínio próprio é filtrado
  "capacitor://scoreplace.app",   // iOS nativo (Capacitor)
  "ionic://scoreplace.app",       // iOS legado (iosScheme antigo)
  "capacitor://localhost",        // iOS nativo sem hostname configurado
  "http://localhost",             // Android WebView legado
  "https://localhost",            // Android nativo (androidScheme https sem hostname)
  "http://localhost:9876",
];

// Enfileira e-mail na coleção mail/ (consumida pela extensão firestore-send-email).
// Até 19/jul/2026 havia aqui um kill-switch IS_STAGING (no-op de toda entrega
// externa quando GCLOUD_PROJECT continha "staging"); o projeto scoreplace-staging
// foi deletado e o guard saiu na 1.8.2 — só existe produção, ele era constante
// false. O killswitch que continua VIVO e importa é o do SANDBOX, que é por
// TORNEIO e roda em produção. Ver [[project_sandbox_tournament]].
async function _enqueueMail(dbRef, doc) {
  return dbRef.collection("mail").add(doc);
}

/* Uma pendência agendada pode ser reentregue depois de o e-mail ter entrado na
 * outbox, mas antes de a pendência receber status=sent. O id é estável por
 * pendência: create() transforma essa janela em "já enfileirado", em vez de
 * criar um segundo e-mail. Não serve para envios diretos, que são pedidos
 * distintos e continuam usando _enqueueMail. */
// ═══════════════════════════════════════════════════════════════════════════
// MODULE-LEVEL HELPERS — account deduplication (phone + email)
// ═══════════════════════════════════════════════════════════════════════════

/** v4.4.116 — IDENTIDADE POR UID. Renomeia (e, no merge, re-aponta o uid) SÓ do slot cujo
 *  uid armazenado === oldUid: team1Uids/team2Uids (Rei/Rainha) e p1Uid/p2Uid (individual/
 *  dupla). Slot SEM uid é DEIXADO EM PAZ — nunca renomeia por string de nome (fim do clobber
 *  de homônimo, ex.: duas "Vivian"). newUid default = oldUid (rename puro, não-merge).
 *  Ver project_uid_audit_sweep / o incidente Vivian×Vivi Hirata. Returns {arr, hit}. */
function _replaceNameInMatches(matches, oldUid, newName, newUid) {
  if (!Array.isArray(matches) || !oldUid) return { arr: matches, hit: false };
  newUid = newUid || oldUid;
  let hit = false;
  const arr = matches.map(m => {
    if (!m || typeof m !== "object") return m;
    const nm = Object.assign({}, m);
    const oldP1 = nm.p1, oldP2 = nm.p2;
    let ch1 = false, ch2 = false;
    if (Array.isArray(nm.team1) && Array.isArray(nm.team1Uids)) {
      nm.team1 = nm.team1.map((x, i) => (nm.team1Uids[i] === oldUid) ? (ch1 = true, newName) : x);
      nm.team1Uids = nm.team1Uids.map(u => u === oldUid ? newUid : u);
    }
    if (Array.isArray(nm.team2) && Array.isArray(nm.team2Uids)) {
      nm.team2 = nm.team2.map((x, i) => (nm.team2Uids[i] === oldUid) ? (ch2 = true, newName) : x);
      nm.team2Uids = nm.team2Uids.map(u => u === oldUid ? newUid : u);
    }
    if (!Array.isArray(nm.team1) && nm.p1Uid === oldUid) { nm.p1 = newName; nm.p1Uid = newUid; ch1 = true; }
    if (!Array.isArray(nm.team2) && nm.p2Uid === oldUid) { nm.p2 = newName; nm.p2Uid = newUid; ch2 = true; }
    if (ch1 && Array.isArray(nm.team1)) nm.p1 = nm.team1.join(" / ");
    if (ch2 && Array.isArray(nm.team2)) nm.p2 = nm.team2.join(" / ");
    if (ch1 || ch2) {
      hit = true;
      if (nm.winner === oldP1) nm.winner = nm.p1;
      else if (nm.winner === oldP2) nm.winner = nm.p2;
    }
    return nm;
  });
  return { arr, hit };
}

/**
 * Repair all tournaments: replace every reference to the dropped account
 * (by uid, email, or display name) with the keeper's identity. Batched.
 */

/**
 * Varre as SUBCOLEÇÕES de um torneio trocando o uid — nas duas formas em que ele aparece:
 *   • ID DO DOCUMENTO — o espelho do roster é `participants/{uid}`. Aqui não dá pra
 *     renomear: copia pro id novo e apaga o velho, COPIANDO PRIMEIRO (falha no meio deixa
 *     o doc nos dois lados por um instante, nunca o faz sumir). Se o destino JÁ existe, o
 *     do sobrevivente prevalece e o do drop é só removido — mesma regra de colisão do
 *     uid-sweep (estado atual > estado da conta absorvida).
 *   • CONTEÚDO — partes canônicas, sobretudo `matches.playerUids` e seus slots.
 *
 * Best-effort: falhar aqui não desfaz a fusão, que já gravou o essencial.
 */
async function _sweepTournamentSubcollections(db, tourRef, dropUid, keepUid, registro) {
  if (!dropUid || !keepUid) return 0;
  let n = 0;
  let cols = [];
  try { cols = await tourRef.listCollections(); } catch (e) { return 0; }
  for (const col of cols) {
    // E05: a fusão não pode recriar ou alterar o índice histórico de placares.
    // A identidade do confronto é corrigida no documento físico `matches`.
    if (col.id === 'results' || col.id === 'resultsSandbox') continue;
    try {
      // (a) doc cujo ID é o uid morto
      const velho = await col.doc(dropUid).get();
      if (velho.exists) {
        const novoRef = col.doc(keepUid);
        const novo = await novoRef.get();
        if (!novo.exists) await novoRef.set(velho.data());   // cópia PRIMEIRO
        await velho.ref.delete();
        /* ⛔ ESTE NÃO É UM CAMPO TROCADO — É UM DOCUMENTO QUE MUDOU DE NOME.
         * O espelho do inscrito é `participants/{uid}`: a fusão cria sob o uid vivo e apaga o
         * do morto. Anotar campo por campo não descreveria isso, e a volta deixaria o espelho
         * sob o uid errado — que é o mesmo defeito de 05/ago/2026, ao contrário. */
        if (registro) {
          registro.push({
            mudouDeNome: true,
            col: col.path, de: dropUid, para: keepUid,
            conteudo: velho.data(),
            jaExistia: novo.exists,
          });
        }
        n++;
      }
      // (b) uid dentro do conteúdo
      const snap = await col.get();
      let b = db.batch();
      let k = 0;
      for (const doc of snap.docs) {
        const atual = doc.data();
        const swept = _uidSweep.remapUid(atual, dropUid, keepUid);
        if (!swept.changed) continue;
        const payload = {};
        for (const campo of Object.keys(swept.value)) {
          if (JSON.stringify(swept.value[campo]) !== JSON.stringify(atual[campo])) payload[campo] = swept.value[campo];
        }
        if (!Object.keys(payload).length) continue;
        if (registro) {
          const antes = {};
          Object.keys(payload).forEach((campo) => { antes[campo] = atual[campo] === undefined ? null : atual[campo]; });
          registro.push({ col: col.path, id: doc.id, antes: antes });
        }
        b.update(doc.ref, payload);
        k++; n++;
        if (k % 400 === 0) { await b.commit(); b = db.batch(); }
      }
      if (k) await b.commit();
    } catch (e) {
      console.error(`[_sweepTournamentSubcollections] ${tourRef.id}/${col.id} falhou:`, e && e.message);
    }
  }
  if (n) console.log(`[_sweepTournamentSubcollections] ${tourRef.id}: ${n} doc(s)`);
  return n;
}

async function _repairTournaments(db, dropUid, dropEmail, dropName, keepUid, keepEmail, keepName, registro) {
  const tourSnaps = await db.collection("tournaments").get();
  let tourFixed = 0;
  let batch = db.batch();
  let batchCount = 0;

  for (const tourDoc of tourSnaps.docs) {
    const t = tourDoc.data();
    let changed = false;
    let next = t;

    // ── UID: varredura CANÔNICA (functions/uid-sweep.js) ──────────────────────
    // Regra do dono (jul/2026): "onde estiver o uid, merja ou exclui. TUDO" — e canonizar,
    // pra que campo NOVO com uid já nasça coberto sem ninguém lembrar de atualizar lista.
    // Aqui havia ~140 linhas listando campo por campo, e a lista SEMPRE ficou incompleta:
    // não via membro de dupla (p1Uid/p2Uid), não via mapa por uid (checkedIn/absent/vips/
    // votos de enquete), e não via `organizerId` — que existe em 6 dos 8 torneios de prod e
    // nunca foi re-apontado em merge nenhum. Todos achados de forma reativa, depois do
    // estrago. A varredura acha o uid onde ele estiver, em qualquer profundidade, inclusive
    // como CHAVE de mapa; preserva Timestamp/GeoPoint por referência; dedupa array quando os
    // dois uids estavam no mesmo; e no choque de chave o valor do SOBREVIVENTE prevalece.
    if (dropUid && keepUid) {
      const swept = _uidSweep.remapUid(t, dropUid, keepUid);
      if (swept.changed) { next = swept.value; changed = true; }
    }

    // Contato não é identidade. A troca de UID acima já alcança todos os slots
    // canônicos; reescrever participantes pelo e-mail da conta absorvida poderia
    // sequestrar uma entrada manual que compartilha o contato da família.
    const update = {};

    if (!changed) continue;

    // O sweep devolve o doc INTEIRO; grava só os campos que mudaram de fato.
    const payload = Object.assign({}, update);
    for (const k of Object.keys(next)) {
      if (JSON.stringify(next[k]) !== JSON.stringify(t[k])) payload[k] = next[k];
    }
    if (!Object.keys(payload).length) continue;

    // ── v1.7.27 · O SERVIDOR TAMBÉM NÃO PODE ENCOLHER LISTA ───────────────────
    // Servidor não é sinônimo de seguro: este método faz `.get()` de TODOS os torneios
    // e só depois `batch.commit()`, gravando CAMPOS INTEIROS. Entre a leitura e o commit
    // cabe qualquer inscrição — e ela seria apagada, exatamente como no cliente (o sumiço
    // do Gersom, v1.7.26). O que protege é a forma de gravar, não o lugar onde roda.
    // O sweep de uid TROCA valores; ele nunca deveria REMOVER ninguém. Então: se a lista
    // reescrita ficou menor que a lida, a gravação daquele campo é DESCARTADA e o caso é
    // logado. Preferimos um uid velho sobrevivendo (que a próxima varredura corrige) a
    // uma pessoa desaparecendo do torneio.
    for (const campo of ["participants", "standbyParticipants", "waitlist"]) {
      if (!Array.isArray(payload[campo])) continue;
      const antes = Array.isArray(t[campo]) ? t[campo].length : 0;
      if (payload[campo].length < antes) {
        console.error(`[_repairTournaments] DESCARTADO ${campo} de ${tourDoc.id}: ` +
          `sweep reduziu ${antes} → ${payload[campo].length}. Uma varredura de uid NUNCA ` +
          `remove pessoa; gravar isso apagaria inscrito. Campo preservado como está no banco.`);
        delete payload[campo];
      }
    }
    // ── SUBCOLEÇÕES do torneio (v1.7.40) ────────────────────────────────────
    // A varredura acima cobre o DOCUMENTO. As subcoleções ficavam de fora, e nelas o uid
    // aparece de DUAS formas: como ID DO DOC (`participants/{uid}`) e dentro do
    // conteúdo (`matches.playerUids` e slots UID). Results é ignorado pela E05.
    // MEDIDO em 05/ago/2026, depois de fundir: o espelho do Eduardo continuou sob o uid
    // MORTO — o doc respondia 200 no uid apagado e 404 no sobrevivente. O espelho existe
    // justamente pra ser a rede contra perda de inscrito; apontando pra uid morto, ele não
    // protege ninguém. Roda pra todo torneio, não só os que o sweep do doc alterou.
    await _sweepTournamentSubcollections(db, tourDoc.ref, dropUid, keepUid, registro);

    if (!Object.keys(payload).length) continue;

    /* ⛔ ANOTA O TORNEIO TAMBÉM — sem isto a volta não devolvia o que mais importa.
     * A varredura genérica EXCLUI `tournaments` de propósito (tem regra própria, aqui), e eu
     * tinha anotado só o que ela toca. Uma reversão que deixa todos os torneios apontando
     * para o sobrevivente não reverte nada do que faz alguém querer separar as contas.
     * [[feedback_a_defesa_vaza_pela_borda]] */
    if (registro) {
      const antes = {};
      Object.keys(payload).forEach((k) => { antes[k] = t[k] === undefined ? null : t[k]; });
      registro.push({ col: "tournaments", id: tourDoc.id, antes: antes });
    }

    batch.update(tourDoc.ref, payload);
    tourFixed++;
    batchCount++;
    if (batchCount >= 400) {
      await batch.commit();
      batch = db.batch();
      batchCount = 0;
    }
  }
  if (batchCount > 0) await batch.commit();
  return tourFixed;
}

/**
 * Choose which of two Firestore DocumentSnapshot objects to keep.
 *
 * v1.2.6 — REGRA DO DONO: a conta FEDERADA (Google/Apple) prevalece. Provedor federado não
 * se transfere entre uids: apagar a conta Google apaga o login da pessoa (celular e senha se
 * movem, ele não). Espelha _mergeAccountsKeepOlder — os dois pontos de decisão do merge
 * precisam concordar, senão o auto-merge e o merge explícito escolhem sobreviventes
 * diferentes pra mesma dupla.
 *
 * v1.6.86 — a decisão CONSULTA O AUTH (incidente 02/ago/2026, conta de junho perdeu pra de
 * julho): perfil sem `createdAt` perdia pra perfil com createdAt, sendo que o Firebase Auth
 * SEMPRE sabe a idade da conta (metadata.creationTime — o MESMO critério do pickSurvivor).
 * Federação também sai do providerData real quando o UserRecord está disponível; os campos
 * do doc (authProvider/createdAt) viram fallback pra quando o Auth já foi apagado.
 * A regra inteira mora em functions/merge-rules.js (pickSurvivorProfiles), testável.
 * Ver [[project_account_merge_email]]. Returns Promise<{ keepDoc, dropDoc }>.
 */
async function _determineMergeWinner(docA, docB) {
  const fetchAuth = (uid) => admin.auth().getUser(uid).catch(() => null);
  const db = admin.firestore();
  const [authA, authB, tcA, tcB] = await Promise.all([
    fetchAuth(docA.id), fetchAuth(docB.id),
    _tournamentCountFor(db, docA.id), _tournamentCountFor(db, docB.id),
  ]);
  const pick = _mergeRules.pickSurvivorByActivity(
    { data: docA.data(), authUser: authA, tournamentCount: tcA },
    { data: docB.data(), authUser: authB, tournamentCount: tcB },
    docA.id, docB.id
  );
  const keepDoc = pick.keep === "a" ? docA : docB;
  const dropDoc = pick.keep === "a" ? docB : docA;
  console.log(`[_determineMergeWinner] keep=${keepDoc.id} ← drop=${dropDoc.id} ` +
    `(critério: ${pick.reason}${pick.detail ? " — " + pick.detail : ""})`);
  return { keepDoc, dropDoc };
}

/**
 * Quantos torneios este uid integra — o sinal MAIS FORTE de atividade (é o que o dono citou
 * primeiro). Query indexada por `memberUids`, com `count()` quando disponível pra não ler os
 * docs. Devolve null quando a consulta falha: aí o degrau é PULADO na decisão, em vez de
 * virar zero — um erro de query não pode decidir qual conta morre.
 */
async function _tournamentCountFor(db, uid) {
  try {
    const q = db.collection("tournaments").where("memberUids", "array-contains", uid);
    if (typeof q.count === "function") {
      const agg = await q.count().get();
      const n = agg.data() && agg.data().count;
      if (typeof n === "number") return n;
    }
    const s = await q.get();
    return s.size;
  } catch (e) {
    console.warn("[_tournamentCountFor] falhou p/", uid, (e && (e.code || e.message)) || e);
    return null;
  }
}

/** Normalise a field value to a dedup key (strips spaces/dashes from phones). */
function _dedupKey(field, value) {
  if (!value || typeof value !== "string") return null;
  if (field === "phone") return value.replace(/[\s\-()]/g, "");
  return value.trim().toLowerCase();
}

/**
 * Execute a full merge:
 *   1. Repair all tournaments (replace dropDoc identity with keepDoc identity)
 *   2. Transfer matchHistory (dedup by matchId)
 *   3. Transfer casualMatches ownership
 *   4. Mark dropDoc as mergedInto keepDoc
 *
 * keepDoc and dropDoc are Firestore DocumentSnapshot instances.
 * Returns { tourFixed, casualFixed }.
 */
/* Não existe mais porta genérica de fusão automática. Os únicos fluxos de
 * fusão sobreviventes exigem prova explícita de controle e chamam o protocolo
 * dedicado; esta função fica como trava contra reintrodução acidental. */
async function _executeMerge(db, keepDoc, dropDoc) {
  void db; void keepDoc; void dropDoc;
  throw new HttpsError("failed-precondition", "fusão automática de contas está desativada");
}

async function _mergeCasualMatches(db, dropUid, keepUid, options) {
  try {
    return await migrateCasualMatches(db, dropUid, keepUid, { ...options, preserveHistory: true });
  } catch (error) {
    if (error.code === "failed-precondition") {
      throw new HttpsError("failed-precondition", error.message);
    }
    if (error.code === 8 || error.code === "resource-exhausted" ||
        (error.code === 3 && /(?:too many|maximum|too large|size|limit)/i.test(error.message))) {
      throw new HttpsError("resource-exhausted", "As partidas casuais excederam a capacidade de uma única transação. A fusão precisa de revisão.");
    }
    if (error.code === 10 || error.code === "aborted") {
      throw new HttpsError("aborted", "Houve uma alteração simultânea nas partidas casuais. Tente a fusão novamente.");
    }
    if (error.code === 4 || error.code === "deadline-exceeded") {
      throw new HttpsError("deadline-exceeded", "A verificação das partidas casuais excedeu o tempo. Tente a fusão novamente.");
    }
    throw error;
  }
}

/** ⚠️ PRESSUPÕE (a) a trava de fase JÁ conferida e (b) o lock JÁ adquirido pelos dois uids.
 * Quem entra por fora usa `_executeMerge`, que faz as duas coisas. Chamar esta direto sem
 * isso fura o freeze e roda sem exclusão mútua. */
async function _executeMergeInterno(db, keepDoc, dropDoc) {
  const keepData  = keepDoc.data();
  const dropData  = dropDoc.data();
  const keepUid   = keepDoc.id;
  const dropUid   = dropDoc.id;
  const keepEmail = keepData.email || "";
  const keepName  = keepData.displayName || keepData.name || "";
  const dropEmail = dropData.email || dropData.phone || "";
  const dropName  = dropData.displayName || dropData.name || "";

  console.log(`[_executeMerge] keep=${keepUid}(${keepName}) ← drop=${dropUid}(${dropName})`);

  /* ⛔ O CADERNO NASCE AQUI, ANTES DO PRIMEIRO PASSO QUE MUDA DADO. Ele estava sendo criado
   * mais adiante, só para a varredura genérica — e os torneios, que são reescritos ANTES e por
   * outra função, ficavam de fora da volta. */
  const anotacoes = [];
  const casualChanges = await _mergeCasualMatches(db, dropUid, keepUid, { reversible: true });
  for (const change of casualChanges) anotacoes.push(change);
  const casualFixed = casualChanges.filter(change => change.col === "casualMatches").length;

  const tourFixed = await _repairTournaments(
    db, dropUid, dropEmail, dropName, keepUid, keepEmail, keepName, anotacoes
  );

  // v1.7.11 — NADA SE PERDE: o perfil do drop é absorvido pelo sobrevivente.
  // Até aqui o merge movia torneios/matchHistory/casuais e ZERO campos de perfil, então
  // quando a conta que sobrevivia tinha perfil pobre os dados da outra evaporavam (caso
  // medido: Silvia Moura Ferreira, 44 campos × 17). A regra é varredura genérica com lista
  // de exclusão — campo novo no perfil é preservado por padrão, sem ninguém lembrar de
  // atualizar lista. Conflito: o valor VIVO do sobrevivente sempre vence.
  const profileUpd = _profileMerge.computeProfileMerge(keepData, dropData, keepUid);

  // matchHistory tem regra própria (dedup por matchId) — por isso fica fora da varredura.
  if (Array.isArray(dropData.matchHistory) && dropData.matchHistory.length > 0) {
    const existing = Array.isArray(keepData.matchHistory) ? keepData.matchHistory : [];
    const merged   = [...existing];
    dropData.matchHistory.forEach(entry => {
      if (!merged.some(e => e.matchId === entry.matchId)) merged.push(entry);
    });
    profileUpd.matchHistory = merged;
  }

  if (Object.keys(profileUpd).length > 0) {
    console.log(`[_executeMerge] perfil absorvido: ${Object.keys(profileUpd).join(", ")}`);
    await db.collection("users").doc(keepUid).update(profileUpd);
  }

  // v1.7.13 — IMPORTAÇÃO DO LETZPLAY. Vive em `letzplayScans/{uid}` (handle, scan,
  // fullImport, totaisLetzplay, cursor) — coleção PRÓPRIA, indexada por uid, que o merge não
  // tocava: a leitura inteira do letzplay da pessoa sumia junto com a conta. `scannedBy`
  // (quem rodou a leitura) também é uid e precisa ser repontado, senão a autoria vira órfã.
  // O acervo `letzplayTournaments/*` NÃO entra: é indexado por competição, compartilhado
  // entre todo mundo, e não guarda uid — não há o que remapear ali.
  try {
    const lzCol = db.collection("letzplayScans");
    const [lzKeep, lzDrop] = await Promise.all([
      lzCol.doc(keepUid).get(), lzCol.doc(dropUid).get(),
    ]);
    if (lzDrop.exists) {
      const lzDropData = lzDrop.data() || {};
      if (!lzKeep.exists) {
        await lzCol.doc(keepUid).set(lzDropData);
      } else {
        // ATÔMICO: escolhe um doc INTEIRO, nunca funde campo a campo. A regra da união de
        // PERFIL não serve aqui — ela funde objeto por chave, e num ensaio com 2 docs reais
        // isso alterava `scan`, `fullImport` e `totaisLetzplay` do sobrevivente. Uma leitura
        // do letzplay é um retrato coerente (cursor, totais e jogos combinam entre si);
        // misturar duas produz totais que não batem com os jogos, e o app lê esses números
        // como verdade. Fica a mais recente — ou a com mais jogos, sem data confiável.
        if (_profileMerge.pickLetzplayScan(lzKeep.data(), lzDropData) === "drop") {
          await lzCol.doc(keepUid).set(lzDropData);   // substitui INTEIRO, sem merge
          console.log(`[_executeMerge] letzplay: leitura do drop era mais nova — substituiu a do keep`);
        }
      }
      // Apaga o doc do drop: deixado pra trás ele vira ÓRFÃO respondendo por uid — foi
      // exatamente assim que placares de torneios apagados reapareceram na ficha das pessoas.
      await lzCol.doc(dropUid).delete();
      console.log(`[_executeMerge] letzplay: scan de ${dropUid} absorvido por ${keepUid}`);
    }
    // Autoria das leituras que o drop rodou em OUTRAS pessoas.
    const lzBy = await lzCol.where("scannedBy", "==", dropUid).get();
    if (!lzBy.empty) {
      const b = db.batch();
      lzBy.docs.forEach((doc) => { if (doc.id !== dropUid) b.update(doc.ref, { scannedBy: keepUid }); });
      await b.commit();
      console.log(`[_executeMerge] letzplay: ${lzBy.size} leitura(s) repontada(s) pra ${keepUid}`);
    }
  } catch (e) {
    // Não derruba a fusão (os dados principais já viajaram), mas precisa ser barulhento.
    console.error("[_executeMerge] letzplay falhou:", (e && (e.code || e.message)) || e);
  }

  // ── TODAS as coleções, sempre ("se mescla tudo é tudo sempre", regra do dono) ──────
  // Antes só `casualMatches` era tratado aqui, e por um campo que NEM EXISTE nos docs
  // (`creatorUid`; o real é `createdBy`) — no-op desde sempre. `presences` ficava de fora
  // (3 check-ins apontariam pra uid morto). A varredura agora DESCOBRE as coleções em tempo
  // de execução e varre todas, menos as que têm tratamento próprio (lista de EXCLUSÃO no
  // core). Coleção nova nasce coberta, sem ninguém lembrar de cadastrá-la.
  // ⛔ AMIZADE ANTES da varredura genérica: `friendships`/`friendAccess` estão EXCLUÍDAS
  // dela de propósito (a chave é o par; o sweep corromperia). Se isto falhar, a fusão para —
  // cânone de amizade meio migrado é pior que fusão interrompida.
  /* ⛔ 6ª auditoria (ponto 3): o lock cobre a fusão INTEIRA, não só a migração da amizade.
   * A `mergedInto` só é gravada lá no fim; sem o lock, cabia uma amizade nova com o uid
   * absorvido DEPOIS de a migração já ter passado por ele — relação órfã garantida. */
  // (o lock `merging` já está posto por `_executeMerge`, que envolve tudo)
  const amizadeFixed = await _amizadeNoMerge(db, dropUid, keepUid);

  const sweptFixed = await _sweepAllCollectionsByUid(db, dropUid, keepUid, anotacoes);
  const colFixed = { ...sweptFixed, casualMatches: casualFixed };

  // ── Notificações: a caixa da conta absorvida vai pra do sobrevivente, SEM duplicar ──
  const notifFixed = await _migrateNotifications(db, dropUid, keepUid);

  /* ⛔ O REGISTRO DA VOLTA É GRAVADO ANTES DA LÁPIDE.
   * Se a fusão morrer no meio, o que já mudou nos documentos precisa estar anotado — a lápide
   * é o último passo justamente porque é ela que declara a fusão feita. Anotar depois dela
   * deixaria uma janela em que a fusão vale e a volta não existe. */
  const temCadernoCasual = casualChanges.length > 0;
  try {
    const _fatias = _desfazer.fatiar(anotacoes);
    const _base = db.collection("mergeUndo").doc(dropUid);
    for (let i = 0; i < _fatias.length; i++) {
      await _base.collection("passos").doc("p" + i).set({ itens: _fatias[i] });
    }
    await _base.set({
      sobreviveu: keepUid, absorvida: dropUid,
      emMs: Date.now(), em: admin.firestore.FieldValue.serverTimestamp(),
      passos: _fatias.length, documentos: anotacoes.length,
      /* ⭐ O perfil de antes vai inteiro: a varredura de perfil COPIA campos do absorvido
       * para o sobrevivente, e sem o retrato não há como saber o que era de quem. */
      perfilAbsorvido: dropData,
      perfilSobreviventeAntes: keepData,
      completo: true, desfeita: false,
    }, { merge: true });
  } catch (e) {
    /* ⛔ NÃO ENGOLIR, E NÃO MENTIR DEPOIS. Sem o registro a fusão continua válida, mas não
     * pode mais ser prometida como reversível — e é a marca `completo` que a porta de
     * reversão lê para dizer isso à pessoa, em vez de tentar e estragar. */
    if (temCadernoCasual) throw e; // A nova tentativa precisa reencontrar o caderno casual pendente.
    console.error("[_executeMerge] registro da volta FALHOU — esta fusão não será reversível:", e && e.message);
    try {
      await db.collection("mergeUndo").doc(dropUid).set({
        sobreviveu: keepUid, absorvida: dropUid, emMs: Date.now(),
        completo: false, porque: String((e && e.message) || e), desfeita: false,
      }, { merge: true });
    } catch (e2) { console.error("[_executeMerge] nem a marca de incompleto gravou:", e2 && e2.message); }
  }

  // A conclusão da fusão e a retirada do ponteiro casual acontecem juntas.
  const tombstone = { mergedInto: keepUid, mergedAt: admin.firestore.FieldValue.serverTimestamp() };
  if (temCadernoCasual) {
    const concluir = db.batch();
    concluir.set(db.collection("mergeUndo").doc(dropUid), { casualPending: null }, { merge: true });
    concluir.set(db.collection("users").doc(dropUid), tombstone, { merge: true });
    await concluir.commit();
  } else {
    await db.collection("users").doc(dropUid).set(tombstone, { merge: true });
  }

  // v1.3.18: loginRedirects — cobre TODO caminho de fusão que passa por aqui (inclui o SCAN
  // automático: _scanAndMergeByField / autoMergeOnProfileUpdate), não só os merges interativos.
  // Credenciais REAIS do drop vêm do Auth (e-mail/telefone E.164 = o que a resolveLoginRedirect
  // lê do token); se o Auth já sumiu, cai nos campos do perfil. Idempotente (item 9).
  let _drEmail = null, _drPhone = null;
  try { const _da = await admin.auth().getUser(dropUid); _drEmail = _da.email || null; _drPhone = _da.phoneNumber || null; }
  catch (e) { _drEmail = dropData.email || null; _drPhone = dropData.phone || null; }
  await _recordLoginRedirects(db, keepUid, _drEmail, _drPhone);

  // v1.7.61 — E O IDENTIFICADOR TAMBÉM VIRA VÍNCULO. `loginRedirects` só é lido no LOGIN;
  // quem responde "este e-mail também é dessa pessoa" é `linkedEmails` (é o que
  // _uidByProfileEmail consulta e o que a fila de e-mail usa pra alcançar o endereço antigo).
  // Medido na fusão da Fabiana: o `fabiana@sialdrill.com.br` ficou SÓ no redirect, e ela
  // parou de receber e-mail no endereço pelo qual se cadastrou. A varredura de perfil não
  // pega isso porque `email` está em NUNCA_COPIAR — o dado a preservar é escalar, não array.
  // Base = perfil do keep JÁ com o que a varredura acabou de gravar (senão sobrescreveria).
  try {
    const _linkUpd = _profileMerge.computeLinkedIdentifiers(
      Object.assign({}, keepData, profileUpd), _drEmail, _drPhone);
    if (Object.keys(_linkUpd).length > 0) {
      await db.collection("users").doc(keepUid).update(_linkUpd);
      console.log(`[_executeMerge] identificadores vinculados: ${JSON.stringify(_linkUpd)}`);
    }
  } catch (e) { console.error("[_executeMerge] vincular identificadores falhou:", e.code || e.message); }

  console.log(`[_executeMerge] Done: tourFixed=${tourFixed} casualFixed=${casualFixed} ` +
    `presences=${sweptFixed.presences || 0} venues=${sweptFixed.venues || 0} ` +
    `notifMovidas=${notifFixed.moved} notifDuplicadas=${notifFixed.duplicates} notifDeTerceiros=${notifFixed.fromUid}`);
  return { tourFixed, casualFixed, colFixed, notifFixed };
}

/**
 * VARREDURA GENÉRICA DE UID EM TODAS AS COLEÇÕES.
 *
 * Não recebe lista: pergunta ao Firestore quais coleções existem (`listCollections`) e varre
 * cada uma que não esteja na exclusão do core, aplicando o mesmo motor dos torneios
 * (`uid-sweep.remapUid` — acha o uid em qualquer profundidade, inclusive como chave de mapa,
 * preserva Timestamp por referência e dedupa array). Grava só os campos que mudaram.
 *
 * Best-effort POR COLEÇÃO: uma falhar não aborta a fusão nem as outras — o essencial
 * (torneios, perfil, Auth) já rodou antes daqui.
 *
 * ⚠️ Nunca ENCOLHE lista: o sweep TROCA valores, jamais remove. Se algum array reescrito vier
 * menor que o lido, aquele campo é descartado e o caso é logado — mesma trava do
 * _repairTournaments (o sumiço do Gersom, v1.7.26).
 * @returns {Object} contagem de docs alterados por coleção
 */
/* ═══ AMIZADE NO CICLO DE VIDA DE UID ══════════════════════════════════════════
 * A rotina vive em `amizade-lifecycle.js` (módulo à parte, `db` por parâmetro) porque
 * `index.js` NÃO é `require`-ável em teste — ele registra onCall e lê secrets no import.
 * Sem extrair, a única prova possível seria regex sobre o fonte, e a auditoria externa
 * recusou isso com razão: regex não prova o EFEITO da operação.
 * Agora `tests/amizade/lifecycle.test.js` roda estas funções contra o emulador de verdade.
 */
const _relacoesDe = (db, uid) => _amizadeVida.relacoesDe(db, uid);
const _mergeAmizade = (db, o, k) => _amizadeVida.mergeAmizade(db, o, k);
const _reconstruirCacheAmizade = (db, uids) => _amizadeVida.reconstruirCache(db, uids);
const _amizadeNoMerge = (db, o, k, opts) => _amizadeVida.amizadeNoMerge(db, o, k, opts);
const _excluirAmizade = (db, uid) => _amizadeVida.excluirAmizade(db, uid);

async function _sweepAllCollectionsByUid(db, dropUid, keepUid, registro) {
  const out = {};
  if (!dropUid || !keepUid) return out;
  let cols = [];
  try { cols = await db.listCollections(); }
  catch (e) { console.error("[_sweepAllCollectionsByUid] listCollections falhou:", e && e.message); return out; }

  for (const ref of cols) {
    const nome = ref.id;
    if (!_mergeCols.shouldSweepCollection(nome)) continue;
    out[nome] = 0;
    try {
      const snap = await ref.get();
      let b = db.batch();
      let n = 0;
      for (const doc of snap.docs) {
        // Os DOIS docs de perfil envolvidos têm regra própria (computeProfileMerge +
        // tombstone) — varrê-los aqui sobrescreveria essa decisão. Os de TERCEIROS entram:
        // é onde vivem `friends[]` e `friendRequestsSent[]` com o uid morto.
        if (nome === "users" && (doc.id === dropUid || doc.id === keepUid)) continue;
        const atual = doc.data();
        const swept = _uidSweep.remapUid(atual, dropUid, keepUid);
        if (!swept.changed) continue;
        const payload = {};
        for (const k of Object.keys(swept.value)) {
          /* ⛔ v2.1.48 (4ª auditoria, ponto 4B) — A VARREDURA NÃO EDITA OS 4 CAMPOS DE
           * CACHE DE AMIZADE. Eles são projeção do cânone (`friendships`), já reescrita
           * pelo `amizade-lifecycle` ANTES desta varredura. Se o sweep os tocasse, acharia
           * lixo legado com o oldUid, trocaria por keepUid e REINVENTARIA uma amizade que
           * o cânone não tem — gravando por cima do que acabou de ser reconstruído.
           * Ordem de escrita não pode ser a única defesa. */
          if (nome === "users" && !_mergeCols.shouldSweepUserField(k)) continue;
          if (JSON.stringify(swept.value[k]) !== JSON.stringify(atual[k])) payload[k] = swept.value[k];
        }
        // ── trava anti-encolhimento ────────────────────────────────────────────
        // A varredura TROCA uid; ela nunca deve fazer PESSOA sumir de uma lista. Mas há um
        // encolhimento LEGÍTIMO: quando alguém tinha as DUAS contas na lista (é amigo do
        // Eduardo pelo Google E pelo Apple), a troca colapsa as duas numa — e aí o array
        // encolhe justamente porque a fusão funcionou. Comparar só o TAMANHO confunde os dois
        // casos e descartava o `friends[]` do dono (medido em 05/ago/2026).
        // Regra certa: o resultado tem que bater com o esperado — a lista original com
        // drop→keep aplicado e duplicata removida. Qualquer perda ALÉM disso é descartada.
        for (const k of Object.keys(payload)) {
          const antes = atual[k], depois = payload[k];
          if (!Array.isArray(depois) || !Array.isArray(antes)) continue;
          if (depois.length >= antes.length) continue;
          const soStrings = antes.every((x) => typeof x === "string");
          const esperado = soStrings
            ? Array.from(new Set(antes.map((x) => (x === dropUid ? keepUid : x))))
            : null;
          if (esperado && esperado.length === depois.length &&
              esperado.every((x) => depois.indexOf(x) !== -1)) continue;   // dedup legítimo
          console.error(`[_sweepAllCollectionsByUid] DESCARTADO ${nome}/${doc.id}.${k}: ` +
            `${antes.length} → ${depois.length}. Sweep de uid não remove item além do dedup.`);
          delete payload[k];
        }
        if (!Object.keys(payload).length) continue;
        /* ⛔ REGISTRA O QUE ESTAVA ANTES — é isto que torna a reversão possível.
         * A varredura troca o uid morto pelo vivo em todo lugar. Para desfazer não basta
         * trocar de volta: seria preciso saber EM QUAIS documentos ela mexeu, senão a volta
         * levaria junto os dados que sempre foram do sobrevivente. Guardamos só os campos
         * tocados, com o valor de antes. [[project_fusao_indevida_cilone]] */
        if (registro) {
          const antes = {};
          Object.keys(payload).forEach((k) => { antes[k] = atual[k] === undefined ? null : atual[k]; });
          registro.push({ col: nome, id: doc.id, antes: antes });
        }
        b.update(doc.ref, payload);
        n++;
        out[nome]++;
        if (n % 400 === 0) { await b.commit(); b = db.batch(); }
      }
      if (n % 400 !== 0 || n === 0) await b.commit();
      if (out[nome]) console.log(`[_sweepAllCollectionsByUid] ${nome}: ${out[nome]} doc(s)`);
    } catch (e) {
      console.error(`[_sweepAllCollectionsByUid] ${nome} falhou:`, e && e.message);
    }
  }
  return out;
}

/**
 * users/{drop}/notifications/* → users/{keep}/notifications/*, sem duplicar, e reaponta o
 * `fromUid` das notificações de TERCEIROS que citam o uid morto (senão o nome e a foto do
 * remetente deixam de resolver na caixa de outra pessoa).
 *
 * Copia-e-apaga em vez de mover (o Firestore não tem move): a cópia vai PRIMEIRO e só depois
 * o original é apagado — se algo falhar no meio, o pior caso é a notificação existir nos dois
 * lados por um instante, nunca sumir. Duplicata detectada pela assinatura é apagada na
 * origem sem ser copiada: a conta vai deixar de existir e o aviso já está na caixa certa.
 */
async function _migrateNotifications(db, dropUid, keepUid) {
  const res = { moved: 0, duplicates: 0, fromUid: 0 };
  try {
    const [dropSnap, keepSnap] = await Promise.all([
      db.collection("users").doc(dropUid).collection("notifications").get(),
      db.collection("users").doc(keepUid).collection("notifications").get(),
    ]);
    const plano = _mergeCols.planNotifMigration(
      dropSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
      keepSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
      dropUid, keepUid
    );
    const keepCol = db.collection("users").doc(keepUid).collection("notifications");
    const dropCol = db.collection("users").doc(dropUid).collection("notifications");
    for (const m of plano.moves) {
      await keepCol.doc(m.toId).set(m.data);
      await dropCol.doc(m.fromId).delete();
      res.moved++;
    }
    for (const d of plano.duplicates) {
      await dropCol.doc(d.id).delete();
      res.duplicates++;
    }
  } catch (e) {
    console.error("[_migrateNotifications] caixa do drop falhou:", e && e.message);
  }
  // Remetente: percorre TODAS as caixas (collectionGroup) atrás do uid morto.
  try {
    const from = await db.collectionGroup("notifications").where("fromUid", "==", dropUid).get();
    if (!from.empty) {
      let b = db.batch();
      let n = 0;
      for (const doc of from.docs) {
        b.update(doc.ref, { fromUid: keepUid });
        n++;
        if (n % 400 === 0) { await b.commit(); b = db.batch(); }
      }
      await b.commit();
      res.fromUid = from.size;
    }
  } catch (e) {
    console.error("[_migrateNotifications] fromUid falhou:", e && e.message);
  }
  return res;
}

// E-mail sintético de conta phone-only — nunca é credencial "de verdade" a preservar.
function _isSyntheticAuthEmail(email) {
  return /@phone\.scoreplace\.app$/i.test(String(email || ""));
}

// v1.3.18 — POPULA `loginRedirects` na fusão. Furo do item 9: a resolveLoginRedirect LIA essa
// coleção mas NADA a escrevia → o redirect nunca disparava (feature morta). Aqui gravamos
// {e-mail | telefone do DROP} → uid do sobrevivente. Motivo: numa fusão do MESMO provedor (duas
// Google), o provedor da conta absorvida não migra; logar com aquele e-mail cria uma conta VAZIA,
// e a resolveLoginRedirect precisa deste mapa pra jogar a sessão na conta certa.
// SEGURANÇA: só o Admin SDK escreve (rules deny-all — [[project_privileged_fields_never_client_writable]]).
// Chave = e-mail MINÚSCULO / telefone E.164, EXATAMENTE como a resolveLoginRedirect lê do token
// verificado (tok.email.toLowerCase() / tok.phone_number). Idempotente (merge:true). Ignora
// e-mail sintético (@phone.scoreplace.app) — não é login real. Escrever pra credencial que FOI
// transferida ao keep é inócuo: logar com ela cai numa conta COM perfil → resolveLoginRedirect
// devolve has_profile (nunca redireciona quem já tem perfil).
async function _recordLoginRedirects(db, ownerUid, dropEmail, dropPhone) {
  if (!ownerUid) return;
  const keys = [];
  if (dropEmail && !_isSyntheticAuthEmail(dropEmail)) keys.push(String(dropEmail).toLowerCase());
  if (dropPhone) keys.push(String(dropPhone));
  for (const k of keys) {
    try {
      await db.collection("loginRedirects").doc(k).set(
        { ownerUid: ownerUid, at: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      console.log(`[loginRedirects] ${k} → ${ownerUid}`);
    } catch (e) { console.error("[loginRedirects] write falhou:", k, e.code || e.message); }
  }
}

/**
 * MOTOR ÚNICO de fusão bidirecional.
 *
 * v1.2.6 — REGRA DO DONO: sobrevive a conta FEDERADA (Google/Apple). Entre duas federadas
 * (ou duas não-federadas) sobrevive a MAIS ANTIGA, que era a regra única até aqui (v3.0.59).
 * O motivo é técnico: provedor federado não se transfere entre uids — apagar a conta Google
 * apaga o login. Celular e e-mail/senha se movem via updateUser, então a federada é sempre a
 * que tem de ficar. Ver o bloco de comentário na escolha do keepU e [[project_account_merge_email]].
 *
 * Recebe dois uids JÁ PROVADOS como sendo da mesma pessoa (um pela sessão, o outro por
 * verificação de e-mail/celular). Mantém o sobrevivente (uid + displayName dele), move os
 * dados do outro (_executeMerge — que preserva enrollSeq, ou seja, a ORDEM DE INSCRIÇÃO nos
 * torneios), TRANSFERE a credencial que faltava (celular↔e-mail real) e APAGA o Auth do
 * absorvido. Idempotente-ish: se um já está mergedInto, não faz nada.
 * Retorna { survivorUid, droppedUid }. Direção-agnóstico: e-mail→celular E celular→e-mail.
 *
 * Nome mantido por compat (é chamado de vários pontos); hoje "KeepOlder" é só o desempate.
 */
async function _mergeAccountsKeepOlder(db, uidA, uidB) {
  if (!uidA || !uidB || uidA === uidB) throw new HttpsError("invalid-argument", "uids inválidos pra merge");
  // ponto 4: a fusão muda a autoridade social — não roda com a migração congelada
  await _amizadeFase.exigirLiberado(db, HttpsError, "mergeAccountsKeepOlder");
  let ua, ub;
  /* ⛔ 10ª auditoria (ponto 2): O LOCK VEM ANTES DE TUDO QUE DECIDE.
   * A ordem anterior lia Auth, perfis e contagem de torneios, escolhia keep/drop, e SÓ
   * DEPOIS adquiria o lock. Lock impede simultaneidade, não atualiza retrato: entre a
   * decisão e a aquisição cabe uma fusão inteira, e a direção escolhida podia estar
   * invertida — fundir na direção errada apaga a conta que deveria sobreviver, e isso é
   * irreversível. Agora nada que decide é lido antes da posse. */
  let _terminouMerge = false;
  let posseMerge;
  try {
    posseMerge = await _amizadeLock.adquirir(db, [uidA, uidB], "merging");
  } catch (e) {
    if (e && e.migracao) throw new HttpsError("unavailable", e.message);
    throw e;
  }
  try {

  try { ua = await admin.auth().getUser(uidA); } catch (e) { ua = null; }
  try { ub = await admin.auth().getUser(uidB); } catch (e) { ub = null; }
  if (!ua || !ub) throw new HttpsError("not-found", "uma das contas não existe mais (já fundida?)");

  // Já fundidas? (tombstone no Firestore)
  const [da, dbb] = await Promise.all([
    db.collection("users").doc(uidA).get(),
    db.collection("users").doc(uidB).get(),
  ]);
  if ((da.exists && da.data().mergedInto) || (dbb.exists && dbb.data().mergedInto)) {
    return { survivorUid: (da.data() && da.data().mergedInto) || (dbb.data() && dbb.data().mergedInto) || uidA, droppedUid: null, already: true };
  }

  // v1.2.6 — REGRA DO DONO: a conta FEDERADA (Google/Apple) sempre vence; entre duas
  // federadas (ou duas não-federadas), volta a valer a mais antiga.
  //
  // Não é preferência, é limite do Firebase: provedor federado NÃO se transfere entre uids
  // — ele morre com a conta. Telefone e e-mail/senha se movem (updateUser, logo abaixo).
  // Então manter a "mais antiga" quando ela é phone e a nova é Google apaga justamente o
  // login que a pessoa usa: o e-mail vai pro sobrevivente, mas o provider google.com some,
  // e "Entrar com Google" passa a bater em auth/account-exists-with-different-credential
  // (o projeto usa uma conta por e-mail). O resolveMergedLogin não salva — ele depende de a
  // pessoa CONSEGUIR logar na conta com mergedInto, que acabou de ser deletada.
  //
  // Caso real (Mônica Rossi, jul/2026): phone criado 31/mai com o perfil todo + a vaga na
  // Confra; Google criado 11/jun, com os únicos logins recentes. Pela regra antiga ela
  // ganharia a Confra e perderia a entrada. Mantendo a federada: o phone é movido pra ela,
  // e a pessoa entra por Google OU telefone. Ver [[project_account_merge_email]].
  // v1.7.13 — A MAIS ATIVA VENCE (decisão do dono). Os DOIS pontos de decisão usam a MESMA
  // regra: se divergirem, auto-merge e merge explícito escolhem sobreviventes diferentes pra
  // mesma dupla. A atividade mora no Firestore, então este ponto (que só tinha UserRecords)
  // passou a carregar os docs + a contagem de torneios.
  const [_tcA, _tcB] = await Promise.all([
    _tournamentCountFor(db, uidA), _tournamentCountFor(db, uidB),
  ]);
  const _byUid = (u) => (u === uidA)
    ? { data: da.exists ? da.data() : {}, authUser: ua, tournamentCount: _tcA }
    : { data: dbb.exists ? dbb.data() : {}, authUser: ub, tournamentCount: _tcB };
  const _pickAct = _mergeRules.pickSurvivorByActivity(_byUid(uidA), _byUid(uidB), uidA, uidB);
  const keepU = (_pickAct.keep === "a") ? ua : ub;
  const dropU = (_pickAct.keep === "a") ? ub : ua;
  console.log(`[merge] keep=${keepU.uid} [${(keepU.providerData || []).map((p) => p.providerId).join(",")}] ` +
    `← drop=${dropU.uid} (critério: ${_pickAct.reason}${_pickAct.detail ? " — " + _pickAct.detail : ""})`);

  console.log(`[mergeKeepOlder] keep=${keepU.uid} (criado ${keepU.metadata.creationTime}) ← drop=${dropU.uid} (criado ${dropU.metadata.creationTime})`);

  // Credenciais do drop a mover pro keep (antes de apagar o drop).
  /* ⚠️ 10ª auditoria (ponto 2): estas credenciais são lidas SÓ AGORA, depois de a direção
   * ter sido decidida sob o lock. Calculá-las antes seria fixar `dropEmail`/`dropPhone`/
   * providers de um "drop" que a decisão de agora pode ter invertido. */
  const dropEmail = (dropU.email && !_isSyntheticAuthEmail(dropU.email)) ? dropU.email : null;
  const dropPhone = dropU.phoneNumber || null;
  // v1.7.11 — o provedor FEDERADO também viaja. Tem que ser lido AQUI: o "sub" do provedor
  // (providerData[i].uid) só existe enquanto a conta existe, e depois do deleteUser não há
  // de onde tirá-lo. Ver planProviderTransfer: o que o keep já tem não entra (1 instância
  // por providerId) — nesse caso aquele login morre e quem cobre é loginRedirects.
  const _fedToLink = _mergeRules.planProviderTransfer(keepU.providerData, dropU.providerData);

  /* `da`/`dbb` já foram lidos SOB O LOCK (logo depois da aquisição), então descrevem o
   * estado de agora — não precisam ser relidos. */
  const keepDoc = (keepU.uid === uidA) ? da : dbb;
  const dropDoc = (dropU.uid === uidA) ? da : dbb;

  // 1) Move TODOS os dados (torneios, matchHistory, casuais) + tombstone do dropDoc.
  if (keepDoc.exists && dropDoc.exists) {
    await _executeMergeInterno(db, keepDoc, dropDoc);    // já chama _amizadeNoMerge dentro
  } else {
    // Sem os dois perfis, a união não oferece a separação completa.
    await _mergeCasualMatches(db, dropU.uid, keepU.uid, { dryRun: true });
  }
  if (!keepDoc.exists && dropDoc.exists) {
    // keep sem doc Firestore (raro) — só marca tombstone apontando pro keep.
    /* ⛔ 3ª auditoria (ponto 1): ESTA RAMIFICAÇÃO NÃO PASSAVA POR NENHUMA MIGRAÇÃO DE
     * AMIZADE. Gravava a lápide e pronto — as relações do uid absorvido continuariam
     * apontando pra um uid que acabou de morrer, e a projeção `friendAccess` dele
     * continuaria CONCEDENDO leitura. Tombstone sem migrar amizade não é aceitável.
     * A porta é a mesma dos outros caminhos, e ela é idempotente. */
    await _amizadeNoMerge(db, dropU.uid, keepU.uid);
    await db.collection("users").doc(dropU.uid).set(
      { mergedInto: keepU.uid, mergedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
  }

  /* ⛔⛔ 2) A CONTA ABSORVIDA NÃO É MAIS APAGADA NA HORA — ELA É DESLIGADA.
   *
   * Ordem do dono (13/set/2026): _"essa mesclagem deveria ter uma possivel reversão dentro de
   * 30 dias caso a pessoa responda sim equivocadamente"_.
   *
   * ⛔ APAGAR ERA O QUE TORNAVA A REVERSÃO IMPOSSÍVEL. `deleteUser` existia por um motivo real
   * — o Firebase não deixa duas contas com o mesmo celular ou e-mail, e a credencial precisa
   * ficar livre para ir à sobrevivente. Só que apagar faz muito mais do que liberar: destrói a
   * conta. Desligar e RETIRAR a credencial libera exatamente o que precisava ser liberado, e
   * deixa a conta de pé para o caso de ter sido engano.
   *
   * ⚠️ DESLIGADA de propósito: enquanto a fusão vale, ninguém entra por ela. Quem tentar cai
   * no sobrevivente por `loginRedirects`, como sempre. Passados os 30 dias, a varredura
   * `apagarContasAbsorvidasVencidas` termina o serviço. */
  const _plano = _desfazer.planejarDesligamento(dropU);
  try {
    await admin.auth().updateUser(dropU.uid, _plano.desligar);
    await db.collection("mergeUndo").doc(dropU.uid).set({
      sobreviveu: keepU.uid, absorvida: dropU.uid,
      em: admin.firestore.FieldValue.serverTimestamp(),
      emMs: Date.now(),
      guardado: _plano.guardado,
      /* O que a sobrevivente RECEBEU: é só isso que pode voltar. Repor uma credencial que ela
       * já tinha antes seria tirar dela um login que sempre foi seu. */
      recebidasPelaSobrevivente: {
        email: (dropEmail && (!keepU.email || _isSyntheticAuthEmail(keepU.email))) ? dropEmail : "",
        phoneNumber: (dropPhone && !keepU.phoneNumber) ? dropPhone : "",
      },
      desfeita: false,
    }, { merge: true });
  } catch (e) {
    /* ⛔ NÃO ENGOLIR: sem desligar, a credencial não fica livre e o passo seguinte (movê-la
     * para a sobrevivente) falha em silêncio — a pessoa ficaria sem o login de nenhum dos
     * dois lados. Registrar alto é o mínimo. */
    console.error("[mergeKeepOlder] desligar a conta absorvida falhou:", e.code || e.message);
  }

  // 3) Move a credencial que faltava pro keep (agora livre).
  const upd = {};
  if (dropEmail && (!keepU.email || _isSyntheticAuthEmail(keepU.email))) { upd.email = dropEmail; upd.emailVerified = true; }
  if (dropPhone && !keepU.phoneNumber) { upd.phoneNumber = dropPhone; }
  if (Object.keys(upd).length) {
    try { await admin.auth().updateUser(keepU.uid, upd); }
    catch (e) { console.error("[mergeKeepOlder] updateUser(keep) falhou:", e.code || e.message); }
  }
  // 3b) Leva o provedor FEDERADO do drop pro keep — "Entrar com Google/Apple" continua
  // funcionando depois da fusão. Só agora: o provedor tem que estar LIVRE (a conta dona
  // foi apagada no passo 2), senão o Auth recusa. Um updateUser por provedor (a API aceita
  // um providerToLink por chamada). Best-effort: falhar aqui não desfaz a fusão — o
  // loginRedirects, gravado no _executeMerge, continua sendo a rede.
  for (const _p of _fedToLink) {
    try {
      await admin.auth().updateUser(keepU.uid, { providerToLink: _p });
      console.log(`[mergeKeepOlder] provedor ${_p.providerId} transferido pro keep=${keepU.uid}`);
    } catch (e) {
      console.error(`[mergeKeepOlder] providerToLink(${_p.providerId}) falhou:`, e.code || e.message);
    }
  }
  // 4) Reflete os identificadores ganhos no perfil Firestore do keep.
  const profUpd = { updatedAt: new Date().toISOString() };
  if (upd.email) profUpd.email = upd.email;
  if (upd.phoneNumber) { profUpd.phone = upd.phoneNumber; profUpd.phoneCountry = profUpd.phoneCountry || "55"; }
  await db.collection("users").doc(keepU.uid).set(profUpd, { merge: true }).catch(() => {});

  // 5) loginRedirects: futuro login com a credencial do DROP → cai no keep. Essencial na fusão
  //    do MESMO provedor (2 Google): o provider não migra, logar com aquele e-mail cria conta
  //    vazia, e a resolveLoginRedirect usa este mapa pra corrigir. Ver _recordLoginRedirects.
  await _recordLoginRedirects(db, keepU.uid, dropEmail, dropPhone);

  _terminouMerge = true;      // daqui pra frente o drop é lápide: lifecycle terminal
  return { survivorUid: keepU.uid, droppedUid: dropU.uid, already: false };
  } finally {
    /* ⛔ 9ª auditoria (ponto 3): o DROP vira TERMINAL (`merged`), não `active` — ele acabou
     * de virar lápide, e devolvê-lo a `active` deixaria uma operação com validação velha
     * escrever sobre uid morto. O KEEP volta a `active`, que é a verdade dele.
     * Se a fusão FALHOU antes de terminar, `_terminou` fica falso e os dois voltam a
     * `active` (ownership-aware), pra a operação poder ser repetida. */
    /* ⛔ 10ª auditoria (ponto 3): o desfecho vem do FATO. Se a lápide (`mergedInto`) já
     * foi gravada e uma etapa POSTERIOR falhou (transferir provedor, refletir e-mail),
     * o drop continua morto — devolvê-lo a `active` por causa do erro seria ressuscitar
     * um uid que já não existe. `_terminouMerge` sozinho não sabia disso. */
    await _amizadeLock.finalizarPeloFato(db, posseMerge).catch((e) =>
      console.error("[mergeKeepOlder] finalização do lifecycle falhou:", e && e.message));
  }
}

/* Registra um sinal privado sem alterar nenhuma conta. O documento tem somente
 * UIDs internos e hash do sinal: contato, imagem e biometria nunca entram nele.
 * O id determinístico torna trigger e varredura idempotentes. */
async function _recordIdentityReviewCase(db, { source, field, value, uids }) {
  const subjectUids = Array.from(new Set((uids || []).filter(Boolean))).sort();
  if (subjectUids.length < 2) return null;
  const crypto = require("crypto");
  const signalHash = crypto.createHash("sha256")
    .update(String(field || "") + "\\n" + String(_dedupKey(field, value) || ""))
    .digest("hex");
  const caseId = crypto.createHash("sha256")
    .update(String(source || "") + "\\n" + signalHash + "\\n" + subjectUids.join("\\n"))
    .digest("hex");
  const ref = db.collection("identityReviewCases").doc(caseId);
  await ref.set({
    status: "pending",
    source: String(source || "unknown"),
    field: String(field || "unknown"),
    signalHash,
    subjectUids,
    firstSeenAt: _FV.serverTimestamp(),
    lastSeenAt: _FV.serverTimestamp(),
    sightings: _FV.increment(1),
  }, { merge: true });
  return caseId;
}

/* Varre sinais de possível duplicidade. Esta rotina deliberadamente nunca funde,
 * tombstona, redireciona ou remove um UID; a resolução requer o fluxo explícito
 * de prova de controle ou revisão humana da entrega de identidade. */
async function _scanAndMergeByField(db, field) {
  const allSnap = await db.collection("users").get();
  const byKey = {};

  allSnap.docs.forEach(doc => {
    const d = doc.data();
    if (d.mergedInto) return; // already merged — skip
    const key = _dedupKey(field, d[field]);
    if (!key || key.length < 5) return;
    if (!byKey[key]) byKey[key] = [];
    byKey[key].push(doc);
  });

  const results = [];

  for (const [key, docs] of Object.entries(byKey)) {
    if (docs.length < 2) continue;
    const caseId = await _recordIdentityReviewCase(db, {
      source: "scheduled_duplicate_signal",
      field,
      value: key,
      uids: docs.map((doc) => doc.id),
    });
    results.push({ field, reviewCaseId: caseId, subjects: docs.length });
  }

  return results;
}

// ─── One-shot: purge ALL perfil_foto trophies ─────────────────────────────
// v1.6.28-beta: o trofeu perfil_foto foi concedido incorretamente a usuários
// que logaram com Google mas não têm foto real. Após mudar a check pra
// exigir upload via app (firebasestorage), todos os trofeus existentes
// precisam ser revogados de uma vez — em vez de esperar cada user logar
// na nova versão pra revoke automático (pode demorar semanas).
//
// Chamada: curl 'https://us-central1-scoreplace-app.cloudfunctions.net/purgePerfilFotoTrophies?secret=SCOREPLACE_TROPHY_PURGE_20260515'
// Função one-shot. Depois do uso, pode ser removida do código no próximo deploy.
exports.purgePerfilFotoTrophies = onRequest(
  { region: "us-central1", timeoutSeconds: 540, memory: "512MiB" },
  async (req, res) => {
    // v3.0.x: endpoint admin one-shot (mai/2026, já executado) DESATIVADO. O "segredo"
    // ficava hardcoded num repo PÚBLICO → qualquer um podia disparar um purge em massa.
    // Sempre responde 410; o corpo abaixo ficou inalcançável.
    res.status(410).json({ error: "gone — endpoint admin desativado" });
    return;
    const SECRET = null; // (inalcançável) mantido só pra referência abaixo não quebrar parse
    if (req.query.secret !== SECRET) {
      res.status(403).json({ error: "forbidden" });
      return;
    }
    const db = admin.firestore();
    const usersSnap = await db.collection("users").get();
    let checked = 0;
    let deleted = 0;
    const errors = [];
    // Processa em batches de 50 pra paralelizar sem esgotar conexões
    const batchSize = 50;
    for (let i = 0; i < usersSnap.docs.length; i += batchSize) {
      const batch = usersSnap.docs.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (userDoc) => {
          checked++;
          const ref = db
            .collection("users")
            .doc(userDoc.id)
            .collection("trophies")
            .doc("perfil_foto");
          try {
            const snap = await ref.get();
            if (snap.exists) {
              await ref.delete();
              deleted++;
            }
          } catch (err) {
            errors.push({ uid: userDoc.id, err: String(err && err.message) });
          }
        })
      );
    }
    res.json({
      ok: true,
      checked,
      deleted,
      errors: errors.length > 0 ? errors.slice(0, 10) : undefined,
      message:
        "Purge concluído. " +
        deleted +
        " trofeus 'Com Rosto' deletados de " +
        checked +
        " usuários. Quem realmente tem upload via app reganha no próximo login.",
    });
  }
);

// v1.2.2: `recoverAdminEmails` REMOVIDA (~101 linhas). Era one-shot de mai/2026 pro
// bug v1.6.66 (save de objeto parcial apagava adminEmails/memberEmails), ja executada e ja
// desativada (respondia 410, corpo inalcancavel). Era o ultimo lugar que computava
// memberEmails - e o campo saiu do schema: membro e uid (memberUids).
// Ver [[project_uid_primary_identity]] / [[project_dead_code_cleanup]].

// ─── Helper: batched delete of a query, page by page ─────────────────────────
// Firestore caps batch writes at 500 docs. We pull pages of up to 400 and
// commit each as a batch until the query returns empty. Keeps memory bounded
// and avoids ballooning the function's runtime on large cleanups.
async function _batchDeleteQuery(query, pageSize) {
  pageSize = pageSize || 400;
  const db = admin.firestore();
  let deleted = 0;
  // Guard against runaway loops in case the query keeps matching forever.
  for (let pass = 0; pass < 100; pass++) {
    const snap = await query.limit(pageSize).get();
    if (snap.empty) break;
    const batch = db.batch();
    snap.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    deleted += snap.size;
    if (snap.size < pageSize) break;
  }
  return deleted;
}

// ─── Scheduled cleanup: old notifications ────────────────────────────────────
// Deletes notifications that are already read AND older than 90 days, across
// every user's subcollection. Uses a collection-group query, so the first
// run may need a Firestore composite index on the `notifications` collection
// group — Firebase logs an auto-generated console link if missing. The
// window is intentionally generous: users who leave the app dormant for a
// few months keep their unread history; only stale read ones go.
exports.cleanupOldNotifications = onSchedule(
  {
    schedule: "every day 03:00",
    timeZone: "America/Sao_Paulo",
    region: "us-central1",
  },
  async () => {
    const db = admin.firestore();
    const threshold = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    const query = db.collectionGroup("notifications")
      .where("read", "==", true)
      .where("createdAt", "<", threshold);
    const deleted = await _batchDeleteQuery(query);
    console.log(`[cleanupOldNotifications] deleted ${deleted} docs (threshold: ${threshold})`);
  }
);

// ─── Notif email digest flush (v2.1.19) ──────────────────────────────────────
// E-mails de notificação são acumulados em `notif_email_queue` com janela por
// importância (5/15/30 min via flushAtMs). Esta função roda a cada 5 min: pega
// os itens vencidos, agrupa por destinatário, CONSOLIDA todos os itens pendentes
// daquela pessoa (mesmo os não vencidos) num ÚNICO e-mail, e limpa a fila.
// Assim um item fundamental (5 min) "puxa" o resto, reduzindo o número de e-mails.
/* ⛔ O desenho do e-mail mora em `digest-core.js` (módulo PURO) — este arquivo não é
 * `require`-ável em teste, e regra que dói errar não pode viver aqui. */
const _digest = require("./digest-core.js");
const _digestEscape = _digest._digestEscape;
const _digestLevelMeta = _digest._digestLevelMeta;
const _digestPalette = _digest._digestPalette;
const _digestScoreboard = _digest._digestScoreboard;
const _buildDigestHtml = _digest._buildDigestHtml;
const _buildDigestText = _digest._buildDigestText;
const _chaveDoAviso = _digest._chaveDoAviso;
const _semRepetidos = _digest._semRepetidos;
const _registroPodado = _digest._registroPodado;
// Janela do "isto já saiu": 2h. Ver o comentário longo em digest-core.js.
const _JANELA_DO_JA_SAIU_MS = 2 * 60 * 60 * 1000;

exports.flushNotifEmailDigest = onSchedule(
  {
    schedule: "every 5 minutes",
    timeZone: "America/Sao_Paulo",
    region: "us-central1",
  },
  async () => {
    const db = admin.firestore();
    const now = Date.now();
    // Itens vencidos → descobre quais destinatários têm algo pronto pra sair.
    const dueSnap = await db.collection("notif_email_queue").where("flushAtMs", "<=", now).get();
    if (dueSnap.empty) {
      console.log("[flushNotifEmailDigest] nada vencido");
      return;
    }
    /* ⛔ O ENDEREÇO É RESOLVIDO AQUI, NÃO NO NAVEGADOR.
     * Até a 2.3.4 o item da fila trazia o E-MAIL do destinatário — ou seja, quem avisava
     * precisava LER a ficha de quem recebia para descobrir a caixa. Era a maior leitura de
     * ficha alheia que restava no cliente. Agora o item traz o UID e quem resolve é este
     * ponto, que lê `users` pelo Admin SDK e ignora as rules.
     * ⚠️ A FORMA ANTIGA CONTINUA VALENDO: o app das lojas ainda enfileira por e-mail, e
     * cortar agora calaria o aviso de quem está na loja. Item com `email` segue pelo caminho
     * de sempre; item com `uid` passa pela resolução.
     * ⚠️ E o opt-out é relido AQUI: entre o clique e a descarga a pessoa pode ter desligado
     * o canal, e quem manda é o estado do envio, não o do clique. */
    const _cacheDeEnderecos = new Map();
    async function enderecosDoUid(uid) {
      if (_cacheDeEnderecos.has(uid)) return _cacheDeEnderecos.get(uid);
      let out = [];
      try {
        const u = await db.collection("users").doc(uid).get();
        const p = u.exists ? (u.data() || {}) : null;
        if (p && p.notifyEmail !== false) {
          const vistos = new Set();
          const por = (e) => {
            const k = String(e == null ? "" : e).trim().toLowerCase();
            if (k && !vistos.has(k)) { vistos.add(k); out.push(k); }
          };
          por(p.email);
          if (Array.isArray(p.linkedEmails)) p.linkedEmails.forEach(por);
        }
      } catch (e) {
        console.warn("[flushNotifEmailDigest] não resolvi o endereço de " + uid + ":", e && e.message);
      }
      _cacheDeEnderecos.set(uid, out);
      return out;
    }

    /* Carrega a fila INTEIRA e agrupa por endereço já resolvido. Antes a consolidação era
     * `where('email','==',…)` por destinatário; com item por uid isso não alcança. A fila é
     * pequena por desenho (ela se esvazia a cada 5 min), então uma leitura só é mais barata
     * que uma consulta por pessoa — e evita o caso em que o MESMO aviso, enfileirado por uid
     * numa aba e por e-mail noutra, viraria dois e-mails. */
    const todosSnap = await db.collection("notif_email_queue").get();
    const porEndereco = new Map();
    const semDestino = [];
    for (const d of todosSnap.docs) {
      const it = Object.assign({ _id: d.id }, d.data());
      let enderecos = it.email ? [String(it.email).trim().toLowerCase()] : [];
      if (!enderecos.length && it.uid) enderecos = await enderecosDoUid(String(it.uid));
      if (!enderecos.length) { semDestino.push(it); continue; }
      enderecos.forEach((e) => {
        if (!porEndereco.has(e)) porEndereco.set(e, []);
        porEndereco.get(e).push(it);
      });
    }
    /* ⛔ ITEM SEM DESTINO NÃO FICA NA FILA PARA SEMPRE. Sem conta, sem e-mail, ou com o canal
     * desligado: não há para onde mandar, e mantê-lo faria a fila crescer sem fim e a
     * consolidação relê-lo a cada 5 minutos. Sai, e o motivo fica no log. */
    if (semDestino.length) {
      let lote = db.batch();
      semDestino.forEach((it) => lote.delete(db.collection("notif_email_queue").doc(it._id)));
      await lote.commit().catch((e) => console.warn("[flushNotifEmailDigest] limpeza sem-destino:", e && e.message));
      console.log("[flushNotifEmailDigest] " + semDestino.length + " item(ns) sem destino removidos (sem conta, sem e-mail ou canal desligado)");
    }

    /* Só descarrega quem tem item VENCIDO — o resto espera a própria janela, como antes. */
    const vencidos = new Set();
    dueSnap.forEach((d) => { vencidos.add(d.id); });

    let sent = 0;
    let repetidos = 0;
    for (const [email, itensDoEndereco] of porEndereco) {
      if (!itensDoEndereco.some((it) => vencidos.has(it._id))) continue;
      const items = itensDoEndereco.slice();
      items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      // v3.0.56: tema do destinatário (profile.theme) → e-mail segue claro/escuro
      // escolhido no app. Default dark (tema padrão). Busca por e-mail (com fallback
      // lowercase); se não achar, fica no dark — sem regressão.
      let _theme = "dark";
      try {
        // limit(8), não limit(1): o e-mail casa a lápide E o sobrevivente, e com limit(1) o
        // Firestore pode entregar justamente a morta — cujo `theme` é o de antes da fusão.
        let _uSnap = await db.collection("users").where("email", "==", email).limit(8).get();
        if (_uSnap.empty && email !== email.toLowerCase()) {
          _uSnap = await db.collection("users").where("email", "==", email.toLowerCase()).limit(8).get();
        }
        const _vivo = await _userVivo.userVivo(db, _uSnap);
        if (_vivo && _vivo.data.theme === "light") _theme = "light";
      } catch (e) { /* default dark */ }
      /* ⛔ O QUE JÁ SAIU NÃO SAI DE NOVO. A fila não tem identidade (`.add()` no cliente),
       * então o MESMO aviso pode estar ali duas vezes — e, se as cópias caírem em descargas
       * diferentes, a pessoa recebe dois e-mails idênticos. MEDIDO: 03/ago, o aviso do grupo
       * do WhatsApp saiu 3× para as mesmas duas pessoas, corpo igual, com 20 min entre os dois
       * primeiros. A regra mora em `digest-core.js`, que é testável.
       * ⚠️ CONSULTIVO, NUNCA BLOQUEANTE: se esta leitura falhar, `_jaSaiu` fica vazio e TUDO é
       * enviado — perder aviso é pior que repetir. [[feedback_a_defesa_vaza_pela_borda]] */
      const _regRef = db.collection("notifDigestSent")
        .doc(require("crypto").createHash("sha256").update(String(email)).digest("hex"));
      let _jaSaiu = {};
      try {
        const _regSnap = await _regRef.get();
        if (_regSnap.exists) _jaSaiu = (_regSnap.data() || {}).enviados || {};
      } catch (e) {
        console.warn("[flushNotifEmailDigest] registro do já-enviado ilegível — mandando tudo:", e && e.message);
      }
      const _agora = Date.now();
      const _corte = _semRepetidos(items, _jaSaiu, _agora, _JANELA_DO_JA_SAIU_MS);
      const novos = [];
      for (const item of _corte.vao) {
        const tournamentId = _testMode.notificationTournamentId(item);
        if (tournamentId) {
          // O modo Teste pode ter sido ligado depois de o aviso entrar na fila.
          // Sem confirmar a visibilidade, o aviso não pode sair. A limpeza da
          // fila continua abaixo, inclusive quando a consulta falha.
          try {
            const tournamentSnap = await db.collection('tournaments').doc(tournamentId).get();
            if (!tournamentSnap.exists || _testMode.active(tournamentSnap.data())) continue;
          } catch (error) {
            console.warn('[flushNotifEmailDigest] visibilidade ilegível:', tournamentId, error && error.message);
            continue;
          }
        }
        novos.push(item);
      }

      try {
        // ⚠️ A FILA SEMPRE SE LIMPA, inclusive o que foi cortado por repetição — senão o
        // repetido voltaria a cada 5 min para sempre. Só o E-MAIL é que deixa de sair.
        const _limpaAFila = async () => {
          let batch = db.batch();
          let n = 0;
          for (const it of items) {
            batch.delete(db.collection("notif_email_queue").doc(it._id));
            if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); }
          }
          if (n % 400 !== 0) await batch.commit();
        };

        if (novos.length === 0) {
          await _limpaAFila();
          repetidos += items.length;
          console.log("[flushNotifEmailDigest] nada novo pra", email, "— " + items.length + " item(ns) repetido(s), fila limpa");
          continue;
        }

        const subject = novos.length === 1
          ? ("scoreplace.app — " + (novos[0].tournamentName || "Notificação"))
          : ("scoreplace.app — " + novos.length + " novidades");
        /* ⛔⛔ A PROCEDÊNCIA VIAJA COM O DIGEST (24/set/2026). Um digest junta itens de
         * comunicados DIFERENTES, então o doc de `mail` leva a LISTA de ids — e é por ela que
         * o relatório de entrega sabe se uma falha é dele, em vez de adivinhar por endereço e
         * janela de tempo. Item legado sem id simplesmente não entra na lista, e o relatório
         * trata a falha como INDETERMINADA em vez de acusar alguém. */
        const commIds = [...new Set(novos.map((x) => String(x.commId || '')).filter(Boolean))];
        await _enqueueMail(db, {
          to: [email],
          replyTo: "scoreplace.app@gmail.com",
          message: { subject, html: _buildDigestHtml(novos, _theme), text: _buildDigestText(novos) },
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          spCommIds: commIds,
        });
        await _limpaAFila();
        repetidos += (items.length - novos.length);
        // ORDEM: o registro é o ÚLTIMO passo. Se ele falhar, o pior que acontece é uma
        // repetição lá na frente; se viesse antes, uma falha no envio calaria o aviso.
        try {
          await _regRef.set({
            enviados: _registroPodado(_jaSaiu, _corte.chaves, _agora, _JANELA_DO_JA_SAIU_MS),
            atualizadoEm: _agora,
          });
        } catch (e) {
          console.warn("[flushNotifEmailDigest] não gravei o registro do já-enviado:", e && e.message);
        }
        sent++;
      } catch (err) {
        console.error("[flushNotifEmailDigest] falha pra", email, err);
      }
    }
    console.log("[flushNotifEmailDigest] digests enviados:", sent, "| repetidos cortados:", repetidos,
      "| endereços com item vencido:", porEndereco.size, "| itens vencidos:", vencidos.size);
  }
);


// ─── Scheduled cleanup: old casual matches ───────────────────────────────────
// Finished casual match docs live in the top-level `casualMatches` collection.
// Each has `status: 'finished'` and `finishedAt` (ISO string) set the moment
// the match wraps up. Detailed per-player stats are persisted separately on
// each user's profile (see _buildAndPersistMatchRecord), so the room doc
// itself is disposable after 30 days. Keeps the collection bounded so the
// per-user `playerUids` array-contains query in getCasualMatchHistory stays
// cheap as the app grows.
exports.cleanupOldCasualMatches = onSchedule(
  {
    // a cada 30min para honrar o TTL de 2h de inatividade em salas ativas
    // (pior caso: sala dissolve até 30min após completar 2h sem pontos).
    schedule: "every 30 minutes",
    timeZone: "America/Sao_Paulo",
    region: "us-central1",
  },
  async () => {
    const db = admin.firestore();
    // v4.0.9: UMA varredura só, SEM query indexada. A versão anterior fazia
    // primeiro um where(status==finished).where(finishedAt<thr) que exigia um
    // índice composto (status, finishedAt) — que NÃO existia. Resultado: a função
    // lançava FAILED_PRECONDITION logo no passo 1 e os passos 2/3 (dissolver salas
    // inativas + limpar ponteiros) NUNCA rodavam → salas mortas sobreviviam por
    // semanas e usuários caíam nelas. Agora um único get() resolve finished+stale,
    // client-side, sem depender de índice (a coleção é pequena).
    // Regras:
    //   • status='finished': registro histórico → apaga só após 30 dias.
    //   • status='active'  : sala em jogo → dissolve se inativa > 2h (sem pontos).
    //   • setup/waiting/outro: dissolve se inativa > 12h.
    // lastActivityAt é escrito pelo cliente a cada ponto (_syncLiveState); na
    // ausência cai em finishedAt/updatedAt/createdAt. Sem timestamp = legado → apaga.
    const now = Date.now();
    const threshold30d = now - 30 * 24 * 60 * 60 * 1000;
    const cutoff2h  = now - 2  * 60 * 60 * 1000;
    const cutoff12h = now - 12 * 60 * 60 * 1000;
    const _ts = (raw) => { if (!raw) return 0; const p = Number(raw); return (!isNaN(p) && p > 1e12) ? p : new Date(raw).getTime(); };
    let deletedFinished = 0;
    let deletedStale = 0;
    const allSnap = await db.collection("casualMatches").get();
    let batch = db.batch();
    let inBatch = 0;
    for (const doc of allSnap.docs) {
      const d = doc.data() || {};
      let del = false;
      if (d.status === "finished") {
        const ft = _ts(d.finishedAt || d.updatedAt || d.createdAt);
        if (ft === 0 || ft < threshold30d) { del = true; deletedFinished++; }
      } else {
        const ts = _ts(d.lastActivityAt || d.updatedAt || d.createdAt);
        const cutoff = d.status === "active" ? cutoff2h : cutoff12h;
        if (ts === 0 || ts < cutoff) { del = true; deletedStale++; }
      }
      if (del) {
        batch.delete(doc.ref); inBatch++;
        if (inBatch >= 400) { await batch.commit(); batch = db.batch(); inBatch = 0; }
      }
    }
    if (inBatch > 0) await batch.commit();

    // (3) v2.1.75: limpa ponteiros `activeCasualRoom` PENDURADOS — perfis que
    // apontam pra uma sala que não existe mais (dissolvida acima) ou finalizada.
    // Sem isso, ao abrir o app o usuário era puxado pra uma partida casual morta.
    // Conjunto de roomCodes VIVOS (não-finished) APÓS as deleções acima.
    const liveRooms = new Set();
    const liveSnap = await db.collection("casualMatches").get();
    liveSnap.forEach((doc) => {
      const d = doc.data() || {};
      if (d.roomCode && d.status !== "finished") liveRooms.add(String(d.roomCode).toUpperCase());
    });
    let clearedPointers = 0;
    const usersSnap = await db.collection("users").get();
    let pBatch = db.batch();
    let pIn = 0;
    for (const doc of usersSnap.docs) {
      const acr = (doc.data() || {}).activeCasualRoom;
      if (acr && !liveRooms.has(String(acr).toUpperCase())) {
        pBatch.update(doc.ref, { activeCasualRoom: null });
        pIn++; clearedPointers++;
        if (pIn >= 400) { await pBatch.commit(); pBatch = db.batch(); pIn = 0; }
      }
    }
    if (pIn > 0) await pBatch.commit();

    console.log(`[cleanupOldCasualMatches] finished>30d=${deletedFinished} | active>2h=${deletedStale} | ponteirosLimpos=${clearedPointers}`);
  }
);

// ─── Scheduled cleanup: abandoned Firebase Auth accounts + merged ghosts ─────
//
// Dois tipos de lixo limpos aqui:
//
// TIPO 1 — "Incompletos": contas Auth sem doc Firestore (iniciaram login mas
// nunca completaram o perfil). Regra: criada + último login ambos > 30 dias.
// Por que 30 dias? Alguém pode receber convite de torneio, iniciar o flow e
// demorar semanas pra voltar. 30 dias = definitivamente abandonado.
//
// TIPO 2 — "Ghosts": contas cuja duplicata foi mergeada em outra conta. O doc
// Firestore fica com `mergedInto: <uid_canonico>` como tombstone.
//
// ⛔ A LÁPIDE NÃO SE APAGA — ISTO AQUI JÁ APAGOU UMA PESSOA REAL (30/ago/2026).
// Este bloco dizia "após 7 dias do merge o ghost é apagado de Auth E Firestore — sem
// fantasmas no sistema", e a premissa ("após o merge a conta não tem mais dados úteis") é
// FALSA: o uid antigo continua gravado nos JOGOS, e é a lápide que permite ao resolvedor
// seguir dele até a conta viva. Apagar a lápide não some com um fantasma — quebra toda
// referência histórica àquele uid.
//
// O CASO MEDIDO, ponta a ponta: a Loraine criou uma conta Google em 27/ago 23:03; a dedup
// fundiu a antiga (e-mail/senha) na nova às 23:05, gravando a lápide; às 04:15 do dia
// seguinte ESTA rotina apagou a conta antiga inteira, lápide junto. Resultado na tela do
// dono: o card do jogo mostrando "…" no lugar do nome dela, porque o uid gravado no jogo
// não resolvia mais pra lugar nenhum.
//
// ⛔ E ELA NÃO DEVERIA NEM TER PASSADO NA PENEIRA DOS 7 DIAS: a idade da lápide era lida de
// `updatedAt || createdAt`, e o merge NÃO mexe nesses campos — ele grava `mergedAt`. O
// `updatedAt` dela era de 19/ago, então uma lápide de DOIS MINUTOS foi julgada com 9 dias e
// morreu na mesma noite. Pior: sem nenhum carimbo, `mergedMs` virava 0 e o `if (mergedMs &&
// …)` deixava PASSAR — idade desconhecida resultava em APAGAR, que é o default errado.
//
// AGORA: a idade sai de `mergedAt` (o campo que o merge de fato grava), desconhecida =
// PULA, e o documento Firestore NUNCA é apagado. Só a conta Auth órfã sai — o login já é
// feito pela conta canônica, e o merge (`mergeKeepOlder`) inclusive já apaga o Auth do drop
// no ato, o que torna esta passagem quase sempre um no-op.
// [[project_lapide_mergedinto_e_carga_nao_lixo]] [[project_fusao_indevida_cilone]]
//
// Implementação segura:
// - Pagina via listUsers() (1000 por vez)
// - Checa Firestore em lotes de 50
// - Contas com perfil real nunca são tocadas
exports.cleanupAbandonedAuth = onSchedule(
  {
    schedule: "every day 04:15",
    timeZone: "America/Sao_Paulo",
    region: "us-central1",
    timeoutSeconds: 300,
    memory: "256MiB",
  },
  async () => {
    const db = admin.firestore();
    const auth = admin.auth();
    const ABANDONED_THRESHOLD_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias
    /* ⛔⛔ O PRAZO É O MESMO DA REVERSÃO, E SAI DO MESMO LUGAR.
     * Isto eram 7 dias fixos. Quando a fusão passou a poder ser desfeita em 30
     * (ordem do dono, 13/set/2026), esta varredura teria apagado a conta absorvida no 8º dia
     * — e a reversão prometida na tela não teria mais o que restaurar. Dois prazos escritos
     * em lugares diferentes divergem; este LÊ o da reversão. */
    const GHOST_THRESHOLD_MS     = _desfazer.JANELA_DIAS * 24 * 60 * 60 * 1000;
    const now = Date.now();
    let totalChecked = 0;
    let deletedAbandoned = 0;
    let deletedGhosts = 0;
    let pageToken = undefined;

    do {
      const listResult = await auth.listUsers(1000, pageToken);
      totalChecked += listResult.users.length;

      // Candidatos a incompletos (> 30 dias, sem login recente)
      const candidates = listResult.users.filter((u) => {
        const createdMs = u.metadata && u.metadata.creationTime
          ? new Date(u.metadata.creationTime).getTime() : 0;
        if (now - createdMs < ABANDONED_THRESHOLD_MS) return false;
        const lastSignInMs = u.metadata && u.metadata.lastSignInTime
          ? new Date(u.metadata.lastSignInTime).getTime() : 0;
        if (now - lastSignInMs < ABANDONED_THRESHOLD_MS) return false;
        return true;
      });

      // Todos os usuários (para detectar ghosts mesmo recentes)
      const allUsers = listResult.users;

      // ── TIPO 1: Incompletos sem Firestore doc ────────────────────────
      for (let i = 0; i < candidates.length; i += 50) {
        const batch = candidates.slice(i, i + 50);
        const refs = batch.map((u) => db.collection("users").doc(u.uid));
        const snaps = await db.getAll(...refs);
        for (let j = 0; j < batch.length; j++) {
          if (!snaps[j].exists) {
            try {
              await auth.deleteUser(batch[j].uid);
              deletedAbandoned++;
              console.log(`[cleanupAbandonedAuth] abandoned: uid=${batch[j].uid} email=${batch[j].email || batch[j].phoneNumber || "(anon)"}`);
            } catch (err) {
              console.warn(`[cleanupAbandonedAuth] failed abandoned uid=${batch[j].uid}:`, err.message);
            }
          }
        }
      }

      // ── TIPO 2: Ghosts com mergedInto ───────────────────────────────
      // Lê os docs Firestore de todos os usuários desta página em lotes de 50
      for (let i = 0; i < allUsers.length; i += 50) {
        const batch = allUsers.slice(i, i + 50);
        const refs = batch.map((u) => db.collection("users").doc(u.uid));
        const snaps = await db.getAll(...refs);
        for (let j = 0; j < batch.length; j++) {
          if (!snaps[j].exists) continue; // incompleto — já tratado acima
          const data = snaps[j].data() || {};
          if (!data.mergedInto) continue; // conta real — não tocar
          /* ⭐ A IDADE SAI DE `mergedAt`, que é o campo que o merge REALMENTE grava
           * (mergeKeepOlder e os outros três pontos gravam `mergedInto` + `mergedAt`
           * juntos). `updatedAt`/`createdAt` descrevem a vida da PESSOA, não a da lápide —
           * e foi lendo eles que uma lápide de dois minutos foi julgada com nove dias. */
          const _ts = data.mergedAt;
          const mergedMs = (_ts && typeof _ts.toMillis === "function") ? _ts.toMillis()
            : (_ts && typeof _ts === "string") ? new Date(_ts).getTime() : 0;
          /* ⛔ SEM CARIMBO, NÃO SE DECIDE. Antes, `mergedMs = 0` caía no `if (mergedMs && …)`
           * e seguia direto pra exclusão: idade desconhecida virava "apagar". O default de
           * uma rotina destrutiva tem que ser NÃO FAZER. */
          if (!mergedMs) {
            console.warn(`[cleanupAbandonedAuth] ghost sem mergedAt — PULANDO uid=${batch[j].uid}`);
            continue;
          }
          if ((now - mergedMs) < GHOST_THRESHOLD_MS) continue; // recente, aguardar
          /* ⛔ SÓ O AUTH ÓRFÃO SAI. O documento Firestore É A LÁPIDE e fica PRA SEMPRE: o uid
           * antigo segue gravado nos jogos, e é por ela que o resolvedor chega na conta viva.
           * Apagá-lo foi o que pôs "…" no lugar do nome da Loraine no card. */
          try {
            await auth.deleteUser(batch[j].uid);
          } catch (err) {
            if (err.code !== "auth/user-not-found") {
              console.warn(`[cleanupAbandonedAuth] failed ghost auth uid=${batch[j].uid}:`, err.message);
              continue;
            }
          }
          deletedGhosts++;
          console.log(`[cleanupAbandonedAuth] ghost auth removido (lápide PRESERVADA): uid=${batch[j].uid} mergedInto=${data.mergedInto}`);
        }
      }

      pageToken = listResult.pageToken;
    } while (pageToken);

    console.log(`[cleanupAbandonedAuth] checked=${totalChecked} abandoned=${deletedAbandoned} ghosts=${deletedGhosts}`);
  }
);

// ─── Scheduled cleanup: expired proof tokens ─────────────────────────────────
// Os tokens de confirmação de e-mail guardam o link oficial por prazo curto
// para impedir que um scanner o consuma antes do navegador da pessoa.
/* ⛔ L4.P13 — O COMENTÁRIO PROMETIA 3x AO DIA E O CÓDIGO RODAVA 1x.
 * Achado da auditoria (L4, item c) e reconferido em 12/set/2026: a linha acima já dizia
 * "04:30, 12:30, 20:30" desde a v1.0.34-beta, mas o agendamento era `every day 04:30`.
 * Não é cosmético: cada documento carrega o código de confirmação encapsulado e expira
 * em 90 minutos. Rodando 1x ao dia, um documento já vencido ficava guardado por até ~24h em
 * vez de ~8h — três vezes a janela de exposição que alguém tinha decidido aceitar.
 * O código passa a cumprir o que estava escrito. ⚠️ Varri as OUTRAS 11 funções agendadas
 * comparando comentário e cadência: esta era a única divergente. */
exports.cleanupExpiredProofTokens = onSchedule(
  {
    schedule: "30 4,12,20 * * *",
    timeZone: "America/Sao_Paulo",
    region: "us-central1",
  },
  async () => {
    const db = admin.firestore();
    // expiresAt foi salvo como JS Date (Timestamp no Firestore). Comparação
    // direta com new Date() funciona via Timestamp.fromDate equivalência.
    const now = new Date();
    const delVerificationLinks = await _batchDeleteQuery(
      db.collection("emailVerificationLinks").where("expiresAt", "<", now));
    // v2.4.24: limpa também os tokens/códigos expirados da autenticação por
    // celular no gate (gateTokens/{token} e gateVerifications/{uid}).
    const delGateTokens = await _batchDeleteQuery(
      db.collection("gateTokens").where("expiresAt", "<", now));
    const delGateVerif = await _batchDeleteQuery(
      db.collection("gateVerifications").where("expiresAt", "<", now));

    /* ⛔ L4.P14 — O MESMO CAMPO COM TRÊS TIPOS: POR ISSO NUNCA FORAM VARRIDAS.
     * MEDIDO em 12/set/2026, em produção: `emailVerifications` com 18 documentos, TODOS
     * vencidos; `mergeTokens` com 9, TODOS vencidos. São artefatos de PROVA DE POSSE — token
     * de verificação de e-mail e token de fusão de contas, cada um com o e-mail dentro.
     * A causa de nunca terem sido limpas está no schema: `expiresAt` é **texto ISO** em
     * `emailVerifications`, **Timestamp** em `mergeTokens` e **número** em `emailVerifyCodes`.
     * O Firestore compara DENTRO do tipo — quem escrevesse a consulta padrão com um `Date`
     * receberia zero em duas delas, em silêncio, e concluiria que estava tudo limpo. É a
     * mesma família do "não achei vs. não consegui olhar" da L16.
     * ⚠️ Por isso cada uma é consultada com o valor NO SEU TIPO. Se um dia os três forem
     * unificados, esta função é o lugar de acertar — e o teste ao lado falha se alguém
     * trocar o tipo sem trocar a consulta. */
    const nowIso = now.toISOString();
    const nowMs = now.getTime();
    const delVerif = await _batchDeleteQuery(
      db.collection("emailVerifications").where("expiresAt", "<", nowIso));   // texto ISO
    const delMerge = await _batchDeleteQuery(
      db.collection("mergeTokens").where("expiresAt", "<", now));             // Timestamp
    const delCodes = await _batchDeleteQuery(
      db.collection("emailVerifyCodes").where("expiresAt", "<", nowMs));      // número (epoch ms)
    const expiredTeamInvites = await db.collection("teamRoleInvites")
      .where("expiresAtMs", "<", nowMs).limit(200).get();
    if (!expiredTeamInvites.empty) {
      const batch = db.batch();
      expiredTeamInvites.docs.forEach((doc) => {
        const invite = doc.data() || {};
        batch.delete(doc.ref);
        if (invite.mailId) batch.delete(db.collection("mail").doc(String(invite.mailId)));
      });
      await batch.commit();
    }
    console.log(`[cleanupExpiredProofTokens] provas vencidas: emailVerificationLinks=${delVerificationLinks} emailVerifications=${delVerif} mergeTokens=${delMerge} emailVerifyCodes=${delCodes}`);
    /* ⛔⛔ A QUEIMA DO DESAFIO DE PASSKEY TAMBÉM VENCE, E TEM DE SER VARRIDA AQUI — achado na 4ª
     * rodada de revisão da leva (25/set/2026).
     * Eu havia escrito no código que o documento "morre sozinho por `expiraEm`". Isso só é verdade se
     * existir uma política de TTL configurada no Firestore, que é passo de CONSOLE — fora do repo,
     * fora do teste, invisível para quem lê. Ou seja: eu tinha anotado uma limpeza que não existia, e
     * cada entrada bem-sucedida deixaria um documento para sempre.
     * ⇒ A limpeza passa a ser ESTA, que é versionada, conferível por teste e roda três vezes ao dia.
     * ⚠️ O prazo da queima é 10× o do desafio de propósito: ela precisa sobreviver ao desafio, senão
     * uma assinatura reapresentada tarde não encontraria a queima. Varrer antes disso reabriria a
     * repetição — por isso a varredura olha `expiraEm`, e não a data de criação. */
    const delQueimas = await _batchDeleteQuery(
      db.collection("passkeyChallenges").where("expiraEm", "<", now));        // Timestamp
    console.log(`[cleanupExpiredProofTokens] gateTokens=${delGateTokens} gateVerifications=${delGateVerif} passkeyChallenges=${delQueimas} (threshold: ${now.toISOString()})`);
  }
);

// ─── Scheduled backup: full Firestore export to Cloud Storage ───────────────
// Roda diariamente às 04:00 BRT (depois dos cleanups) e dispara um export
// nativo do Firestore pra um bucket Cloud Storage. Bucket tem lifecycle rule
// que auto-deleta exports com mais de 30 dias.
//
// ⚠️ PRÉ-REQUISITOS pra ativar (one-time, fora do código):
//
// 1. Criar bucket dedicado pra backups (Cloud Console ou gcloud):
//      gcloud storage buckets create gs://scoreplace-firestore-backup \
//        --project=scoreplace-app \
//        --location=southamerica-east1 \
//        --uniform-bucket-level-access
//
// 2. Configurar lifecycle pra auto-delete após 30 dias:
//      cat > /tmp/lifecycle.json << 'JSON'
//      {"lifecycle":{"rule":[{"action":{"type":"Delete"},"condition":{"age":30}}]}}
//      JSON
//      gcloud storage buckets update gs://scoreplace-firestore-backup \
//        --lifecycle-file=/tmp/lifecycle.json
//
// 3. Conceder à service account das Functions a role
//    `Cloud Datastore Import Export Admin` E `Storage Admin` no bucket:
//      SA="$(gcloud projects describe scoreplace-app --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
//      gcloud projects add-iam-policy-binding scoreplace-app \
//        --member="serviceAccount:$SA" \
//        --role="roles/datastore.importExportAdmin"
//      gcloud storage buckets add-iam-policy-binding \
//        gs://scoreplace-firestore-backup \
//        --member="serviceAccount:$SA" \
//        --role="roles/storage.admin"
//
// 4. Deploy:  firebase deploy --only functions:backupFirestore
//
// Depois do primeiro run, conferir no Cloud Console > Storage > o bucket
// que tem subpastas tipo `2026-04-29T04-00-00/` com `metadata` e `output-N`.
// Restore (manual em desastre):
//      gcloud firestore import gs://scoreplace-firestore-backup/<DATA>
//
// Doc completa: docs/backup.md
exports.backupFirestore = onSchedule(
  {
    schedule: "every day 04:00",
    timeZone: "America/Sao_Paulo",
    region: "southamerica-east1", // mesma region do bucket pra evitar egress
    timeoutSeconds: 540, // 9 min — export é assíncrono, só dispara o job
    memory: "256MiB",
    retryConfig: { retryCount: 1 },
  },
  async () => {
    const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || "scoreplace-app";
    const bucketName = "scoreplace-firestore-backup";
    const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const outputUriPrefix = `gs://${bucketName}/${ts}`;

    // Usa @google-cloud/firestore-admin via Admin SDK ou direct REST.
    // SDK mais limpo:
    const { FirestoreAdminClient } = require("@google-cloud/firestore").v1;
    const client = new FirestoreAdminClient();
    const databaseName = client.databasePath(projectId, "(default)");

    console.log(`[backupFirestore] disparando export pra ${outputUriPrefix}`);

    try {
      const [operation] = await client.exportDocuments({
        name: databaseName,
        outputUriPrefix: outputUriPrefix,
        collectionIds: [], // vazio = export tudo (alpha tem ~9 collections)
      });
      console.log(`[backupFirestore] operation iniciada:`, operation.name);
      // Não bloqueia esperando — export pode levar minutos. O Cloud Operations
      // log mostra progresso. Retorna sucesso assim que o job foi disparado.
    } catch (err) {
      console.error(`[backupFirestore] falha ao disparar export:`, err);
      throw err; // marca a função como falha pro retry kick in
    }
  }
);

// ─── Lembrete de torneio CONFIÁVEL (item 7) ─────────────────────────────────
// ANTES o lembrete (7d/2d/dia) só saía quando ALGUÉM abria o app (_checkTournamentReminders
// no cliente, dedup por localStorage por-dispositivo). Quem não abria no dia certo NUNCA
// recebia — gente ficou sem aviso do torneio real. Agora uma CF AGENDADA roda todo dia e
// entrega server-side, com dedup POR TORNEIO (t.remindersSent.rNd) e idempotência por notif
// doc determinístico. Espelha EXATAMENTE as janelas/níveis do cliente (reminder-core.js, o
// mesmo módulo, testado). Respeita notifyLevel/notifyPlatform/notifyEmail de cada um e o
// killswitch do Sandbox (isSandbox/notificationsMuted). E-mail via a MESMA fila digest do
// comunicado do organizador (notif_email_queue → flushNotifEmailDigest). Ver
// [[project_tournament_reminder_cf]]. O cliente deixa de disparar (fim do envio duplo).
// Deploy:  firebase deploy --only functions:sendTournamentReminders
const { runTournamentReminders: _runTournamentReminders } = require("./reminder-run");
exports.sendTournamentReminders = onSchedule(
  { schedule: "every day 09:00", timeZone: "America/Sao_Paulo", region: "us-central1",
    timeoutSeconds: 300, memory: "256MiB" },
  async () => { await _runTournamentReminders(admin.firestore(), Date.now()); }
);

// ─── Torneios ABANDONADOS: avisa 48h antes e encerra por inatividade ─────────
// Pedido do dono (02/ago/2026): torneio de 1 dia que nunca chegou à final e que o
// organizador nunca encerrou fica aparecendo pra todo usuário novo. Medido: de 8 torneios
// vivos, 4 abandonados.
//
// A REGRA MORA SÓ AQUI (abandon-core). O cliente não recalcula nada — ele lê `autoClosed` e
// obedece. Sem espelho, sem drift.
//
// Encerrar NÃO fecha a classificação (sem pódio/troféu/título) e deixa o torneio reabrível
// pelo organizador informando as datas. Liga/Pontos Corridos nunca entra: é temporada
// contínua. Quem nunca teve placar não é encerrado — só sai da vitrine, e isso é decisão de
// leitura no cliente, sem escrita nenhuma.
// Deploy:  firebase deploy --only functions:sweepAbandonedTournaments
const { runAbandonSweep: _runAbandonSweep } = require("./abandon-run");
exports.sweepAbandonedTournaments = onSchedule(
  { schedule: "every day 04:00", timeZone: "America/Sao_Paulo", region: "us-central1",
    timeoutSeconds: 540, memory: "256MiB" },
  async () => { await _runAbandonSweep(admin.firestore(), Date.now()); }
);

// ─── Cobrança DIÁRIA de celular no perfil (Confra) ───────────────────────────
// Pedido do dono (19/ago/2026): reenviar o pedido de Whats no perfil todo dia a
// quem AINDA não cadastrou; quem cadastrou nunca mais recebe; e o consolidado pro
// dono mostra, POR LEVA, quem recebeu e quantos atenderam. A leva fica GRAVADA em
// phoneNudgeWaves/{dia}__{torneio} — foi a ausência disso que tornou "quantos
// atenderam?" incalculável no envio manual do dia 18. A regra mora em
// phone-nudge-core.js (puro, testado); o I/O em phone-nudge-run.js.
// ⚠️ NASCE EM ENSAIO: só o consolidado sai até appConfig/phoneNudge.enabled=true.
// Ver [[project_cobranca_de_celular_no_perfil]].
// Deploy:  firebase deploy --only functions:nudgeMissingPhones
const { runPhoneNudge: _runPhoneNudge } = require("./phone-nudge-run");
exports.nudgeMissingPhones = onSchedule(
  { schedule: "every day 09:30", timeZone: "America/Sao_Paulo", region: "us-central1",
    timeoutSeconds: 540, memory: "256MiB" },
  async () => { await _runPhoneNudge(admin.firestore(), Date.now()); }
);

// ─── Conta no Auth SEM perfil no Firestore (conta órfã) ──────────────────────
// MEDIDO em 22/ago/2026: 236 contas no Auth × 248 docs em `users/` → 2 órfãs,
// ambas Apple com e-mail oculto, ambas com lastSignIn == creation (entraram uma
// vez e nunca voltaram). Sem doc de perfil a pessoa não existe pro app: não
// aparece na busca, não entra em lista de espera, não se inscreve — e o
// organizador vê "Jogador sem perfil (XXXX)".
//
// O cliente já foi endurecido (prazo nas idas à rede, escrita com espera/retry/
// Sentry, semente gravada assim que o resgate responde — js/views/auth.js), mas
// se o Firestore RECUSAR a escrita, ou a aba morrer no meio, não sobra ninguém
// pra tentar de novo: essas pessoas não voltam. Esta varredura é esse "alguém".
//
// ⚠️ E TEM PRAZO: a cleanupAbandonedAuth (04:15) APAGA do Auth conta sem doc com
// mais de 30 dias. Sem esta cura, órfã vira conta deletada em silêncio.
//
// ⛔ NÃO cria perfil de quem tem entrada em `loginRedirects` — é o doc inexistente
// que faz o resgate de conta absorvida funcionar (v1.2.9). A regra mora em
// orphan-profile-core.js (puro, testado); o I/O em orphan-profile-run.js.
// ⚠️ NASCE EM ENSAIO: só mede até appConfig/orphanProfiles.enabled = true.
// Deploy:  scripts/deploy-functions.sh main
const { run: _runOrphanProfiles } = require("./orphan-profile-run");
exports.healOrphanProfiles = onSchedule(
  { schedule: "every day 05:10", timeZone: "America/Sao_Paulo", region: "us-central1",
    timeoutSeconds: 540, memory: "256MiB" },
  async () => { await _runOrphanProfiles(admin.auth(), admin.firestore(), Date.now()); }
);

/* ⛔ AS DUAS PORTAS DE E-MAIL DE CONTA ERAM ABERTAS E SEM LIMITE NENHUM.
 *
 * MEDIDO em 13/set/2026: `sendVerificationEmail` e `sendPasswordReset` são
 * `onCall` **sem `request.auth`** — de propósito, porque quem precisa entrar ainda não entrou
 * — e recebem o endereço de destino do PAYLOAD DO CLIENTE. Nenhuma delas tinha cooldown,
 * throttle ou contador: qualquer pessoa na internet podia fazer o NOSSO remetente despejar
 * mensagem ilimitada em QUALQUER endereço que digitasse.
 * Só `sendVerificationCode` tinha freio (45 s), e mesmo assim por ler-e-depois-gravar, fora
 * de transação.
 *
 * E não é só abuso teórico: na coleção `mail` há **25 pares** de "Confirme seu e-mail" /
 * "Redefinir sua senha" para o MESMO endereço a menos de 3 horas, vários no MESMO SEGUNDO —
 * pedido em duplicata que ninguém barrava.
 *
 * ⭐ O limite é por ENDEREÇO DE DESTINO, que é quem sofre: é a caixa dele que enche. Conta
 * toda tentativa, exista conta ou não — então a recusa NÃO revela se o endereço tem cadastro
 * (mesma disciplina da L14.P2, em que a FORMA da resposta vazava).
 * ⚠️ Reusa `_throttleHit`, que desde a L14.P1 trata DISPUTA como batida — sem isso, quanto
 * mais rápido o ataque, menos ele seria limitado. [[feedback_a_defesa_vaza_pela_borda]] */
const _TETO_EMAIL_DE_CONTA_POR_MIN = 3;

async function _barraSeAbusar(db, porta, email) {
  if (await _throttleHit(db, "accountEmailThrottle", porta + ":" + String(email || "").toLowerCase(), _TETO_EMAIL_DE_CONTA_POR_MIN)) {
    console.warn("[" + porta + "] limite por endereço atingido");
    throw new HttpsError("resource-exhausted", "muitos pedidos para este e-mail. aguarde um minuto.");
  }
}

// ─── sendVerificationEmail (v1.9.83) ────────────────────────────────────────
// Substitui o e-mail de verificação PADRÃO do Firebase (remetente
// noreply@scoreplace-app.firebaseapp.com, que cai no spam e é só um link cru)
// por um e-mail RICO com botão CTA, enviado pelo nosso SMTP
// (scoreplace.app@gmail.com via extension firestore-send-email). Gera o link
// oficial de verificação via Admin SDK generateEmailVerificationLink().
//
// Deploy:  firebase deploy --only functions:sendVerificationEmail
//
// v2.1.79: o endpoint generateEmailVerificationLink do Auth tem JANELAS de
// indisponibilidade transitória (~10s) maiores que a janela de retry antiga
// (~4,2s). Caso real (logs 2026-06-06 13:23:52→13:24:02): 5+ invocações
// concorrentes de contas DIFERENTES falharam todas com auth/internal-error na
// mesma janela de ~10s, e minutos depois voltou a funcionar. Como o gate de
// verificação é obrigatório, o usuário ficava PRESO sem e-mail. Fix em 2 camadas:
//   (1) janela de retry in-request alargada p/ ~13,5s (_genVerificationLink);
//   (2) na falha final NÃO joga erro — enfileira em pendingEmailVerifications,
//       que drainPendingVerifications drena assim que o Auth volta (≤2 min).

// Gera o link oficial de verificação com retry (cobre soluço transitório do
// backend do Auth). Retorna o link ou null se falhar todas as tentativas.
async function _genVerificationLink(email) {
  const actionCodeSettings = { url: "https://scoreplace.app/", handleCodeInApp: false };
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      return await admin.auth().generateEmailVerificationLink(email, actionCodeSettings);
    } catch (err) {
      console.error("[verifyLink] tentativa " + attempt + "/6 falhou:",
        (err && (err.code || err.message)) || err);
      if (attempt < 6) await new Promise((r) => setTimeout(r, attempt * 900));
    }
  }
  return null;
}

// Monta o HTML + texto do e-mail RICO de confirmação de conta.
function _buildVerificationEmailContent(link, name) {
  const greetName = name ? (", " + name) : "";
  const safeGreet = greetName.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const safeLinkAttr = link.replace(/"/g, "&quot;");
  const safeLinkText = link.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const html =
    '<!DOCTYPE html><html><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1.0">' +
    '<title>Confirme seu e-mail — scoreplace.app</title></head>' +
    '<body style="margin:0;padding:0;background:#0f172a;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;">' +
      '<table cellspacing="0" cellpadding="0" border="0" width="100%" style="background:#0f172a;padding:40px 16px;">' +
        '<tr><td align="center">' +
          '<table cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width:520px;background:#111827;border-radius:14px;overflow:hidden;box-shadow:0 8px 32px rgba(0,0,0,0.3);">' +
            '<tr><td style="padding:20px 32px 4px;text-align:center;">' +
              '<div style="font-size:1.4rem;line-height:1;margin-bottom:2px;">🎾</div>' +
              '<div style="font-size:0.92rem;font-weight:700;color:#fbbf24;letter-spacing:0.2px;">scoreplace.app</div>' +
            '</td></tr>' +
            '<tr><td style="padding:24px 32px 8px;text-align:center;color:#e5e7eb;">' +
              '<p style="margin:0 0 6px;font-size:1.05rem;font-weight:700;color:#fff;">Bem-vindo' + safeGreet + '! 🎉</p>' +
              '<p style="margin:0 0 18px;font-size:0.92rem;color:#cbd5e1;">Falta só confirmar seu e-mail pra começar.</p>' +
              '<table cellspacing="0" cellpadding="0" border="0" align="center" style="margin:0 auto;">' +
                '<tr><td style="background:#10b981;background:linear-gradient(180deg,#34d399 0%,#10b981 55%,#059669 100%);border-top:2px solid #6ee7b7;border-bottom:5px solid #047857;border-radius:12px;box-shadow:0 6px 14px rgba(5,150,105,0.4);">' +
                  '<a href="' + safeLinkAttr + '" style="display:inline-block;padding:16px 44px;color:#ffffff;text-decoration:none;font-weight:800;font-size:1.05rem;letter-spacing:0.3px;text-shadow:0 -1px 0 rgba(0,0,0,0.25);">' +
                    '✅ Confirmar minha conta' +
                  '</a>' +
                '</td></tr>' +
              '</table>' +
            '</td></tr>' +
            '<tr><td style="padding:20px 32px 28px;color:#cbd5e1;">' +
              '<p style="margin:0 0 16px;font-size:0.84rem;line-height:1.55;color:#94a3b8;text-align:center;">' +
                'Depois de confirmar, volte ao app e clique em <b style="color:#cbd5e1;">"Já confirmei"</b>.' +
              '</p>' +
              '<p style="margin:16px 0 0;font-size:0.76rem;color:#94a3b8;line-height:1.5;border-top:1px solid #374151;padding-top:16px;">' +
                'Não consegue clicar no botão? Copie e cole este endereço no navegador:<br>' +
                '<span style="color:#cbd5e1;word-break:break-all;font-family:monospace;font-size:0.7rem;">' + safeLinkText + '</span>' +
              '</p>' +
              '<p style="margin:16px 0 0;font-size:0.74rem;color:#94a3b8;line-height:1.5;">' +
                'Não criou essa conta? Pode ignorar este e-mail. ' +
                'Dúvidas: <a href="mailto:scoreplace.app@gmail.com" style="color:#fbbf24;">scoreplace.app@gmail.com</a>.' +
              '</p>' +
            '</td></tr>' +
            '<tr><td style="padding:14px 32px;text-align:center;background:#0f172a;border-top:1px solid #1e293b;">' +
              '<p style="margin:0;font-size:0.7rem;color:#64748b;">scoreplace.app · Jogue em outro nível · ' + new Date().getFullYear() + '</p>' +
            '</td></tr>' +
          '</table>' +
        '</td></tr>' +
      '</table>' +
    '</body></html>';
  const text =
    "scoreplace.app — confirme seu e-mail\n\n" +
    "Bem-vindo" + (name ? (", " + name) : "") + "! Falta confirmar seu e-mail.\n\n" +
    "Confirme clicando no link abaixo (ou copie e cole no navegador):\n\n" +
    link + "\n\n" +
    "Depois de confirmar, volte ao app e clique em \"Já confirmei\".\n\n" +
    "Não criou essa conta? Pode ignorar este e-mail.\n" +
    "Dúvidas: scoreplace.app@gmail.com\n\n" +
    "scoreplace.app · Jogue em outro nível";
  return { html, text };
}

// Enfileira o e-mail rico de verificação na coleção mail/ (SMTP via extensão
// firestore-send-email). Lança se o add falhar.
// O redirecionamento no e-mail de confirmação protege o código de uso único que
// `generateEmailVerificationLink` devolve contra prefetch de scanner.
// USO ÚNICO; scanner anti-phishing (Outlook/corp, e o Gmail também) prefetcha o link pra
// checar e CONSOME o código antes do humano clicar → "link inválido" e a pessoa nunca entra.
// Evidência em prod (jul/2026): 7 contas travadas no gate — Val pediu 3 confirmações,
// Paulo 3 resets de senha (culpando a senha), Zilda recebia 32 e-mails do app mas não
// conseguia entrar, e está inscrita na Confra. Agora o e-mail aponta pra
// scoreplace.app/?vt=TOKEN: o scanner faz GET/HEAD na nossa URL e só o navegador
// da pessoa resolve o código. A coleção é exclusiva de confirmação de e-mail.
async function _wrapVerificationLink(firebaseLink) {
  // Esta coleção nunca pode transportar URL de login. A guarda fica ao lado da
  // escrita para que qualquer novo chamador seja recusado antes de persistir.
  if (!firebaseLink || !/[?&]mode=verifyEmail(?:&|$)/.test(firebaseLink)) {
    throw new Error("emailVerificationLinks aceita apenas links de confirmação de e-mail");
  }
  const crypto = require("crypto");
  const token = crypto.randomBytes(18).toString("base64url");
  try {
    await admin.firestore().collection("emailVerificationLinks").doc(token).set({
      firebaseLink: firebaseLink,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      // Janela curta própria do produto. A validade do código oficial continua
      // sendo conferida pelo Firebase quando a confirmação é aplicada.
      expiresAt: new Date(Date.now() + 55 * 60 * 1000),
    });
  } catch (err) {
    console.error("[verifyLink] falha ao salvar emailVerificationLinks/" + token + " — caindo no link direto", err);
    return firebaseLink;   // degrada pro comportamento antigo em vez de não mandar e-mail
  }
  return "https://scoreplace.app/?vt=" + encodeURIComponent(token);
}

async function _queueVerificationEmail(db, email, link, name, pendingId) {
  const mailId = pendingId ? _pendingMail.mailId("verification", pendingId) : "";
  const ref = mailId ? db.collection("mail").doc(mailId) : null;
  // Evita criar outro token de confirmação quando uma entrega anterior já
  // chegou à outbox e só a marcação da pendência ficou para trás.
  if (ref && (await ref.get()).exists) return { alreadyQueued: true };
  link = await _wrapVerificationLink(link);
  const { html, text } = _buildVerificationEmailContent(link, name);
  const message = {
    to: [email],
    replyTo: "scoreplace.app@gmail.com",
    message: {
      subject: "Confirme seu e-mail no scoreplace.app",
      html: html,
      text: text,
    },
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  if (!ref) {
    await _enqueueMail(db, message);
    return { alreadyQueued: false };
  }
  return _pendingMail.createOnce(ref, message);
}

exports.sendVerificationEmail = onCall(
  {
    region: "us-central1",
    memory: "256MiB",
    timeoutSeconds: 60,
    cors: APP_ORIGINS,
  },
  async (request) => {
    const email = (request.data && request.data.email || "").trim().toLowerCase();
    const name = (request.data && request.data.name || "").trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new HttpsError("invalid-argument", "email inválido");
    }
    await _barraSeAbusar(admin.firestore(), "sendVerificationEmail", email);

    const db = admin.firestore();
    // Tenta gerar o link AGORA (retry ~13,5s cobre a maioria dos soluços).
    const link = await _genVerificationLink(email);
    if (link) {
      try {
        await _queueVerificationEmail(db, email, link, name);
        console.log("[sendVerificationEmail] queued for", email);
        return { ok: true };
      } catch (err) {
        console.error("[sendVerificationEmail] falha ao enfileirar email:", err);
        // Não cria pendingEmailVerifications aqui: a pendência só representa
        // falha ANTES de existir outbox (generateEmailVerificationLink=null).
        // Criá-la depois de _enqueueMail abriria exatamente o segundo envio que
        // o dreno protege.
        throw new HttpsError("internal", "não foi possível enfileirar o email: " + (err.code || err.message));
      }
    }
    // v2.1.79: link indisponível (janela de outage do Auth > retry). Em vez de
    // jogar erro e deixar o usuário PRESO no gate sem e-mail, enfileira um pedido
    // pendente que drainPendingVerifications drena assim que o Auth volta (≤2 min).
    // Dedup por e-mail pra não acumular pendentes/duplicar envio.
    try {
      const dup = await db.collection("pendingEmailVerifications")
        .where("email", "==", email).where("status", "==", "pending").limit(1).get();
      if (dup.empty) {
        await db.collection("pendingEmailVerifications").add({
          email: email,
          name: name || "",
          status: "pending",
          attempts: 0,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    } catch (e) {
      console.error("[sendVerificationEmail] falha ao enfileirar pendente:", e);
    }
    console.warn("[sendVerificationEmail] generateEmailVerificationLink indisponível; deferido p/ fila:", email);
    return { ok: true, deferred: true };
  }
);

// ─── sendVerificationCode / verifyEmailCode (v3.0.x) ────────────────────────
// Pra provedores que DROPAM e-mail rico com link (Microsoft/UOL/BOL/Terra), o app chama
// estas em vez de sendVerificationEmail: enviamos um e-mail TEXTO PURO (sem HTML, sem link)
// com um código de 6 dígitos — muito mais chance de passar nos filtros. A pessoa digita o
// código no app e verifyEmailCode marca emailVerified. Segurança: código hasheado (sha256
// com o uid), expira em 15 min, máx. 5 tentativas, envio rate-limitado (45s). O doc fica em
// emailVerifyCodes/{uid} — SERVER-ONLY (regras Firestore negam acesso do cliente).
exports.sendVerificationCode = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "precisa estar autenticado");
    const db = admin.firestore();
    /* ⛔ Antes, uma leitura que falhasse deixava `email = ""` e a pessoa era informada de que
     * a CONTA DELA não tem e-mail — mentira, e ela ficaria tentando trocar algo que está certo. */
    const _u = await _contaOuNulo(uid, "sendVerificationCode");
    const email = ((_u && _u.email) || "").toLowerCase();
    if (!email) throw new HttpsError("failed-precondition", "conta sem e-mail");

    const crypto = require("crypto");
    const ref = db.collection("emailVerifyCodes").doc(uid);
    const now = Date.now();
    const cur = await ref.get();
    if (cur.exists && cur.data().sentAt && (now - cur.data().sentAt) < 45000) {
      throw new HttpsError("resource-exhausted", "aguarde alguns segundos pra reenviar o código");
    }
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
    const codeHash = crypto.createHash("sha256").update(uid + ":" + code).digest("hex");
    await ref.set({ codeHash, expiresAt: now + 15 * 60 * 1000, attempts: 0, sentAt: now, email });

    const text =
      "scoreplace.app — confirme seu e-mail\n\n" +
      "Seu codigo de confirmacao e: " + code + "\n\n" +
      "Digite esse codigo no app pra ativar sua conta. Ele expira em 15 minutos.\n\n" +
      "Nao pediu? Pode ignorar este e-mail.\n\n" +
      "scoreplace.app";
    try {
      // SÓ text (sem html) → e-mail text/plain, melhor entrega em Microsoft/UOL.
      await _enqueueMail(db, {
        to: [email],
        replyTo: "scoreplace.app@gmail.com",
        message: { subject: "Seu codigo scoreplace.app: " + code, text: text },
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (err) {
      throw new HttpsError("internal", "não foi possível enviar o código: " + (err.code || err.message));
    }
    console.log("[sendVerificationCode] plain-text code queued for", email);
    return { ok: true };
  }
);

exports.verifyEmailCode = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "precisa estar autenticado");
    const code = String((request.data && request.data.code) || "").replace(/\D/g, "");
    if (code.length !== 6) throw new HttpsError("invalid-argument", "código inválido");

    const db = admin.firestore();
    const crypto = require("crypto");
    const ref = db.collection("emailVerifyCodes").doc(uid);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError("not-found", "nenhum código ativo. peça um novo.");
    const d = snap.data() || {};
    if (Date.now() > (d.expiresAt || 0)) { await ref.delete().catch(() => {}); throw new HttpsError("deadline-exceeded", "código expirado. peça um novo."); }
    if ((d.attempts || 0) >= 5) { await ref.delete().catch(() => {}); throw new HttpsError("resource-exhausted", "muitas tentativas. peça um novo código."); }

    const hash = crypto.createHash("sha256").update(uid + ":" + code).digest("hex");
    if (hash !== d.codeHash) {
      await ref.update({ attempts: (d.attempts || 0) + 1 }).catch(() => {});
      return { ok: false, error: "código incorreto" };
    }
    try { await admin.auth().updateUser(uid, { emailVerified: true }); }
    catch (err) { throw new HttpsError("internal", "não foi possível confirmar: " + (err.code || err.message)); }
    await ref.delete().catch(() => {});
    console.log("[verifyEmailCode] confirmed", uid);
    return { ok: true };
  }
);

// ─── drainPendingVerifications (v2.1.79) ─────────────────────────────────────
// Drena a fila pendingEmailVerifications: re-tenta gerar o link de verificação
// (que falhou na hora por outage transitório do Auth) e enfileira o e-mail rico
// assim que o backend volta. Roda a cada 2 min → entrega garantida sem deixar o
// usuário preso no gate. GC de docs sent/failed com >2 dias.
exports.drainPendingVerifications = onSchedule(
  {
    schedule: "every 2 minutes",
    timeZone: "America/Sao_Paulo",
    region: "us-central1",
  },
  async () => {
    const db = admin.firestore();
    const snap = await db.collection("pendingEmailVerifications")
      .where("status", "==", "pending").limit(50).get();
    for (const doc of snap.docs) {
      const d = doc.data() || {};
      const email = (d.email || "").trim().toLowerCase();
      if (!email) { await doc.ref.update({ status: "failed", reason: "no-email" }); continue; }
      const link = await _genVerificationLink(email);
      if (link) {
        try {
          await _queueVerificationEmail(db, email, link, d.name || "", doc.id);
          await doc.ref.update({ status: "sent", sentAt: admin.firestore.FieldValue.serverTimestamp() });
          console.log("[drainPendingVerifications] enviado:", email);
        } catch (e) {
          await doc.ref.update({ attempts: (d.attempts || 0) + 1, lastError: (e.code || e.message || "queue-fail") });
        }
      } else {
        const attempts = (d.attempts || 0) + 1;
        const upd = { attempts: attempts };
        // 15 tentativas (~30 min de outage) sem sucesso → desiste e marca falha.
        if (attempts >= 15) { upd.status = "failed"; upd.reason = "auth-internal-error-persistente"; }
        await doc.ref.update(upd);
      }
    }
    // GC: remove sent/failed antigos (>2 dias).
    const cutoff = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const oldSnap = await db.collection("pendingEmailVerifications")
      .where("status", "in", ["sent", "failed"]).get();
    let batch = db.batch();
    let n = 0;
    for (const doc of oldSnap.docs) {
      const ca = doc.get("createdAt");
      const t = ca && ca.toDate ? ca.toDate() : null;
      if (!t || t < cutoff) {
        batch.delete(doc.ref); n++;
        if (n >= 400) { await batch.commit(); batch = db.batch(); n = 0; }
      }
    }
    if (n > 0) await batch.commit();
  }
);

// ─── sendPasswordReset (v2.1.78) ─────────────────────────────────────────────
// Reset de senha enviado pelo NOSSO SMTP (extensão firestore-send-email) em vez
// do remetente padrão do Firebase (noreply@…firebaseapp.com), que Hotmail/Outlook
// jogam no spam/bloqueiam. Caso real: Marisa Roriz (hotmail) nunca recebia o reset.
// Também cobre contas antigas com provider 'password' sem senha definida:
// generatePasswordResetLink gera o link e clicar permite DEFINIR a senha.
//
// Deploy:  firebase deploy --only functions:sendPasswordReset
//
// v2.1.82: MESMA blindagem da verificação de e-mail (SCOREPLACE-WEB-22).
// generatePasswordResetLink sofre o mesmo outage transitório (~10s) do Auth —
// caso real (logs 2026-06-06 15:57 e 16:03): 4 tentativas falharam com
// auth/internal-error e a função jogava erro → e-mail de reset NUNCA saía
// (usuária Vero sem receber). Fix: retry alargado (~13,5s) + na falha de outage
// enfileira em pendingPasswordResets, drenado por drainPendingPasswordResets.

// Gera o link de reset com retry. Retorna: o link (sucesso), "USER_NOT_FOUND"
// (conta não existe — silencioso por enumeração) ou null (outage após retries).
async function _genPasswordResetLink(email) {
  const acs = { url: "https://scoreplace.app/", handleCodeInApp: false };
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      return await admin.auth().generatePasswordResetLink(email, acs);
    } catch (err) {
      if (err && err.code === "auth/user-not-found") return "USER_NOT_FOUND";
      console.error("[resetLink] tentativa " + attempt + "/6 falhou:",
        (err && (err.code || err.message)) || err);
      if (attempt < 6) await new Promise((r) => setTimeout(r, attempt * 900));
    }
  }
  return null;
}

// Monta o HTML + texto do e-mail de redefinição de senha.
function _buildPasswordResetEmail(link, name) {
  const greetName = name ? (", " + name.replace(/&/g, "&amp;").replace(/</g, "&lt;")) : "";
  const html =
      '<!DOCTYPE html><html><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1.0">' +
      '<title>Redefinir senha — scoreplace.app</title></head>' +
      '<body style="margin:0;padding:0;background:#0f172a;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;">' +
        '<table cellspacing="0" cellpadding="0" border="0" width="100%" style="background:#0f172a;padding:40px 16px;">' +
          '<tr><td align="center">' +
            '<table cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width:520px;background:#111827;border-radius:14px;overflow:hidden;box-shadow:0 8px 32px rgba(0,0,0,0.3);">' +
              '<tr><td style="padding:20px 32px 4px;text-align:center;">' +
                '<div style="font-size:1.4rem;line-height:1;margin-bottom:2px;">🎾</div>' +
                '<div style="font-size:0.92rem;font-weight:700;color:#fbbf24;letter-spacing:0.2px;">scoreplace.app</div>' +
              '</td></tr>' +
              '<tr><td style="padding:24px 32px 8px;text-align:center;color:#e5e7eb;">' +
                '<p style="margin:0 0 6px;font-size:1.05rem;font-weight:700;color:#fff;">Redefinir sua senha 🔑</p>' +
                '<p style="margin:0 0 18px;font-size:0.92rem;color:#cbd5e1;">Olá' + greetName + '! Clique no botão para criar uma nova senha de acesso.</p>' +
                '<table cellspacing="0" cellpadding="0" border="0" align="center" style="margin:0 auto;">' +
                  '<tr><td style="background:#2563eb;background:linear-gradient(180deg,#60a5fa 0%,#3b82f6 55%,#2563eb 100%);border-bottom:4px solid #1d4ed8;border-radius:12px;box-shadow:0 4px 12px rgba(37,99,235,0.35);">' +
                    '<a href="' + link.replace(/"/g, "&quot;") + '" style="display:inline-block;padding:18px 44px;color:#ffffff;text-decoration:none;font-weight:800;font-size:1.05rem;letter-spacing:0.3px;text-shadow:0 1px 1px rgba(0,0,0,0.22);">' +
                      '🔑 Criar nova senha' +
                    '</a>' +
                  '</td></tr>' +
                '</table>' +
              '</td></tr>' +
              '<tr><td style="padding:20px 32px 28px;color:#cbd5e1;">' +
                '<p style="margin:0 0 16px;font-size:0.84rem;line-height:1.55;color:#94a3b8;text-align:center;">' +
                  'O link vale por 1 hora. Depois de definir a senha, é só entrar com seu e-mail e a nova senha.' +
                '</p>' +
                '<p style="margin:16px 0 0;font-size:0.76rem;color:#94a3b8;line-height:1.5;border-top:1px solid #374151;padding-top:16px;">' +
                  'Não consegue clicar no botão? Copie e cole este endereço no navegador:<br>' +
                  '<span style="color:#cbd5e1;word-break:break-all;font-family:monospace;font-size:0.7rem;">' + link.replace(/&/g, "&amp;").replace(/</g, "&lt;") + '</span>' +
                '</p>' +
                '<p style="margin:16px 0 0;font-size:0.74rem;color:#94a3b8;line-height:1.5;">' +
                  'Não pediu pra redefinir a senha? Pode ignorar este e-mail — sua senha continua a mesma. ' +
                  'Dúvidas: <a href="mailto:scoreplace.app@gmail.com" style="color:#fbbf24;">scoreplace.app@gmail.com</a>.' +
                '</p>' +
              '</td></tr>' +
              '<tr><td style="padding:14px 32px;text-align:center;background:#0f172a;border-top:1px solid #1e293b;">' +
                '<p style="margin:0;font-size:0.7rem;color:#64748b;">scoreplace.app · Jogue em outro nível · ' + new Date().getFullYear() + '</p>' +
              '</td></tr>' +
            '</table>' +
          '</td></tr>' +
        '</table>' +
      '</body></html>';

    const textBody =
      "scoreplace.app — redefinir senha\n\n" +
      "Olá" + (name ? (", " + name) : "") + "! Recebemos um pedido para redefinir sua senha.\n\n" +
      "Crie uma nova senha clicando no link abaixo (ou copie e cole no navegador):\n\n" +
      link + "\n\n" +
      "O link vale por 1 hora.\n\n" +
      "Não pediu isso? Pode ignorar este e-mail — sua senha continua a mesma.\n" +
      "Dúvidas: scoreplace.app@gmail.com\n\n" +
      "scoreplace.app · Jogue em outro nível";

    return { html: html, text: textBody };
}

// Enfileira o e-mail de redefinição de senha na coleção mail/ (SMTP). Lança se falhar.
async function _queuePasswordResetEmail(db, email, link, name, pendingId) {
  const mailId = pendingId ? _pendingMail.mailId("password-reset", pendingId) : "";
  const ref = mailId ? db.collection("mail").doc(mailId) : null;
  if (ref && (await ref.get()).exists) return { alreadyQueued: true };
  const built = _buildPasswordResetEmail(link, name);
  const message = {
    to: [email],
    replyTo: "scoreplace.app@gmail.com",
    message: {
      subject: "Redefinir sua senha no scoreplace.app",
      html: built.html,
      text: built.text,
      // v2.5.x: List-Unsubscribe melhora reputação no Gmail/Outlook (sinal de
      // remetente legítimo). A parte text/plain já existe (built.text).
      headers: { "List-Unsubscribe": "<mailto:scoreplace.app@gmail.com?subject=Unsubscribe>" },
    },
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  if (!ref) {
    await _enqueueMail(db, message);
    return { alreadyQueued: false };
  }
  return _pendingMail.createOnce(ref, message);
}

exports.sendPasswordReset = onCall(
  {
    region: "us-central1",
    memory: "256MiB",
    timeoutSeconds: 60,
    cors: APP_ORIGINS,
  },
  async (request) => {
    const email = (request.data && request.data.email || "").trim().toLowerCase();
    const name = (request.data && request.data.name || "").trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new HttpsError("invalid-argument", "email inválido");
    }

    await _barraSeAbusar(admin.firestore(), "sendPasswordReset", email);

    const db = admin.firestore();
    // v2.6.x: wrapper `?pr=TOKEN` (token no Firestore) em vez do oobCode cru do
    // Firebase — scanners anti-phishing consumiam o oobCode de uso único antes do
    // clique ("link expirado"). Bônus: não depende mais do generatePasswordResetLink
    // (que sofria outage transitório do Auth e exigia a fila pendingPasswordResets).
    let ur = null;
    try { ur = await admin.auth().getUserByEmail(email); } catch (e) { /* not found */ }
    if (!ur) return { ok: true }; // silencioso (enumeração)
    try {
      const crypto = require("crypto");
      const token = crypto.randomBytes(18).toString("base64url");
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1h
      await db.collection("passwordResetTokens").doc(token).set({
        uid: ur.uid, email: email, phone: ur.phoneNumber || null, expiresAt,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      const wrapperUrl = "https://scoreplace.app/?pr=" + encodeURIComponent(token);
      await _queuePasswordResetEmail(db, email, wrapperUrl, name);
      console.log("[sendPasswordReset] wrapper queued for", email);
      return { ok: true };
    } catch (err) {
      console.error("[sendPasswordReset] falha:", err);
      throw new HttpsError("internal", "não foi possível enviar o e-mail: " + (err.code || err.message));
    }
  }
);

// ─── drainPendingPasswordResets (v2.1.82) ────────────────────────────────────
// Drena pendingPasswordResets: re-tenta gerar o link de reset (que falhou na hora
// por outage do Auth) e enfileira o e-mail assim que o backend volta. A cada 2 min.
exports.drainPendingPasswordResets = onSchedule(
  {
    schedule: "every 2 minutes",
    timeZone: "America/Sao_Paulo",
    region: "us-central1",
  },
  async () => {
    const db = admin.firestore();
    const snap = await db.collection("pendingPasswordResets")
      .where("status", "==", "pending").limit(50).get();
    for (const doc of snap.docs) {
      const d = doc.data() || {};
      const email = (d.email || "").trim().toLowerCase();
      if (!email) { await doc.ref.update({ status: "failed", reason: "no-email" }); continue; }
      const linkResult = await _genPasswordResetLink(email);
      if (linkResult === "USER_NOT_FOUND") {
        // Conta sumiu/não existe — encerra silenciosamente (sem e-mail).
        await doc.ref.update({ status: "sent", reason: "user-not-found", sentAt: admin.firestore.FieldValue.serverTimestamp() });
      } else if (linkResult) {
        try {
          await _queuePasswordResetEmail(db, email, linkResult, d.name || "", doc.id);
          await doc.ref.update({ status: "sent", sentAt: admin.firestore.FieldValue.serverTimestamp() });
          console.log("[drainPendingPasswordResets] enviado:", email);
        } catch (e) {
          await doc.ref.update({ attempts: (d.attempts || 0) + 1, lastError: (e.code || e.message || "queue-fail") });
        }
      } else {
        const attempts = (d.attempts || 0) + 1;
        const upd = { attempts: attempts };
        if (attempts >= 15) { upd.status = "failed"; upd.reason = "auth-internal-error-persistente"; }
        await doc.ref.update(upd);
      }
    }
    // GC: remove sent/failed antigos (>2 dias).
    const cutoff = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const oldSnap = await db.collection("pendingPasswordResets")
      .where("status", "in", ["sent", "failed"]).get();
    let batch = db.batch();
    let n = 0;
    for (const doc of oldSnap.docs) {
      const ca = doc.get("createdAt");
      const t = ca && ca.toDate ? ca.toDate() : null;
      if (!t || t < cutoff) {
        batch.delete(doc.ref); n++;
        if (n >= 400) { await batch.commit(); batch = db.batch(); n = 0; }
      }
    }
    if (n > 0) await batch.commit();
  }
);

// ─── setParticipantsGender (v2.1.20) ─────────────────────────────────────────
/* ⚰️ APOSENTADAS EM 23/set/2026: `setParticipantsGender` e `setParticipantsProfile`.
 *
 * ⛔ POR QUE SAÍRAM. Elas gravavam `gender` e `skillBySport` no PERFIL GLOBAL de outra pessoa a
 * pedido do organizador, e **não conferiam se o alvo estava no torneio dele**. Criar torneio é
 * livre, então qualquer conta autenticada virava "organizador" e alcançava o perfil de QUALQUER
 * outra conta da base — uma chamada, sem rastro do lado da vítima.
 *
 * ⛔ E CONFERIR O ELENCO NÃO RESOLVERIA: o organizador **inscreve** o uid no próprio torneio
 * (`enrollParticipant` aceita inscrever terceiro — grava `selfEnrolled:false` e `addedByUid`), e o
 * alvo passaria a conferência. Endurecer a porta custou 22 rodadas de revisão e não fechava nada;
 * apagar fecha.
 *
 * ⭐ E DAVA PARA APAGAR porque elas estavam MORTAS: a chamada saiu do cliente em 09/set/2026
 * (`08c1e80a`) e o iOS publicado é 2.3.75, de 17-18/set — posterior. Varredura em `js/`, `ios/` e
 * `android/` não acha nenhuma referência. Quem faz esse trabalho hoje é
 * `applyEnrollmentAssignments` (autodraw), que só mexe em quem ela ACHA nas listas do torneio.
 *
 * ⚠️ RISCO ACEITO PELO DONO: cópia INSTALADA de 2.2.x (a loja publicou 2.2.0, 2.2.8 e 2.2.81)
 * ainda chama — nessas, a atribuição de perfil pela Análise antiga passa a falhar.
 *
 * ⛔ NÃO REINTRODUZIR. `tests/portas-aposentadas-nao-voltam.test.js` reprova se o nome voltar ao
 * código, ao cliente ou a script de deploy. A decisão do dono é que a categoria e o gênero que o
 * organizador define valem DENTRO DO TORNEIO; o perfil global é da pessoa.
 * [[project_porta_unica_de_escrita_cf]] [[feedback_enumerar_todos_os_caminhos_antes_de_dar_por_pronto]] */


// ─── applyLetzplayScans (v1.1.19) ────────────────────────────────────────────
// Aplica o resultado da busca letzplay do organizador NO PERFIL de cada inscrito
// (users/{uid}): gênero, nível apurado (skillBySport) e, quando a busca foi completa,
// o histórico (letzplayImport).
//
// POR QUE ESTA FUNÇÃO EXISTE:
// As rules só deixam o DONO escrever no próprio users/{uid}. Por isso a única forma de
// o scan do organizador chegar ao perfil era o _selfPopulateFromLetzplayScan, que roda
// QUANDO A PESSOA LOGA. Efeito real (14/jul/2026): a Kelly logou depois do scan e ficou
// verde na Análise; a Flavia, com scan igualmente lido, ficou roxa por nunca ter logado.
// Regra do dono: "o preenchimento do banco de dados e a leitura pelo organizador deve
// ser independente de log do usuário." Admin SDK ignora as rules → grava agora.
//
// PRECEDÊNCIA (decidida pelo dono): o letzplay VENCE SEMPRE em gênero e nível — o dado
// veio do próprio letzplay, não há como divergir dele. O HISTÓRICO é a exceção: só
// substitui se trouxer MAIS jogos (um scan antigo nunca apaga um self-import mais novo).
//
// ─── enrollParticipant / deenrollParticipant (inscrição no SERVIDOR) ─────────
// Portam as transações de js/firebase-db.js pro Admin SDK. Motivação: o SDK
// Firestore 10.8.1 do browser tem um bug FATAL de persistência (INTERNAL
// ASSERTION FAILED: Unexpected state) que mata a AsyncQueue no iOS Safari — daí
// a runTransaction do cliente estoura e a inscrição/desinscrição falha (rollback
// + "Erro"). Aqui a escrita não passa pela fila IndexedDB nem pelas rules. E um
// bug de inscrição vira `firebase deploy` de minutos, não release nativo de dias.
// Lógica pura vive em ./enroll-core.js (espelha o cliente). Ver
// [[project_firestore_assertion_bug]] / [[project_result_launch_cf_evaluation]].
// Deploy:  firebase deploy --only functions:enrollParticipant,functions:deenrollParticipant

/**
 * "Esta pessoa já não está inscrita neste torneio com OUTRA conta?"
 *
 * Não lê o roster inteiro (o Confra tem 111 inscritos — seriam 111 leituras por inscrição).
 * Faz o caminho inverso: 2 consultas INDEXADAS em `users` (nome e celular) devolvem os
 * poucos candidatos, e o cruzamento com `memberUids` do torneio — que já está na memória —
 * diz se algum deles está aqui dentro.
 *
 * Devolve o uid do suspeito pro CHAMADOR interno (o dismiss precisa dele), mas o que vai pro
 * cliente é só o MASCARADO — ver o retorno montado em enrollParticipant.
 * Fail-open: erro de consulta não pode atrapalhar inscrição ([[feedback_enrollment_fail_open]]).
 */

/**
 * AVISA A PESSOA de que ela já parece estar inscrita com OUTRA conta — pelo SERVIDOR.
 *
 * POR QUE AQUI E NÃO NA TELA (regra do dono, 06/ago/2026): _"esse é o tipo de coisa que
 * deveria rodar em CF e não no cliente"_. A pergunta que a 1.7.41 construiu mora no JS do
 * app — e o app NATIVO embarca o JS e **não tem auto-update**: só chega numa submissão nova,
 * dias depois, contando revisão da loja. Ou seja, quem se inscreve pelo celular não seria
 * interpelado, que é justamente onde a inscrição às pressas pela vaga na fila acontece.
 * Notificação é DADO, não código de tela: alcança toda versão, inclusive a nativa velha que
 * nunca vai chamar o diálogo novo. Mesmo raciocínio do vigia estrutural da 1.7.36.
 *
 * Usa a MESMA fila de e-mail do app (`notif_email_queue` → flushNotifEmailDigest). Escrever
 * direto em `mail` faria um segundo caminho, com outro digest e outro agrupamento — foi
 * exatamente o buraco do sorteio automático, que existia só no cliente.
 *
 * IDEMPOTENTE por (pessoa, torneio, outra conta): o id do doc é determinístico, então
 * reinscrever não vira spam. Nível `important` — a pessoa pode perder a vaga, mas não é
 * emergência; quem desligou "só fundamentais" não é incomodado.
 * Best-effort: falhar aqui não desfaz a inscrição, que já está gravada.
 */
/* ⛔ O REFORÇO FORA DA CAIXA NA TELA.
 *
 * Ordem do dono (13/set/2026): _"temos que reforcar isso. mandar email, sms o que for e
 * colocar um popup na conta nao abandonada"_.
 *
 * ⛔ POR QUE NÃO BASTA O POPUP: ele aparece 9 segundos depois de entrar e some ao ser fechado.
 * Quem fecha no X não diz sim nem não, e não sobra rastro nenhum para a pessoa voltar. MEDIDO:
 * a pergunta ficou 19 dias sem resposta com a pessoa usando o aplicativo.
 *
 * ⭐ Então o mesmo aviso também FICA: no sininho, que não desaparece, e por e-mail para quem
 * tem endereço. O id é determinístico — o gatilho roda a cada mudança de nome/telefone/e-mail
 * e não pode encher a caixa de avisos repetidos.
 *
 * ⚠️ Nada de contato alheio aqui: vai o nome, o torneio e o contato MASCARADO, os mesmos que
 * a pergunta na tela já mostra. */
async function _avisarSegundaContaNoCadastro(db, uid, perfil, dup) {
  try {
    const p = perfil || {};
    const torneios = ((dup.pista && dup.pista.torneios) || []).filter(Boolean);
    const contato = dup.maskedEmail || dup.maskedPhone || "";
    const msg = "Existe outra conta aqui cadastrada como \"" + (dup.nome || "") + "\"" +
      (contato ? (" (" + contato + ")") : "") + ", e tudo indica que é sua. " +
      (torneios.length
        ? ("Ela está inscrita em " + torneios.slice(0, 2).join(" e ") + "" +
           (dup.pista && dup.pista.euTenhoTorneios === 0
             ? ", e nesta conta aqui você não está em torneio nenhum — seus jogos e avisos estão lá. "
             : ". "))
        : "") +
      "Abra o aplicativo e responda \"sim, unir as duas\": mandamos a confirmação para o " +
      "contato daquela conta e você não precisa saber qual é. Se for outra pessoa, diga que " +
      "não é você e não perguntamos mais.";

    const notifId = ("dup_cadastro__" + dup.uid).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 200);
    if (p.notifyPlatform !== false) {
      await db.collection("users").doc(uid).collection("notifications").doc(notifId).set({
        type: "duplicate_account_suspected",
        title: "👥 Parece que você tem duas contas",
        message: msg,
        createdAt: new Date().toISOString(),
        read: false,
      }, { merge: true });
    }
    /* O e-mail sai UMA vez por par — reenviar a cada toque no perfil viraria perseguição. */
    if (p.notifyEmail !== false && p.email && !_isSyntheticAuthEmail(p.email)) {
      const marca = db.collection("users").doc(uid).collection("avisosEnviados").doc(notifId);
      const ja = await marca.get();
      if (!ja.exists) {
        const nowMs = Date.now();
        await db.collection("notif_email_queue").add({
          email: String(p.email).toLowerCase(), level: "important", message: msg,
          tournamentName: torneios[0] || "", tournamentUrl: "https://scoreplace.app/",
          createdAt: nowMs, flushAtMs: nowMs + 15 * 60 * 1000,
        });
        await marca.set({ em: new Date().toISOString() });
      }
    }
    return true;
  } catch (e) {
    /* ⛔ Não derruba o gatilho: o aviso é reforço, a pergunta na tela continua de pé. */
    console.error("[dup-cadastro] aviso falhou (best-effort):", e && e.message);
    return false;
  }
}

async function _avisarDuplicataSuspeita(db, alvoUid, tournamentId, tournamentName, dup) {
  try {
    if (!alvoUid || !dup) return false;
    const tournamentSnap = await db.collection('tournaments').doc(String(tournamentId)).get();
    if (!tournamentSnap.exists || _testMode.active(tournamentSnap.data())) return false;
    const prof = await db.collection("users").doc(alvoUid).get();
    if (!prof.exists) return false;
    const p = prof.data() || {};
    const nivelUsuario = p.notifyLevel || "todas";
    const NIVEL = "important";
    const permitido = (nivelUsuario === "todas" || !nivelUsuario) ? true
      : (nivelUsuario === "none" ? false
        : (nivelUsuario === "importantes" ? true : false));   // "fundamentais" fica de fora
    if (!permitido) return false;

    const contato = dup.maskedEmail || dup.maskedPhone || "";
    const msg = "Você já parece estar inscrito em \"" + (tournamentName || "este torneio") +
      "\" com outra conta" + (contato ? (" (" + contato + ")") : "") + ". " +
      (dup.motivo === "celular"
        ? "As duas contas têm o mesmo celular. "
        : "As duas usam o mesmo nome. ") +
      "Se for você, abra seu perfil e una as duas — seus jogos e seu histórico ficam num " +
      "lugar só, e você deixa de ocupar duas vagas. A união só acontece depois que você " +
      "confirmar a posse da outra conta. Se for outra pessoa com o mesmo nome, é só ignorar.";

    // id determinístico → reinscrever não duplica o aviso
    const notifId = ["dup_suspect", tournamentId, dup.uid, alvoUid].join("|")
      .replace(/[^a-zA-Z0-9_|-]/g, "_").replace(/\|/g, "__").slice(0, 200);

    if (p.notifyPlatform !== false) {
      await db.collection("users").doc(alvoUid).collection("notifications").doc(notifId).set({
        type: "duplicate_account_suspected",
        tournamentId: tournamentId,
        tournamentName: tournamentName || "",
        title: "👥 Duas contas suas neste torneio?",
        message: msg,
        createdAt: new Date().toISOString(),
        read: false,
      }, { merge: true });
    }
    // E-mail: opt-out INDEPENDENTE do in-app (quem desligou o sininho segue querendo e-mail).
    if (p.notifyEmail !== false && p.email && !_isSyntheticAuthEmail(p.email)) {
      const nowMs = Date.now();
      await db.collection("notif_email_queue").add({
        email: String(p.email).toLowerCase(),
        level: NIVEL,
        message: msg,
        tournamentName: tournamentName || "",
        tournamentUrl: "https://scoreplace.app/#tournaments/" + tournamentId,
        createdAt: nowMs,
        flushAtMs: nowMs + 15 * 60 * 1000,
      });
    }
    console.log("[dup-suspect] avisado " + alvoUid + " sobre " + dup.uid + " em " + tournamentId);
    return true;
  } catch (e) {
    console.error("[_avisarDuplicataSuspeita] falhou (best-effort):", e && e.message);
    return false;
  }
}

async function _detectarDuplicataNoTorneio(db, callerUid, tData) {
  try {
    const meuDoc = await db.collection("users").doc(callerUid).get();
    if (!meuDoc.exists) return null;
    const meu = meuDoc.data() || {};
    if (meu.mergedInto) return null;

    const membros = {};
    (Array.isArray(tData && tData.memberUids) ? tData.memberUids : []).forEach((u) => { membros[u] = true; });
    if (!Object.keys(membros).length) return null;

    // ── CANDIDATOS ────────────────────────────────────────────────────────────────
    // ⚠️ v1.8.3 — AQUI ESTAVA O FURO. A única consulta por nome era
    // `displayName_lower == nomeLower`, e `displayName_lower` é `toLowerCase()` CRU:
    // preserva acento, ponto e espaço. Resultado medido no Confra (11/ago/2026):
    // "Dėbora Castello" nunca casava com "Debora Castello" (o `ė` é U+0117) e
    // "M.Delia Fernandez" nunca casava com "MDelia Fernandez". As duas pessoas ficaram
    // com DUAS contas cada, jogando em grupos diferentes da MESMA rodada.
    // O comparador (`compararNomes`) sabia resolver o caso da Debora — mas nunca era
    // chamado, porque a consulta não entregava o candidato. Havia normalização FORTE pra
    // comparar e FRACA pra buscar, e quem decide é a fraca.
    // Agora a busca usa as MESMAS chaves que o comparador gera:
    //   • `displayName_keys` (array) — grafia e inicial omitida: cobre M.Delia×MDelia×Delia
    //     e Debora×Dėbora e Castello×Castelo (chave sem letra dobrada).
    //   • `displayName_lastkey` — o sobrenome, como REDE: traz quem tem o mesmo sobrenome e
    //     deixa `compararNomes` decidir (é por ela que "MDelia" alcança "Delia").
    // `displayName_lower` fica como 3ª consulta pra perfil legado ainda sem as chaves.
    // Ver [[project_duplicate_detection_two_normalizations]].
    const nomeMeu = String(meu.displayName || "").trim();
    const nomeLower = nomeMeu.toLowerCase();
    // user-vivo:isento (vale pro bloco de `consultas` abaixo) — isto LISTA candidatos pra um
    // julgamento de duplicata, não resolve UMA pessoa pra agir sobre ela. Passar pela porta
    // seria errado aqui, por dois motivos: a lápide precisa ser DESCARTADA e não seguida (uma
    // conta já fundida não é uma duplicata a resolver), e colapsar lápide+sobrevivente
    // esconderia justamente o par que o julgamento existe pra enxergar. O descarte é
    // explícito logo abaixo (`if (x.mergedInto) return;`), junto com o do próprio caller.
    const telCanon = _dupPerson.normalizarTelefone(meu.phone);
    const consultas = [];
    if (nomeMeu && !_nameUnique.isUnfriendlyName(nomeLower)) {
      const chaves = _dupPerson.chavesDeBusca(nomeMeu).slice(0, 10);   // teto do array-contains-any
      const sobren = _dupPerson.chaveSobrenome(nomeMeu);
      if (chaves.length) {
        consultas.push(db.collection("users")
          .where("displayName_keys", "array-contains-any", chaves).limit(20).get());
      }
      if (sobren) {
        // Limite maior: sobrenome comum traz gente de fora do torneio, e o filtro por
        // membro roda DEPOIS do limit — apertar aqui perderia o candidato certo.
        consultas.push(db.collection("users")
          .where("displayName_lastkey", "==", sobren).limit(40).get());
      }
      // Nome com INICIAL abreviada ("Mariana C", "M.Delia", "Marcos a Alvarez"): aí o
      // sobrenome pode ser uma letra e nenhuma chave cruza com a forma por extenso
      // ("Mariana Ciocci"). Só nesse caso vale consultar pelo PRIMEIRO nome — é amplo, e
      // fora daqui traria todas as "Mariana" da base à toa.
      if (_dupPerson.temInicialAbreviada(nomeMeu)) {
        const pk = _dupPerson.chavePrimeiroNome(nomeMeu);
        if (pk) {
          consultas.push(db.collection("users")
            .where("displayName_firstkey", "==", pk).limit(40).get());
        }
      }
      // v1.8.38 — nome de UM TOKEN só: nenhuma consulta acima alcança quem tem esse token
      // no MEIO do nome. Mesmo buraco do cadastro; ver o bloco gêmeo em dup-cadastro.
      if (_dupPerson.tokensNome(nomeMeu).length === 1) {
        const tk = _dupPerson.tokensNome(nomeMeu)[0];
        if (tk) {
          consultas.push(db.collection("users")
            .where("displayName_tokens", "array-contains", tk).limit(30).get());
        }
      }
      consultas.push(db.collection("users").where("displayName_lower", "==", nomeLower).limit(8).get());
    }
    // v1.9.97: telefone só é EVIDÊNCIA de duplicata quando é identidade. O número que o
    // organizador registrou pode ser compartilhado de propósito (casal com um aparelho
    // só) — perguntar "vocês são a mesma pessoa?" por causa disso é falso positivo
    // fabricado por nós.
    if (telCanon && _contactPhone.isIdentityPhone(meu)) {
      consultas.push(db.collection("users").where("phone", "==", meu.phone).limit(8).get());
    }
    if (!consultas.length) return null;

    const snaps = await Promise.all(consultas.map((p) => p.catch(() => null)));
    const vistos = {};
    const pessoas = [];
    for (const snap of snaps) {
      if (!snap) continue;
      snap.forEach((d) => {
        if (d.id === callerUid || vistos[d.id] || !membros[d.id]) return;   // só quem está NESTE torneio
        const x = d.data() || {};
        if (x.mergedInto) return;
        vistos[d.id] = true;
        pessoas.push({
          uid: d.id, nome: x.displayName || "",
          /* ⛔ O NÚMERO DO ORGANIZADOR ENTRA, MAS MARCADO COMO FRACO.
           * Ordem do dono (13/set/2026): _"o celular que o organizador registra deve gerar a
           * pergunta de serem a mesma pessoa se o nome bater (nome e sobrenome)"_. Antes ele
           * era JOGADO FORA aqui, e com isso a pessoa com dois cadastros e o número digitado
           * nos dois passava batido. `telefoneProvado` diz se foi confirmado por SMS: sem
           * isso ele só reforça o nome, e nunca vira credencial sozinho. */
          telefone: x.phone || "",
          telefoneProvado: _contactPhone.isIdentityPhone(x),
          letzplayHandle: x.letzplayHandle || "", email: x.email || "",
        });
      });
    }
    if (!pessoas.length) return null;

    // ⚠️ RIGOR DE TORNEIO. Regra do dono (11/ago/2026): _"quando a pessoa se inscreve de
    // novo no mesmo torneio aumenta a chance de ser a mesma pessoa. a busca deve ser mais
    // dura aqui."_ O universo aqui são os ~130 inscritos DESTE torneio, não a base inteira,
    // e todos já demonstraram intenção no mesmo evento — a mesma semelhança vale mais.
    // O que o rigor alto acrescenta foi MEDIDO nos 131 do Confra (0 falso positivo):
    // 1 caractere sem piso de comprimento, e 2 caracteres em nome longo. Ver compararNomes.
    const r = _dupPerson.detectarMesmaPessoa({
      uid: callerUid, nome: meu.displayName || "", telefone: meu.phone || "",
      telefoneProvado: _contactPhone.isIdentityPhone(meu),   // SMS confirmado × digitado
      letzplayHandle: meu.letzplayHandle || "",
      // Memória do "não sou eu": a RICA (com força) manda; o array legado entra junto e
      // vale como força 0 — reabre uma vez, porque não se sabe de que sinal ele era.
      dispensados: [].concat(
        Array.isArray(meu.dupDismissedInfo) ? meu.dupDismissedInfo : [],
        Array.isArray(meu.dupDismissed) ? meu.dupDismissed : []),
    }, pessoas, { rigor: "torneio", freqTokens: await _freqDosTokensSoltos(db, _dupPerson, meu.displayName || "", pessoas) });
    if (!r.suspeito) return null;

    // O sinal no mesmo torneio é mais forte, mas ainda não autoriza fundir UIDs.
    // A inscrição exibe a pendência e a resolução passa por prova explícita de posse
    // ou revisão humana; nunca transfere histórico no meio do sorteio.
    await _recordIdentityReviewCase(db, {
      source: "tournament_duplicate_signal",
      field: r.suspeito.motivo === "celular" ? "phone" :
        (r.suspeito.motivo === "email" ? "email" : "profile"),
      value: r.suspeito.motivo === "celular" ? meu.phone :
        (r.suspeito.motivo === "email" ? meu.email : meu.displayName),
      uids: [callerUid, r.suspeito.uid],
    });

    const alvo = pessoas.filter((p) => p.uid === r.suspeito.uid)[0] || {};
    const emailReal = (alvo.email && !_nameUnique.isSyntheticEmail(alvo.email)) ? alvo.email : "";
    return {
      uid: r.suspeito.uid,                       // ⚠️ interno — NUNCA vai pro cliente
      motivo: r.suspeito.motivo,
      semelhanca: r.suspeito.semelhanca || null, // como os nomes bateram (muda o texto)
      corroboracoes: r.suspeito.corroboracoes,
      nome: alvo.nome || "",
      maskedEmail: _nameUnique.maskEmail(emailReal) || null,
      maskedPhone: _nameUnique.maskPhone(alvo.telefone) || null,
    };
  } catch (e) {
    console.error("[_detectarDuplicataNoTorneio] fail-open:", e && e.message);
    return null;
  }
}

exports.enrollParticipant = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");

    const tournamentId = String((request.data && request.data.tournamentId) || "");
    const sandbox = request.data && request.data.sandbox === true;
    const participantObj = request.data && request.data.participantObj;
    // Intenção declarada pelo cliente. Ela não concede privilégio: cada ramo
    // abaixo a combina com `_isTournamentOrgCaller` dentro da transação.
    const organizerManualRequested = request.data && request.data.organizerManual === true;
    let extraUpdates;
    try { extraUpdates = _enrollCore.normalizeExtraUpdates(request.data && request.data.extraUpdates); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    if (!tournamentId || !participantObj || typeof participantObj !== "object") {
      throw new HttpsError("invalid-argument", "tournamentId e participantObj são obrigatórios");
    }
    if (sandbox !== tournamentId.startsWith("sb_")) throw new HttpsError("not-found", "torneio não existe");
    // Uma inscrição é uma conta (uid) ou participante sem conta (id estável criado pelo
    // organizador). A intenção é validada uma única vez; autoria e data são do servidor.
    let sanitizedParticipantObj;
    try { sanitizedParticipantObj = _enrollCore.normalizeParticipantIntent(participantObj, callerUid, new Date().toISOString()); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const participantUid = String(sanitizedParticipantObj.uid || "");
    const manualParticipantId = String(sanitizedParticipantObj.manualParticipantId || "");

    // Uma conta real só entra por decisão da própria sessão autenticada. Ser
    // organizador (ou amigo) não é consentimento para inscrever outra pessoa.
    // Convites ficam pendentes fora do elenco; aceitar = chamar esta função
    // com o próprio UID. Também protege clientes nativos antigos.
    const linkedUids = [participantUid, sanitizedParticipantObj.p1Uid, sanitizedParticipantObj.p2Uid].filter(Boolean);
    if (linkedUids.some((linkedUid) => linkedUid !== callerUid)) {
      throw new HttpsError("permission-denied", "Convide a pessoa; só ela pode aceitar e concluir sua inscrição.");
    }

    const db = admin.firestore();
    const docRef = db.collection(sandbox ? "sandboxes" : "tournaments").doc(tournamentId);
    const nowMs = Date.now();
    let duplicateSignal = null;
    let duplicateNotice = null;

    // A leitura prévia só confirma a autorização do intent. Unicidade de inscrição é
    // decidida na transação pelo UID/manualParticipantId, nunca por sinal de perfil.
    const _pre = await docRef.get();
    if (_pre.exists) {
      const _preTournament = _pre.data() || {};
      if (!_testMode.canAccess(_preTournament, callerUid)) throw new HttpsError('not-found', 'torneio não existe');
      if (sandbox) await _sandboxAutorizado(db, _pre, callerUid, (sourceRef) => sourceRef.get());
      else if (_preTournament.isSandbox === true) throw new HttpsError("not-found", "torneio não existe");
      const _preIsOrganizer = _isTournamentOrgCaller(_preTournament, callerUid);
      if (!participantUid && !_preIsOrganizer) {
        throw new HttpsError("permission-denied", "só o organizador pode incluir participante sem conta");
      }
    }

    // Sinais de possível segunda conta são privados e não bloqueiam inscrição. A pessoa
    // continua pelo mesmo UID; revisão/prova de posse é um fluxo separado.
    if (!sandbox && participantUid === callerUid && _pre.exists && (_pre.data() || {}).isSandbox !== true) {
      try {
        const _d0 = await _detectarDuplicataNoTorneio(db, participantUid, _pre.data());
        if (_d0) {
          const _tNome0 = (_pre.data() || {}).name || "";
          duplicateNotice = { tournamentName: _tNome0, duplicate: _d0 };
          duplicateSignal = { // sem UID nem contato completo da outra conta
            motivo: _d0.motivo, nome: _d0.nome,
            maskedEmail: _d0.maskedEmail, maskedPhone: _d0.maskedPhone,
            texto: _dupPerson.textoDaPergunta(_d0.nome, _d0.maskedEmail || _d0.maskedPhone, _d0.motivo, _d0.semelhanca),
          };
          console.log(`[enrollParticipant] sinal de duplicata: ${participantUid} ~ ${_d0.uid} (${_d0.motivo}) em ${tournamentId}`);
        }
      } catch (e) { console.error("[enrollParticipant] porta de duplicata falhou (fail-open):", e && e.message); }
    }

    /* ── TORNEIO DIVIDIDO: O ELENCO MORA FORA DO DOCUMENTO (2.0.120) ────────────
     * ⛔ Aqui era `computeEnroll(snap.data(), …)` direto. Num torneio dividido o campo
     * `participants` do doc é `[]` — o elenco está na subcoleção `inscritos`. Então a
     * conferência de LOTAÇÃO e de DUPLICATA rodava contra lista vazia (deixaria entrar
     * quem já estava dentro e ignoraria o limite de vagas), e o `tx.update` gravava o
     * novo inscrito num campo que a leitura sobrescreve com a subcoleção: a pessoa
     * entrava e sumia. Medido no Confra antes do conserto: 148 uids no doc, 148 docs em
     * `inscritos`, `participants: []` — ainda não tinha acontecido com ninguém.
     * ⚠️ `hidratar` roda ANTES de qualquer escrita: transação do Firestore lê tudo
     * primeiro. E ela LANÇA se uma parte não vier — decidir vaga com elenco vazio é pior
     * que falhar. [[project_teto_do_documento_e_arquitetura_de_dados]] */
    const out = await db.runTransaction(async (tx) => {
      // A mesma identidade que ocupa uma vaga precisa estar ativa no instante da
      // decisão. Sem esta leitura transacional, uma conta fundida/excluída ainda
      // poderia reenviar uma chamada antiga e voltar ao elenco com outro estado
      // de ciclo de vida. Não é uma heurística de nome: só UID autenticado.
      try { await _amizadeLock.exigirAtivos(tx, db, [callerUid, participantUid], nowMs); }
      catch (error) { throw new HttpsError("aborted", error.message); }
      const snap = await tx.get(docRef);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      if (!_testMode.canAccess(snap.data(), callerUid)) throw new HttpsError('not-found', 'torneio não existe');
      if (sandbox) await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => tx.get(sourceRef));
      else if ((snap.data() || {}).isSandbox === true) throw new HttpsError("not-found", "torneio não existe");
      const _dados = await _splitParts.hidratar(tx, docRef, snap.data());
      const rawTournament = snap.data() || {};
      const registration = rawTournament.registrationSettings;
      let paidDirectEnrollment = false;
      if (registration) {
        let paid = false;
        try {
          paid = _registrationPayment.paidEnrollmentRequired(registration, organizerManualRequested,
            _isTournamentOrgCaller(rawTournament, callerUid));
        } catch (error) { throw new HttpsError('failed-precondition', error.message); }
        if (paid) {
          if (sandbox || !rawTournament.canonicalRegistrationMigration?.fingerprint || !rawTournament.billingTermsAcceptance?.hash
            || rawTournament.billingContract?.schema !== 1) {
            throw new HttpsError('failed-precondition', 'A inscrição paga ainda não está habilitada neste torneio.');
          }
          if (_registrationPayment.paymentContext(_dados) === 'pre_draw') {
            try { _registrationPayment.directMethods(registration, 'pre_draw'); }
            catch (error) { throw new HttpsError('failed-precondition', error.message); }
          }
          const billingConfig = (await tx.get(db.collection('billingAdminConfig').doc('active'))).data() || {};
          if (!_billingTerms.termsAccepted(rawTournament, _billingTerms.termsCatalog(billingConfig, rawTournament))) {
            throw new HttpsError('failed-precondition', 'As condições financeiras mudaram. Aguarde a organização aceitá-las novamente.');
          }
          paidDirectEnrollment = true;
        }
      }
      const logicalId = sandbox ? String(rawTournament.sandboxOf) : tournamentId;
      // Nomes digitados e placeholders são rótulos humanos e não podem se repetir
      // no mesmo torneio. A identidade continua sendo UID/manualParticipantId, mas
      // aceitar dois rótulos iguais torna a tela e a operação da organização
      // indistinguíveis. A checagem fica dentro da mesma transação da inscrição.
      const _manualRoster = []
        .concat(Array.isArray(_dados.participants) ? _dados.participants : [])
        .concat(Array.isArray(_dados.standbyParticipants) ? _dados.standbyParticipants : [])
        .concat(Array.isArray(_dados.waitlist) ? _dados.waitlist : []);
      const _manualAlready = !participantUid && _enrollCore.isAlreadyEnrolled(_manualRoster, sanitizedParticipantObj);
      if (!participantUid && !_manualAlready) {
        let _duplicateName = _manualNameUnique.duplicateManualName(_dados, sanitizedParticipantObj)
          || _manualNameUnique.duplicateManualName(rawTournament, sanitizedParticipantObj);
        if (!_duplicateName && Array.isArray(rawTournament.placeholderReservations)) {
          _duplicateName = _manualNameUnique.duplicateManualName({ participants: rawTournament.placeholderReservations }, sanitizedParticipantObj);
        }
        if (_duplicateName) {
          throw new HttpsError('already-exists', 'Já existe um participante com esse nome neste torneio. Use um nome diferente.');
        }
      }
      if (rawTournament.canonicalRegistrationMigration && rawTournament.canonicalRegistrationMigration.fingerprint) {
        if (extraUpdates) {
          throw new HttpsError("failed-precondition", "origem de dupla não faz parte da inscrição canônica");
        }
        if (sanitizedParticipantObj.p1Uid || sanitizedParticipantObj.p2Uid) {
          throw new HttpsError("failed-precondition", "duplas usam a porta canônica de formar dupla");
        }
        const isOrganizer = _isTournamentOrgCaller(rawTournament, callerUid);
        if (participantUid && participantUid !== callerUid) throw new HttpsError("permission-denied", "inscrição de conta exige a própria sessão");
        if (!participantUid && !isOrganizer) {
          throw new HttpsError("permission-denied", "só o organizador pode incluir participante sem conta");
        }
        const profileSnap = participantUid ? await tx.get(db.collection("users").doc(participantUid)) : null;
        const checked = await _loadCanonicalRosterForMutation(tx, docRef, rawTournament, logicalId);
        if (!participantUid) {
          const _sameManual = checked.registrations.some((registration) => registration
            && registration.participantKey === 'manual:' + manualParticipantId
            && registration.status !== 'withdrawn');
          if (!_sameManual) {
            const _duplicateRegistrationName = _manualNameUnique.duplicateManualName({ participants: checked.registrations }, sanitizedParticipantObj);
            if (_duplicateRegistrationName) {
              throw new HttpsError('already-exists', 'Já existe um participante com esse nome neste torneio. Use um nome diferente.');
            }
          }
        }
        let decision;
        try {
          decision = _canonicalEnrollment.decide({
            tournament: Object.assign({}, _dados, { id: logicalId }),
            registrations: checked.registrations,
            participant: sanitizedParticipantObj,
            profile: profileSnap && profileSnap.exists ? (profileSnap.data() || {}) : {},
            nowMs,
            organizerManual: organizerManualRequested && isOrganizer,
          });
        } catch (error) { throw new HttpsError("failed-precondition", error.message); }
        if (!['notOpenYet', 'closed', 'rejected', 'conflict', 'capacityFull', 'alreadyRegistered', 'enrolled', 'waitlisted'].includes(decision.outcome)) {
          throw new HttpsError('failed-precondition', 'Resultado de inscrição não reconhecido; nenhuma inscrição foi gravada.');
        }
        if (decision.outcome === "rejected" || decision.outcome === "conflict") {
          return Object.assign({ canonical: true, participants: checked.participants }, decision);
        }
        // `enroll` só produz updates ao reativar uma inscrição retirada. O
        // status anterior de pagamento vem junto no documento canônico; nunca
        // o substitua por uma nova cobrança (nem o apague se o preço virou 0)
        // sem conciliar o pagamento ou comprovante original.
        try { (decision.enrollment?.updates || []).forEach(_registrationPayment.assertReactivationSafe); }
        catch (error) { throw new HttpsError('failed-precondition', error.message); }
        let paymentDue = [];
        if (paidDirectEnrollment && decision.enrollment) {
          try {
            for (const kind of ['creates', 'updates']) {
              decision.enrollment[kind] = decision.enrollment[kind].map(item => {
                if (item.status === 'waitlisted') return item;
                const amount = _registrationPayment.amountForCategory(registration, rawTournament.categoryDefinitions,
                  item.categoryId, rawTournament.billingContract);
                if (!amount) {
                  if (!item.paymentState) return item;
                  return { ...item, paymentState:null, paymentDueCents:null, paymentCurrency:null,
                    proofPath:null, paymentMethod:null, paymentReviewedBy:null, paymentReviewEvidence:null };
                }
                const pending = _registrationPayment.awaitingPayment(item, amount);
                paymentDue.push({ registrationId:pending.registrationId, categoryId:pending.categoryId,
                  amountCents:amount, currency:'BRL' });
                return pending;
              });
            }
          } catch (error) { throw new HttpsError('failed-precondition', error.message); }
        }
        // A lista de espera após o sorteio não cria cobrança e pode continuar.
        // Uma vaga que exigiria pagamento ao organizador, porém, espera o fluxo
        // financeiro tardio do Scoreplace antes de qualquer escrita no elenco.
        if (paymentDue.length && _registrationPayment.paymentContext(_dados) === 'late') {
          throw new HttpsError('failed-precondition', 'Pagamento ao organizador indisponível após o sorteio.');
        }
        let next = checked;
        if (decision.enrollment && decision.enrollment.updates.length) {
          next = _writeCanonicalRosterChanges(tx, docRef, rawTournament, checked.registrations, decision.enrollment, null, logicalId);
        } else if (decision.enrollment && decision.enrollment.creates.length) {
          next = _writeCanonicalRosterCreates(tx, docRef, rawTournament, checked.registrations, decision.enrollment.creates, logicalId);
        }
        if (paymentDue.length && !rawTournament.organizerOnly) {
          const at = new Date(nowMs).toISOString();
          for (const due of paymentDue) {
            tx.create(docRef.collection('notificationOutbox').doc('registration-payment-' + due.registrationId + '-' + nowMs), {
              schema:1, kind:'tournament-notification', type:'registration_payment_pending',
              title:'Inscrição aguardando pagamento',
              message:'Sua inscrição em ' + String(rawTournament.name || 'torneio') + ' foi recebida. Pague pelo meio escolhido e envie o comprovante. A vaga só será confirmada após a conferência.',
              tournamentId, tournamentName:String(rawTournament.name || ''), level:'important',
              recipients:[participantUid], ctaLabel:'Ver pagamento',
              ctaUrl:'https://scoreplace.app/#tournaments/' + tournamentId,
              createdAt:at, createdAtMs:nowMs, dispatchStatus:'pending'
            });
          }
        }
        return Object.assign({}, decision, {
          canonical: true,
          participants: next.participants,
          standbyParticipants: decision.outcome === "waitlisted" ? next.participants : null,
          paymentDue,
          paymentMethods:paymentDue.length
            ? _registrationPayment.directMethods(registration, _registrationPayment.paymentContext(_dados)) : null,
        });
      }
      if (paidDirectEnrollment) throw new HttpsError('failed-precondition', 'Este torneio precisa usar inscrições canônicas para receber pagamentos.');
      _assertLegacyRosterStillAuthoritative(_dados);
      const isOrganizer = _isTournamentOrgCaller(_dados, callerUid);
      if (participantUid && participantUid !== callerUid) throw new HttpsError("permission-denied", "inscrição de conta exige a própria sessão");
      if (!participantUid && !isOrganizer) {
        throw new HttpsError("permission-denied", "só o organizador pode incluir participante sem conta");
      }
      const r = _enrollCore.computeEnroll(_dados, sanitizedParticipantObj, extraUpdates, nowMs, {
        organizerManual: organizerManualRequested && isOrganizer
      });
      if (!['notOpenYet', 'closed', 'already', 'alreadyWaitlisted', 'capacityFull', 'waitlisted', 'enrolled'].includes(r.outcome)) {
        throw new HttpsError('failed-precondition', 'Resultado de inscrição não reconhecido; nenhuma inscrição foi gravada.');
      }
      if (r.updateData) _splitParts.gravar(tx, docRef, _dados, r.updateData);
      return r;
    });
    if (!sandbox && duplicateNotice && (out.outcome === "enrolled" || out.outcome === "waitlisted" || out.outcome === "accepted")) {
      await _avisarDuplicataSuspeita(db, participantUid, tournamentId, duplicateNotice.tournamentName, duplicateNotice.duplicate);
    }
    const withDuplicateSignal = (payload) => duplicateSignal
      ? Object.assign(payload, { dupSuspect: duplicateSignal })
      : payload;

    // ── ESPELHO DO ROSTER (v1.7.40) ─────────────────────────────────────────
    // O dual-write da 1.7.29 (`tournaments/{id}/participants/{uid}`) existe pra ser a rede
    // contra perda de inscrito. Só que ele vivia SÓ no cliente (`_mirrorRoster`), e:
    //   (a) ele grava DELTA e a 1ª gravação de cada sessão apenas semeia a base
    //       (`if (!antes) return`) — a inscrição da própria pessoa costuma ser essa 1ª; e
    //   (b) a inscrição REAL passa por esta CF, que nunca o chamava.
    // MEDIDO em 05/ago: 116 docs no espelho para 119 pessoas — faltavam exatamente as três
    // que se inscreveram naquele dia. Um espelho que não recebe quem acabou de entrar não
    // protege justamente quem está mais exposto.
    // Espelhar aqui é escrever onde a escrita de verdade acontece ([[feedback_functions_must_mirror_app]]).
    // Best-effort: falhar aqui não desfaz a inscrição, que já está gravada.
    if (!out.canonical && (out.outcome === "enrolled" || out.outcome === "waitlisted")) {
      try {
        const _alvo = String(sanitizedParticipantObj.uid || "");
        if (_alvo) {
          await docRef.collection("participants").doc(_alvo).set({
            uid: _alvo,
            status: (out.outcome === "waitlisted") ? "waitlisted" : "enrolled",
            at: new Date().toISOString(),
            /* ⛔ O ESPELHO LEVA A ENTRADA JÁ NUMERADA (24/set/2026). Aqui ia o objeto de
             * INTENÇÃO, sem `enrollSeq` — então o espelho do roster nascia divergente do
             * elenco no mesmo instante em que era criado.
             * [[project_numero_de_inscricao_conta_a_espera]] */
            entry: _enrollCore.cleanUndefined(out.entry || sanitizedParticipantObj),
          }, { merge: true });
        }
      } catch (e) { console.error("[enrollParticipant] espelho do roster falhou:", e && e.message); }
    }

    if (out.outcome === "capacityFull") return withDuplicateSignal({ capacityFull: true, participants: out.participants });
    if (out.outcome === "rejected" || out.outcome === "conflict") {
      return { outcome: out.outcome, alreadyEnrolled: false,
        participants: out.participants, reasons: out.reasons || [] };
    }
    if (out.outcome === "already" || out.outcome === "alreadyRegistered") return withDuplicateSignal({ alreadyEnrolled: true, participants: out.participants });
    if (out.outcome === "closed" || out.outcome === "notOpenYet") return withDuplicateSignal({ alreadyEnrolled: false, enrollmentClosed: true, enrollmentNotOpenYet: out.outcome === "notOpenYet", participants: out.participants });
    // v1.6.86: fase já sorteada → a pessoa entrou na LISTA DE ESPERA (não no roster).
    // No caminho normal o cliente já detecta e chama a espera direto; este ramo cobre a
    // CORRIDA (o sorteio disparou entre a checagem do cliente e a escrita do servidor),
    // que é exatamente como o caso do Confra nasceu — 57s de diferença.
    if (out.outcome === "waitlisted" || out.outcome === "alreadyWaitlisted") {
      return withDuplicateSignal({
        alreadyEnrolled: false, waitlisted: true,
        alreadyWaitlisted: out.outcome === "alreadyWaitlisted",
        participants: out.participants, standbyParticipants: out.standbyParticipants || null
      });
    }
    if (out.outcome !== "enrolled") {
      return { outcome: 'unconfirmed', participants: out.participants };
    }
    return withDuplicateSignal({
      outcome: 'enrolled',
      alreadyEnrolled: false,
      participants: out.participants,
      autoCloseTriggered: !!out.autoClose,
      reachedCapacityDraw: !!out.reachedDraw,
      paymentDue: out.paymentDue || [],
      paymentMethods: out.paymentMethods || null
    });
  }
);


// "NÃO SOU EU" — a memória que impede a mesma pergunta em todo torneio novo.
//
// Nasceu do caso Nelson Barth: duas contas com nome IDÊNTICO que NÃO são a mesma pessoa (uma
// é a conta de teste do dono). Homônimo segue sendo sinal forte e a pergunta continua certa —
// o que não pode é ela voltar pra sempre depois de respondida.
//
// O cliente NÃO passa uid: ele não tem (a resposta da inscrição só traz o MASCARADO). O
// servidor redescobre o suspeito com a mesma função da detecção e grava dos DOIS lados —
// senão a outra conta faria a pergunta espelhada na próxima inscrição dela.
// Seguro escrever no perfil alheio aqui: o autoMergeOnProfileUpdate só age quando `phone` ou
// `email` mudam, e o enforceUniqueDisplayName só quando `displayName` muda.

// Compatibilidade para clientes antigos que ainda consultam disponibilidade de nome.
// Nome não identifica ninguém (UID identifica), mas sua apresentação é exclusiva
// por decisão de produto. A resposta é só conveniência de interface: a transação
// em initializeUserProfile/updateOwnProfile é a autoridade contra corrida.
exports.checkDisplayNameAvailability = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const pedido = String((request.data && request.data.nome) || "").trim().replace(/\s+/g, " ");
    if (!pedido || _nameUnique.isUnfriendlyName(pedido)) return { livre: false, sugestoes: [] };
    const ref = _nameUnique.displayNameClaimRef(admin.firestore(), pedido);
    const claim = ref ? await ref.get() : null;
    const claimData = claim && claim.exists ? (claim.data() || {}) : null;
    const ownerUid = claimData ? String(claimData.uid || "") : "";
    return { livre: !claimData || (claimData.state !== "conflict" && ownerUid === callerUid), sugestoes: [] };
  }
);

exports.initializeUserProfile = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const input = (request.data && request.data.profile) || {};
    const name = String(input.displayName || "").trim().replace(/\s+/g, " ");
    if (name && _nameUnique.isUnfriendlyName(name)) {
      throw new HttpsError("invalid-argument", "informe um nome de exibição válido");
    }

    const db = admin.firestore();
    // UID é a identidade. Nome não concede poder algum, mas sua apresentação é
    // reservada uma única vez na mesma transação que cria o perfil.
    const profileRef = db.collection("users").doc(uid);
    const identityRef = db.collection("accountIdentity").doc(uid);
    const allowed = ["authProvider", "email", "photoURL"];
    const profile = { createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    allowed.forEach((key) => { if (typeof input[key] === "string" && input[key]) profile[key] = input[key]; });
    if (profile.email) profile.email_lower = profile.email.toLowerCase();
    if (name) _nameUnique.denormalizeDisplayName(profile, name);

    return await db.runTransaction(async (tx) => {
      const [current, identity] = await Promise.all([
        tx.get(profileRef),
        tx.get(identityRef),
      ]);
      // Clientes que já tinham perfil antes da coleção privada não passam a
      // ter um segundo ciclo de criação: a própria porta canônica completa o
      // estado legado, sem alterar perfil, credenciais ou permissões.
      if (current.exists) {
        if (!identity.exists) tx.create(identityRef, _identityState.initial(new Date().toISOString()));
        return { ok: true, existing: true, identityInitialized: !identity.exists };
      }
      const reservation = await _nameUnique.reserveDisplayName(tx, db, uid, name, '');
      if (!reservation.ok) throw new HttpsError("already-exists", "nome de exibição já está em uso");
      tx.set(profileRef, profile);
      // Auditoria de identidade: não cria claim nem restringe conta. O estado
      // privado nasce junto do perfil para não haver uma segunda autoridade de
      // criação. Contas anteriores continuam `legacy` implicitamente até uma
      // migração explícita, nunca por varredura silenciosa.
      tx.create(identityRef, _identityState.initial(new Date().toISOString()));
      return { ok: true, created: true };
    });
  }
);

// Leitura da própria situação de identidade. A coleção é inacessível pelas
// Rules: esta porta devolve apenas o estado mínimo para um futuro fluxo de
// migração/recuperação, sem dados de contato, biometria ou decisão de revisão.
exports.getOwnIdentityStatus = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório.");
    const db = admin.firestore();
    const [profile, identity] = await Promise.all([
      db.collection("users").doc(uid).get(),
      db.collection("accountIdentity").doc(uid).get()
    ]);
    if (!profile.exists) throw new HttpsError("failed-precondition", "Perfil inexistente.");
    const profileData = profile.data() || {};
    const nameClaimRef = _nameUnique.displayNameClaimRef(db, profileData.displayName || "");
    const nameClaim = nameClaimRef ? await nameClaimRef.get() : null;
    const nameClaimData = nameClaim && nameClaim.exists ? (nameClaim.data() || {}) : {};
    const displayNameConflict = nameClaimData.state === "conflict" &&
      Array.isArray(nameClaimData.uids) && nameClaimData.uids.map(String).indexOf(String(uid)) !== -1;
    return _identityState.read(identity.exists ? identity.data() : null, uid, { displayNameConflict });
  }
);

// Atualização canônica do próprio perfil. A tela envia intenção; o servidor
// relê, reserva o nome e grava tudo na mesma transação. UID segue sendo a
// identidade; a reserva só assegura apresentação exclusiva.
exports.updateOwnProfile = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let patch, eraseFields;
    try {
      patch = _profileUpdate.normalize((request.data && request.data.profile) || {});
      eraseFields = _profileUpdate.normalizeEraseFields(request.data && request.data.eraseFields);
    } catch (error) {
      throw new HttpsError("invalid-argument", error.message);
    }
    const db = admin.firestore();
    const profileRef = db.collection("users").doc(uid);
    await db.runTransaction(async (tx) => {
      const current = await tx.get(profileRef);
      if (!current.exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      const old = current.data() || {};
      if (patch.email && String(request.auth.token.email || "").toLowerCase() !== patch.email.toLowerCase()) {
        throw new HttpsError("permission-denied", "e-mail só é atualizado pela credencial autenticada");
      }
      if (patch.phone && String(old.phone || "") !== patch.phone) {
        throw new HttpsError("permission-denied", "telefone novo exige verificação");
      }
      const update = Object.assign({}, patch, { updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      if (patch.displayName && patch.displayName !== old.displayName) {
        const reservation = await _nameUnique.reserveDisplayName(tx, db, uid, patch.displayName, old.displayName || '');
        if (!reservation.ok) throw new HttpsError("already-exists", "nome de exibição já está em uso");
      }
      /* ⛔ Categoria mudada à mão NÃO pode ficar com selo de apurada. A marca de cada
       * modalidade MEXIDA sai; a das intocadas fica. `update` substitui o mapa inteiro, que
       * é o que se quer — inclusive quando o resultado é `{}`. */
      if (patch.skillBySport) {
        update.skillBySportSource = _skillSource.reconciliar(
          old.skillBySport, patch.skillBySport, old.skillBySportSource);
      }
      eraseFields.forEach((field) => { delete update[field]; update[field] = admin.firestore.FieldValue.delete(); });
      if (patch.displayName && patch.displayName !== old.displayName) {
        _nameUnique.denormalizeDisplayName(update, patch.displayName);
      }
      if (patch.email) update.email_lower = patch.email.toLowerCase();
      tx.update(profileRef, update);
    });
    return { ok: true };
  }
);

// Completa somente dados de elegibilidade que ainda não existem no perfil.
// É deliberadamente separada de updateOwnProfile: a inscrição não ganha uma
// porta genérica para alterar cidade, contato, nome ou credenciais.
exports.completeOwnEligibilityProfile = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let intent;
    try { intent = _profileEligibility.normalize((request.data && request.data.eligibility) || {}); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const ref = admin.firestore().collection("users").doc(uid);
    const patch = await admin.firestore().runTransaction(async (tx) => {
      const current = await tx.get(ref);
      if (!current.exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      const update = _profileEligibility.missingOnly(current.data() || {}, intent);
      if (Object.keys(update).length) {
        update.updatedAt = admin.firestore.FieldValue.serverTimestamp();
        tx.update(ref, update);
      }
      return update;
    });
    return { ok: true, profilePatch: patch };
  }
);

// Telemetria de verificação de SMS: o cliente informa apenas o desfecho. A
// Function fixa o uid pelo token, elimina número/mensagem crua e cria o registro.
exports.recordPhoneVerificationAttempt = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let attempt;
    try { attempt = _phoneVerificationAttempt.normalize(request.data || {}); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const profileRef = admin.firestore().collection("users").doc(uid);
    await admin.firestore().runTransaction(async (tx) => {
      if (!(await tx.get(profileRef)).exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      tx.set(profileRef.collection("phoneVerifyAttempts").doc(), Object.assign({}, attempt, {
        at: admin.firestore.FieldValue.serverTimestamp()
      }));
    });
    return { ok: true };
  }
);

// A abertura e a confirmação compartilham o mesmo protocolo de série.
exports.casualSeriesOperation = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório.");
    const { action, roomId, intent } = request.data || {};
    if (action === "open" && process.env.SP_CASUAL_SERIES_ENABLED !== "true") return { available: false };
    if (action !== "open" && action !== "confirm") {
      throw new HttpsError("invalid-argument", "Operação de série inválida.");
    }
    const db = admin.firestore();
    try {
      if (action === "open") return await _casualSeriesStore.start(db, roomId, uid);
      return await _casualSeriesStore.confirm(db, roomId, uid, intent);
    } catch (error) {
      if (["invalid-argument", "not-found", "permission-denied", "failed-precondition"].includes(error.code)) {
        throw new HttpsError(error.code, error.message);
      }
      throw error;
    }
  }
);

// O vínculo de um convidado é decidido pelo servidor a partir da vaga e do consentimento.
exports.casualLinkOperation = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório.");
    const { action, matchId, targetUid, slot, expectedGuest, requestId, notificationId } = request.data || {};
    try {
      const db = admin.firestore();
      if (action === "propose") {
        return await _casualLinkStore.propose(db, uid, { matchId, targetUid, slot, expectedGuest });
      }
      return await _casualLinkStore.resolve(db, uid, { matchId, requestId, notificationId, action });
    } catch (error) {
      if (["invalid-argument", "permission-denied", "failed-precondition"].includes(error.code)) {
        throw new HttpsError(error.code, error.message);
      }
      throw error;
    }
  }
);

// Histórico casual é projeção do documento final já existente. O navegador não
// manda jogadores, placar ou destinatários: declara somente qual partida ele
// próprio confirma ter jogado. Como a criação de salas ainda aceita nomes/UIDs
// pré-preenchidos, esta porta grava EXCLUSIVAMENTE a cópia do próprio token;
// atribuição para terceiros exige confirmação individual.
exports.materializeOwnCasualMatchHistory = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório.");
    const casualMatchId = String((request.data && request.data.casualMatchId) || "").trim();
    if (!casualMatchId || casualMatchId.length > 200) {
      throw new HttpsError("invalid-argument", "casualMatchId é obrigatório.");
    }
    const db = admin.firestore();
    const matchRef = db.collection("casualMatches").doc(casualMatchId);
    const historyRef = db.collection("users").doc(uid).collection("matchHistory").doc("casual_" + casualMatchId);
    return db.runTransaction(async (tx) => {
      const matchSnap = await tx.get(matchRef);
      if (!matchSnap.exists) throw new HttpsError("not-found", "Partida não encontrada.");
      const match = matchSnap.data() || {};
      const projection = _casualMatchHistory.buildCasualRecord(casualMatchId, match);
      if (!projection || projection.recipients.indexOf(String(uid)) === -1) {
        throw new HttpsError("permission-denied", "Você não é participante confirmado desta partida.");
      }
      tx.set(historyRef, projection.record);
      return { ok: true, matchId: projection.matchId };
    });
  }
);

// A retirada de uma atribuição casual só remove a cópia da própria conta. A
// Function fixa o UID pelo token; o navegador não escolhe outro perfil.
exports.removeOwnCasualMatchHistory = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório.");
    const casualMatchId = String((request.data && request.data.casualMatchId) || "").trim();
    if (!casualMatchId || casualMatchId.length > 200) {
      throw new HttpsError("invalid-argument", "casualMatchId é obrigatório.");
    }
    const db = admin.firestore();
    const matchRef = db.collection("casualMatches").doc(casualMatchId);
    const historyRef = db.collection("users").doc(uid).collection("matchHistory").doc("casual_" + casualMatchId);
    return db.runTransaction(async (tx) => {
      const matchSnap = await tx.get(matchRef);
      if (!matchSnap.exists) throw new HttpsError("not-found", "Partida não encontrada.");
      const uids = _casualMatchHistory.uniqueUids((matchSnap.data() || {}).playerUids || []);
      if (uids.indexOf(String(uid)) !== -1) {
        throw new HttpsError("failed-precondition", "A participação ainda está confirmada.");
      }
      tx.delete(historyRef);
      return { ok: true };
    });
  }
);

// Token FCM é dado privado de entrega. O cliente declara o token; o servidor
// valida, exige perfil existente e grava o carimbo na mesma transação.
exports.updateOwnPushToken = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let push;
    try { push = _pushToken.normalize(request.data); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const ref = admin.firestore().collection("users").doc(uid);
    await admin.firestore().runTransaction(async (tx) => {
      if (!(await tx.get(ref)).exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      tx.update(ref, {
        fcmToken: push.token,
        fcmTokenPlatform: push.platform,
        fcmTokenUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });
    return { ok: true };
  }
);

exports.unlinkOwnLinkedPhone = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    const phone = String(request.data && request.data.phone || '').trim();
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    if (!/^\+\d{8,15}$/.test(phone)) throw new HttpsError("invalid-argument", "celular vinculado inválido");
    const ref = admin.firestore().collection("users").doc(uid);
    await admin.firestore().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      const profile = snap.data() || {};
      if (String(profile.phone || '') === phone) throw new HttpsError("failed-precondition", "o celular principal não é desvinculado por esta porta");
      const linked = (Array.isArray(profile.linkedPhones) ? profile.linkedPhones : []).filter((item) => String(item) !== phone);
      tx.update(ref, { linkedPhones: linked, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    });
    return { ok: true };
  }
);

exports.updateOwnGooglePhotoMarker = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    const hasReal = request.data && request.data.hasGooglePhotoReal;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    if (typeof hasReal !== "boolean") throw new HttpsError("invalid-argument", "marcador de foto inválido");
    const authUser = await admin.auth().getUser(uid);
    if (!(authUser.providerData || []).some((provider) => provider && provider.providerId === "google.com")) {
      throw new HttpsError("permission-denied", "marcador exige conta Google vinculada");
    }
    const ref = admin.firestore().collection("users").doc(uid);
    await admin.firestore().runTransaction(async (tx) => {
      if (!(await tx.get(ref)).exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      tx.update(ref, { hasGooglePhotoReal: hasReal, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    });
    return { ok: true };
  }
);

// Bloquear conteúdo é uma preferência do dono, mas a lista afeta leitores em
// várias telas. O cliente declara a intenção; o servidor confere os dois
// perfis e atualiza atomica e exclusivamente o próprio perfil.
exports.updateOwnBlockedUser = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let mutation;
    try { mutation = _blockedUsers.normalizeBlockedUserMutation(request.data, uid); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore();
    const ownRef = db.collection("users").doc(uid);
    const targetRef = db.collection("users").doc(mutation.targetUid);
    await db.runTransaction(async (tx) => {
      const own = await tx.get(ownRef);
      if (!own.exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      if (mutation.block && !(await tx.get(targetRef)).exists) {
        throw new HttpsError("not-found", "Usuário alvo inexistente");
      }
      const blocked = Array.isArray((own.data() || {}).blockedUids) ? (own.data() || {}).blockedUids : [];
      const next = mutation.block
        ? Array.from(new Set(blocked.concat([mutation.targetUid])))
        : blocked.filter((item) => String(item) !== mutation.targetUid);
      tx.update(ownRef, { blockedUids: next, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    });
    return { ok: true, blocked: mutation.block };
  }
);

// Preferências visuais são o primeiro recorte de update de perfil migrado para
// o servidor. O contrato é fechado: não serve como atalho para campos de
// identidade ou elegibilidade e `update` impede ressuscitar perfil inexistente.
exports.updateOwnInterfacePreferences = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let patch;
    try {
      patch = _profilePreferences.normalizeInterfacePreferences(request.data && request.data.preferences);
    } catch (error) {
      throw new HttpsError("invalid-argument", error.message);
    }

    const profileRef = admin.firestore().collection("users").doc(uid);
    await admin.firestore().runTransaction(async (tx) => {
      const profile = await tx.get(profileRef);
      if (!profile.exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      tx.update(profileRef, Object.assign({}, patch, {
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }));
    });
    return { ok: true, preferences: patch };
  }
);

exports.updateOwnPreferredLocations = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let locations;
    try { locations = _profileLocations.normalizePreferredLocations(request.data && request.data.locations); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore(); const ref = db.collection("users").doc(uid);
    await db.runTransaction(async (tx) => {
      if (!(await tx.get(ref)).exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      tx.update(ref, { preferredLocations: locations, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    });
    return { ok: true, locations: locations };
  }
);

exports.updateOwnNotificationPreferences = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let preferences;
    try { preferences = _profileNotifications.normalizeNotificationPreferences(request.data && request.data.preferences); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore(); const ref = db.collection("users").doc(uid);
    await db.runTransaction(async (tx) => { if (!(await tx.get(ref)).exists) throw new HttpsError("failed-precondition", "Perfil inexistente"); tx.update(ref, Object.assign({}, preferences, { updatedAt: admin.firestore.FieldValue.serverTimestamp() })); });
    return { ok: true, preferences: preferences };
  }
);

exports.updateOwnPresencePreferences = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let preferences;
    try { preferences = _profilePresence.normalizePresencePreferences(request.data && request.data.preferences); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore(); const ref = db.collection("users").doc(uid);
    await db.runTransaction(async (tx) => { if (!(await tx.get(ref)).exists) throw new HttpsError("failed-precondition", "Perfil inexistente"); tx.update(ref, Object.assign({}, preferences, { updatedAt: admin.firestore.FieldValue.serverTimestamp() })); });
    return { ok: true, preferences: preferences };
  }
);

exports.acceptOwnTerms = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let mode;
    try { mode = _profileTerms.normalizeTermsAcceptance(request.data); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore(); const ref = db.collection("users").doc(uid);
    await db.runTransaction(async (tx) => {
      const profile = await tx.get(ref);
      if (!profile.exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      if (mode === 'grandfather' && !_profileTerms.hasGrandfatherEvidence(profile.data())) {
        throw new HttpsError("failed-precondition", "Perfil sem evidência de uso anterior");
      }
      const update = { acceptedTerms: true, acceptedTermsAt: admin.firestore.FieldValue.serverTimestamp(), acceptedTermsVersion: _profileTerms.CURRENT_TERMS_VERSION, updatedAt: admin.firestore.FieldValue.serverTimestamp() };
      if (mode === 'grandfather') update.acceptedTermsGrandfathered = true;
      else update.acceptedTermsGrandfathered = admin.firestore.FieldValue.delete();
      tx.update(ref, update);
    });
    return { ok: true, acceptedTerms: true, acceptedTermsVersion: _profileTerms.CURRENT_TERMS_VERSION, grandfathered: mode === 'grandfather' };
  }
);

exports.markOwnSession = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let stamp;
    try { stamp = _profileSession.normalizeSessionStamp(request.data); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore(); const ref = db.collection("users").doc(uid);
    await db.runTransaction(async (tx) => {
      const profile = await tx.get(ref);
      if (!profile.exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      if ((profile.data() || {}).mergedInto) throw new HttpsError("failed-precondition", "Conta incorporada");
      tx.update(ref, { lastSeenAt: admin.firestore.FieldValue.serverTimestamp(), lastClientVersion: stamp.version, lastClientPlatform: stamp.platform });
    });
    return { ok: true };
  }
);

exports.updateOwnTournamentPreference = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let preference;
    try { preference = _profileTournamentPreferences.normalizeTournamentPreference(request.data); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore(); const ref = db.collection("users").doc(uid);
    await db.runTransaction(async (tx) => {
      const profile = await tx.get(ref);
      if (!profile.exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      const current = Array.isArray((profile.data() || {})[preference.field]) ? (profile.data() || {})[preference.field].map(String) : [];
      if (preference.add && current.indexOf(preference.tournamentId) === -1 && current.length >= _profileTournamentPreferences.MAX_ITEMS) throw new HttpsError("resource-exhausted", "Limite de preferências atingido");
      const update = {}; update[preference.field] = preference.add ? admin.firestore.FieldValue.arrayUnion(preference.tournamentId) : admin.firestore.FieldValue.arrayRemove(preference.tournamentId);
      tx.update(ref, update);
    });
    return { ok: true };
  }
);

exports.updateOwnFriendRequestPreference = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let accept;
    try { accept = _profileFriendRequests.normalizeAcceptFriendRequests(request.data); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore(); const ref = db.collection("users").doc(uid);
    await db.runTransaction(async (tx) => { if (!(await tx.get(ref)).exists) throw new HttpsError("failed-precondition", "Perfil inexistente"); tx.update(ref, { acceptFriendRequests: accept, updatedAt: admin.firestore.FieldValue.serverTimestamp() }); });
    return { ok: true, accept: accept };
  }
);

exports.updateOwnContactPrivacy = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let privacy;
    try { privacy = _profileContactPrivacy.normalizeContactPrivacy(request.data && request.data.privacy); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore(); const ref = db.collection("users").doc(uid);
    await db.runTransaction(async (tx) => { if (!(await tx.get(ref)).exists) throw new HttpsError("failed-precondition", "Perfil inexistente"); tx.update(ref, Object.assign({}, privacy, { updatedAt: admin.firestore.FieldValue.serverTimestamp() })); });
    return { ok: true, privacy: privacy };
  }
);

exports.updateOwnLiveAlerts = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid=request.auth&&request.auth.uid; if(!uid) throw new HttpsError("unauthenticated","Login obrigatório");
    let who; try { who=_profileLiveAlerts.normalizeLiveAlerts(request.data); } catch(error) { throw new HttpsError("invalid-argument",error.message); }
    const db=admin.firestore(),ref=db.collection("users").doc(uid);
    await db.runTransaction(async(tx)=>{if(!(await tx.get(ref)).exists)throw new HttpsError("failed-precondition","Perfil inexistente");tx.update(ref,{liveAlertsWho:who,liveAlerts:who!=="none",updatedAt:admin.firestore.FieldValue.serverTimestamp()});});
    return {ok:true,who:who};
  }
);

exports.setOwnActiveCasualRoom = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let roomCode;
    try { roomCode = _casualRoomPointer.normalizeRoomCode(request.data && request.data.roomCode); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore();
    // user-vivo:isento — UID vem do token autenticado e esta leitura pontual
    // só atualiza a preferência da própria conta; não resolve pessoa por busca ampla.
    const profileRef = db.collection("users").doc(uid);
    if (roomCode) {
      const rooms = await db.collection("casualMatches").where("roomCode", "==", roomCode).limit(2).get();
      const room = rooms.docs.find((doc) => {
        const data = doc.data() || {};
        return data.status === "active" && (data.createdBy === uid ||
          (Array.isArray(data.playerUids) && data.playerUids.includes(uid)) ||
          (Array.isArray(data.players) && data.players.some((player) => player && player.uid === uid)));
      });
      if (!room) throw new HttpsError("permission-denied", "Você não participa desta partida ativa");
    }
    await db.runTransaction(async (tx) => {
      const profile = await tx.get(profileRef);
      if (!profile.exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      tx.update(profileRef, { activeCasualRoom: roomCode });
    });
    return { ok: true, roomCode };
  }
);

exports.updateOwnLiveScorePreferences = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let preferences;
    try { preferences = _liveScorePreferences.normalize(request.data && request.data.preferences); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const ref = admin.firestore().collection("users").doc(uid);
    await admin.firestore().runTransaction(async (tx) => {
      if (!(await tx.get(ref)).exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      tx.update(ref, { liveScorePrefs: preferences });
    });
    return { ok: true, preferences };
  }
);

// A última configuração casual é uma conveniência de abertura, mas pertence ao
// perfil autenticado. O uid vem exclusivamente do token da chamada.
exports.updateOwnCasualLast = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let preference;
    try { preference = _casualLastPreferences.normalize(request.data && request.data.preference); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore();
    const ref = db.collection("users").doc(uid);
    await db.runTransaction(async (tx) => {
      if (!(await tx.get(ref)).exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      tx.update(ref, { casualLast: preference });
    });
    return { ok: true, preference };
  }
);

exports.updateOwnCasualScoringPreferences = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let preferences;
    try { preferences = _casualScoringPreferences.normalize(request.data && request.data.preferences); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore();
    const ref = db.collection("users").doc(uid);
    await db.runTransaction(async (tx) => {
      if (!(await tx.get(ref)).exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      tx.update(ref, { casualPrefs: preferences });
    });
    return { ok: true, preferences };
  }
);

// ─── Letzplay: importação do próprio atleta ─────────────────────────────────
//
// O retrato do atleta pertence exclusivamente ao UID autenticado. Esta capability
// não afirma que o payload é prova de elegibilidade: ela só guarda uma declaração
// do próprio dono no documento pesado isolado. A varredura de terceiros permanece
// em fronteira separada até ter verificação de origem e de vínculo de torneio.
exports.saveOwnLetzplayImport = onCall(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let imp;
    try { imp = _letzplayWrite.normalizeOwnImport(request.data && request.data.import); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore();
    const profileRef = db.collection("users").doc(uid);
    const importRef = profileRef.collection("letzplay").doc("import");
    let saved;
    await db.runTransaction(async (tx) => {
      const [profileSnap, importSnap] = await Promise.all([tx.get(profileRef), tx.get(importRef)]);
      if (!profileSnap.exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
      const profile = profileSnap.data() || {};
      if (profile.letzplayHandle && !_letzplayWrite.isSameHandle(profile.letzplayHandle, imp.handle)) {
        throw new HttpsError("failed-precondition", "Conta letzplay diferente da vinculada ao perfil");
      }
      const prior = importSnap.exists ? (importSnap.data() || {}) : (profile.letzplayImport || {});
      if (_letzplayWrite.gameCount(imp) < _letzplayWrite.gameCount(prior)) {
        throw new HttpsError("failed-precondition", "A nova importação tem menos jogos que a já salva");
      }
      saved = Object.assign({}, imp, {
        importedAt: new Date().toISOString(),
        importedVia: "self",
        importedByName: null,
        importedTournamentName: null,
      });
      tx.set(importRef, saved);
      if (!profile.letzplayHandle) tx.update(profileRef, { letzplayHandle: imp.handle });
    });
    return { ok: true, import: saved };
  }
);

// O navegador pode pedir a revisão do PRÓPRIO perfil após um evento, mas não
// informa qual troféu merece nem consegue gravar a subcoleção. A decisão e a
// escrita vêm exclusivamente das fontes canônicas no servidor.
exports.reconcileOwnTrophies = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const db = admin.firestore();
    const profile = await db.collection("users").doc(uid).get();
    if (!profile.exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
    const result = await _reconcileTrophiesForUser(db, uid, profile.data() || {}, "self");
    return Object.assign({ ok: true }, result);
  }
);

// ─── Biblioteca pessoal: templates e caixa de avisos ───────────────────────
// O UID de destino nunca vem do navegador. Estas capabilities fecham duas
// subcoleções que antes aceitavam mutação direta do dono, mantendo a leitura
// em tempo real e impedindo que uma nova tela recrie uma segunda porta.
exports.saveOwnTournamentTemplate = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let template;
    try { template = _ownLibrary.normalizeTemplate(request.data && request.data.template);
      if (template.tvLayout != null) template.tvLayout = require('./vendor/tv-layout-core').normalize(template.tvLayout);
    }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore();
    const profile = await db.collection("users").doc(uid).get();
    if (!profile.exists) throw new HttpsError("failed-precondition", "Perfil inexistente");
    const ref = await db.collection("users").doc(uid).collection("templates").add(Object.assign({}, template, {
      createdAt: new Date().toISOString(),
      ownerUid: uid,
    }));
    return { ok: true, templateId: ref.id };
  }
);

exports.deleteOwnTournamentTemplate = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let templateId;
    try { templateId = _ownLibrary.normalizeDocumentId(request.data && request.data.templateId, "templateId"); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    await admin.firestore().collection("users").doc(uid).collection("templates").doc(templateId).delete();
    return { ok: true, templateId };
  }
);

exports.saveOwnTvTemplate = onCall(
  { region: 'us-central1', memory: '256MiB', timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Login obrigatório');
    const name = String((request.data && request.data.name) || '').trim();
    if (!name || name.length > 80) throw new HttpsError('invalid-argument', 'Nome do modelo inválido');
    let layout;
    try { layout = require('./vendor/tv-layout-core').normalize(request.data && request.data.tvLayout); }
    catch (error) { throw new HttpsError('invalid-argument', error.message); }
    if (!layout) throw new HttpsError('invalid-argument', 'Layout obrigatório');
    const db = admin.firestore();
    const profile = await db.collection('users').doc(uid).get();
    if (!profile.exists) throw new HttpsError('failed-precondition', 'Perfil inexistente');
    const templates = db.collection('users').doc(uid).collection('tvTemplates');
    if ((await templates.limit(30).get()).size >= 30) {
      throw new HttpsError('resource-exhausted', 'Limite de 30 modelos de TV por conta');
    }
    const ref = await templates.add({
      name, tvLayout: layout, ownerUid: uid, createdAt: new Date().toISOString()
    });
    return { ok: true, templateId: ref.id };
  }
);

exports.deleteOwnTvTemplate = onCall(
  { region: 'us-central1', memory: '256MiB', timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Login obrigatório');
    let id;
    try { id = _ownLibrary.normalizeDocumentId(request.data && request.data.templateId, 'templateId'); }
    catch (error) { throw new HttpsError('invalid-argument', error.message); }
    await admin.firestore().collection('users').doc(uid).collection('tvTemplates').doc(id).delete();
    return { ok: true, templateId: id };
  }
);

// Criação de aviso para outra pessoa. A coleção é uma caixa privada do
// destinatário: o navegador nunca escreve nela diretamente. Em vez de aceitar
// um `fromUid` declarado pelo cliente, esta porta deriva o remetente do token e
// só entrega quando há amizade aceita ou relação verificável com o torneio.
//
// Não é um "enviar mensagem genérico": tipos desconhecidos, payloads ricos e
// destinos soltos são recusados. Cada novo tipo precisa entrar no catálogo puro
// `notification-authority-core` junto com sua prova de relação.
exports.sendRelatedNotification = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const targetUid = String((request.data && request.data.targetUid) || "").trim();
    if (!targetUid || targetUid.indexOf("@") >= 0) {
      throw new HttpsError("invalid-argument", "destinatário precisa ser um UID");
    }
    let notification;
    try { notification = _notificationAuthority.normalize(request.data && request.data.notification); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }

    const db = admin.firestore();
    const [callerSnap, targetSnap, friendSnap] = await Promise.all([
      db.collection("users").doc(callerUid).get(),
      db.collection("users").doc(targetUid).get(),
      callerUid === targetUid ? Promise.resolve(null) : db.collection("friendships").doc(_amizadeAuth.pairId(callerUid, targetUid)).get()
    ]);
    if (!callerSnap.exists || (callerSnap.data() || {}).deleted === true || (callerSnap.data() || {}).deletedAt || (callerSnap.data() || {}).mergedInto) {
      throw new HttpsError("failed-precondition", "sua conta não está ativa para enviar avisos");
    }
    if (!targetSnap.exists || (targetSnap.data() || {}).deleted === true || (targetSnap.data() || {}).deletedAt) {
      throw new HttpsError("not-found", "destinatário não encontrado");
    }
    const facts = {
      callerUid,
      targetUid,
      areFriends: !!(friendSnap && friendSnap.exists && (friendSnap.data() || {}).status === "accepted")
    };
    if (notification.tournamentId) {
      const tournament = await _lerTorneioComElenco(db, notification.tournamentId);
      if (!tournament) throw new HttpsError("not-found", "torneio não encontrado");
      if (_testMode.active(tournament)) return { ok:true, delivered:false, reason:'tournament-test' };
      const members = new Set(_enrollCore.computeMemberUids(tournament));
      facts.callerOrganizer = _isTournamentOrgCaller(tournament, callerUid);
      facts.targetOrganizer = _isTournamentOrgCaller(tournament, targetUid);
      if (tournament.organizerOnly === true && !facts.targetOrganizer) {
        throw new HttpsError("failed-precondition", "O torneio ainda está visível apenas à organização.");
      }
      facts.callerParticipant = members.has(callerUid);
      facts.targetParticipant = members.has(targetUid);
      // O nome é de apresentação e vem do documento fonte; o navegador não
      // escolhe qual torneio aparece no card do destinatário.
      notification.tournamentName = String(tournament.name || notification.tournamentName || "").slice(0, 240);
    }
    const decision = _notificationAuthority.authorize(notification, facts);
    if (!decision.allowed) {
      throw new HttpsError("permission-denied", "não há relação autorizada para este aviso");
    }
    const target = targetSnap.data() || {};
    if (target.notifyPlatform === false) return { ok: true, delivered: false, reason: "platform-disabled" };
    const id = _notificationAuthority.notificationId(targetUid, notification, Date.now(), callerUid);
    await db.collection("users").doc(targetUid).collection("notifications").doc(id).set(Object.assign({}, notification, {
      fromUid: callerUid,
      fromName: String((callerSnap.data() || {}).displayName || "").slice(0, 240),
      createdAt: new Date().toISOString(),
      read: false,
      deliveryScope: decision.scope
    }));
    return { ok: true, delivered: true, notificationId: id };
  }
);

exports.markOwnNotificationsRead = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    let notificationIds;
    try { notificationIds = _ownLibrary.normalizeNotificationIds(request.data && request.data.notificationIds); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore();
    const col = db.collection("users").doc(uid).collection("notifications");
    const refs = notificationIds.map((id) => col.doc(id));
    const docs = await db.getAll(...refs);
    const batch = db.batch();
    let changed = 0;
    docs.forEach((doc) => {
      if (doc.exists && doc.get("read") !== true) {
        batch.update(doc.ref, { read: true, readAt: new Date().toISOString() });
        changed++;
      }
    });
    if (changed) await batch.commit();
    return { ok: true, changed };
  }
);

exports.dismissDuplicateSuspicion = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const tournamentId = String((request.data && request.data.tournamentId) || "");
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId é obrigatório");

    const db = admin.firestore();
    const snap = await db.collection("tournaments").doc(tournamentId).get();
    if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");

    const d = await _detectarDuplicataNoTorneio(db, callerUid, snap.data());
    if (!d) return { ok: true, nada: true };
    /* ⛔⛔ AUTO-PAR NÃO SE GRAVA (25/set/2026). Medido em produção: um perfil tinha um registro de
     * dispensa apontando para o PRÓPRIO uid — o detector devolveu a pessoa como duplicata de si
     * mesma, e as duas escritas de baixo gravaram o par consigo. Dispensar-se de si mesma não diz
     * nada, e o registro ainda barrava a fusão da conta com ela mesma, que é o caminho da
     * reivindicação. A leitura ignora (ver mapaDeDispensados); aqui a escrita recusa — as duas
     * pontas, senão o dado sujo continua nascendo. */
    if (String(d.uid || '') === String(callerUid)) {
      console.warn(`[dismissDuplicateSuspicion] auto-par recusado para ${callerUid}`);
      return { ok: true, nada: true, autoPar: true };
    }

    // ⚠️ O "NÃO SOU EU" GUARDA A FORÇA DO SINAL QUE FOI DISPENSADO (v1.8.3).
    // Regra do dono: _"anotar a resposta pra não ficar perguntando de novo sem dado novo.
    // se coloca o mesmo celular e autentica, daí funde mesmo tendo sido perguntado antes e
    // a pessoa deu que não. as pessoas às vezes não leem na pressa e fecham respondendo
    // não."_ Guardando só o uid, um toque apressado matava a suspeita PRA SEMPRE — inclusive
    // contra evidência muito mais forte que aparecesse depois. Com a força anotada, a
    // pergunta só volta quando surge algo estritamente mais forte (ver detectarMesmaPessoa).
    // `dupDismissed` (array de uid) CONTINUA sendo gravado: é o que o app publicado nas
    // lojas lê, e ele não tem auto-update. O array novo é ADITIVO.
    const FV = admin.firestore.FieldValue;
    const _forca = _dupPerson.forcaDoSinal(d.motivo, d.semelhanca);
    const _reg = (uid) => ({ uid: uid, forca: _forca, motivo: d.motivo,
                             semelhanca: d.semelhanca || null, at: new Date().toISOString() });
    await Promise.all([
      db.collection("users").doc(callerUid).set(
        { dupDismissed: FV.arrayUnion(d.uid), dupDismissedInfo: FV.arrayUnion(_reg(d.uid)) }, { merge: true }),
      db.collection("users").doc(d.uid).set(
        { dupDismissed: FV.arrayUnion(callerUid), dupDismissedInfo: FV.arrayUnion(_reg(callerUid)) }, { merge: true }),
    ]);
    console.log(`[dismissDuplicateSuspicion] ${callerUid} <-> ${d.uid} (${d.motivo}/${d.semelhanca || '-'}, força ${_forca}) — não são a mesma pessoa`);
    return { ok: true, dispensado: true };
  }
);

// ─── "NÃO SOU EU" NO CADASTRO (v1.8.3) ──────────────────────────────────────────
// A dismissDuplicateSuspicion exige tournamentId (ela redescobre o par dentro do torneio).
// No cadastro não há torneio: o par é redescoberto na BASE, pelo mesmo detector que gravou
// o sinal. O cliente NUNCA passa o uid do outro — ele nem o recebe.
exports.dismissDuplicateAccount = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const db = admin.firestore();
    const snap = await db.collection("users").doc(callerUid).get();
    if (!snap.exists) throw new HttpsError("not-found", "perfil não existe");

    const d = await _detectarDuplicataNaBase(db, callerUid, snap.data());
    const FV = admin.firestore.FieldValue;
    if (!d) {
      await db.collection("users").doc(callerUid).set({ dupSuspect: FV.delete() }, { merge: true });
      return { ok: true, nada: true };
    }
    // Anota COM a força do sinal: dado novo mais forte reabre a pergunta depois
    // ([[project_dismiss_reopens_on_stronger_signal]]).
    const forca = _dupPerson.forcaDoSinal(d.motivo, d.semelhanca);
    const reg = (uid) => ({ uid: uid, forca: forca, motivo: d.motivo,
                            semelhanca: d.semelhanca || null, at: new Date().toISOString() });
    await Promise.all([
      db.collection("users").doc(callerUid).set({
        dupDismissed: FV.arrayUnion(d.uid), dupDismissedInfo: FV.arrayUnion(reg(d.uid)),
        dupSuspect: FV.delete(),
      }, { merge: true }),
      db.collection("users").doc(d.uid).set({
        dupDismissed: FV.arrayUnion(callerUid), dupDismissedInfo: FV.arrayUnion(reg(callerUid)),
      }, { merge: true }),
    ]);
    console.log(`[dismissDuplicateAccount] ${callerUid} <-> ${d.uid} (${d.motivo}, força ${forca})`);
    return { ok: true, dispensado: true };
  }
);

/* ═══ PRESENÇA · intenção estreita, sem operações arbitrárias ──────────────────
 * O navegador informa apenas a pessoa e se ela está presente. A decisão dos
 * campos envolvidos pertence ao servidor: marcar presença sempre remove W.O. e
 * a confirmação azul; desmarcar remove a presença; confirmar presença remota
 * mantém apenas o estado confirmado. Mantém a
 * escrita por FieldPath, que foi a única forma medida sem perda sob rajada. */
exports.setTournamentPresence = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const input = request.data || {};
    const offline = _contingency.parseCommand(input,'presence',HttpsError);
    const data = offline ? { action:offline.envelope.payload.action, legacyKey:offline.envelope.payload.legacyKey,
      targetKey:offline.envelope.precondition.targetKey,
      tournamentId:_contingency.idOrThrow(input.tournamentId,HttpsError),sandbox:false } : input;
    if (data.probe === true) return _operationProbeReply();
    const tournamentId = String(data.tournamentId || "").trim();
    const sandbox = data.sandbox === true;
    const targetKey = String(data.targetKey || "").trim();
    let legacyKey = String(data.legacyKey || "").trim();
    const action = String(data.action || "");
    if (!tournamentId || !_partesPerm.idDeDocumentoValido(targetKey)) {
      throw new HttpsError("invalid-argument", "torneio e participante válidos são obrigatórios");
    }
    if (sandbox !== tournamentId.startsWith("sb_")) throw new HttpsError("not-found", "torneio não existe");
    if (action !== "present" && action !== "confirmed" && action !== "clear") {
      throw new HttpsError("invalid-argument", "ação de presença inválida");
    }
    const db = admin.firestore();
    const ref = db.collection(sandbox ? "sandboxes" : "tournaments").doc(tournamentId);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
    const t = snap.data() || {};
    if (sandbox) await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => sourceRef.get());
    else if (t.isSandbox === true) throw new HttpsError("not-found", "torneio não existe");
    const isOrg = _isTournamentOrgCaller(t, callerUid);
    const isOwnEnrolledPresence = targetKey === callerUid && Array.isArray(t.memberUids) &&
      t.memberUids.map(String).indexOf(callerUid) !== -1;
    if (!isOrg && !isOwnEnrolledPresence) {
      throw new HttpsError("permission-denied", "só a organização ou o próprio inscrito marca presença");
    }
    // A migração nome→UID é administrativa. Um inscrito só pode tocar a própria
    // chave UID e jamais pode transformar `legacyKey` em apagamento de terceiro.
    if (!isOrg) legacyKey = "";
    else if (legacyKey && !_partesPerm.idDeDocumentoValido(legacyKey)) {
      throw new HttpsError("invalid-argument", "identidade legada inválida");
    }
    const receipt = offline || data.operationId == null ? null : (() => {
      try { return _operationReceipt.prepare({ operationId: data.operationId, actorUid: callerUid,
        parentPath: ref.path, kind: "presence", target: targetKey, action,
        payload: { legacyKey, sandbox } }); }
      catch (e) { throw new HttpsError("invalid-argument", e.message); }
    })();
    const receiptRef = receipt ? ref.collection("operationReceipts").doc(receipt.id) : null;
    if (receiptRef) {
      const previous = await receiptRef.get();
      if (previous.exists) {
        if (!_operationReceipt.matches(previous.data(), receipt)) throw new HttpsError("failed-precondition", "operationId já pertence a outra ação");
        return _operationReceipt.replay(previous.data());
      }
    }
    const now = Date.now();
    const changes = action === "present"
      ? [
          { parte: "checkedIn", chave: targetKey, valor: now },
          { parte: "absent", chave: targetKey, valor: null },
          { parte: "checkedInConfirmed", chave: targetKey, valor: null }
        ]
      : action === "confirmed"
        ? [
            { parte: "checkedIn", chave: targetKey, valor: null },
            { parte: "absent", chave: targetKey, valor: null },
            { parte: "checkedInConfirmed", chave: targetKey, valor: now }
          ]
        : [
            { parte: "checkedIn", chave: targetKey, valor: null },
            { parte: "checkedInConfirmed", chave: targetKey, valor: null }
          ];
    if (legacyKey && legacyKey !== targetKey) {
      changes.push({ parte: "checkedIn", chave: legacyKey, valor: null });
      // A identidade legada não pode sobreviver em nenhum mapa: ao limpar a
      // presença atual ela já não representa uma pessoa ativa no placar.
      changes.push({ parte: "absent", chave: legacyKey, valor: null });
      changes.push({ parte: "checkedInConfirmed", chave: legacyKey, valor: null });
    }
    /* ⛔ PRESENÇA TAMBÉM RESPEITA AS PARTES CANÔNICAS. Marcador ausente é compatibilidade
     * de cliente antigo, não autorização para devolver mapas externos ao documento.
     * [[project_torneio_nasce_dividido]] */
    // Todo torneio novo usa as partes canônicas; `_semPesados` de documento antigo só
    // acrescenta mapa que já está externo. Ignorá-lo faria presença cair de volta no pai.
    const fora = Array.from(new Set(_tSplitFn.partesDe(t).concat(Array.isArray(t._semPesados) ? t._semPesados : [])));
    const FieldPath = _PresenceFieldPath;
    const FieldValue = _ResultFenceFieldValue;
    const paresDoDoc = [];
    changes.forEach((op) => {
      if (fora.indexOf(op.parte) === -1) {
        paresDoDoc.push(new FieldPath(op.parte, op.chave), op.valor === null ? FieldValue.delete() : op.valor);
      }
    });
    paresDoDoc.push(new FieldPath("updatedAt"), new Date().toISOString());
    const response = { ok: true, action, targetKey, updatedAt: now };
    return db.runTransaction(async (tx) => {
      const freshSnap = await tx.get(ref);
      if (!freshSnap.exists) throw new HttpsError('not-found','Torneio não existe.');
      const fresh = freshSnap.data();
      const organized = _isTournamentOrgCaller(fresh,callerUid);
      if (!sandbox && !organized && !(targetKey===callerUid && fresh.memberUids?.includes(callerUid) && !legacyKey)) {
        throw new HttpsError('permission-denied','A permissão de presença mudou.');
      }
      const operation = await _contingency.beginMutation(tx,db,ref,fresh,callerUid,offline,HttpsError,input.contingencyOnline);
      if (operation?.replay) return operation.replay;
      if (offline) {
        const currentParts = new Set(_tSplitFn.partesDe(fresh).concat(fresh._semPesados || []));
        if (fora.some(key=>!currentParts.has(key)) || currentParts.size!==fora.length) {
          throw new HttpsError('aborted','O armazenamento da presença mudou.',{reason:'roster-conflict'});
        }
        const read = async key => currentParts.has(key)
          ? (await tx.get(ref.collection(_tSplitFn.colecaoDaParte(key)).doc(targetKey))).data()?.item
          : fresh[key]?.[targetKey];
        const values = await Promise.all(['absent','checkedIn','checkedInConfirmed'].map(read));
        _contingency.assertPresence(_contingency.presenceState(...values),targetKey,offline.envelope,HttpsError);
      }
      const protocol = await tx.get(ref.collection('operationControl').doc('_protocol'));
      if (!offline && protocol.exists && protocol.data().protocolVersion === 2 && !receipt) {
        throw new HttpsError('failed-precondition', 'Atualize o aplicativo antes de operar este torneio.');
      }
      if (receiptRef) {
        const existing = await tx.get(receiptRef);
        if (existing.exists) {
          if (!_operationReceipt.matches(existing.data(), receipt)) throw new HttpsError('failed-precondition', 'operationId já pertence a outra ação');
          return _operationReceipt.replay(existing.data());
        }
      }
      changes.forEach((op) => {
        if (fora.indexOf(op.parte) === -1) return;
        const itemRef = ref.collection(_tSplitFn.colecaoDaParte(op.parte)).doc(op.chave);
        if (op.valor === null) tx.delete(itemRef);
        else tx.set(itemRef, { _idx: op.chave, _k: op.chave, item: op.valor });
      });
      tx.update.apply(tx, [ref].concat(paresDoDoc));
      if (receiptRef) tx.create(receiptRef, _operationReceipt.document(receipt, response, now));
      return operation ? operation.commit({...response,seq:offline.envelope.seq}) : response;
    });
  }
);

/* ═══════════════════════════════════════════════════════════════════════════════
 * A PORTA ÚNICA DE ESCRITA FINA NO TORNEIO  (2.0.122)
 * Ordem do dono: _"tudo em CF apenas disparado pelo cliente"_.
 *
 * ⛔ POR QUE ELA PRECISA EXISTIR: o teto de 1 MB só cai movendo dado pra fora do
 * documento, e o cliente NÃO tem permissão de escrever subcoleção — nunca teve, por
 * decisão da 1.7.98 (quem espelha é a CF). Enquanto um campo for escrito pelo cliente, ele
 * não pode sair do documento: sairia e as escrituras cairiam no vazio, que foi exatamente
 * o buraco que a 2.0.120 fechou na inscrição.
 *
 * ⛔ E POR QUE ELA NÃO ABRE TRANSAÇÃO NO TORNEIO: marcar UMA presença já reescreveu o
 * torneio inteiro dentro de uma transação, e sob contenção elas se atropelam — medido:
 * update por CAMPO 25/25, transação do doc inteiro com falhas. A marca aparecia na tela e
 * o snapshot seguinte a removia. Aqui cada operação toca UM registro:
 *   • campo ainda no documento  → update por FieldPath (`checkedIn.<uid>`), sem
 *     read-modify-write, exatamente como o cliente fazia;
 *   • campo já em subcoleção    → escreve UM documento. Sem contenção nenhuma.
 * A leitura do torneio é um `get` simples, só pra autorizar — não participa da escrita.
 *
 * A tabela de quem-pode-o-quê mora em functions/partes-permissao.js: campo novo é LINHA
 * nova, não um `if` a mais aqui dentro. É allowlist — o que não está lá é negado.
 * [[project_dividir_exige_todo_escritor_ciente]] [[project_presenca_explicit_only]]
 * ═══════════════════════════════════════════════════════════════════════════════ */
exports.aplicarNoTorneio = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");

    const tournamentId = String((request.data && request.data.tournamentId) || "");
    const ops = (request.data && Array.isArray(request.data.ops)) ? request.data.ops : [];
    if (!tournamentId) throw new HttpsError("invalid-argument", "sem tournamentId");
    if (!ops.length) return { aplicadas: 0, negadas: [] };
    if (ops.length > 200) throw new HttpsError("invalid-argument", "no máximo 200 operações por chamada");

    /* ⛔ LOCAL, como em todas as vizinhas — e NUNCA no topo do módulo: `admin.initializeApp()`
     * roda no load do arquivo, e um `db` de topo amarraria a instância ao momento do load.
     * A ausência desta linha deixou a porta lançando `ReferenceError: db is not defined` em
     * TODA chamada desde a 2.0.122: presença/check-in aparecia na tela (otimista) e o
     * snapshot seguinte a apagava, porque nada chegou a ser gravado. O teste desta porta lia
     * o arquivo como TEXTO e casava com o nome do lote — casar com o TEXTO de uma variável
     * não prova que ela EXISTE. [[feedback_measure_dont_declare_fixed]] */
    const db = admin.firestore();

    const docRef = db.collection("tournaments").doc(tournamentId);
    const snap = await docRef.get();
    if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
    const t = snap.data();
    /* ⛔ ESCRITA FINA NUNCA DECIDE QUE O TORNEIO É INTEIRO PELO MARCADOR LEGADO.
     * As partes canônicas continuam fora quando o campo falta. [[project_torneio_nasce_dividido]] */
    // Compatibilidade de escrita: parte canônica continua externa, e marcador legado
    // apenas informa campos extras que já vivem em subcoleção — nunca tira os canônicos.
    const fora = Array.from(new Set(_tSplitFn.partesDe(t).concat(Array.isArray(t._semPesados) ? t._semPesados : [])));

    /* ⛔ AUTORIZA TUDO ANTES DE ESCREVER QUALQUER COISA. Autorizar no meio do laço deixaria
     * metade aplicada quando a segunda metade é negada — e "metade aplicada" é um estado
     * que ninguém pediu e que a tela não sabe representar. */
    const negadas = [];
    ops.forEach((op, i) => {
      const r = _partesPerm.autoriza(t, callerUid, op);
      if (!r.ok) negadas.push({ i, parte: (op && op.parte) || null, motivo: r.motivo });
    });
    if (negadas.length) {
      console.warn("[aplicarNoTorneio]", tournamentId, callerUid, "negadas:", JSON.stringify(negadas));
      throw new HttpsError("permission-denied", negadas[0].motivo);
    }

    const FieldPath = admin.firestore.FieldPath;
    const FieldValue = admin.firestore.FieldValue;
    const lote = db.batch();
    /* ⛔ UM lote não pode tocar o MESMO documento duas vezes. Por isso os campos que ainda
     * moram no doc são acumulados e viram UMA chamada de update com todos os pares
     * caminho/valor — nunca um update por operação. */
    const paresDoDoc = [];
    let n = 0;
    ops.forEach((op) => {
      const parte = String(op.parte);
      const chave = String(op.chave);
      const apagar = (op.valor === null || op.valor === undefined);
      if (fora.indexOf(parte) !== -1) {
        // já mora fora: UM documento na subcoleção da parte. Zero contenção.
        const ref = docRef.collection(_tSplitFn.colecaoDaParte(parte)).doc(chave);
        if (apagar) lote.delete(ref);
        else lote.set(ref, { _idx: chave, _k: chave, item: op.valor });
      } else {
        // ainda no documento: update por FieldPath (`checkedIn.<uid>`) — o mesmo que o
        // cliente fazia, sem read-modify-write, pra não reintroduzir a contenção medida.
        paresDoDoc.push(new FieldPath(parte, chave), apagar ? FieldValue.delete() : op.valor);
      }
      n++;
    });
    paresDoDoc.push(new FieldPath('updatedAt'), new Date().toISOString());
    lote.update.apply(lote, [docRef].concat(paresDoDoc));
    await lote.commit();
    return { aplicadas: n, negadas: [] };
  }
);


exports.deenrollParticipant = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");

    const tournamentId = String((request.data && request.data.tournamentId) || "");
    const sandbox = request.data && request.data.sandbox === true;
    const userUid = String((request.data && request.data.userUid) || "");
    const manualParticipantId = String((request.data && request.data.manualParticipantId) || "");
    if (!tournamentId || (!userUid && !manualParticipantId) || (userUid && manualParticipantId)) {
      throw new HttpsError("invalid-argument", "tournamentId e uma identidade única são obrigatórios");
    }
    if (sandbox !== tournamentId.startsWith("sb_")) throw new HttpsError("not-found", "torneio não existe");

    const db = admin.firestore();
    const docRef = db.collection(sandbox ? "sandboxes" : "tournaments").doc(tournamentId);
    const out = await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const rawTournament = snap.data() || {};
      if (sandbox) await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => tx.get(sourceRef));
      else if (rawTournament.isSandbox === true) throw new HttpsError("not-found", "torneio não existe");
      const logicalId = sandbox ? String(rawTournament.sandboxOf) : tournamentId;
      if (rawTournament.canonicalRegistrationMigration && rawTournament.canonicalRegistrationMigration.fingerprint) {
        const isOrg = _isTournamentOrgCaller(rawTournament, callerUid);
        // Vaga manual não pertence a uma conta: somente a organização pode
        // removê-la. Conta real conserva a regra de poder sair de si mesma.
        if ((manualParticipantId && !isOrg) || (userUid && userUid !== callerUid && !isOrg)) {
          throw new HttpsError("permission-denied", "só a própria pessoa ou o organizador podem desinscrever");
        }
        const checked = await _loadCanonicalRosterForMutation(tx, docRef, rawTournament, logicalId);
        const decision = _registrationMutations.withdraw(logicalId, checked.registrations,
          userUid ? { uid: userUid } : { manualParticipantId: manualParticipantId });
        const reservationPlan = manualParticipantId
          ? (() => {
              try { return _reservationWithdraw.plan(rawTournament.placeholderReservations, checked.registrations, manualParticipantId); }
              catch (error) { throw new HttpsError('failed-precondition', error.message); }
            })()
          : null;
        if (reservationPlan && reservationPlan.outcome === 'reservation') {
          const inlineDraw = ['matches', 'rounds', 'groups'].some((key) =>
            Array.isArray(rawTournament[key]) && rawTournament[key].length > 0);
          if (inlineDraw || await _temPartesDeJogo(tx, docRef, rawTournament)) {
            throw new HttpsError('failed-precondition', 'Não é possível remover uma reserva após o sorteio.');
          }
          const mirrorRef = docRef.collection('inscritos').doc('m' + manualParticipantId);
          const mirrorSnap = await tx.get(mirrorRef);
          if (!mirrorSnap.exists) throw new HttpsError('failed-precondition', 'Espelho da reserva ausente.');
          const mirrorItem = (mirrorSnap.data() || {}).item || {};
          if (mirrorItem.isPlaceholder !== true || String(mirrorItem.manualParticipantId || '') !== manualParticipantId) {
            throw new HttpsError('failed-precondition', 'Espelho da reserva não corresponde ao participante.');
          }
          const counts = rawTournament._nPartes || {};
          const n = Number(counts.participants);
          if (!Number.isInteger(n) || n < 1) {
            throw new HttpsError('failed-precondition', 'Contagem do elenco divergente.');
          }
          const next = _writeCanonicalRosterChanges(tx, docRef, rawTournament, checked.registrations,
            { updates: [], creates: [] }, { placeholderReservations: reservationPlan.reservationsAfter,
              _nPartes: { ...counts, participants: n - 1 } }, logicalId);
          tx.delete(mirrorRef);
          return { outcome: 'removed', participants: next.participants,
            placeholderReservations: reservationPlan.reservationsAfter, canonical: true };
        }
        if (reservationPlan && reservationPlan.outcome === 'notFound' && decision.outcome === 'notFound') {
          return { outcome: 'notFound', participants: checked.participants,
            placeholderReservations: Array.isArray(rawTournament.placeholderReservations) ? rawTournament.placeholderReservations : [], canonical: true };
        }
        const previousById = new Map(checked.registrations.map(item => [item.registrationId, item]));
        const withdrawalIds = new Set();
        let prepared;
        try {
          prepared = decision.updates.map(item => {
            const prior = previousById.get(item.registrationId);
            if (item.status !== 'withdrawn' || !prior || prior.status === 'withdrawn') return item;
            withdrawalIds.add(item.registrationId);
            return _registrationPayment.prepareWithdrawal(item);
          });
        } catch (error) { throw new HttpsError('failed-precondition', error.message); }
        const next = _writeCanonicalRosterUpdates(tx, docRef, rawTournament, checked.registrations,
          prepared, logicalId, withdrawalIds);
        return { outcome: decision.outcome === "changed" ? "removed" : "notFound", participants: next.participants,
          placeholderReservations: Array.isArray(rawTournament.placeholderReservations) ? rawTournament.placeholderReservations : [], canonical: true };
      }
      if (manualParticipantId) {
        throw new HttpsError("failed-precondition", "vaga manual legada deve usar a porta administrativa correspondente");
      }
      // Torneio DIVIDIDO: o elenco mora na subcoleção. Hidrata ANTES de decidir —
      // sem isto as regras rodam contra `participants: []`. Ver functions/split-parts.js.
      const t = await _splitParts.hidratar(tx, docRef, snap.data());
      _assertLegacyRosterStillAuthoritative(t);
      // Permissão: cada um sai de si mesmo; o organizador/co-host tira qualquer um.
      const isOrg = _isTournamentOrgCaller(t, callerUid);
      if (userUid !== callerUid && !isOrg) {
        throw new HttpsError("permission-denied", "só a própria pessoa ou o organizador podem desinscrever");
      }
      const r = _enrollCore.computeDeenroll(t, userUid);
      if (r.updateData) _splitParts.gravar(tx, docRef, t, r.updateData);
      return r;
    });

    if (out.outcome === "notFound") return { notFound: true, participants: out.participants,
      ...(out.canonical ? { placeholderReservations: out.placeholderReservations } : {}) };
    return { notFound: false, participants: out.participants,
      ...(out.canonical ? { placeholderReservations: out.placeholderReservations } : {}) };
  }
);

// Sair da lista de espera é uma escrita de elenco. Não há fallback no cliente:
// a Function relê o documento, autoriza pelo UID autenticado e grava a decisão
// na transação. Isso impede que uma sessão altere a espera de outra pessoa via
// Firestore direto.
exports.leaveStandby = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const tournamentId = String((request.data && request.data.tournamentId) || "");
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId é obrigatório");
    const sandbox = request.data && request.data.sandbox === true;
    if (sandbox !== tournamentId.startsWith("sb_")) throw new HttpsError("not-found", "torneio não existe");

    const db = admin.firestore();
    const docRef = db.collection(sandbox ? "sandboxes" : "tournaments").doc(tournamentId);
    const out = await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const rawTournament = snap.data() || {};
      if (sandbox) await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => tx.get(sourceRef));
      else if (rawTournament.isSandbox === true) throw new HttpsError("not-found", "torneio não existe");
      const logicalId = sandbox ? String(rawTournament.sandboxOf) : tournamentId;
      if (rawTournament.canonicalRegistrationMigration && rawTournament.canonicalRegistrationMigration.fingerprint) {
        const checked = await _loadCanonicalRosterForMutation(tx, docRef, rawTournament, logicalId);
        const decision = _registrationMutations.leaveWaitlist(logicalId, checked.registrations, { uid: callerUid });
        const next = _writeCanonicalRosterUpdates(tx, docRef, rawTournament, checked.registrations, decision.updates, logicalId);
        return { outcome: decision.outcome === "changed" ? "removed" : "notFound", participants: next.participants, canonical: true };
      }
      const t = await _splitParts.hidratar(tx, docRef, snap.data());
      _assertLegacyRosterStillAuthoritative(t);
      const r = _enrollCore.computeLeaveStandby(t, callerUid);
      if (r.updateData) _splitParts.gravar(tx, docRef, t, r.updateData);
      return r;
    });

    const receipt = { removed: out.outcome === "removed", participants: out.participants || [] };
    if (out.canonical) receipt.canonical = true;
    else {
      receipt.standbyParticipants = out.standbyParticipants || [];
      receipt.waitlist = out.waitlist || [];
    }
    return receipt;
  }
);

// Formar/desfazer DUPLA manual — MESMO padrão do enroll (item #2, roster→CF). A formação
// manual gravava via saveTournament direto (NÃO concorrência-safe, NÃO replicava pro SB → o
// Sandbox divergia do original ao formar duplas). Lógica pura em ./pair-core.js. Ver
// [[project_draw_client_to_cf_migration]] / [[project_sandbox_tournament]].
// Deploy:  firebase deploy --only functions:formPair,functions:splitPair
const _pairCore = require("./pair-core");
const _monarchPairPolicy = require("./monarch-pair-policy");
const _participantRename = require("./participant-rename-core");
const _renameCanonicalParticipant = require("./rename-canonical-participant-core");
const _tournamentRosterHistory = require('./tournament-roster-history');
const _camisManualEdit = require("./camis-manual-edit-core");
const _ligaAvailability = require("./liga-availability-core");
// Codebases Firebase são pacotes isolados. Em desenvolvimento aproveita o motor
// completo; no deploy principal usa o adaptador local com a mesma superfície.
let _ligaDrawWindow;
try { _ligaDrawWindow = require("../functions-autodraw/draw-core.js")._window; }
catch (e) { _ligaDrawWindow = require("./liga-availability-window.js"); }

/* ⛔ SÓ UID — a porta ÚNICA de "quem é organizador" nas CFs principais.
 * Ordem do dono (26/ago): _"nada por nome ou email, sempre por uid a menos que seja
 * digitado por organizador e nao tenha uid. organizador sempre por uid."_
 *
 * Saíram daqui três caminhos por e-mail (`creatorEmail`, `organizerEmail`, `adminEmails`).
 * Todos davam poder de ORGANIZADOR a quem apresentasse uma string igual — e e-mail não
 * identifica ninguém: muda, se repete, e quem perde o acesso ao e-mail não perde a conta.
 * ⭐ MEDIDO ANTES DE TIRAR (scripts/conferir-admin-por-uid.js): 39 e-mails de admin na base
 * inteira, **39 cobertos por uid**, **0** torneios sem `creatorUid`. Não salvavam ninguém.
 * As `firestore.rules` já eram uid puro desde jul/2026 — as CFs é que ficaram para trás,
 * e aqui é pior: CF roda com admin SDK e não passa por regra nenhuma.
 * ⚠️ Admin legítimo que só exista por e-mail se conserta dando UID a ele (`adminUids`),
 * NUNCA reabrindo a porta.
 */
function _isTournamentOrgCaller(t, callerUid) {
  if (!t || !callerUid) return false;
  if (t.creatorUid && t.creatorUid === callerUid) return true;
  if (Array.isArray(t.adminUids) && t.adminUids.indexOf(callerUid) !== -1) return true;
  const ch = Array.isArray(t.coHosts) ? t.coHosts : [];
  return ch.some((c) => c && c.uid === callerUid && c.status === 'active');
}

function _hasCanonicalTournamentDraw(tournament) {
  const t = tournament || {};
  return [t.matches, t.rounds, t.groups, t.grupos, t.phaseRounds].some((value) => (
    Array.isArray(value) ? value.length > 0 : (value && typeof value === "object" && Object.keys(value).length > 0)
  ));
}

// A parte de jogos é dividida; olhar somente o pai permite vincular uma vaga
// depois da publicação. `grupos` não faz parte de partesDe e exige query própria.
async function _manualClaimReadState(tx, ref, raw) {
  const tournament = await _splitParts.hidratar(tx, ref, raw, ['matches']);
  const [groups, privateDraw] = await Promise.all([
    tx.get(ref.collection(_tSplitFn.colecaoDaParte('grupos')).limit(1)),
    tx.get(ref.collection('privateDraws').doc('initial')),
  ]);
  return { tournament, hasPublishedDraw: _hasCanonicalTournamentDraw(tournament) || !groups.empty,
    hasPublishedGroups: !groups.empty,
    privateDraw: privateDraw.exists ? privateDraw.data() : null, privateDrawRef: ref.collection('privateDraws').doc('initial') };
}
function _manualClaimGuard(state, allowPrivate) {
  const pending = state.tournament.pendingDraw;
  if (state.hasPublishedDraw) throw new HttpsError('failed-precondition', 'vínculo indisponível após publicar a chave');
  if (!pending) {
    if (state.privateDraw) throw new HttpsError('failed-precondition', 'rascunho inconsistente');
    return;
  }
  if (!allowPrivate || pending.kind !== 'initial' || pending.private !== true ||
      !state.privateDraw || state.privateDraw.kind !== 'initial' || !state.privateDraw.draft ||
      !Array.isArray(state.privateDraw.draft.participants) || !Array.isArray(state.privateDraw.draft.matches)) {
    throw new HttpsError('failed-precondition', 'vínculo indisponível neste estado do sorteio');
  }
}

// O convite individual também pode reconhecer uma vaga de chave já publicada,
// desde que nenhuma partida tenha começado. A troca de UID/nome precisa então
// alcançar jogos e espelhos no mesmo commit da inscrição canônica.
function _manualClaimBeforeFirstGame(state) {
  if (!state.hasPublishedDraw) return _manualClaimGuard(state, false);
  const t = state.tournament;
  const slots = require('./vendor/participant-slot-core');
  const games = Array.isArray(t.matches) ? t.matches : [];
  if (t.pendingDraw || state.privateDraw || Number(t.currentPhaseIndex || 0) !== 0 ||
      !games.length || _slotPublishedExtras(t) ||
      games.some((game) => slots.finished(game) || slots.scored(game) ||
        game.courtCalledAt || game.startedAt || game.gameStartedAt)) {
    throw new HttpsError('failed-precondition', 'vínculo indisponível após o início das partidas');
  }
}

function _slotHasIdentity(value, identity) {
  return _editCanonicalSlot.hasIdentity(value, identity);
}

function _slotHasDisplayedName(value, expectedName) {
  const wanted = _manualNameUnique.normalizeName(expectedName);
  if (!wanted || value == null) return false;
  if (typeof value === 'string') {
    return value.split(/\s*\/\s*/).some((part) => _manualNameUnique.normalizeName(part) === wanted);
  }
  if (Array.isArray(value)) return value.some((entry) => _slotHasDisplayedName(entry, expectedName));
  if (typeof value !== 'object') return false;
  return Object.entries(value).some(([key, entry]) =>
    _slotHasDisplayedName(key, expectedName) || _slotHasDisplayedName(entry, expectedName));
}

function _slotPublishedExtras(tournament) {
  return ['classification', 'standings'].some((key) => {
    const value = tournament && tournament[key];
    return Array.isArray(value) ? value.length > 0 : !!(value && typeof value === 'object' && Object.keys(value).length);
  });
}

/* Edição de uma vaga da dupla, inclusive na chave publicada. O UID é identidade,
 * não um nome editável: substituí-lo cria uma vaga manual e preserva a inscrição
 * anterior como histórico retirado. Sandbox e produção usam esta mesma porta. */
async function _applyUniversalParticipantSlot(tx,ref,raw,state,checked,edit,participantDocs,context) {
  const slots=require('./vendor/participant-slot-core');
  if(!['inherit','reset'].includes(context.pointsPolicy)) throw new HttpsError('invalid-argument','Escolha se a nova pessoa mantém a pontuação ou começa do zero.');
  const from=slots.sourceOf(edit),to=edit.newIdentity;
  const mirrors=participantDocs.filter(doc=>{
    const item=_editCanonicalSlot.legacyItem(doc.data);
    return (!item.categoryId || item.categoryId===context.categoryId) && (edit.solo
      ? (from.uid?item.uid===from.uid:item.manualParticipantId===from.manualParticipantId)
      : item.fixedPairId===edit.source.fixedPairId && _slotHasIdentity(item,from));
  });
  const mirror=mirrors[0];
  if(mirrors.length>1 || !mirror && (context.identityClaim ||
      participantDocs.some(doc=>_slotHasIdentity(_editCanonicalSlot.legacyItem(doc.data),from)))) {
    throw new HttpsError('failed-precondition','Espelho da inscrição ausente ou ambíguo; atualize a chave.');
  }
  const mirrorItem=mirror && _editCanonicalSlot.legacyItem(mirror.data);
  const definition=(raw.categoryDefinitions || []).find(item=>item.id===context.categoryId);
  const category=String(definition?.label || mirrorItem?.category || context.categoryId);
  const change={...edit,from,to,categoryId:context.categoryId,category,oldName:context.expectedName,
    allowManualNameFallback:!!mirror && !from.uid && !context.identityClaim};
  const patchSlotTree=context.identityClaim ? slots.patchTree : _editCanonicalSlot.patchSlotTree;
  const [matchesSnap,groupsSnap,claimsSnap]=await Promise.all([
    tx.get(ref.collection(_tSplitFn.colecaoDaParte('matches')).limit(401)),
    tx.get(ref.collection(_tSplitFn.colecaoDaParte('grupos')).limit(401)),
    tx.get(ref.collection(_tSplitFn.colecaoDaParte('woClaims')).limit(401))]);
  if(matchesSnap.size>400 || groupsSnap.size>400 || participantDocs.length>400 || claimsSnap.size>400)
    throw new HttpsError('resource-exhausted','A troca excede o volume seguro de uma transação; nenhuma alteração foi gravada.');
  if(claimsSnap.docs.some(doc=>_slotHasIdentity(doc.data(),from) || _slotHasIdentity(doc.data(),to)))
    throw new HttpsError('failed-precondition','Há um W.O. pendente envolvendo a vaga.');
  const writes=new Map(),historicalMatchIds=[],liveMatchIds=[];
  const futureIds=new Set();
  function changedFuture(before,after) {
    if(!before || typeof before!=='object') return;
    if(before.id!=null && ('p1' in before || 'team1' in before) && ('p2' in before || 'team2' in before)) {
      if(!slots.finished(before) && JSON.stringify(before)!==JSON.stringify(after)) futureIds.add(String(before.id));
      return;
    }
    Object.keys(before).forEach(key=>changedFuture(before[key],after?.[key]));
  }
  function planDocument(doc,isMatch) {
    const value=doc.data(),game=value.jogo || value;
    if(isMatch && slots.finished(game)) {if(_slotHasIdentity(game,from)) historicalMatchIds.push(doc.id);return;}
    const patched=patchSlotTree(value,change);
    if(JSON.stringify(patched)===JSON.stringify(value)) return;
    if(isMatch){
      futureIds.add(String(game.id || doc.id));
      if(game.courtCalledAt || game.startedAt) liveMatchIds.push(doc.id);
      const nextGame=patched.jogo || patched;
      patched.playerUids=Array.from(new Set([...(nextGame.team1Uids || []),...(nextGame.team2Uids || []),nextGame.p1Uid,nextGame.p2Uid].filter(Boolean)));
    }
    writes.set(doc.ref.path,{ref:doc.ref,data:patched});
  }
  let rootPatch={},book;
  try {
    matchesSnap.docs.forEach(doc=>planDocument(doc,true));groupsSnap.docs.forEach(doc=>planDocument(doc,false));
    for(const field of ['matches','groups','rounds','phaseRounds','rodadas','thirdPlaceMatch','participants']) {
      if(!raw[field]) continue;
      const patched=patchSlotTree(raw[field],change);
      if(JSON.stringify(patched)!==JSON.stringify(raw[field])) {
        rootPatch[field]=patched;
        if(['matches','rounds','phaseRounds','rodadas','thirdPlaceMatch'].includes(field)) changedFuture(raw[field],patched);
      }
    }
    if (context.replaceOfficialGroupSlot === true) {
      const official=require('./vendor/official-groups-core');
      const map=official.current(raw);
      if (Array.isArray(map[category])) {
        Object.assign(rootPatch,official.replacement(raw,category,context.expectedName,edit.newName).patch);
      }
    }
    if(state.hasPublishedDraw && !futureIds.size) throw new Error('Não há jogo atual ou futuro para esta substituição.');
    let newId,mirrorData;
    if (mirror) {
      const patchedItem=slots.patchTree(mirrorItem,change);
      newId=_tSplitFn.chaveDoInscrito(patchedItem);
      if(!newId || (newId!==mirror.ref.id && participantDocs.some(doc=>doc.ref.id===newId))) throw new Error('A identidade de destino já possui espelho no torneio.');
      mirrorData=mirror.data.item?{...mirror.data,_k:newId,item:patchedItem}:patchedItem;
    }
    const event={from,to,categoryId:context.categoryId,category,phaseIndex:Number(raw.currentPhaseIndex || 0),
      pointsPolicy:context.pointsPolicy,newName:edit.newName,oldName:context.expectedName,editedByUid:context.callerUid,editedAt:new Date().toISOString()};
    if (!context.identityClaim) {
      book=slots.appendEvent(raw,event);
      rootPatch.participantSlotReplacements=book;
    } else {
      rootPatch.pendingCanonicalParticipantClaims=context.remainingClaims;
    }
    slots.assertBudget(writes.size+edit.changes.updates.length+edit.changes.creates.length+7,[...Array.from(writes.values(),row=>row.data),{...raw,...rootPatch},...(mirrorData ? [mirrorData] : [])]);
    // Every read/plan above completes before the first write. Firestore retries on conflicts.
    const next=_writeCanonicalRosterChanges(tx,ref,state.tournament,checked.registrations,edit.changes,rootPatch,context.sandbox?context.logicalId:'');
    writes.forEach(row=>tx.set(row.ref,row.data));
    if (mirror) {
      if(newId===mirror.ref.id) tx.set(mirror.ref,mirrorData);
      else {tx.create(mirror.ref.parent.doc(newId),mirrorData);tx.delete(mirror.ref);}
    }
    tx.update(ref,{_phaseReadCertificate:_FV.delete()});
    tx.create(ref.collection('slotEditAudits').doc(),{kind:context.identityClaim?'identity_claim':'replacement',
      sourceRegistrationId:edit.source.registrationId,targetIdentity:to,
      categoryId:context.categoryId,pointsPolicy:context.pointsPolicy,matchIds:Array.from(writes.values()).filter(row=>(row.data.jogo || row.data).id).map(row=>(row.data.jogo || row.data).id),
      historicalMatchIds,liveMatchIds,presencePreserved:true,editedByUid:context.callerUid,editedAt:_FV.serverTimestamp()});
    if (context.recordRosterHistory) {
      const category = String((raw.categoryDefinitions || []).find(item => item.id === context.categoryId)?.label || context.categoryId);
      context.recordRosterHistory(category);
    }
    return {ok:true,participantsCount:next.participants.length,liveMatchIds,pointsPolicy:context.pointsPolicy};
  }catch(error){if(error instanceof HttpsError) throw error;throw new HttpsError('failed-precondition',error.message);}
}

exports.saveOfficialTournamentGroupCategory = onCall(
  { region:'us-central1', memory:'256MiB', timeoutSeconds:60, cors:APP_ORIGINS },
  async (request) => {
    const uid=request.auth?.uid;
    if(!uid)throw new HttpsError('unauthenticated','login necessário');
    const data=request.data||{},id=String(data.tournamentId||'').trim(),category=String(data.category||'').trim();
    if(!id || id.includes('/') || !category || category.length>160 || !Array.isArray(data.groups) ||
       !Array.isArray(data.names) || !Array.isArray(data.expectedGroups) || !Array.isArray(data.expectedNames)) {
      throw new HttpsError('invalid-argument','Categoria ou grupos inválidos.');
    }
    const db=admin.firestore(),ref=db.collection(id.startsWith('sb_')?'sandboxes':'tournaments').doc(id);
    return db.runTransaction(async tx=>{
      const snap=await tx.get(ref);
      if(!snap.exists)throw new HttpsError('not-found','torneio não existe');
      const t=snap.data()||{};
      if(id.startsWith('sb_'))await _sandboxAutorizado(db,snap,uid,sourceRef=>tx.get(sourceRef));
      else if(t.isSandbox===true || !_isTournamentOrgCaller(t,uid))throw new HttpsError('permission-denied','somente a organização pode editar grupos');
      if(require('./vendor/has-drawn-bracket')(t) || t.drawCompleted || t._canonicalDraw || Number(t._nJogos||0)>0 || Number(t._nPartes?.matches||0)>0) {
        throw new HttpsError('failed-precondition','Os grupos ficam fixados após gerar os jogos.');
      }
      let patch;
      try { patch=require('./vendor/official-groups-core').saveCategory(t,category,data.expectedGroups,data.expectedNames,data.groups,data.names); }
      catch(error){throw new HttpsError('failed-precondition',error.message);}
      tx.update(ref,{...patch,updatedAt:_FV.serverTimestamp()});
      return {ok:true,tournament:{...t,...patch}};
    });
  }
);

exports.fillOfficialGroupSlot = onCall(
  { region:'us-central1', memory:'512MiB', timeoutSeconds:60, cors:APP_ORIGINS },
  async (request) => {
    const callerUid=request.auth?.uid;
    if(!callerUid)throw new HttpsError('unauthenticated','login necessário');
    const data=request.data||{},id=String(data.tournamentId||'').trim(),category=String(data.category||'').trim(),
      expectedName=String(data.expectedName||'').trim(),newName=String(data.newName||'').trim(),targetUid=String(data.targetUid||'').trim();
    if(!id || id.includes('/') || !category || !expectedName || !Number.isInteger(data.groupIndex) ||
      !Number.isInteger(data.slotIndex) || data.groupIndex<0 || data.slotIndex<0 || data.slotIndex>3 ||
      (!!newName===!!targetUid) || (newName && (newName.length<2 || newName.length>120 || /[<>\x00-\x1f]/.test(newName))) ||
      targetUid.includes('/') || targetUid.length>128) {
      throw new HttpsError('invalid-argument','Vaga ou identidade inválida.');
    }
    const db=admin.firestore(),sandbox=id.startsWith('sb_'),ref=db.collection(sandbox?'sandboxes':'tournaments').doc(id),
      slots=require('./vendor/participant-slot-core'),official=require('./vendor/official-groups-core');
    return db.runTransaction(async tx=>{
      const snap=await tx.get(ref);
      if(!snap.exists)throw new HttpsError('not-found','torneio não existe');
      const raw=snap.data()||{};
      if(sandbox)await _sandboxAutorizado(db,snap,callerUid,sourceRef=>tx.get(sourceRef));
      else if(raw.isSandbox===true || !_isTournamentOrgCaller(raw,callerUid))throw new HttpsError('permission-denied','somente a organização pode substituir vagas');
      if(raw.status==='finished')throw new HttpsError('failed-precondition','torneio encerrado');
      const definition=(raw.categoryDefinitions||[]).find(item=>String(item.label||'')===category || String(item.id||'')===category);
      const categoryId=String(definition?.id||category);
      let destinationName=newName;
      if(targetUid){
        const profileSnap=await tx.get(db.collection('usersPublic').doc(targetUid));
        const profile=profileSnap.exists?profileSnap.data()||{}:{};
        if(!profileSnap.exists || profile.mergedInto || !String(profile.displayName||'').trim())
          throw new HttpsError('failed-precondition','Conta sem perfil público válido.');
        destinationName=String(profile.displayName).trim();
      }
      let placed;
      try { placed=official.replacement(raw,category,expectedName,destinationName,
        {groupIndex:data.groupIndex,slotIndex:data.slotIndex}); }
      catch(error){throw new HttpsError('failed-precondition',error.message);}
      const logicalId=sandbox?String(raw.sandboxOf||''):id;
      const checked=await _loadCanonicalRosterForMutation(tx,ref,raw,sandbox?logicalId:'');
      const existing=checked.registrations.filter(item=>item.status==='confirmed' && item.categoryId===categoryId &&
        item.participantKind==='manual' && String(item.manualDisplayName||'').trim()===expectedName);
      if(existing.length)throw new HttpsError('failed-precondition','A vaga já possui inscrição canônica. Atualize a página para editar pelo cadastro.');
      const manualId=targetUid?'':'org-'+crypto.randomUUID(),identity=targetUid?{uid:targetUid}:{manualParticipantId:manualId},
        participantKey=targetUid?'uid:'+targetUid:'manual:'+manualId,
        registrationId=require('./registration-core').registrationId(participantKey,categoryId);
      if(checked.registrations.some(item=>item.registrationId===registrationId && item.status!=='withdrawn'))
        throw new HttpsError('failed-precondition','A pessoa já está inscrita nesta categoria.');
      const participant={name:destinationName,displayName:destinationName,category,
        ...(targetUid?{uid:targetUid}:{manualParticipantId:manualId})};
      const existingParticipants=(Array.isArray(raw.participants)?raw.participants:[]).filter(item=>
        item && String(item.displayName||item.name||'').trim()===expectedName &&
        String(item.category||item.categoryId||'')===category);
      if(existingParticipants.length>1 || existingParticipants.some(item=>item.uid||item.manualParticipantId))
        throw new HttpsError('failed-precondition','Inscrição da vaga ambígua; atualize o elenco.');
      const nextParticipants=(Array.isArray(raw.participants)?raw.participants:[]).map(item=>
        existingParticipants[0]===item?participant:item);
      if(!existingParticipants.length)nextParticipants.push(participant);
      const from={manualParticipantId:'official-vacancy:'+category+':'+data.groupIndex+':'+data.slotIndex};
      const change={from,to:identity,newName:destinationName,oldName:expectedName,category,
        categoryId,allowManualNameFallback:true};
      const matchSnap=await tx.get(ref.collection(_tSplitFn.colecaoDaParte('matches')).limit(401));
      const groupSnap=await tx.get(ref.collection(_tSplitFn.colecaoDaParte('grupos')).limit(401));
      const mirrorSnap=await tx.get(ref.collection(_tSplitFn.colecaoDaParte('participants')).limit(401));
      if(matchSnap.size>400 || groupSnap.size>400 || mirrorSnap.size>400)
        throw new HttpsError('resource-exhausted','Torneio excede o limite seguro para esta troca.');
      const writes=[];
      function affectedGame(game){
        if(!game || typeof game!=='object')return false;
        if(game.category && String(game.category)!==category && String(game.categoryId||'')!==categoryId)return false;
        return ['team1','team2'].some(key=>Array.isArray(game[key])&&game[key].includes(expectedName)) ||
          ['p1','p2','p1Name','p2Name'].some(key=>game[key]===expectedName);
      }
      function assertNoActiveGame(value){
        if(Array.isArray(value)){value.forEach(assertNoActiveGame);return;}
        if(!value || typeof value!=='object')return;
        const game=value.jogo||value;
        if(affectedGame(game) && (slots.finished(game)||slots.scored(game)||game.startedAt||game.courtCalledAt))
          throw new HttpsError('failed-precondition','Há jogo iniciado ou concluído com esta vaga; revise o resultado antes da troca.');
        if(game!==value)return;
        for(const key of ['matches','rounds','phaseRounds','rodadas'])if(value[key])assertNoActiveGame(value[key]);
      }
      function patchDoc(doc,isMatch){
        const before=doc.data()||{},game=before.jogo||before;
        if(isMatch)assertNoActiveGame(game);
        let after;
        try{after=slots.patchTree(before,change);}catch(error){throw new HttpsError('failed-precondition',error.message);}
        if(JSON.stringify(before)!==JSON.stringify(after))writes.push({ref:doc.ref,value:after});
      }
      matchSnap.docs.forEach(doc=>patchDoc(doc,true));groupSnap.docs.forEach(doc=>patchDoc(doc,false));
      for(const field of ['matches','rounds','phaseRounds','rodadas'])if(raw[field])assertNoActiveGame(raw[field]);
      const rootPatch={...placed.patch,participants:nextParticipants};
      for(const field of ['matches','groups','rounds','phaseRounds','rodadas']){
        if(!raw[field])continue;
        try{rootPatch[field]=slots.patchTree(raw[field],change);}catch(error){throw new HttpsError('failed-precondition',error.message);}
      }
      const mirrorMatches=mirrorSnap.docs.filter(doc=>{
        const item=doc.data()?.item||doc.data()||{};
        return String(item.displayName||item.name||'').trim()===expectedName &&
          String(item.category||item.categoryId||'')===category;
      });
      if(mirrorMatches.length>1 || mirrorMatches.some(doc=>{
        const item=doc.data()?.item||doc.data()||{};return !!(item.uid||item.manualParticipantId);
      }))throw new HttpsError('failed-precondition','Espelho da vaga ambíguo.');
      const mirrorId=_tSplitFn.chaveDoInscrito(participant);
      if(!mirrorId)throw new HttpsError('failed-precondition','Identidade do espelho inválida.');
      const newReg={registrationId,tournamentId:logicalId,categoryId,originCategoryId:categoryId,
        participantKey,participantKind:targetUid?'account':'manual',participantUid:targetUid||null,
        manualParticipantId:manualId||null,status:'confirmed',validationState:'approved',fixedPairId:null,
        ...(!targetUid?{manualDisplayName:destinationName}:{})};
      const creates=[newReg];
      slots.assertBudget(writes.length+creates.length+mirrorMatches.length+4,[{...raw,...rootPatch},participant]);
      _writeCanonicalRosterChanges(tx,ref,raw,checked.registrations,{updates:[],creates},rootPatch,sandbox?logicalId:'');
      writes.forEach(row=>tx.set(row.ref,row.value));
      mirrorMatches.forEach(doc=>tx.delete(doc.ref));
      tx.create(ref.collection(_tSplitFn.colecaoDaParte('participants')).doc(mirrorId),participant);
      return {ok:true,groupIndex:data.groupIndex,slotIndex:data.slotIndex};
    });
  }
);

async function _planPublishedReservationFill(tx, ref, tournament, change) {
  const slots = require('./vendor/participant-slot-core');
  const [matches, groups, claims] = await Promise.all(['matches', 'grupos', 'woClaims'].map(part =>
    tx.get(ref.collection(_tSplitFn.colecaoDaParte(part)).limit(401))));
  if ([matches, groups, claims].some(snapshot => snapshot.size > 400)) {
    throw new HttpsError('resource-exhausted', 'A troca excede o volume seguro de uma transação.');
  }
  if (claims.docs.some(doc => _slotHasIdentity(doc.data(), change.from) || _slotHasIdentity(doc.data(), change.to))) {
    throw new HttpsError('failed-precondition', 'Há um W.O. pendente envolvendo a vaga.');
  }
  const gameIds = new Set(), writes = [], patch = {};
  try {
    for (const doc of matches.docs.concat(groups.docs)) {
      const before = doc.data();
      const after = _editCanonicalSlot.patchReservationReferences(before, change, gameIds);
      if (JSON.stringify(before) !== JSON.stringify(after)) writes.push({ ref: doc.ref, after });
    }
    for (const key of ['matches', 'groups', 'grupos', 'rounds', 'phaseRounds', 'rodadas', 'thirdPlaceMatch']) {
      if (!tournament[key]) continue;
      const after = _editCanonicalSlot.patchReservationReferences(tournament[key], change, gameIds);
      if (JSON.stringify(tournament[key]) !== JSON.stringify(after)) patch[key] = after;
    }
    if (!gameIds.size) throw new Error('A vaga não tem jogo futuro identificado na chave.');
    slots.assertBudget(writes.length + 4, [...writes.map(item => item.after), { ...tournament, ...patch }]);
  } catch (error) { throw new HttpsError('failed-precondition', error.message); }
  return { writes, patch };
}

exports.editCanonicalTournamentSlot = onCall(
  { region: 'us-central1', memory: '512MiB', timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError('unauthenticated', 'login necessário');
    const input = request.data || {};
    const offline = _contingency.parseCommand(input,'roster-slot',HttpsError);
    const data = offline ? {
      ...offline.envelope.payload, ...offline.envelope.precondition,
      tournamentId:_contingency.idOrThrow(input.tournamentId,HttpsError), sandbox:false
    } : input;
    const fillReservation = data.operation === 'fillReservation';
    const provisionalId = offline ? String(data.provisionalId || '') : '';
    if (offline && !/^manual:[A-Za-z0-9_-]{1,128}$/.test(provisionalId)) {
      throw new HttpsError('invalid-argument','Identificador provisório da vaga inválido.');
    }
    if (data.operation !== 'replace' && !fillReservation) {
      throw new HttpsError('invalid-argument', 'escolha explicitamente trocar a pessoa; para corrigir o nome de uma inscrição manual, use o lápis na tela Inscritos');
    }
    const tournamentId = String(data.tournamentId || '').trim();
    const sandbox = data.sandbox === true;
    const uid = String(data.uid || '').trim();
    const manualParticipantId = String(data.manualParticipantId || '').trim();
    const categoryId = String(data.categoryId || '').trim();
    const expectedName = String(data.expectedName || '').trim();
    const newName = String(data.newName || '').trim();
    const targetUid = String(data.targetUid || '').trim();
    if (!tournamentId || tournamentId.length > 180 || tournamentId.includes('/') ||
        sandbox !== tournamentId.startsWith('sb_') || !!uid === !!manualParticipantId || (fillReservation && uid) ||
        !categoryId || categoryId.length > 180 || !expectedName ||
        (!!targetUid === !!newName) || targetUid.includes('/') || targetUid.length > 128) {
      throw new HttpsError('invalid-argument', 'vaga ou nome inválido');
    }
    const db = admin.firestore();
    const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tournamentId);
    const historyRef = sandbox ? null : db.collection('tournamentRosterHistory').doc(tournamentId);
    const historyId = crypto.randomUUID(), changedAt = new Date().toISOString();
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'torneio não existe');
      const raw = snap.data() || {};
      if (sandbox) {
        // Não revelar a existência da cópia privada a quem não é seu dono.
        await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => tx.get(sourceRef));
      } else if (raw.isSandbox === true || !_isTournamentOrgCaller(raw, callerUid)) {
        throw new HttpsError('permission-denied', 'somente a organização pode editar vagas');
      }
      const operation = await _contingency.beginMutation(tx,db,ref,raw,callerUid,offline,HttpsError,input.contingencyOnline);
      if (operation?.replay) return operation.replay;
      const withReceipt = (reply, target) => operation ? operation.commit({ ...reply, seq:offline.envelope.seq,
        slotMapping:{ from:provisionalId, to:target.uid ? 'uid:' + target.uid : 'manual:' + target.manualParticipantId }
      }) : reply;
      const slotRoot=snap.data() || {};
      const state = await _manualClaimReadState(tx, ref, raw);
      if (state.hasPublishedDraw) {
        if (state.tournament.pendingDraw || state.privateDraw) {
          throw new HttpsError('failed-precondition', 'sorteio em transição ou grupos publicados');
        }
      } else _manualClaimGuard(state, true);
      if (raw.status === 'finished') {
        throw new HttpsError('failed-precondition', 'torneio encerrado; não há jogo futuro para substituir');
      }
      const logicalId = sandbox ? String(raw.sandboxOf) : tournamentId;
      const historySnap = historyRef ? await tx.get(historyRef) : null;
      const checked = await _loadCanonicalRosterForMutation(tx, ref, state.tournament, sandbox ? logicalId : '');
      const identity = uid ? { uid } : { manualParticipantId };
      let destinationName = newName;
      if (targetUid) {
        const profileSnap = await tx.get(db.collection('usersPublic').doc(targetUid));
        const profile = profileSnap.exists ? profileSnap.data() || {} : {};
        if (!profileSnap.exists || profile.mergedInto || !String(profile.displayName || '').trim()) {
          throw new HttpsError('failed-precondition', 'conta de destino sem perfil público válido');
        }
        destinationName = String(profile.displayName).trim();
      }
      const recordRosterHistory = (category, name = edit.newName) => {
        if (!historyRef) return;
        tx.set(historyRef, { schema:1, updatedAt:changedAt,
          events:_tournamentRosterHistory.append(historySnap.exists ? historySnap.data().events : [],
            { id:historyId, kind:'substitution', fromName:expectedName, toName:name,
              category, at:changedAt }) });
      };
      if (fillReservation) {
        try { _registrationPayment.paidEnrollmentRequired(raw.registrationSettings, true, true); }
        catch (error) { throw new HttpsError('failed-precondition', error.message); }
        if (targetUid) {
          try { await _amizadeLock.exigirAtivos(tx, db, [callerUid, targetUid], Date.now()); }
          catch (error) { throw new HttpsError('aborted', error.message); }
          const scheduled = ['waitlist', 'standbyParticipants', 'monarchWaitlist', 'woHistory',
            'woSubstituteFor', 'placeholderReservations', 'pendingCanonicalParticipantClaims'];
          if (scheduled.some(key => _slotHasIdentity(state.tournament[key], { uid: targetUid }))) {
            throw new HttpsError('failed-precondition', 'conta de destino referenciada em outra etapa do torneio');
          }
        }
        const reserves = Array.isArray(raw.placeholderReservations) ? raw.placeholderReservations : [];
        let fill;
        try {
          fill = _editCanonicalSlot.fillReservation(logicalId, checked.registrations, reserves,
            manualParticipantId, categoryId, expectedName, destinationName, targetUid);
        } catch (error) { throw new HttpsError('failed-precondition', error.message); }
        const registration = fill.changes.creates[0];
        const uncategorized = categoryId === require('./registration-core').UNCATEGORIZED_CATEGORY_ID;
        const change = {
          from: { manualParticipantId },
          to: targetUid ? { uid: targetUid } : { manualParticipantId: registration.manualParticipantId },
          oldName: expectedName, newName: fill.newName, allowManualNameFallback: false,
          ...(uncategorized ? {} : { categoryId, category: (raw.categoryDefinitions || [])
            .find(definition => definition.id === categoryId)?.label || categoryId })
        };
        const published = state.hasPublishedDraw ? await _planPublishedReservationFill(tx, ref, raw, change) : null;
        const patch = { ...published?.patch, placeholderReservations: fill.reservationsAfter };
        if (published) patch._phaseReadCertificate = _FV.delete();
        _writeCanonicalRosterChanges(tx, ref, raw, checked.registrations, fill.changes, patch, logicalId);
        if (published) published.writes.forEach(item => tx.set(item.ref, item.after));
        recordRosterHistory(categoryId, fill.newName);
        return withReceipt({ ok:true },change.to);
      }
      let edit;
      try { edit = _editCanonicalSlot.plan(logicalId, checked.registrations, identity, categoryId, expectedName, destinationName, null, targetUid, data.pointsPolicy); }
      catch (error) { throw new HttpsError('failed-precondition', error.message); }
      const universalSlot=edit.solo || state.hasPublishedGroups ||
        ['groups','rounds','phaseRounds','rodadas'].some(key=>_slotHasIdentity(state.tournament[key],identity) || _slotHasIdentity(slotRoot[key],identity));
      if (!universalSlot && ['classification', 'classificationEntries', 'standings'].some((key) =>
        _slotHasIdentity(state.tournament[key], identity) ||
        _slotHasDisplayedName(state.tournament[key], expectedName))) {
        throw new HttpsError('failed-precondition', 'classificação contém identidade individual; revisão necessária');
      }
      const auxiliary = ['waitlist', 'standbyParticipants', 'sorteioRealizado', 'placeholderReservations',
        'monarchWaitlist', 'woHistory', 'woSubstituteFor', 'vips'];
      if (auxiliary.some((key) => _slotHasIdentity(state.tournament[key], identity))) {
        throw new HttpsError('failed-precondition', 'vaga referenciada em outra etapa do torneio');
      }
      if ([expectedName, uid, manualParticipantId].some((value) =>
        value && _slotHasDisplayedName(state.tournament.woHistory, value))) {
        throw new HttpsError('failed-precondition', 'histórico de W.O. referencia a vaga; use o fluxo de W.O.');
      }
      const claims = Array.isArray(raw.pendingCanonicalParticipantClaims) ? raw.pendingCanonicalParticipantClaims : [];
      if (claims.some((item) => _slotHasIdentity(item, identity))) {
        throw new HttpsError('failed-precondition', 'vaga com vínculo de conta pendente');
      }
      if (targetUid && (auxiliary.some((key) => _slotHasIdentity(state.tournament[key], { uid: targetUid })) ||
          claims.some((item) => _slotHasIdentity(item, { uid: targetUid })))) {
        throw new HttpsError('failed-precondition', 'conta de destino referenciada em outra etapa do torneio');
      }
      const mirrorCol = ref.collection(_tSplitFn.colecaoDaParte('participants'));
      const mirrorSnap = await tx.get(mirrorCol);
      const mirrorDocuments = mirrorSnap.docs.map((doc) => ({ ref: doc.ref, data: doc.data() || {} }));
      if (universalSlot || !mirrorDocuments.some(doc => _slotHasIdentity(_editCanonicalSlot.legacyItem(doc.data), identity))) {
        const result = await _applyUniversalParticipantSlot(tx,ref,slotRoot,state,checked,edit,mirrorDocuments,
          {callerUid,logicalId,sandbox,categoryId,expectedName,pointsPolicy:data.pointsPolicy,recordRosterHistory,replaceOfficialGroupSlot:true});
        return withReceipt(result,edit.newIdentity);
      }
      let match;
      try { match = _editCanonicalSlot.findLegacyMirror(mirrorDocuments, edit); }
      catch (error) { throw new HttpsError('failed-precondition', error.message); }
      const mirror = Object.assign({}, _editCanonicalSlot.legacyItem(match.data));
      let oldSlot;
      try { oldSlot = _editCanonicalSlot.sourceSlot(mirror, edit); }
      catch (error) { throw new HttpsError('failed-precondition', error.message); }
      if (!uid && _manualNameUnique.normalizeName(mirror[oldSlot + 'Name']) !== _manualNameUnique.normalizeName(expectedName)) {
        throw new HttpsError('failed-precondition', 'o nome da vaga mudou; atualize a análise');
      }
      if ((!targetUid && _manualNameUnique.normalizeName(mirror[oldSlot === 'p1' ? 'p2Name' : 'p1Name']) === _manualNameUnique.normalizeName(edit.newName)) ||
          (!targetUid && mirrorDocuments.some((doc) => doc.ref.path !== match.ref.path &&
            ['p1Name', 'p2Name'].some((key) =>
              _manualNameUnique.normalizeName((_editCanonicalSlot.legacyItem(doc.data) || {})[key]) === _manualNameUnique.normalizeName(edit.newName))))) {
        throw new HttpsError('failed-precondition', 'já existe inscrito com este nome');
      }
      try {
        if (!_editCanonicalSlot.patchPair(mirror, edit, { legacyMirror: true })) throw new Error('espelho sem identidade');
      } catch (error) { throw new HttpsError('failed-precondition', error.message); }
      let draft = null;
      if (state.privateDraw) {
        try { draft = _editCanonicalSlot.patchDraft(state.privateDraw.draft, edit); }
        catch (error) { throw new HttpsError('failed-precondition', error.message); }
      }
      let published = null;
      if (state.hasPublishedDraw) {
        const sourceValue = uid || manualParticipantId;
        const embedded = JSON.stringify([state.tournament.rounds, state.tournament.phaseRounds,
          state.tournament.rodadas, state.tournament.thirdPlaceMatch]);
        if (embedded.includes(edit.source.fixedPairId) || embedded.includes(sourceValue)) {
          throw new HttpsError('failed-precondition', 'vaga em rodada embutida fora da coleção de jogos');
        }
        const [matchSnap, woClaimSnap] = await Promise.all([
          tx.get(ref.collection(_tSplitFn.colecaoDaParte('matches'))),
          tx.get(ref.collection(_tSplitFn.colecaoDaParte('woClaims'))),
        ]);
        if ([woClaimSnap].some((snapshot) => snapshot.docs.some((doc) => {
          const value = JSON.stringify(doc.data());
          return value.includes(sourceValue) ||
            (targetUid && value.includes(targetUid));
        }))) throw new HttpsError('failed-precondition', 'vaga com W.O. pendente');
        try {
          published = _publishedSlotEdit.plan(edit, mirrorDocuments,
            matchSnap.docs.map((doc) => ({ ref: doc.ref, data: doc.data() || {} })));
        } catch (error) { throw new HttpsError('failed-precondition', error.message); }
      }
      const next = _writeCanonicalRosterChanges(tx, ref, state.tournament, checked.registrations,
        edit.changes, null, sandbox ? logicalId : '');
      // Presença e ausência são fatos históricos da pessoa. A identidade nova
      // não herda essas chaves; nem a presença antiga nem o registro de W.O.
      // são apagados durante a troca da vaga competitiva.
      const patchedMirror = match.data.item ? Object.assign({}, match.data, { item: mirror }) : mirror;
      if (published) {
        const p = published.participant;
        if (p.newId === p.oldRef.id) tx.set(p.oldRef, p.data);
        else {
          tx.create(p.oldRef.parent.doc(p.newId), p.data);
          tx.delete(p.oldRef);
        }
        published.matches.forEach((item) => tx.set(item.ref, item.data));
        if (published.matches.length) tx.update(ref, { _phaseReadCertificate: _FV.delete() });
        tx.create(ref.collection('slotEditAudits').doc(), {
          sourceRegistrationId: edit.source.registrationId, targetUid: targetUid || null,
          categoryId, oldPairId: edit.source.fixedPairId, newPairId: edit.newPairId,
          matchIds: published.matches.map((item) => item.ref.id), editedByUid: callerUid,
          historicalMatchIds: published.historicalMatchIds,
          liveMatchIds: published.liveMatchIds,
          presencePreserved: true,
          editedAt: _FV.serverTimestamp(),
        });
      } else tx.update(match.ref, _editCanonicalSlot.mirrorWritePatch(patchedMirror, edit, _FV.delete(), oldSlot));
      if (draft) tx.update(state.privateDrawRef, { draft, updatedAt: _FV.serverTimestamp() });
      const category = String((raw.categoryDefinitions || []).find(item => item.id === categoryId)?.label || categoryId);
      recordRosterHistory(category);
      return withReceipt({ ok: true, participantsCount: next.participants.length, replacedAccount: !!uid,
        liveMatchIds: published ? published.liveMatchIds : [] },edit.newIdentity);
    });
  }
);

/* Uma materialização não pode deixar duas fontes concorrentes de verdade.
 * O leitor e o sorteador passam a usar `registrations` assim que o marcador
 * existe; permitir que as portas legadas continuem alterando `participants`
 * depois disso faria a pessoa entrar/sair/formar dupla numa projeção que já
 * não é lida. Até cada mutação ganhar a transição canônica equivalente, a
 * recusa transacional é preferível a produzir um torneio visualmente coerente
 * mas estruturalmente divergente. */
function _assertLegacyRosterStillAuthoritative(tournament) {
  const migration = (tournament && tournament.canonicalRegistrationMigration) || {};
  if (typeof migration.fingerprint === 'string' && migration.fingerprint) {
    throw new HttpsError(
      'failed-precondition',
      'inscrições canônicas já materializadas; esta alteração precisa usar a porta canônica'
    );
  }
}

function _assertNoRehearsalEnrollment(tournament) {
  if (tournament && tournament.rehearsal && tournament.rehearsal.state) {
    throw new HttpsError('failed-precondition', 'Inscrições congeladas durante o ensaio. Restaure antes de alterar o elenco.');
  }
}
/* Carrega e grava o elenco materializado como uma única fonte. A query é
 * limitada pelo recibo e lê um documento a mais para detectar excesso; cada
 * update toca somente status/vínculo de dupla, jamais a projeção legada. */
function _canonicalMutationTournament(tournamentRef, tournament, logicalId) {
  _assertNoRehearsalEnrollment(tournament);
  // A cópia fiel guarda registrations com tournamentId/registrationId do
  // original. O ref físico continua apontando ao sandbox; só a identidade
  // usada pelo núcleo canônico muda. Sem logicalId, as portas existentes
  // preservam exatamente a montagem anterior.
  const canonicalTournament = Object.assign({ id: tournamentRef.id }, tournament || {});
  if (logicalId) canonicalTournament.id = logicalId;
  return canonicalTournament;
}
async function _loadCanonicalRosterForMutation(tx, tournamentRef, tournament, logicalId) {
  const canonicalTournament = _canonicalMutationTournament(tournamentRef, tournament, logicalId);
  let migration;
  try { migration = _canonicalRegistrationBoundary.migrationOf(canonicalTournament); }
  catch (error) { throw new HttpsError("failed-precondition", error.message); }
  const snap = await tx.get(tournamentRef.collection("registrations").limit(migration.expectedCount + 1));
  const registrations = snap.docs.map((doc) => {
    const item = doc.data() || {};
    if (String(doc.id) !== String(item.registrationId || "")) {
      throw new HttpsError("failed-precondition", "documento canônico sem id estrutural");
    }
    return item;
  });
  try { return _canonicalRegistrationBoundary.verifiedRoster(canonicalTournament, registrations); }
  catch (error) { throw new HttpsError("failed-precondition", error.message); }
}

function _writeCanonicalRosterUpdates(tx, tournamentRef, tournament, registrations, updates, logicalId, financialIds, extraTournamentPatch) {
  if (extraTournamentPatch && Object.keys(extraTournamentPatch).some((key) => key !== 'pairRequests')) {
    throw new HttpsError('invalid-argument', 'patch adicional de elenco inválido');
  }
  const canonicalTournament = _canonicalMutationTournament(tournamentRef, tournament, logicalId);
  let next;
  try { next = _canonicalRegistrationBoundary.applyUpdates(canonicalTournament, registrations, updates); }
  catch (error) { throw new HttpsError("failed-precondition", error.message); }
  (updates || []).forEach((item) => {
    const patch = {
      status: item.status,
      fixedPairId: item.fixedPairId || null,
      updatedAt: _FV.serverTimestamp(),
    };
    if (financialIds instanceof Set && financialIds.has(item.registrationId)) {
      for (const key of _registrationPayment.FINANCIAL_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(item, key)) patch[key] = item[key];
      }
    }
    tx.update(tournamentRef.collection("registrations").doc(item.registrationId), patch);
  });
  // O índice de entrega é derivado exclusivamente da fotografia já validada.
  // Nunca preservamos memberUids antigo, pois ele pode manter uma conta retirada
  // ou esconder alguém recém-aceito/na espera.
  tx.update(tournamentRef, {
    ...(extraTournamentPatch || {}),
    memberUids: _testMode.memberUids(canonicalTournament, _canonicalRegistrationBoundary.memberUids(next.tournament || canonicalTournament, next.registrations)),
    updatedAt: _FV.serverTimestamp(),
  });
  return next;
}

/* Criação, recibo e índice de membros são uma unidade atômica. Sem o avanço
 * de `registrationCount`, a próxima leitura trataria o novo documento como
 * corrupção; sem `memberUids`, a pessoa acabaria inscrita mas invisível no
 * listener do app. */
function _writeCanonicalRosterCreates(tx, tournamentRef, tournament, registrations, creates, logicalId, reservationsAfter) {
  const canonicalTournament = _canonicalMutationTournament(tournamentRef, tournament, logicalId);
  let next;
  try { next = _canonicalRegistrationBoundary.applyCreates(canonicalTournament, registrations, creates); }
  catch (error) { throw new HttpsError("failed-precondition", error.message); }
  (creates || []).forEach((item) => {
    tx.create(tournamentRef.collection("registrations").doc(item.registrationId), Object.assign({}, item, {
      ...(item.participantKind === 'manual' ? { manualNameKey: _historicalAthleteClaim.nameKey(item.manualDisplayName) } : {}),
      createdAt: _FV.serverTimestamp(),
      updatedAt: _FV.serverTimestamp(),
    }));
  });
  const tournamentPatch = {
    canonicalRegistrationMigration: next.tournament.canonicalRegistrationMigration,
    memberUids: _testMode.memberUids(canonicalTournament, _canonicalRegistrationBoundary.memberUids(next.tournament, next.registrations)),
    updatedAt: _FV.serverTimestamp(),
  };
  if (Array.isArray(reservationsAfter)) tournamentPatch.placeholderReservations = reservationsAfter;
  tx.update(tournamentRef, tournamentPatch);
  return next;
}

/* Retirada e criação de categoria são uma transição única: o registro de
 * origem permanece como histórico retirado e o recibo avança apenas com os
 * novos documentos de destino. Separar essas duas partes permitiria uma
 * metade da mudança sobreviver a retry/transação concorrente. */
function _writeCanonicalRosterChanges(tx, tournamentRef, tournament, registrations, changes, extraTournamentPatch, logicalId, approvedOrganizerIdentity) {
  const canonicalTournament = _canonicalMutationTournament(tournamentRef, tournament, logicalId);
  const updates = Array.isArray(changes && changes.updates) ? changes.updates : [];
  const creates = Array.isArray(changes && changes.creates) ? changes.creates : [];
  let next;
  try { next = _canonicalRegistrationBoundary.applyChanges(canonicalTournament, registrations, updates, creates); }
  catch (error) { throw new HttpsError("failed-precondition", error.message); }
  updates.forEach((item) => {
    const patch = {
      status: item.status,
      fixedPairId: item.fixedPairId || null,
      updatedAt: _FV.serverTimestamp(),
    };
    // Motivos de retirada pertencem ao histórico canônico do registro. A
    // transição manual -> conta os cria/limpa no mesmo commit; ignorá-los aqui
    // faria o núcleo aprovar uma fotografia que nunca é persistida inteira.
    if (Object.prototype.hasOwnProperty.call(item, "withdrawnReason")) {
      patch.withdrawnReason = item.withdrawnReason || null;
    }
    if (Object.prototype.hasOwnProperty.call(item, "validationState")) {
      patch.validationState = item.validationState;
    }
    for (const key of ['paymentState', 'paymentDueCents', 'paymentCurrency', 'proofPath', 'paymentMethod',
      'paymentReviewedBy', 'paymentReviewEvidence', 'reclassifiedFromRegistrationId',
      'paymentTransferredToRegistrationId']) {
      if (Object.prototype.hasOwnProperty.call(item, key)) patch[key] = item[key];
    }
    if (item.participantKind === "manual" && Object.prototype.hasOwnProperty.call(item, "manualDisplayName")) {
      patch.manualDisplayName = item.manualDisplayName;
      patch.manualNameKey = _historicalAthleteClaim.nameKey(item.manualDisplayName);
    }
    if (Object.prototype.hasOwnProperty.call(item, "gender")) {
      patch.gender = item.gender || null;
      patch.genderSource = item.genderSource || null;
    }
    if (typeof item.isPlaceholder === 'boolean') patch.isPlaceholder = item.isPlaceholder;
    tx.update(tournamentRef.collection("registrations").doc(item.registrationId), patch);
  });
  creates.forEach((item) => {
    tx.create(tournamentRef.collection("registrations").doc(item.registrationId), Object.assign({}, item, {
      ...(item.participantKind === 'manual' ? { manualNameKey: _historicalAthleteClaim.nameKey(item.manualDisplayName) } : {}),
      createdAt: _FV.serverTimestamp(),
      updatedAt: _FV.serverTimestamp(),
    }));
  });
  const reservedOrganizerPatch = _coHostCore.claimReservedOrganizer(tournament, changes, approvedOrganizerIdentity === true);
  tx.update(tournamentRef, Object.assign({
    canonicalRegistrationMigration: next.tournament.canonicalRegistrationMigration,
    memberUids: _testMode.memberUids(canonicalTournament, _canonicalRegistrationBoundary.memberUids(next.tournament, next.registrations)),
    updatedAt: _FV.serverTimestamp(),
  }, extraTournamentPatch || {}, reservedOrganizerPatch || {}));
  return next;
}

// Comprovantes de recebimento DIRETO pela organização. Estas portas não abrem
// inscrições pagas; apenas executam transições verificáveis quando uma inscrição
// pendente existir. A ativação depende do fluxo completo e do aceite financeiro.
exports.submitTournamentPaymentProof = onCall(
  { region:"us-central1", memory:"256MiB", timeoutSeconds:60, cors:APP_ORIGINS },
  request => _registrationPaymentService.makeService({ db:admin.firestore(), storage:admin.storage(),
    HttpsError, FieldValue:admin.firestore.FieldValue }).submitProof(request)
);
exports.getMyTournamentRegistrationPayments = onCall(
  { region:"us-central1", memory:"256MiB", timeoutSeconds:60, cors:APP_ORIGINS },
  request => _registrationPaymentService.makeService({ db:admin.firestore(), storage:admin.storage(),
    HttpsError, FieldValue:admin.firestore.FieldValue }).myPayments(request)
);
exports.listTournamentPaymentProofs = onCall(
  { region:"us-central1", memory:"256MiB", timeoutSeconds:60, cors:APP_ORIGINS },
  request => _registrationPaymentService.makeService({ db:admin.firestore(), storage:admin.storage(),
    HttpsError, FieldValue:admin.firestore.FieldValue }).pendingProofs(request)
);
exports.reviewTournamentPaymentProof = onCall(
  { region:"us-central1", memory:"256MiB", timeoutSeconds:60, cors:APP_ORIGINS },
  request => _registrationPaymentService.makeService({ db:admin.firestore(), storage:admin.storage(),
    HttpsError, FieldValue:admin.firestore.FieldValue }).reviewProof(request)
);

/* Importação externa só ocupa duplas-placeholder canônicas. Prévia e bloco
 * são portas separadas: fotos/planilhas jamais escrevem por si. */
async function _consumeTournamentImportQuota(db, kind, uid, maximum) {
  // Dia UTC: a mesma chave é usada por todas as instâncias da Function.
  const day = new Date().toISOString().slice(0, 10);
  const usageRef = db.collection("tournamentImports").doc(kind + "Usage").collection("days").doc(day + "_" + uid);
  await db.runTransaction(async (tx) => {
    const current = await tx.get(usageRef);
    const used = Number(current.exists && current.data().count || 0);
    if (used >= maximum) throw new HttpsError("resource-exhausted", "limite diário de " + maximum + " " + (kind === "ocr" ? "fotos" : "buscas") + " atingido (UTC)");
    // Intencionalmente conta tentativas, mesmo se o serviço subsequente falhar.
    tx.set(usageRef, { uid, day, count: used + 1, updatedAt: _FV.serverTimestamp() });
  });
}

exports.previewTournamentImport = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    const tournamentId = String(request.data && request.data.tournamentId || "").trim();
    if (!uid) throw new HttpsError("unauthenticated", "login necessário");
    if (!tournamentId) throw new HttpsError("invalid-argument", "torneio obrigatório");
    const ref = admin.firestore().collection("tournaments").doc(tournamentId);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
    if (!_isTournamentOrgCaller(snap.data(), uid)) throw new HttpsError("permission-denied", "só a organização importa inscritos");
    if (!_CANONICAL_REGISTRATION_MUTATIONS_READY) throw new HttpsError("failed-precondition", "inscrições canônicas indisponíveis");
    const tournament = Object.assign({ id: tournamentId }, await _splitParts.hidratar(null, ref, snap.data() || {}));
    if (_hasCanonicalTournamentDraw(tournament) || tournament.drawCompleted || tournament.substitutions && tournament.substitutions.length) {
      throw new HttpsError("failed-precondition", "importação indisponível após o sorteio");
    }
    const migration = _canonicalRegistrationBoundary.migrationOf(tournament);
    const regSnap = await ref.collection("registrations").limit(migration.expectedCount + 1).get();
    const registrations = regSnap.docs.map((doc) => doc.data());
    _canonicalRegistrationBoundary.verifiedRoster(tournament, registrations);
    const mode = _tournamentImport.individualMode(tournament) ? 'individual' : 'pairs';
    if (mode === 'individual' && !(request.data?.acceptModes || []).includes('individual')) {
      throw new HttpsError('failed-precondition', 'Atualize o aplicativo para importar inscrições individuais.');
    }
    return {
      mode,
      existingIndividuals: mode === 'individual' ? _tournamentImport.individualRoster(registrations) : [],
      individualImportError: _tournamentImport.individualImportError(tournament),
      fingerprint: _tournamentImport.fingerprint(tournament, registrations),
      slots: _tournamentImport.slots(registrations),
      count: registrations.filter((item) => item.status !== "withdrawn").length,
      categories: (Array.isArray(tournament.categoryDefinitions) ? tournament.categoryDefinitions : [])
        .map((item) => {
          const id = String(item && item.id || "");
          const label = String(item && (item.label || item.name || item.id) || "");
          const override = tournament.maxParticipantsByCategory && tournament.maxParticipantsByCategory[label];
          const rawLimit = override == null ? tournament.maxParticipantsPerCategory : override;
          const limit = Number(rawLimit);
          return { id, label, activeCount: registrations.filter((registration) =>
            registration.categoryId === id && registration.status !== "withdrawn").length,
          capacity: Number.isSafeInteger(limit) && limit > 0 ? limit : null };
        }).filter((item) => item.id),
      photoImportEnabled: mode !== 'individual',
    };
  }
);

exports.extractTournamentImportImage = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    const tournamentId = String(request.data && request.data.tournamentId || "").trim();
    const image = String(request.data && request.data.imageBase64 || "");
    const mime = String(request.data && request.data.mime || "");
    if (!uid) throw new HttpsError("unauthenticated", "login necessário");
    if (request.data && request.data.visionConsent !== true) {
      throw new HttpsError("failed-precondition", "confirme o envio da foto ao Google Cloud Vision para leitura");
    }
    if (!tournamentId || !["image/jpeg", "image/png", "image/webp"].includes(mime) ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(image) || image.length > 5_600_000) {
      throw new HttpsError("invalid-argument", "imagem inválida ou grande demais");
    }
    const bytes = Buffer.from(image, "base64");
    const signatureOk = mime === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
      : mime === "image/jpeg" ? bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))
      : bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP";
    if (!signatureOk) throw new HttpsError("invalid-argument", "o conteúdo não corresponde ao tipo de imagem informado");
    const db = admin.firestore();
    const snap = await db.collection("tournaments").doc(tournamentId).get();
    if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
    if (!_isTournamentOrgCaller(snap.data(), uid)) throw new HttpsError("permission-denied", "só a organização importa inscritos");
    // A imagem não é guardada. Cota conta tentativas, inclusive indisponibilidade do Vision.
    await _consumeTournamentImportQuota(db, "ocr", uid, 50);
    const { GoogleAuth } = require("google-auth-library");
    const client = await new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] }).getClient();
    let response;
    try {
      response = await client.request({
        url: "https://vision.googleapis.com/v1/images:annotate", method: "POST",
        data: { requests: [{ image: { content: image }, features: [{ type: "DOCUMENT_TEXT_DETECTION" }] }] },
      });
    } catch (error) {
      console.error("[tournament-import] OCR indisponível:", error && error.message);
      throw new HttpsError("unavailable", "leitura da imagem indisponível; nenhum inscrito foi alterado, mas a tentativa contou na cota diária");
    }
    const result = response.data && response.data.responses && response.data.responses[0] || {};
    if (result.error) throw new HttpsError("unavailable", "não foi possível ler a imagem; nenhum inscrito foi alterado, mas a tentativa contou na cota diária");
    return { text: String(result.fullTextAnnotation && result.fullTextAnnotation.text || "").slice(0, 30000) };
  }
);

exports.searchTournamentImportCandidates = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    const tournamentId = String(request.data && request.data.tournamentId || "").trim();
    const query = String(request.data && request.data.query || "").trim().toLocaleLowerCase("pt-BR");
    if (!uid) throw new HttpsError("unauthenticated", "login necessário");
    if (!tournamentId || query.length < 3 || query.length > 80) throw new HttpsError("invalid-argument", "consulta curta ou inválida");
    const db = admin.firestore();
    const snap = await db.collection("tournaments").doc(tournamentId).get();
    if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
    if (!_isTournamentOrgCaller(snap.data(), uid)) throw new HttpsError("permission-denied", "só a organização consulta candidatos");
    // Importar nomes de uma planilha não concede direito de descobrir contas
    // pelo nome. O vínculo posterior exige convite e aceite da própria conta.
    return { candidates: [] };
  }
);

exports.applyTournamentImportBlock = onCall(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 120, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "login necessário");
    const input = request.data || {};
    const tournamentId = String(input.tournamentId || "").trim();
    const importId = String(input.importId || "").trim();
    const index = Number(input.blockIndex);
    const expected = String(input.fingerprint || "");
    if (!tournamentId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(importId) ||
        !Number.isInteger(index) || index < 0 || index > 999 || !/^[0-9a-f]{64}$/i.test(expected)) {
      throw new HttpsError("invalid-argument", "identidade da importação inválida");
    }
    let block, hash;
    try { block = _tournamentImport.normalizedBlock(input.block); hash = _tournamentImport.payloadHash(block); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore();
    const tournamentRef = db.collection("tournaments").doc(tournamentId);
    const importRef = db.collection("tournamentImports").doc(importId);
    const receiptRef = importRef.collection("blocks").doc(String(index));
    return db.runTransaction(async (tx) => {
      const tournamentSnap = await tx.get(tournamentRef);
      if (!tournamentSnap.exists) throw new HttpsError("not-found", "torneio não existe");
      const raw = tournamentSnap.data() || {};
      if (!_isTournamentOrgCaller(raw, uid)) throw new HttpsError("permission-denied", "só a organização importa inscritos");
      if (!_CANONICAL_REGISTRATION_MUTATIONS_READY) throw new HttpsError("failed-precondition", "inscrições canônicas indisponíveis");
      const importSnap = await tx.get(importRef);
      if (importSnap.exists && (importSnap.data().tournamentId !== tournamentId || importSnap.data().organizerUid !== uid)) {
        throw new HttpsError("permission-denied", "importação vinculada a outro organizador ou torneio");
      }
      const receiptSnap = await tx.get(receiptRef);
      if (receiptSnap.exists) {
        if (receiptSnap.data().payloadHash !== hash) throw new HttpsError("already-exists", "bloco já aplicado com outros dados");
        return Object.assign({ alreadyApplied: true }, receiptSnap.data());
      }
      const tournament = Object.assign({ id: tournamentId }, await _splitParts.hidratar(tx, tournamentRef, raw));
      if (_hasCanonicalTournamentDraw(tournament) || tournament.drawCompleted || tournament.substitutions && tournament.substitutions.length) {
        throw new HttpsError("failed-precondition", "importação indisponível após o sorteio");
      }
      const individual = block[0]?.kind === 'individual';
      if (individual && (input.mode !== 'individual' || !_tournamentImport.individualMode(tournament))) {
        throw new HttpsError('failed-precondition', 'Atualize a prévia para importar inscrições individuais.');
      }
      if (tournament.status === 'finished' || ['capturing','resetting'].includes(tournament.drawCheckpoint?.state) ||
          ['capturing','resetting'].includes(tournament.rehearsal?.state)) {
        throw new HttpsError('failed-precondition', 'O torneio está encerrado ou em restauração.');
      }
      const checked = await _loadCanonicalRosterForMutation(tx, tournamentRef, raw);
      if (_tournamentImport.fingerprint(tournament, checked.registrations) !== expected) {
        throw new HttpsError("aborted", "elenco alterado; atualize a prévia antes de gravar");
      }
      const validCategories = new Set((Array.isArray(tournament.categoryDefinitions) ? tournament.categoryDefinitions : [])
        .map((item) => String(item && item.id || "")).filter(Boolean));
      if (block.some((row) => !validCategories.has(row.categoryId))) {
        throw new HttpsError("invalid-argument", "categoria final não existe no torneio");
      }
      const selectedUids = Array.from(new Set(block.flatMap((row) => row.people.map((person) => person.uid).filter(Boolean))));
      if (selectedUids.length) {
        throw new HttpsError("permission-denied", "A importação cria apenas vagas sem UID; cada pessoa deve aceitar o vínculo da própria conta.");
      }
      const userSnaps = await Promise.all(selectedUids.map((selectedUid) => tx.get(db.collection("users").doc(selectedUid))));
      const resolvedUids = new Map();
      for (let i = 0; i < selectedUids.length; i++) {
        const alive = await _userVivo.userVivo(db, userSnaps[i], {
          strict: true,
          get: async (candidateUid) => {
            const snap = await tx.get(db.collection("users").doc(candidateUid));
            return snap.exists ? { uid: snap.id, data: snap.data() || {} } : null;
          },
        });
        if (!alive || alive.data.deleted || alive.data.deletedAt) {
          throw new HttpsError("failed-precondition", "uma conta selecionada não está ativa");
        }
        resolvedUids.set(selectedUids[i], alive.uid);
      }
      const resolvedBlock = block.map((row) => Object.assign({}, row, {
        people: row.people.map((person) => Object.assign({}, person, {
          uid: person.uid ? resolvedUids.get(person.uid) : null,
        })),
      }));
      try { _tournamentImport.normalizedBlock(resolvedBlock); }
      catch (error) { throw new HttpsError("failed-precondition", error.message); }
      let changes;
      try { changes = individual
        ? _tournamentImport.applyReviewedIndividuals(Object.assign({id:tournamentId},raw), checked.registrations, resolvedBlock)
        : _tournamentImport.applyReviewedBlock(tournament, checked.registrations, resolvedBlock); }
      catch (error) { throw new HttpsError("failed-precondition", error.message); }
      if (!individual && !changes.updates.length && !changes.creates.length) throw new HttpsError("failed-precondition", "bloco sem alteração");
      const next = changes.updates.length || changes.creates.length
        ? _writeCanonicalRosterChanges(tx, tournamentRef, raw, checked.registrations, changes)
        : {tournament,registrations:checked.registrations};
      const receipt = {
        tournamentId, organizerUid: uid, blockIndex: index, payloadHash: hash,
        names: _tournamentImport.receiptNames(block),
        ...(individual ? {individuals:block.map(row=>({categoryId:row.categoryId,ordinal:row.ordinal,placeholder:row.placeholder}))}
          : {pairs: block.map((row) => ({ pairId: row.pairId,
          sourceCategoryId: checked.registrations.find((item) => item.fixedPairId === row.pairId).categoryId,
          targetCategoryId: row.categoryId }))}),
        ...(individual ? {existingIndividuals:_tournamentImport.individualRoster(next.registrations)} : {}),
        count: next.registrations.filter((item) => item.status !== "withdrawn").length,
        fingerprint: _tournamentImport.fingerprint(next.tournament, next.registrations),
        appliedAt: new Date().toISOString(),
      };
      if (!importSnap.exists) tx.create(importRef, { tournamentId, organizerUid: uid, createdAt: _FV.serverTimestamp() });
      tx.create(receiptRef, receipt);
      return Object.assign({ alreadyApplied: false }, receipt);
    });
  }
);

/* Mudança administrativa de categoria usa IDs tipados e a subcoleção canônica.
 * Nome, rótulo visual e fotografia de `participants` não participam do pedido.
 * Caso a pessoa esteja em dupla fixa, o core move os dois registros juntos. */
exports.reclassifyCanonicalRegistration = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const noticeToken = crypto.randomUUID();
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const userUid = String(data.userUid || "").trim();
    const manualParticipantId = String(data.manualParticipantId || "").trim();
    const fromCategoryId = String(data.fromCategoryId || "").trim();
    const toCategoryId = String(data.toCategoryId || "").trim();
    if (!tournamentId || (!userUid && !manualParticipantId) || (userUid && manualParticipantId) || !fromCategoryId || !toCategoryId) {
      throw new HttpsError("invalid-argument", "identidade e categorias tipadas são obrigatórias");
    }
    const db = admin.firestore();
    // Mesmo motor para original e cópia: a flag escolhe UMA coleção, sem
    // fallback. Um teste no sandbox jamais pode alterar registrations do real.
    const sandbox = data.sandbox === true;
    const ref = db.collection(sandbox ? "sandboxes" : "tournaments").doc(tournamentId);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const tournament = snap.data() || {};
      if (sandbox) await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => tx.get(sourceRef));
      else if (tournament.isSandbox === true) throw new HttpsError("not-found", "torneio não existe");
      else if (!_isTournamentOrgCaller(tournament, callerUid)) {
        throw new HttpsError("permission-denied", "só a organização altera categoria de inscrição");
      }
      // O clone preserva IDs determinísticos do original. A identidade lógica
      // valida o roster; o ref físico acima continua sendo sandboxes/{id}.
      const logicalId = sandbox ? String(tournament.sandboxOf) : "";
      if (!(tournament.canonicalRegistrationMigration && tournament.canonicalRegistrationMigration.fingerprint)) {
        throw new HttpsError("failed-precondition", "torneio ainda não usa inscrições canônicas");
      }
      if (!_categoryDefinitionsCanChange(tournament) || await _temPartesDeJogo(tx, ref, tournament)) {
        throw new HttpsError('failed-precondition', 'A categoria da inscrição não pode mudar após o sorteio.');
      }
      let definitions;
      try { definitions = _legacyCategoryDefinitions.normalizePersistedDefinitions(tournament.categoryDefinitions); }
      catch (error) { throw new HttpsError("failed-precondition", error.message); }
      // Uma dupla formada antes da classificação usa a sentinela canônica
      // `__uncategorized__` como categoria de origem. Ela não é uma definição
      // visível do torneio, portanto não pode passar pela validação de IDs
      // normais; o destino, porém, continua obrigatoriamente tipado.
      try {
        if (fromCategoryId === _registrationCore.UNCATEGORIZED_CATEGORY_ID) {
          _registrationCategoryBridge.categoryIdsFromTypedIds(definitions, [toCategoryId]);
        } else {
          _registrationCategoryBridge.categoryIdsFromTypedIds(definitions, [fromCategoryId, toCategoryId]);
        }
      }
      catch (error) { throw new HttpsError("invalid-argument", error.message); }
      const checked = await _loadCanonicalRosterForMutation(tx, ref, tournament, logicalId);
      let changes;
      try {
        changes = _registrationMutations.reclassify(
          logicalId || tournamentId,
          checked.registrations,
          userUid ? { uid: userUid } : { manualParticipantId },
          fromCategoryId,
          toCategoryId
        );
      } catch (error) { throw new HttpsError("failed-precondition", error.message); }
      try { changes = _registrationPayment.planReclassificationPayment(changes, checked.registrations,
        tournament.registrationSettings, definitions, tournament.billingContract); }
      catch (error) { throw new HttpsError('failed-precondition', error.message); }
      const paymentNotices = !sandbox
        ? _registrationPayment.reclassificationNotices(changes, checked.registrations, definitions, tournament)
        : [];
      const paidDestination = (changes.updates || []).concat(changes.creates || [])
        .some(item => item.status !== 'withdrawn' && Number(item.paymentDueCents) > 0);
      if (paidDestination && !sandbox) {
        if (tournament.billingContract?.schema !== 1 || !tournament.billingTermsAcceptance?.hash) {
          throw new HttpsError('failed-precondition', 'Inscrição paga ainda não está habilitada neste torneio.');
        }
        try {
          const context = _registrationPayment.paymentContext(tournament);
          if (context === 'late' && _registrationPayment.createsNewOpenCharge(changes, checked.registrations)) {
            throw new Error('Nova cobrança indisponível após o sorteio.');
          }
          if (context === 'pre_draw') _registrationPayment.directMethods(tournament.registrationSettings, context);
        }
        catch (error) { throw new HttpsError('failed-precondition', error.message); }
        const billingConfig = (await tx.get(db.collection('billingAdminConfig').doc('active'))).data() || {};
        if (!_billingTerms.termsAccepted(tournament, _billingTerms.termsCatalog(billingConfig, tournament))) {
          throw new HttpsError('failed-precondition', 'As condições financeiras mudaram. Aguarde a organização aceitá-las novamente.');
        }
      }
      const movingManualIds = new Set((changes.updates || []).map((update) => {
        const origin = checked.registrations.find((item) => item.registrationId === update.registrationId);
        return origin && origin.participantKind === 'manual' ? String(origin.manualParticipantId || '') : '';
      }).filter(Boolean));
      const reservations = Array.isArray(tournament.placeholderReservations) ? tournament.placeholderReservations : [];
      const filtered = movingManualIds.size
        ? reservations.filter((item) => !movingManualIds.has(String(item && item.manualParticipantId || '')))
        : reservations;
      const patch = filtered.length < reservations.length ? { placeholderReservations: filtered } : null;
      const next = _writeCanonicalRosterChanges(tx, ref, tournament, checked.registrations, changes, patch, logicalId);
      const auditAt = new Date().toISOString();
      const auditFields = (item) => {
        if (!item) return null;
        return {
          status:item.status || null, validationState:item.validationState || null,
          withdrawnReason:item.withdrawnReason || null,
          paymentState:item.paymentState || null,
          paymentDueCents:Number.isSafeInteger(item.paymentDueCents) ? item.paymentDueCents : null,
          paymentCurrency:item.paymentCurrency || null, paymentMethod:item.paymentMethod || null,
          reclassifiedFromRegistrationId:item.reclassifiedFromRegistrationId || null,
          paymentTransferredToRegistrationId:item.paymentTransferredToRegistrationId || null
        };
      };
      const previousById = new Map(checked.registrations.map(item => [item.registrationId, item]));
      const allDestinations = (changes.creates || []).concat(changes.updates || []);
      (changes.updates || []).filter(item => item.status === 'withdrawn'
        && item.categoryId === changes.fromCategoryId).forEach((sourceAfter, index) => {
        const sourceBefore = previousById.get(sourceAfter.registrationId);
        const destinationAfter = allDestinations.find(item => item.participantKey === sourceAfter.participantKey
          && item.categoryId === changes.toCategoryId && item.status !== 'withdrawn');
        if (!sourceBefore || !destinationAfter) return;
        tx.create(ref.collection('registrationCategoryAudit').doc(noticeToken + '-' + index), {
          schema:1, kind:'category-reclassification', at:auditAt, byUid:callerUid,
          tournamentId, sandbox,
          participantUid:sourceBefore.participantUid || null,
          manualParticipantId:sourceBefore.manualParticipantId || null,
          sourceRegistrationId:sourceBefore.registrationId,
          destinationRegistrationId:destinationAfter.registrationId,
          fromCategoryId:changes.fromCategoryId, toCategoryId:changes.toCategoryId,
          sourceBefore:auditFields(sourceBefore), sourceAfter:auditFields(sourceAfter),
          destinationBefore:auditFields(previousById.get(destinationAfter.registrationId)),
          destinationAfter:auditFields(destinationAfter)
        });
      });
      if (!sandbox && paymentNotices.length) {
        const nowMs = Date.now();
        const now = new Date(nowMs).toISOString();
        paymentNotices.forEach((notice, index) => {
          const { sourceRegistrationId, destinationRegistrationId, ...payload } = notice;
          const eventId = 'registration-reclassified-payment-' + noticeToken + '-' + index;
          tx.create(ref.collection('notificationOutbox').doc(eventId), {
            schema:1, kind:'tournament-notification', ...payload,
            tournamentId, tournamentName:String(tournament.name || ''),
            ctaLabel:'Ver pagamento', ctaUrl:'https://scoreplace.app/#tournaments/' + tournamentId,
            sourceRegistrationId, destinationRegistrationId,
            createdAt:now, createdAtMs:nowMs, dispatchStatus:'pending'
          });
        });
      }
      return {
        ok: true,
        outcome: changes.outcome,
        movedPair: !!changes.fixedPairId,
        participants: next.participants,
        fromCategoryId: changes.fromCategoryId,
        toCategoryId: changes.toCategoryId,
      };
    });
  }
);

/* Reservas de vagas individuais só passam a ser inscrições ao receber categoria
 * na Análise. A própria transação remove as reservas consumidas e avança o
 * recibo canônico; nenhuma dupla é formada nesta porta. */
function _canonicalAssignmentBatchInput(data) {
  const edits = Array.isArray(data.edits) ? data.edits : null;
  const reservations = Array.isArray(data.reservations) ? data.reservations : null;
  if (!edits || !reservations || !edits.length && !reservations.length ||
      edits.length + reservations.length > 160) {
    throw new HttpsError('invalid-argument', 'Selecione de 1 a 160 atribuições por salvamento.');
  }
  const operationId = String(data.operationId || '').trim();
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(operationId)) {
    throw new HttpsError('invalid-argument', 'Identificador do salvamento inválido.');
  }
  let cleanEdits, cleanReservations;
  try {
    cleanEdits = edits.map((item) => ({
      userUid: String(item && item.userUid || '').trim(),
      manualParticipantId: String(item && item.manualParticipantId || '').trim(),
      fromCategoryId: String(item && item.fromCategoryId || '').trim(),
      toCategoryId: String(item && item.toCategoryId || '').trim(),
      ...(item && Object.prototype.hasOwnProperty.call(item, 'genders')
        ? { genders: _registrationGender.normalizeAssignments(item.genders) } : {}),
    }));
    cleanReservations = reservations.map((item) => ({
      manualParticipantId: String(item && item.manualParticipantId || '').trim(),
      toCategoryId: String(item && item.toCategoryId || '').trim(),
      ...(item && Object.prototype.hasOwnProperty.call(item, 'gender')
        ? { gender: _registrationGender.normalize(item.gender) } : {}),
    }));
  } catch (error) {
    throw new HttpsError('invalid-argument', error.message);
  }
  const seen = new Set(), editPeople = new Set();
  for (const item of cleanEdits) {
    if (!!item.userUid === !!item.manualParticipantId || !item.fromCategoryId || !item.toCategoryId) {
      throw new HttpsError('invalid-argument', 'Identidade e categorias tipadas são obrigatórias.');
    }
    const key = item.userUid ? 'uid:' + item.userUid : 'manual:' + item.manualParticipantId;
    const entryKey = key + '\u0000' + item.fromCategoryId;
    if (seen.has(entryKey)) throw new HttpsError('invalid-argument', 'Atribuição duplicada para a mesma inscrição.');
    seen.add(entryKey); editPeople.add(key);
  }
  for (const item of cleanReservations) {
    if (!item.manualParticipantId || !item.toCategoryId) throw new HttpsError('invalid-argument', 'Reserva sem identidade ou categoria.');
    const key = 'manual:' + item.manualParticipantId;
    if (editPeople.has(key) || seen.has(key + '\u0000reservation')) {
      throw new HttpsError('invalid-argument', 'Reserva e edição da mesma pessoa no mesmo bloco.');
    }
    seen.add(key + '\u0000reservation');
  }
  return { edits: cleanEdits, reservations: cleanReservations, operationId };
}

function _canonicalAssignmentAuditFields(item) {
  if (!item) return null;
  return {
    status: item.status || null, validationState: item.validationState || null,
    withdrawnReason: item.withdrawnReason || null, paymentState: item.paymentState || null,
    paymentDueCents: Number.isSafeInteger(item.paymentDueCents) ? item.paymentDueCents : null,
    paymentCurrency: item.paymentCurrency || null, paymentMethod: item.paymentMethod || null,
    reclassifiedFromRegistrationId: item.reclassifiedFromRegistrationId || null,
    paymentTransferredToRegistrationId: item.paymentTransferredToRegistrationId || null,
  };
}

async function _applyCanonicalAssignmentBatch(request, input) {
  const callerUid = request.auth && request.auth.uid;
  if (!callerUid) throw new HttpsError('unauthenticated', 'login necessário');
  const data = request.data || {};
  const tournamentId = String(data.tournamentId || '').trim();
  const sandbox = data.sandbox === true;
  if (!tournamentId || sandbox !== tournamentId.startsWith('sb_')) {
    throw new HttpsError('invalid-argument', 'Torneio inválido para atribuição.');
  }
  const db = admin.firestore();
  const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tournamentId);
  const receiptRef = ref.collection('assignmentReceipts').doc(input.operationId);
  const requestHash = crypto.createHash('sha256').update(JSON.stringify({
    tournamentId, sandbox, edits: input.edits, reservations: input.reservations,
  })).digest('hex');
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'torneio não existe');
    const tournament = snap.data() || {};
    if (sandbox) await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => tx.get(sourceRef));
    else if (tournament.isSandbox === true) throw new HttpsError('not-found', 'torneio não existe');
    else if (!_isTournamentOrgCaller(tournament, callerUid)) {
      throw new HttpsError('permission-denied', 'só a organização altera inscrições');
    }
    const prior = await tx.get(receiptRef);
    if (prior.exists) {
      const stored = prior.data() || {};
      if (stored.requestHash !== requestHash || stored.callerUid !== callerUid) {
        throw new HttpsError('failed-precondition', 'operationId já pertence a outro salvamento.');
      }
      return Object.assign({}, stored.reply, { replayed: true });
    }
    const logicalId = sandbox ? String(tournament.sandboxOf || '') : tournamentId;
    if (!_categoryDefinitionsCanChange(tournament) || await _temPartesDeJogo(tx, ref, tournament)) {
      throw new HttpsError('failed-precondition', 'A categoria da inscrição não pode mudar após o sorteio.');
    }
    let definitions;
    try {
      definitions = _legacyCategoryDefinitions.normalizePersistedDefinitions(tournament.categoryDefinitions);
      const requested = input.edits.flatMap((item) => item.fromCategoryId === _registrationCore.UNCATEGORIZED_CATEGORY_ID
        ? [item.toCategoryId] : [item.fromCategoryId, item.toCategoryId])
        .concat(input.reservations.map((item) => item.toCategoryId));
      _registrationCategoryBridge.categoryIdsFromTypedIds(definitions, requested);
    } catch (error) { throw new HttpsError('invalid-argument', error.message); }
    const checked = await _loadCanonicalRosterForMutation(tx, ref, tournament, logicalId);
    let virtualTournament = _canonicalMutationTournament(ref, tournament, logicalId);
    let virtualRegistrations = checked.registrations;
    let virtualReservations = Array.isArray(tournament.placeholderReservations) ? tournament.placeholderReservations : [];
    const updatesById = new Map(), createsById = new Map();
    const remappedIds = new Map();
    const audits = [], paymentNotices = [], pendingPaymentChecks = [];
    let changed = 0;
    const groups = new Map();
    for (const item of input.reservations) {
      if (!groups.has(item.toCategoryId)) groups.set(item.toCategoryId, []);
      groups.get(item.toCategoryId).push(item.manualParticipantId);
    }
    for (const [toCategoryId, ids] of groups) {
      for (let start = 0; start < ids.length; start += 32) {
        let planned;
        try {
          planned = _placeholderCategoryBatch.plan(logicalId,
            tournament.canonicalRegistrationMigration.fingerprint, virtualReservations,
            virtualRegistrations, ids.slice(start, start + 32), toCategoryId,
            { allowHistoricalReplacement: true, occupiedManualIds: checked.participants
              .map((entry) => String(entry && entry.manualParticipantId || '')).filter(Boolean) });
        } catch (error) { throw new HttpsError(error.code || 'failed-precondition', error.message); }
        if (planned.needsReclassification) {
          throw new HttpsError('failed-precondition', 'Uma dupla já formada precisa de reclassificação antes do bloco.');
        }
        virtualReservations = planned.reservationsAfter;
        Object.entries(planned.remapped || {}).forEach(([oldId, newId]) => remappedIds.set(oldId, newId));
        if (planned.creates.length) {
          let next;
          try { next = _canonicalRegistrationBoundary.applyCreates(virtualTournament, virtualRegistrations, planned.creates); }
          catch (error) { throw new HttpsError('failed-precondition', error.message); }
          virtualTournament = next.tournament;
          virtualRegistrations = next.registrations;
          planned.creates.forEach((item) => createsById.set(item.registrationId, item));
          changed += planned.creates.length;
        }
      }
    }
    const touchedSourceIds = new Set();
    for (const item of input.edits) {
      const key = item.userUid ? 'uid:' + item.userUid : 'manual:' + item.manualParticipantId;
      const requestedSourceId = _registrationCore.registrationId(key, item.fromCategoryId);
      if (touchedSourceIds.has(requestedSourceId)) {
        throw new HttpsError('invalid-argument', 'Pessoa ou dupla repetida no bloco.');
      }
      const active = virtualRegistrations.filter((registration) => registration &&
        registration.participantKey === key && registration.status !== 'withdrawn');
      const from = active.filter((registration) => registration.categoryId === item.fromCategoryId);
      const atDestination = active.filter((registration) => registration.categoryId === item.toCategoryId);
      const source = from.length === 1 ? from[0] : atDestination.length === 1 ? atDestination[0] : null;
      if (!source) throw new HttpsError('failed-precondition', 'Inscrição mudou; atualize a Análise antes de salvar.');
      const cohort = source.fixedPairId
        ? virtualRegistrations.filter((registration) => registration && registration.fixedPairId === source.fixedPairId)
        : [source];
      if (cohort.length !== (source.fixedPairId ? 2 : 1) ||
          cohort.some((registration) => touchedSourceIds.has(_registrationCore.registrationId(registration.participantKey, item.fromCategoryId)))) {
        throw new HttpsError('invalid-argument', 'Pessoa ou dupla repetida no bloco.');
      }
      if ((item.genders || []).some((assignment) =>
        !cohort.some((registration) => registration.participantKey === assignment.participantKey))) {
        throw new HttpsError('invalid-argument', 'Gênero de pessoa fora da inscrição ou dupla.');
      }
      cohort.forEach((registration) => touchedSourceIds.add(_registrationCore.registrationId(registration.participantKey, item.fromCategoryId)));
      if (source.categoryId === item.toCategoryId) {
        if (source.categoryId !== item.fromCategoryId &&
            (source.reclassifiedFromRegistrationId !== _registrationCore.registrationId(key, item.fromCategoryId) ||
             !virtualRegistrations.some((priorSource) => priorSource.registrationId === source.reclassifiedFromRegistrationId && priorSource.status === 'withdrawn'))) {
          throw new HttpsError('failed-precondition', 'Categoria de origem mudou; atualize a Análise.');
        }
        continue;
      }
      if (source.categoryId !== item.fromCategoryId) {
        throw new HttpsError('failed-precondition', 'Categoria de origem mudou; atualize a Análise.');
      }
      let changes;
      try {
        changes = _registrationMutations.reclassify(logicalId, virtualRegistrations,
          item.userUid ? { uid: item.userUid } : { manualParticipantId: item.manualParticipantId },
          item.fromCategoryId, item.toCategoryId);
        changes = _registrationPayment.planReclassificationPayment(changes, virtualRegistrations,
          tournament.registrationSettings, definitions, tournament.billingContract);
      } catch (error) { throw new HttpsError('failed-precondition', error.message); }
      const notices = sandbox ? [] : _registrationPayment.reclassificationNotices(changes, virtualRegistrations, definitions, tournament);
      paymentNotices.push(...notices);
      const paidDestination = changes.updates.concat(changes.creates)
        .some((entry) => entry.status !== 'withdrawn' && Number(entry.paymentDueCents) > 0);
      if (paidDestination && !sandbox) {
        if (tournament.billingContract?.schema !== 1 || !tournament.billingTermsAcceptance?.hash) {
          throw new HttpsError('failed-precondition', 'Inscrição paga ainda não está habilitada neste torneio.');
        }
        try {
          const context = _registrationPayment.paymentContext(tournament);
          if (context === 'late' && _registrationPayment.createsNewOpenCharge(changes, virtualRegistrations)) {
            throw new Error('Nova cobrança indisponível após o sorteio.');
          }
          if (context === 'pre_draw') _registrationPayment.directMethods(tournament.registrationSettings, context);
        } catch (error) { throw new HttpsError('failed-precondition', error.message); }
        pendingPaymentChecks.push(true);
      }
      const beforeById = new Map(virtualRegistrations.map((entry) => [entry.registrationId, entry]));
      const destinations = changes.creates.concat(changes.updates);
      for (const sourceAfter of changes.updates.filter((entry) => entry.status === 'withdrawn' && entry.categoryId === item.fromCategoryId)) {
        const sourceBefore = beforeById.get(sourceAfter.registrationId);
        const destinationAfter = destinations.find((entry) => entry.participantKey === sourceAfter.participantKey &&
          entry.categoryId === item.toCategoryId && entry.status !== 'withdrawn');
        if (!sourceBefore || !destinationAfter) throw new HttpsError('failed-precondition', 'Transição de categoria incompleta.');
        audits.push({ sourceBefore, sourceAfter, destinationBefore: beforeById.get(destinationAfter.registrationId), destinationAfter,
          fromCategoryId: item.fromCategoryId, toCategoryId: item.toCategoryId });
      }
      let next;
      try { next = _canonicalRegistrationBoundary.applyChanges(virtualTournament, virtualRegistrations, changes.updates, changes.creates); }
      catch (error) { throw new HttpsError('failed-precondition', error.message); }
      virtualTournament = next.tournament;
      virtualRegistrations = next.registrations;
      changes.updates.forEach((entry) => updatesById.set(entry.registrationId, entry));
      changes.creates.forEach((entry) => createsById.set(entry.registrationId, entry));
      changed++;
    }
    // Gênero é atributo da pessoa dentro da inscrição, independente da
    // categoria. Aplicá-lo depois das reclassificações conserva o valor no
    // registro de destino e também permite editar apenas o gênero.
    const genderTargets = [];
    input.reservations.forEach((item) => {
      if (Object.prototype.hasOwnProperty.call(item, 'gender')) {
        genderTargets.push({ participantKey: 'manual:' + (remappedIds.get(item.manualParticipantId) || item.manualParticipantId),
          categoryId: item.toCategoryId, gender: item.gender });
      }
    });
    input.edits.forEach((item) => (item.genders || []).forEach((assignment) => {
      genderTargets.push({ participantKey: assignment.participantKey,
        categoryId: item.toCategoryId, gender: assignment.gender });
    }));
    genderTargets.forEach((target) => {
      const matches = virtualRegistrations.filter((registration) => registration &&
        registration.participantKey === target.participantKey &&
        registration.categoryId === target.categoryId && registration.status !== 'withdrawn');
      if (matches.length !== 1) throw new HttpsError('failed-precondition', 'Inscrição mudou; atualize a Análise antes de salvar o gênero.');
      const updated = _registrationGender.apply(matches[0], target.gender);
      if (!updated) return;
      virtualRegistrations = virtualRegistrations.map((registration) =>
        registration.registrationId === updated.registrationId ? updated : registration);
      if (createsById.has(updated.registrationId)) createsById.set(updated.registrationId, updated);
      else updatesById.set(updated.registrationId, updated);
      changed++;
    });
    if (pendingPaymentChecks.length) {
      const billingConfig = (await tx.get(db.collection('billingAdminConfig').doc('active'))).data() || {};
      if (!_billingTerms.termsAccepted(tournament, _billingTerms.termsCatalog(billingConfig, tournament))) {
        throw new HttpsError('failed-precondition', 'As condições financeiras mudaram. Aguarde a organização aceitá-las novamente.');
      }
    }
    // O ID antigo pertence ao histórico retirado. Nunca reinterpretar um jogo ou
    // W.O. que ainda o referencie como se fosse a vaga nova.
    for (const oldId of remappedIds.keys()) {
      if (['matches', 'woLog', 'woHistory', 'woSubstituteFor'].some((key) =>
        JSON.stringify(tournament[key] || null).includes('"' + oldId + '"'))) {
        throw new HttpsError('failed-precondition', 'Vaga histórica ligada a jogo ou W.O.; não é possível remapear automaticamente.');
      }
    }
    const mirrorDeletes = [];
    for (const oldId of remappedIds.keys()) {
      const mirrorRef = ref.collection('inscritos').doc('m' + oldId);
      const mirrorSnap = await tx.get(mirrorRef);
      if (!mirrorSnap.exists) throw new HttpsError('failed-precondition', 'Espelho da reserva histórica ausente. Atualize a Análise.');
      const mirrorItem = (mirrorSnap.data() || {}).item || {};
      if (mirrorItem.isPlaceholder !== true || String(mirrorItem.manualParticipantId || '') !== oldId) {
        throw new HttpsError('failed-precondition', 'Espelho da reserva histórica divergente. Atualize a Análise.');
      }
      mirrorDeletes.push(mirrorRef);
    }
    const counts = tournament._nPartes || {};
    const physicalCount = Number(counts.participants);
    if (mirrorDeletes.length && (!Number.isInteger(physicalCount) || physicalCount < mirrorDeletes.length)) {
      throw new HttpsError('failed-precondition', 'Contagem do elenco divergente. Atualize a Análise.');
    }
    const updates = Array.from(updatesById.values());
    const creates = Array.from(createsById.values());
    const reservationsChanged = JSON.stringify(virtualReservations) !== JSON.stringify(tournament.placeholderReservations || []);
    const writeCount = (updates.length || creates.length || reservationsChanged ? 1 : 0)
      + updates.length + creates.length + audits.length + paymentNotices.length + mirrorDeletes.length + 1;
    if (writeCount > 450) throw new HttpsError('failed-precondition', 'Bloco grande demais para uma transação; reduza a seleção.');
    let next = checked;
    if (updates.length || creates.length || reservationsChanged) {
      const extraPatch = reservationsChanged ? { placeholderReservations: virtualReservations } : {};
      if (mirrorDeletes.length) extraPatch._nPartes = { ...counts, participants: physicalCount - mirrorDeletes.length };
      next = _writeCanonicalRosterChanges(tx, ref, tournament, checked.registrations,
        { updates, creates }, Object.keys(extraPatch).length ? extraPatch : null,
        sandbox ? logicalId : '');
    }
    mirrorDeletes.forEach((mirrorRef) => tx.delete(mirrorRef));
    const auditAt = new Date().toISOString();
    audits.forEach((audit, index) => tx.create(ref.collection('registrationCategoryAudit').doc(input.operationId + '-' + index), {
      schema: 1, kind: 'category-reclassification', at: auditAt, byUid: callerUid, tournamentId, sandbox,
      participantUid: audit.sourceBefore.participantUid || null,
      manualParticipantId: audit.sourceBefore.manualParticipantId || null,
      sourceRegistrationId: audit.sourceBefore.registrationId,
      destinationRegistrationId: audit.destinationAfter.registrationId,
      fromCategoryId: audit.fromCategoryId, toCategoryId: audit.toCategoryId,
      sourceBefore: _canonicalAssignmentAuditFields(audit.sourceBefore),
      sourceAfter: _canonicalAssignmentAuditFields(audit.sourceAfter),
      destinationBefore: _canonicalAssignmentAuditFields(audit.destinationBefore),
      destinationAfter: _canonicalAssignmentAuditFields(audit.destinationAfter),
    }));
    if (!sandbox) paymentNotices.forEach((notice, index) => {
      const { sourceRegistrationId, destinationRegistrationId, ...payload } = notice;
      tx.create(ref.collection('notificationOutbox').doc('registration-reclassified-payment-' + input.operationId + '-' + index), {
        schema: 1, kind: 'tournament-notification', ...payload,
        tournamentId, tournamentName: String(tournament.name || ''),
        ctaLabel: 'Ver pagamento', ctaUrl: 'https://scoreplace.app/#tournaments/' + tournamentId,
        sourceRegistrationId, destinationRegistrationId,
        createdAt: auditAt, createdAtMs: Date.parse(auditAt), dispatchStatus: 'pending',
      });
    });
    const reply = { ok: true, outcome: changed || reservationsChanged ? 'assigned' : 'unchanged',
      changed, resolvedEntries: input.edits.length + input.reservations.length,
      operationId: input.operationId, remappedIds: Object.fromEntries(remappedIds) };
    tx.create(receiptRef, { requestHash, callerUid, reply, createdAt: auditAt });
    return reply;
  });
}

exports.assignCanonicalPlaceholderCategoryBatch = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError('unauthenticated', 'login necessário');
    const data = request.data || {};
    if (Array.isArray(data.edits) || Array.isArray(data.reservations)) {
      return _applyCanonicalAssignmentBatch(request, _canonicalAssignmentBatchInput(data));
    }
    const tournamentId = String(data.tournamentId || '').trim();
    const toCategoryId = String(data.toCategoryId || '').trim();
    const manualIds = data.manualParticipantIds;
    const sandbox = data.sandbox === true;
    if (!tournamentId || sandbox !== tournamentId.startsWith('sb_') ||
        !Array.isArray(manualIds) || !manualIds.length || manualIds.length > 32) {
      throw new HttpsError('invalid-argument', 'lote de reservas inválido');
    }
    const db = admin.firestore();
    const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tournamentId);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'torneio não existe');
      const tournament = snap.data() || {};
      if (sandbox) await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => tx.get(sourceRef));
      else if (tournament.isSandbox === true) throw new HttpsError('not-found', 'torneio não existe');
      else if (!_isTournamentOrgCaller(tournament, callerUid)) {
        throw new HttpsError('permission-denied', 'só a organização altera categoria de inscrição');
      }
      const logicalId = sandbox ? String(tournament.sandboxOf) : tournamentId;
      if (!_categoryDefinitionsCanChange(tournament) || await _temPartesDeJogo(tx, ref, tournament)) {
        throw new HttpsError('failed-precondition', 'A categoria da inscrição não pode mudar após o sorteio.');
      }
      let definitions;
      try {
        definitions = _legacyCategoryDefinitions.normalizePersistedDefinitions(tournament.categoryDefinitions);
        _registrationCategoryBridge.categoryIdsFromTypedIds(definitions, [toCategoryId]);
      } catch (error) { throw new HttpsError('invalid-argument', error.message); }
      const checked = await _loadCanonicalRosterForMutation(tx, ref, tournament, logicalId);
      let planned;
      try {
        planned = _placeholderCategoryBatch.plan(
          logicalId, tournament.canonicalRegistrationMigration.fingerprint,
          tournament.placeholderReservations, checked.registrations, manualIds, toCategoryId
        );
      } catch (error) { throw new HttpsError(error.code || 'failed-precondition', error.message); }
      if (planned.needsReclassification) {
        if (planned.removed) tx.update(ref, { placeholderReservations: planned.reservationsAfter, updatedAt: _FV.serverTimestamp() });
        return { ok: true, changed: 0, needsReclassification: true };
      }
      if (planned.creates.length) {
        _writeCanonicalRosterCreates(tx, ref, tournament, checked.registrations,
          planned.creates, logicalId, planned.reservationsAfter);
      } else if (planned.removed) {
        tx.update(ref, { placeholderReservations: planned.reservationsAfter, updatedAt: _FV.serverTimestamp() });
      }
      return { ok: true, changed: planned.creates.length, registrationIds: planned.creates.map((item) => item.registrationId) };
    });
  }
);

/* Vínculo manual -> conta em torneio canônico. A solicitação não usa nome,
 * não apaga histórico e não pode alterar identidade depois do sorteio. */
exports.requestCanonicalParticipantClaim = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const manualParticipantId = String(data.manualParticipantId || "").trim();
    const accountUid = String(data.accountUid || "").trim();
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    if (!tournamentId || !manualParticipantId || !accountUid) throw new HttpsError("invalid-argument", "identidades estáveis são obrigatórias");
    const db = admin.firestore(), ref = db.collection("tournaments").doc(tournamentId);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const tournament = snap.data() || {};
      if (!_isTournamentOrgCaller(tournament, callerUid)) throw new HttpsError("permission-denied", "só a organização pede o vínculo");
      const state = await _manualClaimReadState(tx, ref, tournament);
      _manualClaimGuard(state, false);
      if (!state.hasPublishedDraw) {
        const checked = await _loadCanonicalRosterForMutation(tx, ref, state.tournament);
        const exists = checked.registrations.some((item) => item.participantKind === "manual" && item.manualParticipantId === manualParticipantId && item.status !== "withdrawn");
        if (!exists) throw new HttpsError("not-found", "vaga manual ativa não encontrada");
      } else throw new HttpsError("failed-precondition", "vínculo de identidade só é permitido antes do sorteio");
      const claims = Array.isArray(tournament.pendingCanonicalParticipantClaims) ? tournament.pendingCanonicalParticipantClaims : [];
      const nextClaims = claims.filter((item) => !(item && item.manualParticipantId === manualParticipantId));
      const claim = { id: "claim__" + Date.now() + "__" + Math.floor(Math.random() * 1e6), manualParticipantId, accountUid, requestedByUid: callerUid, createdAt: new Date().toISOString() };
      nextClaims.push(claim);
      tx.update(ref, { pendingCanonicalParticipantClaims: nextClaims, updatedAt: _FV.serverTimestamp() });
      return { ok: true, claim };
    });
  }
);

exports.resolveCanonicalParticipantClaim = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    const data = request.data || {}, tournamentId = String(data.tournamentId || "").trim(), claimId = String(data.claimId || "").trim();
    const action = data.action === "accept" ? "accept" : (data.action === "reject" ? "reject" : "");
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    if (!tournamentId || !claimId || !action) throw new HttpsError("invalid-argument", "pedido inválido");
    const db = admin.firestore(), ref = db.collection("tournaments").doc(tournamentId);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref); if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const tournament = snap.data() || {}, claims = Array.isArray(tournament.pendingCanonicalParticipantClaims) ? tournament.pendingCanonicalParticipantClaims : [];
      const claim = claims.find((item) => item && item.id === claimId);
      if (!claim) return { ok: true, changed: false, reason: "already-resolved" };
      if (claim.accountUid !== callerUid) throw new HttpsError("permission-denied", "só a conta indicada decide o vínculo");
      const remaining = claims.filter((item) => item && item.id !== claimId);
      if (action === "reject") { tx.update(ref, { pendingCanonicalParticipantClaims: remaining, updatedAt: _FV.serverTimestamp() }); return { ok: true, changed: true, action }; }
      const state = await _manualClaimReadState(tx, ref, tournament);
      _manualClaimGuard(state, false);
      const checked = await _loadCanonicalRosterForMutation(tx, ref, state.tournament);
      let changes; try { changes = _registrationClaim.claimManualParticipant(tournamentId, checked.registrations, claim.manualParticipantId, callerUid); }
      catch (error) { throw new HttpsError("failed-precondition", error.message); }
      _writeCanonicalRosterChanges(tx, ref, tournament, checked.registrations, changes, { pendingCanonicalParticipantClaims: remaining }, '', true);
      return { ok: true, changed: true, action, outcome: changes.outcome };
    });
  }
);

// Convites individuais para trocar uma inscrição manual já nomeada pelo UID da
// própria pessoa. O segredo existe em texto claro somente no retorno da emissão
// e no fragmento local do link; Firestore armazena exclusivamente o SHA-256.
const _manualClaimActive = (item) => item && ['pending', 'confirmed', 'waitlisted'].includes(item.status);
const _manualClaimKey = (manualId) => crypto.createHash('sha256').update(String(manualId)).digest('hex');
const _manualClaimInviteRef = (tournamentRef, manualId) => tournamentRef.collection('manualClaimInvites').doc(_manualClaimKey(manualId));
const _manualClaimSuggestionRef = (tournamentRef, manualId) => tournamentRef.collection('manualClaimSuggestions').doc(_manualClaimKey(manualId));
function _manualClaimRecord(registrations, manualId) {
  const found = registrations.filter((item) => item.participantKind === 'manual' &&
    item.manualParticipantId === manualId && _manualClaimActive(item));
  if (found.length !== 1) throw new HttpsError('failed-precondition', 'inscrição manual indisponível');
  const name = String(found[0].manualDisplayName || '').trim();
  if (!name || /^Jogador\s*\d+$/i.test(name)) throw new HttpsError('failed-precondition', 'a vaga ainda não tem uma pessoa identificada');
  return found[0];
}
function _manualClaimTokenMatches(invite, token) {
  if (!invite || typeof invite.tokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(invite.tokenHash) ||
      !/^[a-f0-9]{64}$/.test(token)) return false;
  const actual = crypto.createHash('sha256').update(token).digest();
  const expected = Buffer.from(invite.tokenHash, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
function _manualClaimValidInvite(invite, token, manualId, callerUid) {
  if (!invite || invite.manualParticipantId !== manualId || invite.consumedAt ||
      !Number.isSafeInteger(invite.expiresAtMs) || invite.expiresAtMs <= Date.now() ||
      !_manualClaimTokenMatches(invite, token)) {
    throw new HttpsError('failed-precondition', 'convite expirado, revogado ou já utilizado');
  }
  if (invite.suggestedUid && invite.suggestedUid !== callerUid)
    throw new HttpsError('permission-denied', 'este convite pertence a outra conta');
}
function _manualClaimInput(data, withToken) {
  const tournamentId = String((data && data.tournamentId) || '').trim();
  const manualParticipantId = String((data && data.manualParticipantId) || '').trim();
  const token = String((data && data.token) || '').trim();
  if (!tournamentId || tournamentId.length > 180 || tournamentId.includes('/') ||
      !manualParticipantId || manualParticipantId.length > 240 || manualParticipantId.includes('/') ||
      (withToken && !/^[a-f0-9]{64}$/.test(token))) {
    throw new HttpsError('invalid-argument', 'convite inválido');
  }
  return { tournamentId, manualParticipantId, token };
}

exports.listManualClaimInvites = onCall(
  { region: 'us-central1', memory: '256MiB', timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError('unauthenticated', 'login necessário');
    const tournamentId = String((request.data && request.data.tournamentId) || '').trim();
    if (!tournamentId || tournamentId.length > 180 || tournamentId.includes('/')) throw new HttpsError('invalid-argument', 'torneio inválido');
    const db = admin.firestore(), ref = db.collection('tournaments').doc(tournamentId);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'torneio não existe');
      const tournament = snap.data() || {};
      if (!_isTournamentOrgCaller(tournament, callerUid)) throw new HttpsError('permission-denied', 'somente a organização pode ver estas vagas');
      const state = await _manualClaimReadState(tx, ref, tournament);
      const checked = await _loadCanonicalRosterForMutation(tx, ref, state.tournament);
      const counts = new Map();
      checked.registrations.filter((item) => item.participantKind === 'manual' && _manualClaimActive(item))
        .forEach((item) => counts.set(item.manualParticipantId, (counts.get(item.manualParticipantId) || 0) + 1));
      const people = checked.registrations.filter((item) => item.participantKind === 'manual' &&
        _manualClaimActive(item) && counts.get(item.manualParticipantId) === 1 &&
        (!state.hasPublishedDraw || !item.fixedPairId) &&
        String(item.manualDisplayName || '').trim() && !/^Jogador\s*\d+$/i.test(String(item.manualDisplayName || '').trim()))
        .map((item) => ({ manualParticipantId: item.manualParticipantId,
          name: String(item.manualDisplayName).trim(), categoryId: item.categoryId }));
      const suggestionSnap = await tx.get(ref.collection('manualClaimSuggestions').limit(201));
      if (suggestionSnap.size > 200) throw new HttpsError('resource-exhausted', 'sugestões demais para o torneio');
      const suggestions = new Map(suggestionSnap.docs.map((doc) => {
        const value = doc.data() || {};
        return [String(value.manualParticipantId || ''), String(value.suggestedUid || '')];
      }).filter(([id, uid]) => id && uid));
      const matched = await Promise.all(people.filter((person) => suggestions.has(person.manualParticipantId))
        .map(async (person) => {
          const uid = suggestions.get(person.manualParticipantId);
          const profile = await tx.get(db.collection('users').doc(uid));
          return [person.manualParticipantId, profile.exists ? String(profile.data().displayName || '').trim() : ''];
        }));
      const profileNames = new Map(matched);
      people.forEach((person) => { person.suggestedProfileName = profileNames.get(person.manualParticipantId) || ''; });
      let canInvite = true;
      try { _manualClaimBeforeFirstGame(state); } catch (_) { canInvite = false; }
      return { people, canInvite: canInvite && (!state.hasPublishedDraw || people.length > 0) };
    });
  }
);

exports.createManualClaimInvite = onCall(
  { region: 'us-central1', memory: '256MiB', timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError('unauthenticated', 'login necessário');
    const { tournamentId, manualParticipantId } = _manualClaimInput(request.data, false);
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const db = admin.firestore(), ref = db.collection('tournaments').doc(tournamentId);
    const inviteRef = _manualClaimInviteRef(ref, manualParticipantId);
    const expiresAtMs = Date.now() + 14 * 24 * 60 * 60 * 1000;
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'torneio não existe');
      const tournament = snap.data() || {};
      if (!_isTournamentOrgCaller(tournament, callerUid)) throw new HttpsError('permission-denied', 'somente a organização cria convites');
      const state = await _manualClaimReadState(tx, ref, tournament);
      _manualClaimBeforeFirstGame(state);
      const suggestionSnap = await tx.get(_manualClaimSuggestionRef(ref, manualParticipantId));
      const checked = await _loadCanonicalRosterForMutation(tx, ref, state.tournament);
      const manual = _manualClaimRecord(checked.registrations, manualParticipantId);
      if (state.hasPublishedDraw && manual.fixedPairId)
        throw new HttpsError('failed-precondition', 'use o reconhecimento de duplas para esta vaga');
      const claims = Array.isArray(tournament.pendingCanonicalParticipantClaims) ? tournament.pendingCanonicalParticipantClaims : [];
      const remaining = claims.filter((item) => item && item.manualParticipantId !== manualParticipantId);
      const suggestedUid = suggestionSnap.exists ? String(suggestionSnap.data().suggestedUid || '') : '';
      tx.set(inviteRef, { manualParticipantId, tokenHash, expiresAtMs, createdByUid: callerUid,
        suggestedUid: suggestedUid || null,
        createdAt: _FV.serverTimestamp(), consumedAt: null });
      if (remaining.length !== claims.length) tx.update(ref, { pendingCanonicalParticipantClaims: remaining, updatedAt: _FV.serverTimestamp() });
      return { name: String(manual.manualDisplayName).trim(), categoryId: manual.categoryId };
    });
    return Object.assign({ token, expiresAtMs }, result);
  }
);

exports.previewManualClaimInvite = onCall(
  { region: 'us-central1', memory: '256MiB', timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    if (!(request.auth && request.auth.uid)) throw new HttpsError('unauthenticated', 'entre para reconhecer sua inscrição');
    const { tournamentId, manualParticipantId, token } = _manualClaimInput(request.data, true);
    const db = admin.firestore(), ref = db.collection('tournaments').doc(tournamentId);
    return db.runTransaction(async (tx) => {
      const [snap, inviteSnap, profileSnap] = await Promise.all([
        tx.get(ref), tx.get(_manualClaimInviteRef(ref, manualParticipantId)),
        tx.get(db.collection('users').doc(request.auth.uid))]);
      if (!snap.exists) throw new HttpsError('not-found', 'torneio não existe');
      const tournament = snap.data() || {};
      const state = await _manualClaimReadState(tx, ref, tournament);
      _manualClaimBeforeFirstGame(state);
      _manualClaimValidInvite(inviteSnap.exists ? inviteSnap.data() : null, token, manualParticipantId, request.auth.uid);
      const checked = await _loadCanonicalRosterForMutation(tx, ref, state.tournament);
      const manual = _manualClaimRecord(checked.registrations, manualParticipantId);
      if (state.hasPublishedDraw && manual.fixedPairId)
        throw new HttpsError('failed-precondition', 'use o reconhecimento de duplas para esta vaga');
      return { tournamentName: String(tournament.name || 'Torneio'), name: String(manual.manualDisplayName).trim(),
        profileName: profileSnap.exists ? String(profileSnap.data().displayName || '').trim() : '',
        categoryId: manual.categoryId };
    });
  }
);

exports.acceptManualClaimInvite = onCall(
  { region: 'us-central1', memory: '256MiB', timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError('unauthenticated', 'login necessário');
    const { tournamentId, manualParticipantId, token } = _manualClaimInput(request.data, true);
    const db = admin.firestore(), ref = db.collection('tournaments').doc(tournamentId);
    const inviteRef = _manualClaimInviteRef(ref, manualParticipantId);
    return db.runTransaction(async (tx) => {
      const [snap, inviteSnap, profileSnap] = await Promise.all([
        tx.get(ref), tx.get(inviteRef), tx.get(db.collection('users').doc(callerUid))]);
      if (!snap.exists) throw new HttpsError('not-found', 'torneio não existe');
      const tournament = snap.data() || {};
      const state = await _manualClaimReadState(tx, ref, tournament);
      _manualClaimBeforeFirstGame(state);
      _manualClaimValidInvite(inviteSnap.exists ? inviteSnap.data() : null, token, manualParticipantId, callerUid);
      const checked = await _loadCanonicalRosterForMutation(tx, ref, state.tournament);
      const manual = _manualClaimRecord(checked.registrations, manualParticipantId);
      if (state.hasPublishedDraw && manual.fixedPairId)
        throw new HttpsError('failed-precondition', 'use o reconhecimento de duplas para esta vaga');
      const profileName = profileSnap.exists ? String(profileSnap.data().displayName || '').trim() : '';
      if (!profileName) throw new HttpsError('failed-precondition', 'complete o nome do seu perfil antes de confirmar a vaga');
      if (checked.registrations.some((item) => item.participantKind === 'account' &&
          item.participantUid === callerUid && _manualClaimActive(item))) {
        throw new HttpsError('failed-precondition', 'sua conta já ocupa outra inscrição neste torneio');
      }
      let changes;
      try { changes = _registrationClaim.claimManualParticipant(tournamentId, checked.registrations, manualParticipantId, callerUid); }
      catch (error) { throw new HttpsError('failed-precondition', error.message); }
      const claims = Array.isArray(tournament.pendingCanonicalParticipantClaims) ? tournament.pendingCanonicalParticipantClaims : [];
      const remaining = claims.filter((item) => item && item.manualParticipantId !== manualParticipantId);
      if (state.hasPublishedDraw) {
        const participantSnap = await tx.get(ref.collection(_tSplitFn.colecaoDaParte('participants')).limit(401));
        if (participantSnap.size > 400) throw new HttpsError('resource-exhausted', 'inscrições demais para o vínculo');
        const edit = { source: manual, newIdentity: { uid: callerUid }, newName: profileName,
          changes, solo: true };
        await _applyUniversalParticipantSlot(tx, ref, tournament, state, checked, edit,
          participantSnap.docs.map((doc) => ({ ref: doc.ref, data: doc.data() })),
          { callerUid, categoryId: manual.categoryId, expectedName: manual.manualDisplayName,
            pointsPolicy: 'inherit', identityClaim: true, remainingClaims: remaining });
      } else {
        _writeCanonicalRosterChanges(tx, ref, tournament, checked.registrations, changes,
          { pendingCanonicalParticipantClaims: remaining }, '', true);
      }
      tx.update(inviteRef, { consumedAt: _FV.serverTimestamp(), consumedByUid: callerUid });
      return { ok: true, outcome: changes.outcome, tournamentId };
    });
  }
);

// Um único link compartilhável por torneio. O token não é consumido por uma
// pessoa; cada vaga manual, porém, só pode ser ocupada uma vez na transação.
function _sharedClaimInput(data, withToken) {
  const tournamentId = String(data && data.tournamentId || '').trim();
  const token = String(data && data.token || '').trim();
  const sandbox = data && data.sandbox === true;
  if (!tournamentId || tournamentId.length > 180 || tournamentId.includes('/') ||
      sandbox !== tournamentId.startsWith('sb_') ||
      (withToken && !/^[a-f0-9]{64}$/.test(token))) {
    throw new HttpsError('invalid-argument', 'link de vaga inválido');
  }
  return { tournamentId, token, sandbox };
}
function _sharedClaimRef(ref) { return ref.collection('manualClaimInvites').doc('shared'); }
function _sharedClaimValid(doc, token) {
  if (!doc || !Number.isSafeInteger(doc.expiresAtMs) || doc.expiresAtMs <= Date.now() ||
      !_manualClaimTokenMatches(doc, token)) throw new HttpsError('failed-precondition', 'link expirado ou revogado');
}
function _sharedClaimGuard(state) {
  if (!state.hasPublishedDraw) return _manualClaimGuard(state, true);
  if (state.tournament.pendingDraw || state.privateDraw) {
    throw new HttpsError('failed-precondition', 'sorteio em transição; chame a organização');
  }
  if (state.hasPublishedGroups || (Array.isArray(state.tournament.groups) && state.tournament.groups.length)) {
    throw new HttpsError('failed-precondition', 'vaga em chave de grupos; chame a organização');
  }
}
async function _sharedClaimPreview(tx, db, pair, tournament, selfName) {
  const { entry, partner } = pair;
  let partnerName = String(partner.manualDisplayName || '').trim();
  if (partner.participantKind === 'account' && partner.participantUid) {
    const partnerSnap = await tx.get(db.collection('users').doc(partner.participantUid));
    partnerName = partnerSnap.exists ? String(partnerSnap.data().displayName || '').trim() : '';
  }
  return { manualParticipantId: entry.participantKind === 'manual' ? entry.manualParticipantId : null,
    name: entry.participantKind === 'manual' ? String(entry.manualDisplayName || '') : String(selfName || ''),
    partnerName: partnerName || 'Participante cadastrado(a)',
    categoryId: entry.categoryId, tournamentName: String(tournament.name || 'Torneio') };
}
exports.createTournamentClaimLink = onCall(
  { region: 'us-central1', memory: '256MiB', timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError('unauthenticated', 'login necessário');
    const { tournamentId, sandbox } = _sharedClaimInput(request.data, false);
    const db = admin.firestore(), ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tournamentId);
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAtMs = Date.now() + 14 * 24 * 60 * 60 * 1000;
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'torneio não existe');
      const raw = snap.data() || {};
      if (sandbox) await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => tx.get(sourceRef));
      else if (raw.isSandbox === true || !_isTournamentOrgCaller(raw, callerUid)) throw new HttpsError('permission-denied', 'somente a organização gera o link');
      const state = await _manualClaimReadState(tx, ref, raw);
      _sharedClaimGuard(state);
      await _loadCanonicalRosterForMutation(tx, ref, state.tournament, sandbox ? String(raw.sandboxOf) : '');
      tx.set(_sharedClaimRef(ref), { tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
        expiresAtMs, createdByUid: callerUid, createdAt: _FV.serverTimestamp() });
    });
    return { token, expiresAtMs, tournamentId, sandbox };
  }
);

exports.previewTournamentClaimLink = onCall(
  { region: 'us-central1', memory: '256MiB', timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError('unauthenticated', 'login necessário');
    const { tournamentId, token, sandbox } = _sharedClaimInput(request.data, true);
    const db = admin.firestore(), ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tournamentId);
    return db.runTransaction(async (tx) => {
      const [snap, inviteSnap, profileSnap] = await Promise.all([
        tx.get(ref), tx.get(_sharedClaimRef(ref)), tx.get(db.collection('users').doc(callerUid))
      ]);
      if (!snap.exists) throw new HttpsError('not-found', 'torneio não existe');
      const raw = snap.data() || {};
      if (sandbox && (raw.isSandbox !== true || raw.sbState !== 'ready' || raw.notificationsMuted !== true)) throw new HttpsError('not-found', 'torneio não existe');
      if (!sandbox && raw.isSandbox === true) throw new HttpsError('not-found', 'torneio não existe');
      _sharedClaimValid(inviteSnap.exists ? inviteSnap.data() : null, token);
      const state = await _manualClaimReadState(tx, ref, raw);
      _sharedClaimGuard(state);
      const checked = await _loadCanonicalRosterForMutation(tx, ref, state.tournament, sandbox ? String(raw.sandboxOf) : '');
      let existing, candidates;
      try {
        existing = _manualClaimLink.existingPair(checked.registrations, callerUid);
        candidates = existing ? [] : _manualClaimLink.suggestions(checked.registrations, profileSnap.exists && profileSnap.data().displayName);
      } catch (error) { throw new HttpsError('failed-precondition', error.message); }
      const pairPreview = existing ? await _sharedClaimPreview(tx, db, existing, state.tournament, profileSnap.exists && profileSnap.data().displayName) : null;
      const candidatePreviews = await Promise.all(candidates.map((item) => _sharedClaimPreview(tx, db, item, state.tournament)));
      return { alreadyRegistered: !!existing, pair: pairPreview,
        candidates: candidatePreviews,
        tournamentName: String(state.tournament.name || 'Torneio') };
    });
  }
);

exports.acceptTournamentClaimLink = onCall(
  { region: 'us-central1', memory: '256MiB', timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError('unauthenticated', 'login necessário');
    const { tournamentId, token, sandbox } = _sharedClaimInput(request.data, true);
    const manualParticipantId = String(request.data && request.data.manualParticipantId || '').trim();
    if (!manualParticipantId || manualParticipantId.includes('/') || manualParticipantId.length > 240) throw new HttpsError('invalid-argument', 'vaga inválida');
    const db = admin.firestore(), ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tournamentId);
    return db.runTransaction(async (tx) => {
      const [snap, inviteSnap, profileSnap] = await Promise.all([
        tx.get(ref), tx.get(_sharedClaimRef(ref)), tx.get(db.collection('users').doc(callerUid))
      ]);
      if (!snap.exists) throw new HttpsError('not-found', 'torneio não existe');
      const raw = snap.data() || {};
      if (sandbox && (raw.isSandbox !== true || raw.sbState !== 'ready' || raw.notificationsMuted !== true)) throw new HttpsError('not-found', 'torneio não existe');
      if (!sandbox && raw.isSandbox === true) throw new HttpsError('not-found', 'torneio não existe');
      _sharedClaimValid(inviteSnap.exists ? inviteSnap.data() : null, token);
      const state = await _manualClaimReadState(tx, ref, raw);
      _sharedClaimGuard(state);
      const logicalId = sandbox ? String(raw.sandboxOf) : tournamentId;
      const checked = await _loadCanonicalRosterForMutation(tx, ref, state.tournament, sandbox ? logicalId : '');
      let pair;
      try {
        if (_manualClaimLink.existingPair(checked.registrations, callerUid)) throw new Error('sua conta já ocupa uma dupla');
        const candidates = _manualClaimLink.suggestions(checked.registrations, profileSnap.exists && profileSnap.data().displayName);
        pair = candidates.find((item) => item.entry.manualParticipantId === manualParticipantId);
        if (!pair) throw new Error('vaga não corresponde mais ao seu perfil');
      } catch (error) { throw new HttpsError('failed-precondition', error.message); }
      let changes;
      try { changes = _registrationClaim.claimManualParticipant(logicalId, checked.registrations, manualParticipantId, callerUid); }
      catch (error) { throw new HttpsError('failed-precondition', error.message); }
      const target = changes.creates.concat(changes.updates).find((item) => item.participantKind === 'account' && item.participantUid === callerUid && item.fixedPairId);
      if (!target) throw new HttpsError('failed-precondition', 'dupla resultante indisponível');
      const pairPreview = await _sharedClaimPreview(tx, db, { entry: target, partner: pair.partner }, state.tournament,
        profileSnap.exists && profileSnap.data().displayName);
      let publishedPlan = null;
      let publishedAuditRef = null;
      if (state.hasPublishedDraw) {
        if (checked.registrations.filter((item) => item.participantKind === 'manual' &&
            item.manualParticipantId === manualParticipantId && _manualClaimActive(item)).length !== 1) {
          throw new HttpsError('failed-precondition', 'vaga em mais de uma categoria; chame a organização');
        }
        const auxiliary = ['standbyParticipants', 'waitlist', 'checkedIn', 'absent',
          'woHistory', 'woSubstituteFor', 'pendingCanonicalParticipantClaims'];
        if (_slotPublishedExtras(state.tournament) || auxiliary.some((key) =>
          _editCanonicalSlot.hasIdentity(state.tournament[key], { manualParticipantId }))) {
          throw new HttpsError('failed-precondition', 'vaga com classificação ou reserva; chame a organização');
        }
        publishedAuditRef = ref.collection('manualClaimAudits').doc(manualParticipantId);
        const [participantSnap, matchSnap, auditSnap] = await Promise.all([
          tx.get(ref.collection(_tSplitFn.colecaoDaParte('participants'))),
          tx.get(ref.collection(_tSplitFn.colecaoDaParte('matches'))),
          tx.get(publishedAuditRef),
        ]);
        if (auditSnap.exists) throw new HttpsError('failed-precondition', 'vaga já vinculada antes; chame a organização');
        try {
          publishedPlan = _publishedClaim.plan(manualParticipantId, pair.entry.fixedPairId,
            target.fixedPairId, callerUid,
            participantSnap.docs.map((doc) => ({ id: doc.id, data: doc.data() })),
            matchSnap.docs.map((doc) => ({ id: doc.id, data: doc.data() })));
        } catch (error) { throw new HttpsError('failed-precondition', error.message); }
      }
      if (state.privateDraw) {
        let draft;
        try { draft = _manualClaimLink.replaceDraftIdentity(state.privateDraw.draft, manualParticipantId, pair.entry.fixedPairId, target.fixedPairId, callerUid); }
        catch (error) { throw new HttpsError('failed-precondition', error.message); }
        tx.update(state.privateDrawRef, { draft, updatedAt: _FV.serverTimestamp() });
      }
      if (publishedPlan) {
        const item = publishedPlan.participants[0];
        tx.create(ref.collection(_tSplitFn.colecaoDaParte('participants')).doc(item.newId), item.data);
        tx.delete(ref.collection(_tSplitFn.colecaoDaParte('participants')).doc(item.id));
        publishedPlan.matches.forEach((match) => {
          tx.set(ref.collection(_tSplitFn.colecaoDaParte('matches')).doc(match.id), match.data);
        });
        if (publishedPlan.matches.length) tx.update(ref, { _phaseReadCertificate: _FV.delete() });
        tx.create(publishedAuditRef, {
          manualParticipantId, claimedByUid: callerUid, oldPairId: pair.entry.fixedPairId,
          newPairId: target.fixedPairId, oldParticipantDocId: item.id,
          newParticipantDocId: item.newId,
          matchIds: publishedPlan.matches.map((match) => match.id),
          claimedAt: _FV.serverTimestamp(),
        });
      }
      _writeCanonicalRosterChanges(tx, ref, state.tournament, checked.registrations, changes, null, sandbox ? logicalId : '');
      return { ok: true, pair: pairPreview };
    });
  }
);

// Torneios encerrados podem ter vagas digitadas sem conta. A sugestão vem do
// índice de nome, mas só a própria conta autenticada pode confirmar. Nem a
// consulta nem o login alteram resultados ou atribuem UID automaticamente.
exports.listMyHistoricalAthleteClaims = onCall(
  { region: 'us-central1', memory: '256MiB', timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'login necessário');
    const db = admin.firestore();
    const profileSnap = await db.collection('users').doc(uid).get();
    const profile = profileSnap.exists ? profileSnap.data() || {} : {};
    if (profile.mergedInto) return { candidates: [] };
    const key = _historicalAthleteClaim.nameKey(profile.displayName);
    if (!key) return { candidates: [] };
    const authUser = await admin.auth().getUser(uid);
    const creationTimeMs = Date.parse(authUser.metadata && authUser.metadata.creationTime || '');
    if (!Number.isFinite(creationTimeMs)) return { candidates: [] };
    const found = await db.collectionGroup('registrations').where('manualNameKey', '==', key).limit(100).get();
    if (found.size === 100) throw new HttpsError('resource-exhausted', 'muitas vagas com o mesmo nome; peça conferência à organização');
    const byTournament = new Map();
    for (const doc of found.docs) {
      const parts = doc.ref.path.split('/');
      if (parts.length !== 4 || parts[0] !== 'tournaments' || parts[2] !== 'registrations') continue;
      const item = doc.data() || {};
      if (item.participantKind !== 'manual' ||
          _historicalAthleteClaim.nameKey(item.manualDisplayName) !== key) continue;
      const group = byTournament.get(parts[1]) || [];
      group.push(item);
      byTournament.set(parts[1], group);
    }
    const candidates = [];
    await Promise.all([...byTournament].map(async ([tournamentId, entries]) => {
      // Duas vagas do mesmo nome exigem revisão humana. Nunca escolher a primeira.
      if (entries.length !== 1 || !_historicalAthleteClaim.activeManual(entries[0])) return;
      const root = await db.collection('tournaments').doc(tournamentId).get();
      const t = root.exists ? root.data() || {} : {};
      if (t.isSandbox === true || !(t.status === 'finished' || t._finished === true) ||
          !_historicalAthleteClaim.accountPredatesTournament(creationTimeMs, t)) return;
      candidates.push({ tournamentId, tournamentName: String(t.name || 'Torneio'),
        manualParticipantId: entries[0].manualParticipantId,
        athleteName: String(entries[0].manualDisplayName || '').trim(),
        categoryId: entries[0].categoryId });
    }));
    candidates.sort((a, b) => a.tournamentName.localeCompare(b.tournamentName) ||
      a.athleteName.localeCompare(b.athleteName));
    return { candidates };
  }
);

exports.acceptHistoricalAthleteClaim = onCall(
  { region: 'us-central1', memory: '512MiB', timeoutSeconds: 120, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'login necessário');
    if (!_CANONICAL_REGISTRATION_MUTATIONS_READY) {
      throw new HttpsError('failed-precondition', 'inscrições canônicas indisponíveis');
    }
    const authUser = await admin.auth().getUser(uid);
    const creationTimeMs = Date.parse(authUser.metadata && authUser.metadata.creationTime || '');
    if (!Number.isFinite(creationTimeMs)) {
      throw new HttpsError('failed-precondition', 'data de criação da conta indisponível');
    }
    const tournamentId = String(request.data && request.data.tournamentId || '').trim();
    const manualId = String(request.data && request.data.manualParticipantId || '').trim();
    if (!tournamentId || tournamentId.length > 180 || tournamentId.includes('/') ||
        !manualId || manualId.length > 240 || manualId.includes('/')) {
      throw new HttpsError('invalid-argument', 'vaga inválida');
    }
    const db = admin.firestore();
    const ref = db.collection('tournaments').doc(tournamentId);
    const auditRef = ref.collection('historicalAthleteClaims').doc(manualId);
    return db.runTransaction(async (tx) => {
      const [rootSnap, profileSnap, auditSnap] = await Promise.all([
        tx.get(ref), tx.get(db.collection('users').doc(uid)), tx.get(auditRef),
      ]);
      if (!rootSnap.exists) throw new HttpsError('not-found', 'torneio indisponível');
      const t = rootSnap.data() || {};
      if (t.isSandbox === true || !(t.status === 'finished' || t._finished === true)) {
        throw new HttpsError('failed-precondition', 'vínculo histórico exige torneio encerrado');
      }
      if (auditSnap.exists) {
        if (auditSnap.data().claimedByUid === uid) return { ok: true, alreadyClaimed: true };
        throw new HttpsError('already-exists', 'esta vaga já foi vinculada');
      }
      const profile = profileSnap.exists ? profileSnap.data() || {} : {};
      if (profile.mergedInto || !_historicalAthleteClaim.nameKey(profile.displayName)) {
        throw new HttpsError('failed-precondition', 'complete seu nome de perfil antes de vincular a vaga');
      }
      if (!_historicalAthleteClaim.accountPredatesTournament(creationTimeMs, t)) {
        throw new HttpsError('failed-precondition', 'vínculo automático disponível para contas anteriores ao torneio');
      }
      const claimRef = _nameUnique.displayNameClaimRef(db, profile.displayName);
      const claimSnap = claimRef ? await tx.get(claimRef) : null;
      if (claimSnap && claimSnap.exists &&
          (claimSnap.data().state === 'conflict' || claimSnap.data().uid !== uid)) {
        throw new HttpsError('failed-precondition', 'nome do perfil exige conferência');
      }
      const [checked, matchSnap, participantSnap] = await Promise.all([
        _loadCanonicalRosterForMutation(tx, ref, t),
        tx.get(ref.collection(_tSplitFn.colecaoDaParte('matches'))),
        tx.get(ref.collection(_tSplitFn.colecaoDaParte('participants'))),
      ]);
      const otherUids = [...new Set(checked.registrations
        .filter((item) => item.participantKind === 'account' && item.participantUid && item.participantUid !== uid)
        .map((item) => item.participantUid))];
      const accountSnaps = await Promise.all(otherUids.map((otherUid) => tx.get(db.collection('users').doc(otherUid))));
      const accountProfiles = Object.fromEntries(otherUids.map((otherUid, index) =>
        [otherUid, accountSnaps[index].exists ? accountSnaps[index].data() || {} : null]));
      const participantSlots = participantSnap.docs.flatMap((doc) =>
        _registrationCore.legacySlots(Object.prototype.hasOwnProperty.call(doc.data() || {}, 'item')
          ? doc.data().item : doc.data()));
      let manual, changes, matchPatches, mirrorPlan;
      try {
        manual = _historicalAthleteClaim.uniqueManual(checked.registrations, profile.displayName, manualId);
        _historicalAthleteClaim.assertNoAccountHomonym(
          checked.registrations, participantSlots, accountProfiles, profile.displayName, uid);
        if (manual.manualNameKey !== _historicalAthleteClaim.nameKey(profile.displayName)) {
          throw new Error('vaga sem índice histórico validado');
        }
        changes = _registrationClaim.claimManualParticipant(tournamentId, checked.registrations, manualId, uid);
        if (participantSnap.empty === true) {
          if (!Array.isArray(t.participants) || t.participants.length !== 0) {
            throw new Error('espelho da vaga ausente com elenco inline divergente');
          }
          mirrorPlan = null;
        } else {
          mirrorPlan = _historicalAthleteClaim.planParticipantMirror(
            participantSnap.docs.map((doc) => ({ id: doc.id, data: doc.data() })),
            tournamentId, manualId, manual.manualDisplayName, uid);
        }
        matchPatches = _historicalAthleteClaim.planMatches(
          matchSnap.docs.map((doc) => ({ id: doc.id, data: doc.data() })), manual.manualDisplayName, uid);
      } catch (error) { throw new HttpsError('failed-precondition', error.message); }
      const mirrorCollection = ref.collection(_tSplitFn.colecaoDaParte('participants'));
      if (mirrorPlan) {
        if (mirrorPlan.newId !== mirrorPlan.oldId) {
          tx.create(mirrorCollection.doc(mirrorPlan.newId), mirrorPlan.after);
          tx.delete(mirrorCollection.doc(mirrorPlan.oldId));
        } else if (mirrorPlan.wrapped) {
          tx.update(mirrorCollection.doc(mirrorPlan.oldId), { item: mirrorPlan.after.item });
        } else {
          tx.set(mirrorCollection.doc(mirrorPlan.oldId), mirrorPlan.after);
        }
      }
      matchPatches.forEach((item) => tx.update(
        ref.collection(_tSplitFn.colecaoDaParte('matches')).doc(item.id), item.patch));
      _writeCanonicalRosterChanges(tx, ref, t, checked.registrations, changes,
        { _phaseReadCertificate: _FV.delete() });
      const beforeUidSlots = {};
      matchSnap.docs.forEach((doc) => {
        if (!matchPatches.some((item) => item.id === doc.id)) return;
        const data = doc.data() || {}, game = data.jogo || {};
        beforeUidSlots[doc.id] = {
          playerUids: data.playerUids || null,
          team1Uids: game.team1Uids || null,
          team2Uids: game.team2Uids || null,
          team1Obj: game.team1Obj || null,
          team2Obj: game.team2Obj || null,
          p1Uid: game.p1Uid || null,
          p2Uid: game.p2Uid || null,
          historicalClaimUids: game.historicalClaimUids || null,
        };
      });
      tx.create(auditRef, { manualParticipantId: manualId, manualRegistrationId: manual.registrationId,
        claimedByUid: uid, claimedName: manual.manualDisplayName,
        mirrorAbsent: !mirrorPlan,
        participantMirrorBeforeId: mirrorPlan ? mirrorPlan.oldId : null,
        participantMirrorAfterId: mirrorPlan ? mirrorPlan.newId : null,
        participantMirrorBefore: mirrorPlan ? mirrorPlan.before : null,
        matchIds: matchPatches.map((item) => item.id), beforeUidSlots,
        claimedAt: _FV.serverTimestamp() });
      return { ok: true, linkedMatches: matchPatches.length };
    });
  }
);

// Lê sempre a fotografia atual, dentro da mesma transação que consulta o
// espelho dividido e os documentos canônicos já existentes. Esta é a única
// fonte de prévias unitárias e em lote: não aceita elenco do navegador e nunca
// cria `registrations`.
async function _previewCanonicalRegistrationMigrationForOrganizer(db, callerUid, tournamentId) {
  const ref = db.collection("tournaments").doc(tournamentId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
    const rawTournament = snap.data() || {};
    if (!_isTournamentOrgCaller(rawTournament, callerUid)) {
      throw new HttpsError("permission-denied", "só a organização consulta a prévia de migração");
    }
    if (_registrationMigration.migrationRoute(rawTournament) === "already_canonical") {
      const receipt = rawTournament.canonicalRegistrationMigration;
      return { status: "already_canonical", tournamentId,
        fingerprint: receipt.fingerprint, registrationCount: receipt.registrationCount };
    }
    const tournament = await _splitParts.hidratar(tx, ref, rawTournament, ["participants"]);
    // A prévia usa os IDs físicos da coleção dividida. É proibido derivar a
    // identidade de convidado da posição do array ou do nome exibido.
    const records = await _splitParts.lerRegistrosDaParte(tx, ref, "participants");
    let categories;
    try { categories = _legacyCategoryDefinitions.resolve(tournament, records); }
    catch (error) { throw new HttpsError("failed-precondition", error.message); }
    const report = _registrationCore.projectLegacyRoster(tournamentId, records, categories.categoryIdForLegacyLabel, categories.defaultCategoryId);
    // Query explícita, sem teto artificial: a prévia precisa enxergar o
    // conjunto canônico completo para nunca declarar uma migração segura com
    // registros divergentes fora de uma primeira página.
    const existingSnap = await tx.get(
      ref.collection("registrations").orderBy(admin.firestore.FieldPath.documentId())
    );
    const existingById = Object.fromEntries(existingSnap.docs.map((doc) => [doc.id, doc.data() || {}]));
    let decision;
    try { decision = _registrationMigration.decideMaterialization(tournamentId, report, existingById); }
    catch (error) { throw new HttpsError("failed-precondition", error.message); }
    const updateTime = snap.updateTime && typeof snap.updateTime.toDate === "function"
      ? snap.updateTime.toDate().toISOString() : new Date().toISOString();
    return {
      tournamentId,
      generatedAt: new Date().toISOString(),
      updateTime,
      registrations: report.registrations,
      formedPairs: report.formedPairs,
      conflicts: report.conflicts,
      unsupported: report.unsupported,
      divergent: decision.conflicts,
      unexpectedExisting: decision.unexpectedExisting,
      historicalExisting: decision.historicalExisting,
      reconciliationCandidates: decision.reconciliationCandidates,
      fingerprint: report.fingerprint,
      categoryDefinitionMaterialization: { source: categories.source, shouldPersist: categories.shouldPersist, definitions: categories.definitions },
      summary: {
        registrations: report.registrations.length,
        formedPairs: report.formedPairs.length,
        conflicts: report.conflicts.length,
        unsupported: report.unsupported.length,
        divergent: decision.conflicts.length,
        unexpectedExisting: decision.unexpectedExisting.length,
        historicalExisting: decision.historicalExisting.length,
        reconciliationCandidates: decision.reconciliationCandidates.length,
        creates: decision.creates.length,
        already: decision.already.length,
      },
    };
  });
}

// Prévia da migração I1: lê o elenco fresco e devolve somente o censo que
// antecede uma conversão explícita. Não cria `registrations` nem altera
// projeções legadas.
exports.previewCanonicalRegistrationMigration = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const tournamentId = String((request.data && request.data.tournamentId) || "").trim();
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId é obrigatório");
    return _previewCanonicalRegistrationMigrationForOrganizer(admin.firestore(), callerUid, tournamentId);
  }
);

/* Prévia administrativa curta para conversões coerentes. O manifesto é um
 * recibo auditável da fotografia conferida, não uma autorização por si só: a
 * aplicação relê cada torneio em transação e exige o fingerprint de novo. */
exports.previewCanonicalRegistrationMigrationBatch = onCall(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 180, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const ids = Array.isArray(request.data && request.data.tournamentIds)
      ? request.data.tournamentIds.map((id) => String(id || "").trim()) : [];
    if (!ids.length || ids.length > 10 || ids.some((id) => !id) || new Set(ids).size !== ids.length) {
      throw new HttpsError("invalid-argument", "a prévia em lote exige de 1 a 10 torneios distintos");
    }
    const reports = await Promise.all(ids.map((id) =>
      _previewCanonicalRegistrationMigrationForOrganizer(admin.firestore(), callerUid, id)
    ));
    const legacyReports = reports.filter((item) => item.status !== "already_canonical");
    const ignored = reports.filter((item) => item.status === "already_canonical").map((item) => item.tournamentId);
    if (!legacyReports.length) {
      return { generatedAt: new Date().toISOString(), reports: [], ignored, ready: false, reason: "already_canonical" };
    }
    const unsafe = legacyReports.filter((item) => item.summary.conflicts || item.summary.unsupported || item.summary.divergent || item.summary.unexpectedExisting);
    if (unsafe.length) {
      return { generatedAt: new Date().toISOString(), reports: legacyReports, ignored, ready: false, reason: "exceptions" };
    }
    let plan, planned;
    try {
      plan = _registrationBatchPlan.planFromMigrationPreviews(legacyReports, new Date().toISOString());
      planned = _registrationBatchApply.batchRequestFromPlan(plan, { batchSize: legacyReports.length });
    } catch (error) { throw new HttpsError("failed-precondition", error.message); }
    return { generatedAt: new Date().toISOString(), reports: legacyReports, ignored, ready: true, plan, batch: planned.batch, request: planned.request };
  }
);

// Materializa exclusivamente a prévia que o próprio servidor acabou de poder
// calcular. O fingerprint protege contra elenco/categoria alterados entre a
// conferência humana e o clique; conflito nunca é sobrescrito. A migração não
// toca participants, placares, chaves nem pares legados — estes continuam sendo
// a projeção de jogo enquanto o leitor canônico é introduzido gradualmente.
async function _applyCanonicalRegistrationMigrationForOrganizer(db, callerUid, tournamentId, expectedFingerprint, plannedCounts) {
  if (!_CANONICAL_REGISTRATION_MUTATIONS_READY) {
    throw new HttpsError(
      "failed-precondition",
      "a conversão de inscrições ainda não está disponível: as operações canônicas de elenco não foram concluídas"
    );
  }
  const ref = db.collection("tournaments").doc(tournamentId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
    const rawTournament = snap.data() || {};
    _assertNoRehearsalEnrollment(rawTournament);
    if (!_isTournamentOrgCaller(rawTournament, callerUid)) {
      throw new HttpsError("permission-denied", "só a organização migra inscrições");
    }
    const route = _registrationMigration.migrationRoute(rawTournament, expectedFingerprint);
    if (route === "canonical_divergent") {
      throw new HttpsError("failed-precondition", "o torneio já usa inscrições canônicas com outro recibo");
    }
    if (route === "already_migrated") {
      const receipt = rawTournament.canonicalRegistrationMigration;
      const physicalCount = receipt.registrationCount;
      if (!Number.isInteger(physicalCount) || physicalCount < 0 ||
          (plannedCounts && physicalCount !== plannedCounts.registrations + plannedCounts.historicalExisting)) {
        throw new HttpsError("failed-precondition", "a contagem canônica mudou; gere uma nova prévia");
      }
      // O leitor já traduz erros de validação. Falhas transitórias de tx.get
      // precisam subir intactas para o Firestore repetir a transação.
      await _loadCanonicalRosterForMutation(tx, ref, rawTournament);
      return { outcome: "already_migrated", created: 0, already: physicalCount,
        registrations: plannedCounts ? plannedCounts.registrations : physicalCount,
        formedPairs: receipt.fixedPairCount || 0, fingerprint: receipt.fingerprint };
    }
    const tournament = await _splitParts.hidratar(tx, ref, rawTournament, ["participants"]);
    const records = await _splitParts.lerRegistrosDaParte(tx, ref, "participants");
    let categories;
    try { categories = _legacyCategoryDefinitions.resolve(tournament, records); }
    catch (error) { throw new HttpsError("failed-precondition", error.message); }
    const report = _registrationCore.projectLegacyRoster(tournamentId, records, categories.categoryIdForLegacyLabel, categories.defaultCategoryId);
    if (report.fingerprint !== expectedFingerprint) {
      throw new HttpsError("failed-precondition", "o elenco mudou; gere uma nova prévia antes de migrar");
    }
    // A aplicação relê exatamente a mesma coleção completa da prévia; nunca
    // trunca o elenco por uma estimativa de tamanho antes de decidir criar.
    const existingSnap = await tx.get(
      ref.collection("registrations").orderBy(admin.firestore.FieldPath.documentId())
    );
    const existingById = Object.fromEntries(existingSnap.docs.map((doc) => [doc.id, doc.data() || {}]));
    let decision;
    try { decision = _registrationMigration.decideMaterialization(tournamentId, report, existingById); }
    catch (error) { throw new HttpsError("failed-precondition", error.message); }
    if (decision.conflicts.length || decision.unexpectedExisting.length) {
      throw new HttpsError("failed-precondition", "há inscrições canônicas divergentes; a migração não sobrescreve dados");
    }
    if (plannedCounts && decision.desired.length + decision.historicalExisting.length !==
        plannedCounts.registrations + plannedCounts.historicalExisting) {
      throw new HttpsError("failed-precondition", "a contagem do elenco mudou; gere uma nova prévia");
    }
    decision.creates.forEach((document) => {
      tx.create(ref.collection("registrations").doc(document.registrationId), Object.assign({}, document, {
        ...(document.participantKind === 'manual' ? { manualNameKey: _historicalAthleteClaim.nameKey(document.manualDisplayName) } : {}),
        createdAt: _FV.serverTimestamp(),
        updatedAt: _FV.serverTimestamp(),
      }));
    });
    tx.set(ref, {
      ...(categories.shouldPersist ? { categoryDefinitions: categories.definitions, canonicalCategoryDefinitionMigration: { source: categories.source, appliedBy: callerUid, appliedAt: _FV.serverTimestamp() } } : {}),
      canonicalRegistrationMigration: {
        fingerprint: report.fingerprint,
        registrationCount: decision.desired.length + decision.historicalExisting.length,
        fixedPairCount: report.formedPairs.length,
        appliedBy: callerUid,
        appliedAt: _FV.serverTimestamp(),
      },
      updatedAt: _FV.serverTimestamp(),
    }, { merge: true });
    return {
      outcome: decision.creates.length ? "migrated" : "already_migrated",
      created: decision.creates.length,
      already: decision.already.length,
      registrations: decision.desired.length,
      formedPairs: report.formedPairs.length,
      fingerprint: report.fingerprint,
    };
  });
}

exports.applyCanonicalRegistrationMigration = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const expectedFingerprint = String(data.fingerprint || "").trim();
    if (!tournamentId || !expectedFingerprint) {
      throw new HttpsError("invalid-argument", "tournamentId e fingerprint são obrigatórios");
    }
    const db = admin.firestore();
    return _applyCanonicalRegistrationMigrationForOrganizer(db, callerUid, tournamentId, expectedFingerprint);
  }
);

/* Reconcilia uma única cicatriz conhecida de uma importação inicial: documentos
 * `__uncategorized__` confirmados que coexistem com a inscrição tipada da mesma
 * pessoa. A operação não apaga nada: aposenta somente a cópia inequivocamente
 * substituída, preserva o documento e faz o recibo voltar a contar a coleção
 * física inteira. Toda outra sobra continua falhando fechada. */
async function _reconcileLegacyCanonicalRegistrationProjectionForOrganizer(db, callerUid, tournamentId, expectedFingerprint) {
  const ref = db.collection("tournaments").doc(tournamentId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
    const tournament = await _splitParts.hidratar(tx, ref, snap.data() || {}, ["participants"]);
    _assertNoRehearsalEnrollment(tournament);
    if (!_isTournamentOrgCaller(tournament, callerUid)) {
      throw new HttpsError("permission-denied", "só a organização reconcilia inscrições");
    }
    if (_hasCanonicalTournamentDraw(tournament)) {
      throw new HttpsError("failed-precondition", "reconciliação de categoria só é permitida antes do sorteio");
    }
    const currentMigration = tournament.canonicalRegistrationMigration || {};
    if (!String(currentMigration.fingerprint || "").trim()) {
      throw new HttpsError("failed-precondition", "torneio ainda não usa inscrições canônicas");
    }
    const records = await _splitParts.lerRegistrosDaParte(tx, ref, "participants");
    let categories;
    try { categories = _legacyCategoryDefinitions.resolve(tournament, records); }
    catch (error) { throw new HttpsError("failed-precondition", error.message); }
    const report = _registrationCore.projectLegacyRoster(tournamentId, records, categories.categoryIdForLegacyLabel, categories.defaultCategoryId);
    if (report.fingerprint !== expectedFingerprint) {
      throw new HttpsError("failed-precondition", "o elenco mudou; gere uma nova prévia antes de reconciliar");
    }
    const existingSnap = await tx.get(ref.collection("registrations").orderBy(admin.firestore.FieldPath.documentId()));
    const existingById = Object.fromEntries(existingSnap.docs.map((doc) => [doc.id, doc.data() || {}]));
    let decision;
    try { decision = _registrationMigration.decideMaterialization(tournamentId, report, existingById); }
    catch (error) { throw new HttpsError("failed-precondition", error.message); }
    if (decision.conflicts.length) {
      throw new HttpsError("failed-precondition", "há inscrições canônicas divergentes; a reconciliação não sobrescreve dados");
    }
    const candidateIds = new Set(decision.reconciliationCandidates.map((item) => item.registrationId));
    if (decision.unexpectedExisting.length !== candidateIds.size || decision.unexpectedExisting.some((id) => !candidateIds.has(id))) {
      throw new HttpsError("failed-precondition", "há documentos canônicos fora da projeção que não podem ser reconciliados automaticamente");
    }
    decision.reconciliationCandidates.forEach((item) => {
      tx.update(ref.collection("registrations").doc(item.registrationId), {
        status: "withdrawn",
        validationState: "superseded_legacy_category_projection",
        withdrawnReason: "category_projection_superseded",
        supersededByRegistrationId: item.supersededByRegistrationId,
        fixedPairId: null,
        updatedAt: _FV.serverTimestamp(),
      });
    });
    tx.update(ref, {
      canonicalRegistrationMigration: Object.assign({}, currentMigration, {
        fingerprint: report.fingerprint,
        registrationCount: Object.keys(existingById).length,
        reconciledLegacyCategoryProjectionAt: _FV.serverTimestamp(),
        reconciledLegacyCategoryProjectionBy: callerUid,
      }),
      updatedAt: _FV.serverTimestamp(),
    });
    return {
      outcome: decision.reconciliationCandidates.length ? "reconciled" : "already_reconciled",
      retired: decision.reconciliationCandidates.length,
      registrations: Object.keys(existingById).length,
      fingerprint: report.fingerprint,
    };
  });
}

exports.reconcileLegacyCanonicalRegistrationProjection = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const expectedFingerprint = String(data.fingerprint || "").trim();
    if (!tournamentId || !expectedFingerprint) {
      throw new HttpsError("invalid-argument", "tournamentId e fingerprint são obrigatórios");
    }
    return _reconcileLegacyCanonicalRegistrationProjectionForOrganizer(admin.firestore(), callerUid, tournamentId, expectedFingerprint);
  }
);

/* Lote administrativo limitado: não aceita um elenco do cliente, não ignora
 * autorização por UID e não transforma falha de um torneio em escrita parcial
 * dentro dele. Cada item chama exatamente a mesma transação da conversão
 * unitária; o resultado sempre devolve recibo por item para retomada segura. */
exports.applyCanonicalRegistrationMigrationBatch = onCall(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 540, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const manifestFingerprint = String(data.manifestFingerprint || "").trim();
    const requestFingerprint = String(data.requestFingerprint || "").trim();
    let planned;
    try {
      const plan = _registrationBatchPlan.verifyPlan(data.plan);
      planned = _registrationBatchApply.batchRequestFromPlan(plan, {
        batchSize: Number(data.batchSize || 0),
        afterTournamentId: String(data.afterTournamentId || "")
      });
    } catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const batch = planned.batch;
    const expectedRequest = planned.request;
    if (!manifestFingerprint || !requestFingerprint || !batch.items.length ||
        manifestFingerprint !== expectedRequest.manifestFingerprint || requestFingerprint !== expectedRequest.requestFingerprint) {
      throw new HttpsError("failed-precondition", "a requisição não confere com a prévia em lote");
    }
    const items = expectedRequest.items;
    const db = admin.firestore();
    const results = [];
    for (const item of items) {
      try {
        const result = await _applyCanonicalRegistrationMigrationForOrganizer(db, callerUid, item.tournamentId, item.fingerprint, {
          registrations: item.registrations, historicalExisting: item.historicalExisting,
        });
        results.push(Object.assign({ tournamentId: item.tournamentId }, result));
      } catch (error) {
        // Não reinterpreta o erro nem tenta um caminho legado. O recibo mantém
        // o fingerprint planejado para que o operador saiba exatamente o que
        // foi bloqueado e possa gerar uma nova prévia apenas desse torneio.
        results.push({
          tournamentId: item.tournamentId,
          fingerprint: item.fingerprint,
          outcome: "blocked",
          registrations: null,
          code: error && error.code || "internal",
          message: error && error.message || "migração bloqueada",
        });
      }
    }
    return { manifestFingerprint, requestFingerprint, results };
  }
);

// Configuração tipada das categorias. O rótulo combinado continua sendo um
// espelho para as telas existentes, sem substituir IDs de inscrições. Depois
// do primeiro sorteio, trocar a definição mudaria a elegibilidade da chave.
function _categoryDefinitionsCanChange(tournament) {
  if (!tournament) return false;
  if (Number(tournament._phaseMaterialized || 0) > 0 || Number(tournament.currentPhaseIndex || 0) > 0) return false;
  if (tournament.phaseStartedAt) return false;
  return ![
    tournament.matches, tournament.rounds, tournament.groups,
    tournament.phaseRounds
  ].some((value) => Array.isArray(value) ? value.length > 0 : (value && typeof value === 'object' && Object.keys(value).length > 0));
}

// Os torneios divididos mantêm arrays vazios no documento pai. Conferir só
// esses arrays permitiria reclassificar depois de a chave existir em subcoleção.
// Todas as leituras deste helper antecedem qualquer escrita na transação.
async function _temPartesDeJogo(tx, ref, tournament) {
  const counts = tournament && tournament._nPartes || {};
  if (Number(tournament && tournament._nJogos || 0) > 0 ||
      Number(tournament && tournament._nGrupos || 0) > 0 ||
      ['matches', 'grupos', 'woClaims'].some((part) => Number(counts[part] || 0) > 0)) return true;
  for (const part of ['matches', 'grupos', 'woClaims']) {
    const snap = await tx.get(ref.collection(_tSplitFn.colecaoDaParte(part)).limit(1));
    if (snap.empty === false || (Array.isArray(snap.docs) && snap.docs.length > 0)) return true;
  }
  return false;
}

exports.setTournamentCategoryDefinitions = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId é obrigatório");
    let definitions;
    try { definitions = _categoryEligibility.normalizeCategoryDefinitions(data.definitions); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const rigor = String(data.rigor || "casual");
    if (!_categoryEligibility.RIGORS.has(rigor)) throw new HttpsError("invalid-argument", "rigor inválido");

    const db = admin.firestore();
    const ref = db.collection("tournaments").doc(tournamentId);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const tournament = snap.data() || {};
      _assertNoRehearsalEnrollment(tournament);
      if (!_isTournamentOrgCaller(tournament, callerUid)) {
        throw new HttpsError("permission-denied", "só a organização configura categorias");
      }
      if (!_categoryDefinitionsCanChange(tournament)) {
        throw new HttpsError("failed-precondition", "categorias só podem mudar antes do primeiro sorteio");
      }
      if (await _temPartesDeJogo(tx, ref, tournament)) {
        throw new HttpsError('failed-precondition', 'categorias só podem mudar antes do primeiro sorteio');
      }
      const migration = tournament.canonicalRegistrationMigration || {};
      const nextLabels = new Set(definitions.map((def) => def.label));
      const nextIds = new Set(definitions.map((def) => def.id));
      const removed = new Set((Array.isArray(tournament.categoryDefinitions) ? tournament.categoryDefinitions : [])
        .map((def) => def && def.id).filter((id) => id && !nextIds.has(id)));
      const reservationsAfter = removed.size && Array.isArray(tournament.placeholderReservations)
        ? tournament.placeholderReservations.map((entry) => entry && removed.has(entry.categoryId)
          ? { ...entry, categoryId:'__uncategorized__' } : entry)
        : null;
      const obsoleteLabels = (Array.isArray(tournament.categoryDefinitions) ? tournament.categoryDefinitions : [])
        .map((def) => def && def.label).filter((label) => label && !nextLabels.has(label));
      const categoryPrices = tournament.registrationSettings?.pricing;
      if (obsoleteLabels.some((label) =>
        (categoryPrices?.mode === 'category' && Object.prototype.hasOwnProperty.call(categoryPrices.centsByCategory || {}, label))
        || Object.prototype.hasOwnProperty.call(tournament.maxParticipantsByCategory || {}, label))) {
        throw new HttpsError('failed-precondition', 'Remova primeiro o preço ou o limite de vagas da categoria renomeada ou excluída.');
      }
      if (migration.fingerprint) {
        const checked = await _loadCanonicalRosterForMutation(tx, ref, tournament, '');
        if (removed.size) {
          let changes;
          try { changes = require('./category-removal-core').plan(tournamentId, checked.registrations, [...removed]); }
          catch (error) { throw new HttpsError('failed-precondition', error.message); }
          if (changes.updates.length || changes.creates.length) {
            _writeCanonicalRosterChanges(tx, ref, tournament, checked.registrations, changes, {
              categoryDefinitions:definitions,
              combinedCategories:definitions.map((def) => def.label),
              enrollmentRigor:rigor,
              ...(reservationsAfter ? { placeholderReservations:reservationsAfter } : {}),
            });
            return { ok:true, categoryDefinitions:definitions, enrollmentRigor:rigor,
              uncategorized:changes.uncategorizedPeople };
          }
        }
      }
      tx.update(ref, {
        categoryDefinitions: definitions,
        combinedCategories: definitions.map((def) => def.label),
        enrollmentRigor: rigor,
        ...(reservationsAfter ? { placeholderReservations:reservationsAfter } : {}),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { ok: true, categoryDefinitions: definitions, enrollmentRigor: rigor };
    });
  }
);

// Registro canônico de inscrição por UID e categoria. Esta porta é deliberadamente
// separada de enrollParticipant: o roster legado é uma projeção polimórfica e não
// suporta categorias paralelas sem ambiguidade. Até a migração-piloto autorizada,
// só torneios novos, ainda sem elenco ou sorteio legado, entram aqui.
function _canonicalRegistrationCanStart(tournament) {
  if (!_categoryDefinitionsCanChange(tournament)) return false;
  return !['participants', 'standbyParticipants', 'waitlist'].some((key) => {
    const value = tournament && tournament[key];
    return Array.isArray(value) ? value.length > 0 : (value && typeof value === 'object' && Object.keys(value).length > 0);
  });
}

exports.requestCanonicalRegistration = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const categoryIds = Array.isArray(data.categoryIds) ? data.categoryIds.map(String) : [];
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId é obrigatório");

    const db = admin.firestore();
    const tournamentRef = db.collection("tournaments").doc(tournamentId);
    const profileRef = db.collection("users").doc(callerUid);
    return await db.runTransaction(async (tx) => {
      // A inscrição não pode atravessar uma exclusão/fusão que adquiriu a
      // trava depois de a chamada chegar. A leitura fica na MESMA transação
      // do create; se o lifecycle mudar, o Firestore repete e recusa.
      try { await _amizadeLock.exigirAtivos(tx, db, [callerUid], Date.now()); }
      catch (error) { throw new HttpsError("aborted", error.message); }
      const tournamentSnap = await tx.get(tournamentRef);
      if (!tournamentSnap.exists) throw new HttpsError("not-found", "torneio não existe");
      const tournament = tournamentSnap.data() || {};
      _assertNoRehearsalEnrollment(tournament);
      if (tournament.canonicalRegistrationMigration && tournament.canonicalRegistrationMigration.fingerprint) {
        throw new HttpsError("failed-precondition", "torneio já usa inscrições canônicas; use a porta de inscrição normal");
      }
      if (!_canonicalRegistrationCanStart(tournament)) {
        throw new HttpsError("failed-precondition", "registro canônico exige torneio novo e ainda não sorteado");
      }
      // A porta canônica usa a mesma janela temporal da inscrição consolidada,
      // mas não cai no caminho legado (participants/espera). Assim, um prazo,
      // encerramento ou conclusão nunca pode ser contornado por esta nova
      // subcoleção privada.
      const enrollmentWindow = _enrollCore.enrollmentOpen(tournament, Date.now());
      if (!enrollmentWindow.open) {
        return {
          outcome: "closed",
          reasons: [enrollmentWindow.notOpenYet ? "registration_not_open_yet" : (enrollmentWindow.deadlinePassed ? "registration_deadline_passed" : "registration_closed")],
        };
      }
      let definitions;
      try { definitions = _legacyCategoryDefinitions.normalizePersistedDefinitions(tournament.categoryDefinitions); }
      catch (_) { throw new HttpsError("failed-precondition", "torneio sem categorias tipadas válidas"); }

      // Esta é a porta inaugural: antes de criar o recibo, qualquer documento
      // físico já existente é corrupção/uma tentativa antiga incompleta, não
      // um estado que possamos mesclar silenciosamente.
      const reads = await Promise.all([
        tx.get(profileRef),
        tx.get(tournamentRef.collection("registrations").limit(1))
      ]);
      const profile = reads[0].exists ? (reads[0].data() || {}) : {};
      if (!reads[1].empty) {
        throw new HttpsError("failed-precondition", "há registros canônicos sem recibo; a abertura foi interrompida");
      }
      let decision;
      try {
        const inauguralTournament = Object.assign({ id: tournamentId }, tournament, {
          canonicalRegistrationMigration: {
            fingerprint: "native:" + tournamentId,
            registrationCount: 0,
            source: "native",
            appliedBy: callerUid,
          }
        });
        decision = _canonicalEnrollment.decide({
          tournament: inauguralTournament,
          registrations: [],
          participant: { uid: callerUid, categoryIds: categoryIds },
          profile: profile,
          nowMs: Date.now(),
        });
      } catch (error) { throw new HttpsError("invalid-argument", error.message); }
      if (decision.outcome === "rejected" || decision.outcome === "conflict") {
        return { outcome: decision.outcome, reasons: decision.reasons || [] };
      }
      const enrollment = decision.enrollment;
      let next;
      try {
        next = _canonicalRegistrationBoundary.applyCreates(
          Object.assign({ id: tournamentId }, tournament, {
            canonicalRegistrationMigration: {
              fingerprint: "native:" + tournamentId,
              registrationCount: 0,
              source: "native",
              appliedBy: callerUid,
            }
          }),
          [], enrollment.creates
        );
      } catch (error) { throw new HttpsError("failed-precondition", error.message); }
      enrollment.creates.forEach((registration) => {
        tx.create(tournamentRef.collection("registrations").doc(registration.registrationId), Object.assign({}, registration, {
          ...(registration.participantKind === 'manual' ? { manualNameKey: _historicalAthleteClaim.nameKey(registration.manualDisplayName) } : {}),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }));
      });
      tx.update(tournamentRef, {
        canonicalRegistrationMigration: next.tournament.canonicalRegistrationMigration,
        memberUids: _testMode.memberUids(tournament, _canonicalRegistrationBoundary.memberUids(next.tournament, next.registrations)),
        updatedAt: _FV.serverTimestamp(),
      });
      return {
        outcome: decision.outcome === "waitlisted" ? "waitlisted" : "accepted",
        categoryIds: decision.categoryIds,
        createdCategoryIds: enrollment.creates.map((registration) => registration.categoryId),
        validationState: decision.validationState,
        reasons: decision.reasons || [],
      };
    });
  }
);

/* A descoberta entre torneios usa os jogos físicos canônicos; cada candidato
 * só sai depois de conferir a raiz do torneio no servidor. */
exports.getTournamentResultHistoryPage = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30,
    cors: APP_ORIGINS, enforceAppCheck: true, maxInstances: 10,
    secrets: [RESULT_HISTORY_CURSOR_KEY] },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "entre na sua conta");
    const data = request.data || {};
    const targetUid = data.targetUid == null ? callerUid : data.targetUid;
    try {
      return await _resultHistoryPage.readResultHistoryPage({
        db: admin.firestore(), fieldPath: admin.firestore.FieldPath,
        callerUid, targetUid, cursor: data.cursor,
        cursorKey: Buffer.from(RESULT_HISTORY_CURSOR_KEY.value() || '', 'base64')
      });
    } catch (error) {
      // Chave de cursor ausente/inválida é falha interna de configuração,
      // não erro de argumento do atleta. O núcleo falha antes de qualquer leitura.
      if (/^(cursor|uid) inválid[oa]/.test(String(error && error.message))) {
        throw new HttpsError("invalid-argument", "pedido de histórico inválido");
      }
      throw error;
    }
  }
);

/* A coleção canônica permanece privada no Firestore. Esta é a única ponte de
 * leitura para a tela: devolve uma projeção estrutural, nunca os documentos
 * crus. Espectadores de torneios gerais recebem apenas identidades já
 * demonstradas pelos jogos públicos, nunca inscrições ainda sem jogo.
 * `participants` portanto não volta a ser um espelho persistido só para UI. */
exports.getCanonicalTournamentRoster = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    const tournamentId = String((request.data && request.data.tournamentId) || "").trim();
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId é obrigatório");
    const db = admin.firestore();
    // ⛔ O tipo explícito decide UMA coleção; jamais buscar no original como
    // fallback. No sandbox, memberUids/adminUids são cópia fiel e não autorizam.
    const sandbox = request.data && request.data.sandbox === true;
    const ref = db.collection(sandbox ? "sandboxes" : "tournaments").doc(tournamentId);
    if (sandbox && !callerUid) throw new HttpsError("not-found", "torneio não existe");
    const roster = await db.runTransaction(async (tx) => {
      const tournamentSnap = await tx.get(ref);
      const tournament = tournamentSnap.exists ? tournamentSnap.data() || {} : {};
      if (!_testMode.canAccess(tournament, callerUid)) throw new HttpsError("not-found", "torneio não existe");
      const publicGeneral = !sandbox && tournamentSnap.exists && tournament.isPublic === true &&
        tournament.isSandbox !== true && tournament.organizerOnly !== true && tournament.membersOnly !== true;
      if (!callerUid && !publicGeneral) throw new HttpsError("not-found", "torneio não existe");
      if (sandbox) {
        await _sandboxAutorizado(db, tournamentSnap, callerUid, (sourceRef) => tx.get(sourceRef));
      } else if (!tournamentSnap.exists) {
        throw new HttpsError("not-found", "torneio não existe");
      }
      // O recibo de migração é o limite exato do elenco. Lemos no máximo um
      // documento além dele: isso preserva a detecção de divergência sem uma
      // varredura ilimitada se uma coleção ficar corrompida ou crescer por erro.
      let migration;
      try { migration = _canonicalRegistrationBoundary.migrationOf(tournament); }
      catch (error) { throw new HttpsError("failed-precondition", error.message); }
      const registrationsSnap = await tx.get(
        ref.collection("registrations").limit(migration.expectedCount + 1)
      );
      const registrations = registrationsSnap.docs.map((doc) => doc.data() || {});
      let checked;
      // A cópia fiel preserva tournamentId e os IDs determinísticos das inscrições
      // do ORIGINAL. Validar como se fossem registros recém-criados para o ID sb_
      // rejeitaria uma cópia correta; a identidade lógica continua sandboxOf.
      const rosterIdentity = sandbox ? Object.assign({}, tournament, { id: tournament.sandboxOf }) : tournament;
      try { checked = _canonicalRegistrationBoundary.verifiedRoster(rosterIdentity, registrations); }
      catch (error) { throw new HttpsError("failed-precondition", error.message); }
      let categoryDefinitions;
      try { categoryDefinitions = _legacyCategoryDefinitions.normalizePersistedDefinitions(tournament.categoryDefinitions); }
      catch (error) { throw new HttpsError("failed-precondition", error.message); }
      const participants = checked.participants;
      const belongsToRoster = !!callerUid && participants.some((entry) => [entry.uid, entry.p1Uid, entry.p2Uid]
        .filter(Boolean).map(String).indexOf(String(callerUid)) !== -1);
      const isOrg = !!callerUid && _isTournamentOrgCaller(tournament, callerUid);
      if (!sandbox && !isOrg && !belongsToRoster && !publicGeneral) {
        throw new HttpsError("permission-denied", "elenco indisponível neste torneio");
      }
      const publicSpectator = !sandbox && !isOrg && !belongsToRoster && publicGeneral;
      // Só a organização vê a espera completa. A coleção canônica é a fonte;
      // participantes e visitantes não recebem o elenco de quem ainda não joga.
      const standbyParticipants = isOrg
        ? _registrationRosterProjection.rosterFromRegistrations(checked.registrations
            .filter(item => item.status === 'waitlisted')
            .map(item => ({ ...item, status:'confirmed' })))
        : [];
      // A interface recebe o mapa somente para apresentação. A identidade que
      // acompanha cada entrada é `categoryId` e as portas de mutação nunca
      // aceitam um label em seu lugar.
      // Reservas de placeholder são persistidas fora da subcoleção de inscrições,
      // mas fazem parte do roster operacional antes de receberem uma categoria.
      // Devolvê-las nesta mesma leitura evita que cada cliente reconstrua (ou
      // perca) as vagas 97–128 a partir de um snapshot legado.
      const placeholderReservations = Array.isArray(tournament.placeholderReservations)
        ? tournament.placeholderReservations.map((entry) => {
          if (!entry || entry.isPlaceholder !== true) return null;
          const name = String(entry.displayName || entry.name || '').trim();
          const manualParticipantId = String(entry.manualParticipantId || '').trim();
          if (!name || !manualParticipantId) return null;
          const categoryId = String(entry.categoryId || '').trim();
          const categoryLabel = categoryId ? String((tournament.categoryDefinitions || [])
            .find(def => String(def.id) === categoryId)?.label || '') : '';
          return {
            name,
            displayName: name,
            manualParticipantId,
            isPlaceholder: true,
            genericPlaceholderReservation: !categoryId,
            ...(categoryId ? {
              categoryId,
              category:categoryLabel,
              categories:categoryLabel ? [categoryLabel] : []
            } : {}),
          };
        }).filter(Boolean)
        : [];
      return {
        tournamentId,
        registrationCount: checked.registrations.length,
        participants: publicSpectator ? [] : participants,
        standbyParticipants,
        placeholderReservations: publicSpectator ? [] : placeholderReservations,
        categoryDefinitions: categoryDefinitions.map((definition) => ({ id: definition.id, label: definition.label })),
        // Estes campos ficam somente na memória da callable; nunca são enviados
        // ao cliente. A projeção pública é concluída fora da transação para que
        // a leitura de jogos seja paginada, inclusive em torneios grandes.
        _publicSpectator: publicSpectator,
        _verifiedParticipants: publicSpectator ? participants : null
      };
    });
    if (!roster._publicSpectator) {
      delete roster._publicSpectator;
      delete roster._verifiedParticipants;
      return roster;
    }
    // A consulta não usa nomes nem o ID de uma dupla isoladamente como prova:
    // só UIDs que já constam do jogo público podem aparecer na projeção.
    const publicUids = new Set();
    const publicPairs = new Map();
    const publicManualSlots = new Map();
    const addUid = (value) => { if (typeof value === "string" && value.trim()) publicUids.add(value.trim()); };
    let cursor = null;
    while (true) {
      let query = ref.collection("matches").orderBy("__name__")
        .select("jogo", "playerUids", "team1Obj", "team2Obj", "team1Uids", "team2Uids", "p1Uid", "p2Uid")
        .limit(200);
      if (cursor) query = query.startAfter(cursor);
      const page = await query.get();
      page.forEach((doc) => {
        const raw = doc.data() || {};
        const game = raw.jogo || raw;
        // O sorteio já publica estes nomes e IDs estruturais em cada jogo.
        // Exigir a correspondência exata dos dois impede que um homônimo ou
        // uma inscrição fora da chave apareça no elenco público.
        [[game.team1SlotIds, game.team1], [game.team2SlotIds, game.team2]].forEach(([ids, names]) => {
          if (!Array.isArray(ids) || !Array.isArray(names) || ids.length !== names.length) return;
          ids.forEach((slotId, index) => {
            if (typeof slotId !== "string" || !slotId.startsWith("manual:")) return;
            const name = typeof names[index] === "string" ? names[index].trim() : "";
            if (!name) return;
            const previous = publicManualSlots.get(slotId);
            publicManualSlots.set(slotId, publicManualSlots.has(slotId) && previous !== name ? null : name);
          });
        });
        [game.team1Obj, game.team2Obj].forEach((side) => {
          if (!side || typeof side !== "object") return;
          if (typeof side.fixedPairId === "string" && side.fixedPairId.trim()) {
            const id = side.fixedPairId.trim();
            const sides = publicPairs.get(id) || [];
            sides.push(side);
            publicPairs.set(id, sides);
          }
          addUid(side.uid); addUid(side.p1Uid); addUid(side.p2Uid);
        });
        [raw.playerUids, game.team1Uids, game.team2Uids].forEach((values) => {
          if (Array.isArray(values)) values.forEach(addUid);
        });
        addUid(game.p1Uid); addUid(game.p2Uid);
      });
      if (page.size < 200) break;
      cursor = page.docs[page.docs.length - 1];
    }
    roster.participants = roster._verifiedParticipants.map((entry) => {
      if (!entry) return null;
      if (entry.fixedPairId) {
        if (!entry.p1Uid && !entry.p2Uid) return null;
        const side = (publicPairs.get(String(entry.fixedPairId)) || []).find((candidate) =>
          (!entry.p1Uid || String(candidate.p1Uid || "") === String(entry.p1Uid)) &&
          (!entry.p2Uid || String(candidate.p2Uid || "") === String(entry.p2Uid)));
        if (!side) return null;
        return {
          categoryId: entry.categoryId, category: entry.category,
          categories: entry.categories, fixedPair: true, fixedPairId: entry.fixedPairId,
          ...(entry.p1Uid ? { p1Uid: entry.p1Uid } : {}),
          ...(entry.p2Uid ? { p2Uid: entry.p2Uid } : {})
        };
      }
      if (entry.manualParticipantId && !entry.uid) {
        const slotId = "manual:" + String(entry.manualParticipantId);
        const name = String(entry.displayName || entry.name || "").trim();
        if (!name || publicManualSlots.get(slotId) !== name) return null;
        return { categoryId: entry.categoryId, category: entry.category,
          categories: entry.categories, manualParticipantId: entry.manualParticipantId,
          displayName: name, name };
      }
      if (!entry.uid || !publicUids.has(String(entry.uid))) return null;
      return { categoryId: entry.categoryId, category: entry.category,
        categories: entry.categories, uid: entry.uid };
    }).filter(Boolean);
    // A visibilidade pode ter mudado enquanto as páginas de jogos eram lidas.
    // Conferir novamente evita devolver um roster público de torneio fechado.
    const latest = await ref.get();
    const current = latest.exists ? latest.data() || {} : {};
    if (current.isPublic !== true || current.organizerOnly === true || current.membersOnly === true || current.isSandbox === true) {
      throw new HttpsError("not-found", "torneio não existe");
    }
    delete roster._publicSpectator;
    delete roster._verifiedParticipants;
    return roster;
  }
);

// A exclusão preserva o fato de uma inscrição canônica, mas elimina a ligação
// direta com a conta. Cada documento é relido e alterado em transação: uma
// forma inesperada interrompe a exclusão antes do tombstone/Auth, em vez de
// deixar um UID pessoal escondido na subcoleção privada.
async function _anonymizeCanonicalRegistrations(db, uid) {
  const snap = await db.collectionGroup("registrations").where("participantUid", "==", uid).get();
  let anonymized = 0;
  for (const doc of snap.docs) {
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(doc.ref);
      if (!fresh.exists) return;
      const registration = fresh.data() || {};
      if (registration.participantUid !== uid) return;
      const transition = _registrationLifecycle.anonymizeForDeletedAccount(registration, uid);
      tx.update(doc.ref, Object.assign({}, transition, { updatedAt: _FV.serverTimestamp() }));
      anonymized++;
    });
  }
  return anonymized;
}

/* ─── deleteTournament (servidor, confirmado) ───────────────────────────────────
 * O botão de apagar jamais pode esconder o torneio antes de o banco confirmar. A antiga
 * rota fazia `doc.delete()` no navegador, engolia `permission-denied` e removia apenas a
 * cópia local: ao abrir de novo, o torneio que NUNCA fora apagado "voltava".
 *
 * A CF é a única porta: autoriza por UID contra o documento fresco e então apaga a raiz.
 * `purgeTournamentCopies` observa essa exclusão, preserva o log de auditoria e remove as
 * subcoleções e projeções. Um cliente atrasado também não pode recriar o id: a rota de
 * `create` do cliente está FECHADA (`allow create: if false`) — torneio nasce na Function.
 */
async function _assertTournamentDeletable(tx, db, tournamentId) {
  const lock = await tx.get(db.collection("offlineTournamentLocks").doc(tournamentId));
  if (lock.exists) {
    throw new HttpsError("failed-precondition", "Este torneio está protegido pelo Modo Quadra.");
  }
}

exports.deleteTournament = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const tournamentId = String((request.data && request.data.tournamentId) || "");
    if (!tournamentId) throw new HttpsError("invalid-argument", "sem tournamentId");

    const db = admin.firestore();
    const ref = db.collection("tournaments").doc(tournamentId);
    const deleted = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const permit = request.data?.contingencyOnline;
      if (snap.exists && !_isTournamentOrgCaller(snap.data(), callerUid)) {
        throw new HttpsError("permission-denied", "só o organizador pode apagar o torneio");
      }
      if (permit) {
        const { deleteReserved } = require("./offline-tournament-delete");
        await deleteReserved(tx, db, ref, snap.data(), callerUid, permit, HttpsError);
        return true;
      }
      if (!snap.exists) return false;
      await _assertTournamentDeletable(tx, db, tournamentId);
      tx.delete(ref);
      return true;
    });

    /* ⛔ APAGAR UM SANDBOX NÃO APAGAVA NADA — silenciosamente.
     * O sandbox mora em `sandboxes/{id}`, não em `tournaments/{id}`. Esta porta só olhava
     * `tournaments`, então o `delete` do dono caía em `alreadyMissing: true` e devolvia
     * sucesso: o documento e as 12 subcoleções ficavam lá, e a tela dizia que apagou.
     * Ficou assim quando a exclusão virou CF, e ninguém viu porque a suíte que provava isso
     * (`npm run test:sandbox`) não roda no `npm test`.
     * ⚠️ E o `purgeTournamentCopies` NÃO cobre: ele é `onDocumentDeleted('tournaments/{tid}')`.
     * Sandbox nenhum dispara esse gatilho — por isso a varredura é feita AQUI mesmo.
     * ⛔ A autorização é a do SANDBOX, não a do torneio: quem apaga é o DONO do sandbox
     * (`sandboxOwnerUid`), que é quem o criou para testar. */
    if (!deleted) {
      const sbRef = db.collection("sandboxes").doc(tournamentId);
      const sbSnap = await sbRef.get();
      if (!sbSnap.exists) return { deleted: false, alreadyMissing: true };
      const sb = sbSnap.data() || {};
      if (String(sb.sandboxOwnerUid || "") !== String(callerUid)) {
        throw new HttpsError("permission-denied", "só o dono apaga o próprio sandbox");
      }
      /* ⛔ SUBCOLEÇÕES ENUMERADAS, nunca listadas à mão — mesma lição do
       * `purgeTournamentCopies`: a lista à mão já deixou DUAS passarem. Enumerar mata a
       * classe: subcoleção nova nasce coberta. */
      const conta = {};
      const subs = await sbRef.listCollections();
      for (const col of subs) {
        for (let volta = 0; volta < 50; volta++) {
          const s2 = await col.limit(400).get();
          if (s2.empty) break;
          const batch = db.batch();
          s2.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          conta[col.id] = (conta[col.id] || 0) + s2.size;
          if (s2.size < 400) break;
        }
      }
      await sbRef.delete();
      const resumo = Object.keys(conta).map((k) => `${k}=${conta[k]}`).join(" · ") || "sem subcoleção";
      console.log(`[deleteTournament] SANDBOX ${tournamentId} apagado por ${callerUid} → ${resumo}`);
      return { deleted: true, alreadyMissing: false, sandbox: true };
    }

    console.log(`[deleteTournament] ${tournamentId} apagado por ${callerUid}`);
    return { deleted: true, alreadyMissing: false };
  }
);

/* ═══════════════════════════════════════════════════════════════════════════════
 * O LINK DO GRUPO DE WHATSAPP DO JOGO — A PORTA DE ESCRITA
 *
 * ⛔ O BURACO QUE ISTO FECHA: `js/views/wa-group.js` gravava `m.waGroup` em MEMÓRIA e
 * persistia com `FirestoreDB.saveTournament(t)` → `.set(merge:true)` no DOCUMENTO. Num
 * torneio DIVIDIDO (`_semPesados` contém 'matches') os jogos não moram mais no documento:
 * moram na subcoleção, onde `firestore.rules` diz `allow write: if false` pro cliente.
 * Resultado: o link era pintado na tela, o app dizia "Grupo salvo", e NADA persistia — a
 * próxima abertura devolvia o jogo sem grupo. É a mesma família do buraco que a 2.0.120
 * fechou na inscrição. [[project_dividir_exige_todo_escritor_ciente]]
 *
 * ⛔ POR QUE NÃO PASSA PELA PORTA GENÉRICA (`aplicarNoTorneio`): quando a parte está no
 * marcador, ela grava `{_idx, _k, item}` — a forma dos PESADOS. O registro de `matches` é
 * `{_chave, _loc, jogo, playerUids}` (js/views/tournament-split-core.js). Escrever a forma
 * errada DESTRUIRIA o registro: sem `_loc` o remonte não sabe onde o jogo mora, e sem
 * `playerUids` a regra por jogo perde o insumo. E `matches` nem está na allowlist de
 * `functions/partes-permissao.js` — corretamente.
 *
 * ⛔ E POR QUE NÃO `split-parts.gravar(tx, ref, antes, { matches: … })` — MEDIDO, não
 * suposto (harness com o código real, 2 jogos em `rounds[0].matches`): `gravar` resolve a
 * parte com `dividir({ matches: <array> }, ['matches'])`, e esse `dividir` só enxerga
 * `t.matches[]`. Todo registro sai com `_loc = {tipo:'matches', mi}` e SEM `playerUids`,
 * enquanto os jogos do Confra moram em `rounds[ri].matches[mi]`. Duas consequências, as
 * duas fatais:
 *   ① o jogo alterado é regravado com o LUGAR ERRADO — no remonte seguinte ele salta de
 *      `rounds` pra `t.matches` e some da chave;
 *   ② todo jogo que NÃO estivesse no array passado cai em `sumiram` e é APAGADO. Medido:
 *      passar 1 jogo de um torneio de 2 apagou o outro.
 * ⇒ Aqui a escrita é CIRÚRGICA: `tx.update(<doc do jogo>, FieldPath('jogo','waGroup'), …)`.
 * Um caminho de campo toca SÓ aquele campo — `_chave`, `_loc`, `playerUids` e todo o resto
 * do jogo ficam intactos POR CONSTRUÇÃO, não por cuidado meu.
 *
 * ⛔ O QUE ESTA PORTA NÃO FAZ, e é o ponto dela: ela não sabe escrever placar, agenda,
 * elenco, chave nem outro jogo. O único campo que ela conhece é `jogo.waGroup`.
 * ═══════════════════════════════════════════════════════════════════════════════ */
const _waRoster = require("./match-roster");   // matchRoster: quem joga ESTE jogo, por uid

/* A REGRA DO QUE É UM LINK DE GRUPO — CÓPIA MANUAL, EM LOCKSTEP COM O APP.
 * A fonte é `_normalizeLink` (js/views/wa-group.js), exposta como
 * `window._waGrpNormalizeLink` e congelada em tests/wa-group-link.test.js. Arquivo de
 * browser não é importável aqui e o copy-vendor não o copia, então a expressão é REPETIDA
 * — e `tests/link-do-grupo-tem-uma-regra-so.test.js` compara os dois literais e falha se um
 * mudar sem o outro. Mesma disciplina de `slotUids` em functions/match-roster.js.
 * ⚠️ Aceita a colagem COM TEXTO EM VOLTA ("Entre no meu grupo…: <url>") porque é isso que
 * o botão "Compartilhar" do WhatsApp produz — recusar seria um bug de UX real, e o usuário
 * não distingue os dois botões do WhatsApp. [[feedback_unify_dual_entry_points]] */
const _WA_GRUPO_LINK_RE = /https:\/\/chat\.whatsapp\.com\/([A-Za-z0-9_-]{6,})/;
function _waNormalizaLink(raw) {
  const m = String(raw == null ? "" : raw).match(_WA_GRUPO_LINK_RE);
  return m ? "https://chat.whatsapp.com/" + m[1] : "";
}

/* ⛔ UUID v4 ESTRITO, não "uma string qualquer". O `operationId` é a CHAVE DA IDEMPOTÊNCIA:
 * é ele que faz o RETRY de uma resposta perdida (quadra sem sinal, o caso normal aqui) não
 * gravar duas vezes. Aceitar qualquer string convidaria o cliente a mandar algo derivado do
 * conteúdo — e aí dois grupos diferentes com o mesmo link colidiriam na idempotência. */
const _WA_UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/* ── REI/RAINHA: O GRUPO É DO GRUPO, NÃO DO JOGO ──────────────────────────────
 * Os 3 jogos do grupo têm as MESMAS 4 pessoas → um grupo de WhatsApp só. A ÂNCORA é a
 * ESTRUTURAL que o motor grava (rodada + índice do grupo + fase), a mesma de
 * `_schGroupMatches` (js/views/schedule-poll.js) — NUNCA uma chave derivada dos jogadores.
 * Chave derivada foi o desenho anterior e falhou catastroficamente: com o nome removido das
 * entradas pelo strip do save, a chave saía VAZIA pra todo mundo, os 27 grupos do Confra
 * viraram um só e o link de UM grupo foi espelhado nos 81 jogos.
 * ⛔ O fallback POR UIDS que o cliente ainda tem pra doc legado NÃO existe aqui de
 * propósito: o pior caso desta ausência é um card irmão mostrando "Criar grupo"; o pior
 * caso do fallback é espalhar o link de um grupo pelo torneio. [[project_wa_group_por_grupo]] */
function _waGrupoIdx(m) {
  if (!m) return null;
  if (m.groupIdx != null) return m.groupIdx;
  if (m.monarchGroup != null) return m.monarchGroup;
  return null;
}
/* TRAVA DE SANIDADE — `_buildMonarchGroup` sempre produz 4 jogadores → 3 jogos. "Grupo"
 * maior que isso é bug de agrupamento, e o preço do bug é escrever o dado de um grupo em
 * cima dos outros. Na dúvida, não espalha. Espelha `MONARCH_GROUP_MAX` do schedule-poll. */
const _WA_MONARCH_GROUP_MAX = 3;
function _waIrmaosDoGrupo(regs, jogo) {
  if (!jogo || !jogo.isMonarch) return [];
  const gi = _waGrupoIdx(jogo);
  if (gi == null) return [];
  const ph = (jogo.phaseIndex != null) ? jogo.phaseIndex : null;
  const sibs = (regs || []).filter((r) => {
    const j = r && r.jogo;
    if (!j || !j.isMonarch || j.round !== jogo.round) return false;
    if (_waGrupoIdx(j) !== gi) return false;
    return ((j.phaseIndex != null) ? j.phaseIndex : null) === ph;
  });
  return (sibs.length > _WA_MONARCH_GROUP_MAX) ? [] : sibs;
}

/* ONDE O JOGO MORA DENTRO DO DOCUMENTO — o INVERSO do `remontar` de
 * js/views/tournament-split-core.js, e nada além disso.
 * ⛔ Não reimplemento o passeio pelas TRÊS moradas (rounds / matches / phaseRounds): quem
 * sabe que jogo mora em três lugares é o `dividir`, e é dele que sai o `_loc`. Aqui só se
 * navega até o slot que o `_loc` aponta — e devolve o CAMPO DE TOPO a ser gravado, porque
 * array aninhado não tem caminho de campo no Firestore. */
function _waSlotDoJogo(t, loc) {
  if (!t || !loc) return null;
  if (loc.tipo === "rounds") {
    const r = (Array.isArray(t.rounds) ? t.rounds : [])[loc.ri];
    if (!r || !Array.isArray(r.matches)) return null;
    return { campo: "rounds", arr: r.matches, i: loc.mi };
  }
  if (loc.tipo === "phaseRounds") {
    const ph = t.phaseRounds && t.phaseRounds[loc.fase];
    const r = ph && (Array.isArray(ph.rounds) ? ph.rounds : [])[loc.ri];
    if (!r || !Array.isArray(r.matches)) return null;
    return { campo: "phaseRounds", arr: r.matches, i: loc.mi };
  }
  if (!Array.isArray(t.matches)) return null;
  return { campo: "matches", arr: t.matches, i: loc.mi };
}

// Identidade do lado JÁ CONHECIDO quando data/link são criados. Um slot TBD
// entra vazio; preenchê-lo depois preserva o material. Trocar um lado que já
// tinha UID (ou nome manual legado) não pode reciclar proposta/link do rival
// anterior. UID precede rótulo de exibição, para troca de nome não invalidar.
function _matchKnownSides(m) {
  const side = (key) => {
    const label = String(m && m[key] || "").trim();
    if (!label || label === "TBD" || label === "BYE") return "";
    const uids = _waRoster.slotUids(m, key).filter(Boolean).map(String).sort();
    return uids.length ? "uid:" + uids.join("|") : "label:" + label;
  };
  return { p1: side("p1"), p2: side("p2") };
}
function _matchKnownSidesValid(stamp, current, match) {
  if (!stamp) return true;
  const same = (key) => {
    const saved = String(stamp[key] || ""), now = String(current[key] || "");
    if (!saved || saved === now) return true;
    // Vincular o guest à conta acrescenta UID sem trocar a vaga. O rótulo
    // legado é o único dado de identidade desse slot; só preservamos link/votos
    // quando ele ainda coincide com o nome do MESMO lado do jogo. Nome diferente
    // falha fechado, inclusive se houver homônimos em outro slot.
    return saved.startsWith("label:") && now.startsWith("uid:") &&
      saved.slice(6).trim().toLocaleLowerCase("pt-BR") ===
        String(match && match[key] || "").trim().toLocaleLowerCase("pt-BR");
  };
  return same("p1") && same("p2");
}
function _matchKnownSidesMerged(stamp, current) {
  return { p1: current.p1 || (stamp && stamp.p1) || "",
    p2: current.p2 || (stamp && stamp.p2) || "" };
}
function _matchKnownSidesExact(client, current) {
  return !!client && String(client.p1 || "") === current.p1 &&
    String(client.p2 || "") === current.p2;
}

// Deploy:  firebase deploy --only functions:setMatchWhatsAppGroup
exports.setMatchWhatsAppGroup = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");

    const pedido = request.data || {};
    const tournamentId = String(pedido.tournamentId || "");
    const matchId = String(pedido.matchId || "");
    const operationId = String(pedido.operationId || "");
    const sandbox = pedido.sandbox === true;
    if (!tournamentId || !matchId) {
      throw new HttpsError("invalid-argument", "tournamentId e matchId são obrigatórios");
    }
    if (!_WA_UUID_V4_RE.test(operationId)) {
      throw new HttpsError("invalid-argument", "operationId tem que ser um UUID v4");
    }

    // `link` ausente/nulo/vazio = REMOVER. Qualquer outra coisa tem que passar pelo parser.
    const apagar = (pedido.link === null || pedido.link === undefined || String(pedido.link) === "");
    const link = apagar ? null : _waNormalizaLink(pedido.link);
    if (!apagar && !link) {
      throw new HttpsError("invalid-argument", "link inválido — só https://chat.whatsapp.com/<código>");
    }

    const db = admin.firestore();

    /* Nome de EXIBIÇÃO ("Criado por Fulano"), campo DERIVADO — a identidade é o uid, e é
     * por uid que se autoriza. Lido do perfil e NÃO do payload: quem chama não escolhe como
     * vai aparecer pros outros. Falha de leitura não derruba nada: o nome é enfeite. */
    let byName = String((request.auth.token && request.auth.token.name) || "");
    try {
      const u = await db.collection("users").doc(callerUid).get();
      if (u.exists) byName = String((u.data() || {}).displayName || byName || "");
    } catch (_e) { /* perfil é só display */ }

    /* ⛔ O INSTANTE É CALCULADO UMA VEZ, AQUI FORA, e entra por variável. Transação do
     * Firestore RE-EXECUTA o callback sob contenção: `Date.now()` lá dentro daria um `at`
     * diferente a cada tentativa e a mesma operação gravaria valores distintos conforme
     * quantas vezes ela foi tentada — dado que depende de quem perdeu a corrida. */
    const agoraMs = Date.now();
    const agoraIso = new Date(agoraMs).toISOString();

    // ⛔ Coleção explícita: um ID sb_ nunca cai silenciosamente no torneio real.
    if (sandbox !== tournamentId.startsWith("sb_")) throw new HttpsError("invalid-argument", "destino sandbox inválido");
    const docRef = db.collection(sandbox ? "sandboxes" : "tournaments").doc(tournamentId);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      if (sandbox) await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => tx.get(sourceRef));
      else if ((snap.data() || {}).isSandbox === true) throw new HttpsError("not-found", "torneio não existe");
      /* Torneio DIVIDIDO: os jogos e o elenco moram nas subcoleções. Monta ANTES de decidir
       * — sem isto se autoriza contra `rounds[].matches: []` e nenhum jogo existe.
       *
       * ⛔ E É `montarDoBanco`, NÃO `_splitParts.hidratar` — MEDIDO, não escolhido por
       * gosto: `hidratar` remonta cada parte ISOLADA (`remontar({config:{matches:[]}, …})`),
       * e o jogo que mora em `rounds[ri].matches[mi]` só volta pro lugar se o `config` que
       * entra no remonte TIVER as rodadas. Sem elas, `remontar` descarta todo registro de
       * `_loc.tipo === 'rounds'` e devolve `matches: []`. Provado no harness com o código
       * real: `hidratar` → 0 jogos; `montarDoBanco` → os 2. Nas outras portas isso não
       * mordeu porque nenhuma delas lê jogo — mas aqui o jogo É o assunto.
       * `montarDoBanco` é o CAMINHO ÚNICO do tradutor (o mesmo que functions-autodraw usa),
       * e a única coisa que varia entre os leitores — COMO se lê uma coleção — entra por
       * parâmetro. [[project_dividir_exige_todo_escritor_ciente]]
       * ⚠️ TODA leitura vem antes de QUALQUER escrita: é o que a transação exige. */
      const bruto = snap.data() || {};
      const t = await _tSplitFn.montarDoBanco(bruto, async (colecao) => {
        const s = await tx.get(docRef.collection(colecao));
        return s.docs.map((x) => x.data());
      });

      /* ⛔ ESCRITA DE JOGO USA AS PARTES CANÔNICAS, NÃO O MARCADOR LEGADO.
       * `montarDoBanco` já aceitou uma fotografia sem `_semPesados` e trouxe o jogo da
       * subcoleção. Voltar a perguntar pelo campo aqui faria link/data parecerem salvos no
       * documento pai, mas sumirem na próxima montagem. [[project_torneio_nasce_dividido]] */
      // A fonte canônica cobre torneio novo; a marca histórica acrescenta somente
      // partes que já estão fora. Isto decide se este jogo é atualizado por campo no
      // documento ou em seu registro externo, sem migrar nada durante a operação.
      const fora = Array.from(new Set(_tSplitFn.partesDe(t).concat(Array.isArray(bruto._semPesados) ? bruto._semPesados : [])));
      // O locator CANÔNICO: `dividir` é quem sabe onde jogo mora, e carimba `_loc`/`_chave`.
      const regs = (_tSplitFn.dividir(JSON.parse(JSON.stringify(t)), ["matches"]) || {}).matches || [];
      const alvo = regs.find((r) => r && r.jogo && r.jogo.id != null && String(r.jogo.id) === matchId);
      if (!alvo) throw new HttpsError("not-found", "jogo não existe neste torneio");

      /* AUTORIZAÇÃO NO DADO FRESCO, e SÓ POR UID — a mesma regra que o cliente pinta
       * (`_schPodeGerirJogo`): joga o confronto, OU organiza/co-organiza. O organizador
       * entra porque num torneio de temporada é ELE quem monta os grupos da rodada (2.0.57).
       * ⛔ Nada por nome: `matchRoster` resolve pelo uid do slot e só cai no nome pra
       * entrada legada sem uid. [[project_cohost_same_power_as_organizer]] */
      const souOrg = _isTournamentOrgCaller(t, callerUid);
      const elenco = _waRoster.matchRoster(t, alvo.jogo) || [];
      if (!souOrg && elenco.indexOf(callerUid) === -1) {
        throw new HttpsError("permission-denied", "só quem joga este confronto — ou quem organiza o torneio — mexe no grupo");
      }

      /* IDEMPOTÊNCIA. O caminho quente é a quadra sem sinal: a chamada sai, a resposta se
       * perde, o app tenta de novo com o MESMO `operationId`. Reconhecer isso é a diferença
       * entre "salvou" e "salvou duas vezes com `at` diferente". */
      const atual = (alvo.jogo && alvo.jogo.waGroup) || null;
      const knownSides = _matchKnownSides(alvo.jogo);
      // A organização pode preparar o grupo de qualquer jogo futuro antes de
      // seus lados serem definidos. Um jogador não pode abrir grupo alheio/vazio.
      if (!apagar && !atual && (alvo.jogo.isBye || alvo.jogo.isSitOut ||
          alvo.jogo.p1 === "BYE" || alvo.jogo.p2 === "BYE" ||
          (!knownSides.p1 && !knownSides.p2 && !souOrg) || _scheduleHasRealPlayAgenda(alvo.jogo))) {
        throw new HttpsError("failed-precondition", "jogo não aceita grupo novo");
      }
      const staleLink = !!(atual && !_matchKnownSidesValid(atual.knownSides, knownSides, alvo.jogo));
      if (staleLink && !apagar && link === atual.link) {
        throw new HttpsError("failed-precondition", "grupo do confronto anterior: crie outro link");
      }
      if (atual && atual.opId === operationId) {
        return { ok: true, jaAplicado: true, waGroup: atual, espelhados: [] };
      }
      // Apagar o que já não existe é o mesmo estado de chegada: devolve sem reescrever.
      if (apagar && !atual) return { ok: true, jaAplicado: true, waGroup: null, espelhados: [] };

      const valor = apagar ? null
        : { link: link, byUid: callerUid, byName: byName, at: agoraMs, opId: operationId,
          knownSides: staleLink ? knownSides : _matchKnownSidesMerged(atual && atual.knownSides, knownSides) };

      /* ⭐ O ESPELHO LEVA SÓ O LINK. Ordem do dono (26/ago): _"cada grupo de jogo tem 1 link
       * pequeno para o grupo do whats"_. O registro (quem criou, quando, o opId) fica no
       * PORTADOR — medido no Confra, copiar o objeto inteiro dava 13 KB dos 105 KB dos
       * jogos, sendo o link só 21% deles. E apagar TAMBÉM espelha: sem isso os irmãos
       * ficariam com link morto. [[project_grupo_de_whats_e_um_link_pequeno]] */
      const irmaos = _waIrmaosDoGrupo(regs, alvo.jogo).filter((r) => r !== alvo);
      const espelhoDoIrmao = (valor === null) ? null : { link: valor.link };
      const espelhados = [];

      // A reforma faz jogos novos nascerem externos. Há, porém, fotografia histórica
      // mista: outra parte já saiu, mas ESTE jogo ainda está no documento. O lugar que
      // importa é o do registro que acabou de ser lido; inferir só pela lista canônica
      // tentaria atualizar um subdocumento inexistente e o link não salvaria.
      const jogoAindaNoDocumento = (function () {
        const tem = function (lista) { return Array.isArray(lista) && lista.some(function (m) { return m && String(m.id) === matchId; }); };
        if (tem(bruto.matches)) return true;
        if ((bruto.rounds || []).some(function (r) { return r && tem(r.matches); })) return true;
        return (bruto.groups || []).some(function (g) { return g && tem(g.matches); });
      })();
      if (fora.indexOf("matches") !== -1 && !jogoAindaNoDocumento) {
        const FieldPath = admin.firestore.FieldPath;
        const FieldValue = admin.firestore.FieldValue;
        const col = docRef.collection(_tSplitFn.colecaoDaParte("matches"));
        const caminho = new FieldPath("jogo", "waGroup");
        const grava = (reg, v) => {
          const k = _tSplitFn.chaveDoRegistro(reg);
          if (!k) throw new HttpsError("failed-precondition", "jogo sem chave — recuso gravar sem identidade");
          // ⛔ `update` por CAMINHO DE CAMPO, nunca `set`: `set` sem merge apagaria
          // `_chave`/`_loc`/`playerUids`, e `set` com merge criaria um registro órfão (sem
          // `_loc`) se o documento não existisse — e registro sem `_loc` envenena o remonte.
          // Documento ausente aqui é inconsistência real: `update` falha ALTO, que é o certo.
          const refDoJogo = col.doc(k);
          tx.update(refDoJogo, caminho, (v === null) ? FieldValue.delete() : v);
        };
        grava(alvo, valor);
        irmaos.forEach((r) => { grava(r, espelhoDoIrmao); espelhados.push(String(r.jogo.id)); });
        /* ⛔ O DOCUMENTO PRECISA SER TOCADO MESMO QUANDO SÓ A SUBCOLEÇÃO MUDOU: `updatedAt`
         * parado = `onSnapshot` do doc que não dispara = toda tela concluindo "nada mudou" e
         * seguindo no cache. Foi o placar que "sumiu" no Confra. Ver split-parts.js. */
        _splitParts.gravar(tx, docRef, t, { updatedAt: agoraIso });
      } else {
        /* Jogo ainda no DOCUMENTO. O que vai pro doc sai de `dividir(t, fora)`, NÃO do `t`
         * hidratado: o `t` tem as partes divididas preenchidas, e escrever `rounds` a partir
         * dele devolveria pro documento o que já mora fora (é assim que este projeto já
         * perdeu/duplicou parte quatro vezes). `dividir` esvazia exatamente o que o marcador
         * diz e mais nada. [[project_grupo_e_documento_e_dividir_seletivo]] */
        // Mantém o `matches` no config quando o registro existe no documento: `fora`
        // continua contendo a parte canônica para leitores novos, mas removê-la desta
        // gravação seletiva apagaria exatamente o jogo que estamos atualizando.
        const foraParaEscrever = jogoAindaNoDocumento ? fora.filter(function (parte) { return parte !== "matches"; }) : fora;
        const cfg = (_tSplitFn.dividir(JSON.parse(JSON.stringify(t)), foraParaEscrever) || {}).config || {};
        const upd = {};
        const aplica = (reg, v) => {
          const slot = _waSlotDoJogo(cfg, reg._loc);
          const jogo = slot && slot.arr[slot.i];
          if (!jogo) throw new HttpsError("failed-precondition", "não achei o jogo na estrutura do torneio");
          if (v === null) delete jogo.waGroup; else jogo.waGroup = v;
          upd[slot.campo] = cfg[slot.campo];   // só o campo de TOPO que contém o jogo
        };
        aplica(alvo, valor);
        irmaos.forEach((r) => { aplica(r, espelhoDoIrmao); espelhados.push(String(r.jogo.id)); });
        upd.updatedAt = agoraIso;
        _splitParts.gravar(tx, docRef, t, upd);
      }

      return { ok: true, jaAplicado: false, waGroup: valor, espelhados: espelhados };
    });
  }
);


/* ═══ ENQUETE · porta CF tipada ════════════════════════════════════════════════
 * A enquete morava em `opinionPolls`, mas criação, voto e fechamento usavam
 * saveTournament(t): uma aba com a cópia velha podia apagar resultado ou chave. A porta
 * recebe uma intenção pequena, relê o elenco dentro da transação e grava só esse campo. */
function _opPollSections(raw) {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 20) throw new HttpsError("invalid-argument", "seções inválidas");
  const seenSections = new Set();
  return raw.map((section, i) => {
    const id = String(section && section.id || "").trim().slice(0, 100);
    const question = String(section && section.question || "").trim().slice(0, 500);
    const options = Array.isArray(section && section.options) ? section.options : [];
    if (!id || seenSections.has(id) || !question || options.length < 2 || options.length > 30) throw new HttpsError("invalid-argument", "cada seção precisa de pergunta e 2 a 30 opções");
    seenSections.add(id);
    const seen = new Set();
    return { id, question, multiSelect: !!section.multiSelect, options: options.map((option) => {
      const optId = String(option && option.id || "").trim().slice(0, 100);
      const text = String(option && option.text || "").trim().slice(0, 300);
      if (!optId || !text || seen.has(optId)) throw new HttpsError("invalid-argument", "opções inválidas");
      seen.add(optId); return { id: optId, text };
    }) };
  });
}
function _opPollCallerCanVote(t, uid) {
  if (_isTournamentOrgCaller(t, uid)) return true;
  if (Array.isArray(t.memberUids) && t.memberUids.map(String).indexOf(uid) !== -1) return true;
  return (Array.isArray(t.participants) ? t.participants : []).some((p) => p && typeof p === "object" && [p.uid, p.p1Uid, p.p2Uid].filter(Boolean).map(String).indexOf(uid) !== -1);
}
exports.mutateOpinionPoll = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {}, tournamentId = String(data.tournamentId || "").trim();
    const action = String(data.action || "");
    if (!tournamentId || ["save", "vote", "close", "stamp-notification", "republish"].indexOf(action) === -1) throw new HttpsError("invalid-argument", "ação de enquete inválida");
    const db = admin.firestore(), ref = db.collection("tournaments").doc(tournamentId);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const t = await _splitParts.hidratar(tx, ref, snap.data() || {}, ["participants"]);
      const polls = Array.isArray(t.opinionPolls) ? t.opinionPolls.slice() : [];
      const pollId = String(data.pollId || "").trim().slice(0, 160);
      let poll = pollId ? polls.find(p => p && String(p.id) === pollId) : null;
      const isOrg = _isTournamentOrgCaller(t, callerUid);
      if (action === "save") {
        if (!isOrg) throw new HttpsError("permission-denied", "só a organização edita enquete");
        const sections = _opPollSections(data.sections);
        if (poll) { poll.sections = sections; poll.hideResultsUntilVote = !!data.hideResultsUntilVote; delete poll.question; delete poll.options; delete poll.multiSelect; }
        else { if (!pollId) throw new HttpsError("invalid-argument", "pollId obrigatório"); poll = { id: pollId, sections, hideResultsUntilVote: !!data.hideResultsUntilVote, votes: {}, createdAt: new Date().toISOString(), createdByUid: callerUid, closed: false }; polls.push(poll); }
      } else {
        if (!poll) throw new HttpsError("not-found", "enquete não existe");
        if (action === "close") { if (!isOrg) throw new HttpsError("permission-denied", "só a organização encerra enquete"); poll.closed = true; poll.closedAt = new Date().toISOString(); }
        if (action === "stamp-notification") { if (!isOrg) throw new HttpsError("permission-denied", "só a organização notifica"); poll.notifiedAt = new Date().toISOString(); }
        if (action === "republish") {
          if (!isOrg && String(poll.createdByUid || "") !== callerUid) throw new HttpsError("permission-denied", "só a organização ou quem criou a enquete pode republicar");
          if (poll.closed) throw new HttpsError("failed-precondition", "enquete encerrada");
          const last = Date.parse(poll.republishedAt || "") || 0;
          if (last && Date.now() - last < 24 * 60 * 60 * 1000) throw new HttpsError("resource-exhausted", "aguarde 24 horas para republicar");
          poll.republishedAt = new Date().toISOString();
        }
        if (action === "vote") {
          if (poll.closed) throw new HttpsError("failed-precondition", "enquete encerrada");
          if (!_opPollCallerCanVote(t, callerUid)) throw new HttpsError("permission-denied", "só inscritos votam");
          const sectionId = String(data.sectionId || "");
          const legacySections = Array.isArray(poll.sections) && poll.sections.length ? poll.sections : [{ id: "_s0", options: Array.isArray(poll.options) ? poll.options : [], multiSelect: !!poll.multiSelect }];
          const sec = legacySections.find(s => s && s.id === sectionId);
          if (!sec) throw new HttpsError("invalid-argument", "seção inválida");
          const yes = Array.isArray(data.yes) ? data.yes.map(String) : [], no = Array.isArray(data.no) ? data.no.map(String) : [];
          const allowed = new Set((sec.options || []).map(o => String(o.id)));
          if ((!yes.length && !no.length) || yes.some(x => !allowed.has(x)) || no.some(x => !allowed.has(x)) || yes.some(x => no.indexOf(x) !== -1) || (!sec.multiSelect && (yes.length !== 1 || no.length))) throw new HttpsError("invalid-argument", "voto inválido");
          poll.votes = Object.assign({}, poll.votes || {}); const mine = Object.assign({}, Array.isArray(poll.votes[callerUid]) ? { [sec.id]: poll.votes[callerUid] } : (poll.votes[callerUid] || {}));
          mine[sec.id] = sec.multiSelect ? { yes: Array.from(new Set(yes)), no: Array.from(new Set(no)) } : [yes[0]]; poll.votes[callerUid] = mine;
        }
      }
      _splitParts.gravar(tx, ref, t, { opinionPolls: polls, updatedAt: new Date().toISOString() });
      return { ok: true, opinionPolls: polls, poll: poll || null };
    });
  }
);

/* ═══ MARCA VIP · porta CF estreita ════════════════════════════════════════════
 * VIP é metadado administrativo do torneio. A aba não pode gravar o mapa inteiro,
 * porque uma cópia atrasada apagaria presença, resultado ou outra marcação. */
exports.setTournamentParticipantVip = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    if (!tournamentId) throw new HttpsError("invalid-argument", "torneio é obrigatório");
    let targets;
    try { targets = _tournamentVip.normalizeTargets(data); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    const db = admin.firestore();
    const ref = db.collection("tournaments").doc(tournamentId);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const rawTournament = snap.data() || {};
      if (!_isTournamentOrgCaller(rawTournament, callerUid)) throw new HttpsError("permission-denied", "só a organização marca VIP");
      let roster;
      if (rawTournament.canonicalRegistrationMigration && rawTournament.canonicalRegistrationMigration.fingerprint) {
        const checked = await _loadCanonicalRosterForMutation(tx, ref, rawTournament);
        roster = checked.participants;
      } else {
        const hydrated = await _splitParts.hidratar(tx, ref, rawTournament);
        _assertLegacyRosterStillAuthoritative(hydrated);
        roster = hydrated.participants;
      }
      if (!_tournamentVip.rosterHasTargets(roster, targets)) {
        throw new HttpsError("failed-precondition", "participante não está inscrito com identidade estável");
      }
      const result = _tournamentVip.toggle(rawTournament.vips, targets, Date.now());
      tx.update(ref, { vips: result.vips, updatedAt: new Date().toISOString() });
      return { ok: true, isVip: result.isVip, vips: result.vips };
    });
  }
);

/* ═══ ESCALA DE ARBITRAGEM · porta transacional única ══════════════════════
 * A tela não monta mais nem grava arbitros[]. Ela manda intenção e UID; esta Function
 * relê o torneio fresco, confere organização por UID, busca o espelho público e aplica
 * o contrato puro dentro da mesma transação. Isso impede que uma aba atrasada apague
 * uma escala ou reintroduza e-mail/telefone no documento compartilhado. */
exports.manageTournamentReferee = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const action = String(data.action || "").trim();
    if (!tournamentId || !["invite", "self-confirm", "decline", "remove"].includes(action)) {
      throw new HttpsError("invalid-argument", "torneio e ação de arbitragem são obrigatórios");
    }
    const requestedUid = String(data.uid || "").trim();
    const targetUid = action === "self-confirm" || action === "decline" ? callerUid : requestedUid;
    if (!targetUid) throw new HttpsError("invalid-argument", "árbitro é obrigatório");
    const db = admin.firestore();
    const ref = db.collection("tournaments").doc(tournamentId);
    console.log("[manageTournamentReferee] pedido uid=" + callerUid + " tid=" + tournamentId + " action=" + action + " target=" + targetUid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const answerAction = action === "self-confirm" || action === "decline";
      const noticeRef = db.collection("users").doc(targetUid).collection("notifications")
        .doc("referee-invite-" + tournamentId);
      const noticeSnap = (answerAction || action === "remove") ? await tx.get(noticeRef) : null;
      const noticePending = !!(noticeSnap && noticeSnap.exists &&
        (noticeSnap.data() || {}).inviteStatus === "pending");
      if (!snap.exists) {
        if (!answerAction) throw new HttpsError("not-found", "torneio não existe");
        if (noticePending) tx.update(noticeRef, { inviteStatus: "canceled" });
        return { ok: true, changed: false, notFound: true };
      }
      const t = await _splitParts.hidratar(tx, ref, snap.data() || {});
      if ((action === "invite" || action === "remove") && !_isTournamentOrgCaller(t, callerUid)) {
        throw new HttpsError("permission-denied", "só a organização gerencia árbitros");
      }
      const wasInvited = _refereeRoster.sanitizeAll(t.arbitros)
        .some((entry) => entry.uid === targetUid && entry.status === "invited");
      if (answerAction && !wasInvited) {
        if (noticePending) tx.update(noticeRef, { inviteStatus: "canceled" });
        return { ok: true, changed: false,
          notFound: !noticeSnap || !noticeSnap.exists || (noticeSnap.data() || {}).inviteStatus !== "answered" };
      }
      let profile = null;
      if (action === "invite" || action === "self-confirm") {
        const profileSnap = await tx.get(db.collection("usersPublic").doc(targetUid));
        if (!profileSnap.exists) throw new HttpsError("not-found", "perfil público do árbitro não existe");
        profile = profileSnap.data() || {};
      }
      let outcome;
      try {
        outcome = _refereeRoster.apply(t.arbitros, {
          action, targetUid, callerUid, profile, now: new Date().toISOString()
        });
      } catch (err) {
        throw new HttpsError("failed-precondition", err && err.message ? err.message : "não foi possível alterar a escala");
      }
      if (outcome.changed) {
        const before = JSON.parse(JSON.stringify(t));
        _splitParts.gravar(tx, ref, before, {
          arbitros: outcome.arbitros,
          refereeUids: _testMode.refereeUids(t, _refereeRoster.sanitizeAll(outcome.arbitros).filter(entry => entry.status === 'confirmed').map(entry => entry.uid).sort()),
          updatedAt: new Date().toISOString()
        });
        if (action === "invite" && !t.isSandbox && !_testMode.active(t)) {
          tx.set(noticeRef, {
            type: "referee_invite", inviteStatus: "pending", level: "important", tournamentId,
            tournamentName: String(t.name || "").slice(0, 240),
            message: "Você recebeu um convite para arbitrar este torneio. Aceite ou recuse por aqui.",
            createdAt: new Date().toISOString(), read: false, fromUid: callerUid
          }, { merge: true });
        } else if (noticePending && answerAction) {
          tx.update(noticeRef, { inviteStatus: "answered" });
        } else if (noticePending && action === "remove" && wasInvited) {
          tx.update(noticeRef, { inviteStatus: "canceled" });
        }
      }
      console.log("[manageTournamentReferee] ok uid=" + callerUid + " tid=" + tournamentId + " action=" + action + " changed=" + outcome.changed);
      return { ok: true, changed: outcome.changed, action };
    });
  }
);

/* ═══ DISPONIBILIDADE DA LIGA · transação canônica ═════════════════════════════
 * A própria pessoa pode alterar a sua disponibilidade. Ela nunca salva o torneio:
 * a CF relê o elenco/fila/rodadas e aplica a decisão sobre o estado fresco. */
exports.setLigaAvailability = onCall(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    if (!tournamentId || typeof data.isActive !== "boolean") throw new HttpsError("invalid-argument", "torneio e disponibilidade são obrigatórios");
    const db = admin.firestore(); const ref = db.collection("tournaments").doc(tournamentId);
    /* ⛔ ESTA FUNÇÃO NÃO DEIXAVA RASTRO NENHUM — e isso custou uma investigação inteira.
     * Relato (11/set/2026): uma inscrita que levou W.O. não conseguia voltar para a lista de
     * espera. Sem um log aqui não havia como separar "ela não tocou", "o toque não chegou" e
     * "a função recusou" — e a ausência de linhas no Cloud Logging não prova nada (o mesmo
     * filtro devolve zero para `aplicarNoTorneio`, que roda o dia inteiro). Só uid e id de
     * torneio: nada de nome nem e-mail. [[L16.P0]] */
    console.log("[setLigaAvailability] pedido uid=" + callerUid + " tid=" + tournamentId + " isActive=" + (!!data.isActive));
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const t = await _splitParts.hidratar(tx, ref, snap.data() || {});
      if (!_ligaAvailability.allowsLigaAvailability(t)) {
        console.warn("[setLigaAvailability] recusado uid=" + callerUid + " tid=" + tournamentId +
          " motivo=fase-atual-nao-e-classificatoria-pontos-corridos");
        throw new HttpsError("failed-precondition", "a disponibilidade só pode ser alterada durante a fase classificatória por pontos corridos");
      }
      const before = JSON.parse(JSON.stringify(t));
      let update;
      try { update = _ligaAvailability.applyLigaAvailability(t, callerUid, data.isActive, _ligaDrawWindow); }
      catch (err) {
        console.warn("[setLigaAvailability] recusado uid=" + callerUid + " tid=" + tournamentId +
                     " motivo=" + (err && err.message ? err.message : "(sem mensagem)"));
        throw new HttpsError("failed-precondition", err && err.message ? err.message : "não foi possível alterar disponibilidade");
      }
      _splitParts.gravar(tx, ref, before, Object.assign({}, update, { updatedAt: new Date().toISOString() }));
      // Onde a pessoa FICOU. 'espera' é leitura conservadora: quem não está mais no elenco caiu
      // na fila ou saiu por outro motivo — o log diz o observado, não o suposto.
      const _naLista = (arr) => Array.isArray(arr) && arr.some((p) =>
        [p && p.uid, p && p.p1Uid, p && p.p2Uid].filter(Boolean).map(String).includes(String(callerUid)));
      console.log("[setLigaAvailability] ok uid=" + callerUid + " tid=" + tournamentId +
                  " isActive=" + (!!data.isActive) + " destino=" + (_naLista(update.participants) ? "elenco" : "espera"));
      return { ok: true, isActive: !!data.isActive };
    });
  }
);

/* ═══ RENOMEAR PARTICIPANTE · transação canônica ═══════════════════════════════
 * Um nome pode existir em várias partes do torneio. A aba envia somente a intenção;
 * esta porta hidrata o estado fresco, autoriza por UID e grava o diff numa transação. */
exports.renameTournamentParticipant = onCall(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const oldName = String(data.oldName || "").trim();
    const newName = String(data.newName || "").trim();
    const manualParticipantId = String(data.manualParticipantId || "").trim();
    if (!tournamentId || !oldName || !newName || !manualParticipantId) throw new HttpsError("invalid-argument", "torneio, nomes e ID manual do participante são obrigatórios");
    if (newName.length > 160) throw new HttpsError("invalid-argument", "nome muito longo");
    const db = admin.firestore();
    const ref = db.collection("tournaments").doc(tournamentId);
    const historyRef = db.collection('tournamentRosterHistory').doc(tournamentId);
    const historyId = crypto.randomUUID();
    const changedAt = new Date().toISOString();
    return db.runTransaction(async (tx) => {
      const [snap, historySnap] = await Promise.all([tx.get(ref), tx.get(historyRef)]);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const raw = snap.data() || {};
      const t = Object.assign({ id: tournamentId }, raw);
      if (!_isTournamentOrgCaller(t, callerUid)) throw new HttpsError("permission-denied", "só a organização edita nome de participante");
      _assertNoRehearsalEnrollment(t);
      const recordNameChange = () => tx.set(historyRef, {
        schema:1, updatedAt:changedAt,
        events:_tournamentRosterHistory.append(historySnap.exists ? historySnap.data().events : [],
          { id:historyId, kind:'rename', fromName:oldName, toName:newName,
            manualParticipantId, at:changedAt })
      });
      const canonicalProbe = await tx.get(ref.collection("registrations").limit(1));
      if (!canonicalProbe.empty || Object.prototype.hasOwnProperty.call(raw, 'canonicalRegistrationMigration')) {
        // A coleção canônica e o recibo são uma unidade. Se um deles faltar,
        // verifiedRoster recusa; jamais voltamos ao escritor do espelho legado.
        let migration;
        try { migration = _canonicalRegistrationBoundary.migrationOf(t); }
        catch (err) { throw new HttpsError('failed-precondition', err.message); }
        if (migration.expectedCount > 400) throw new HttpsError('resource-exhausted', 'elenco grande demais para esta edição');
        const registrationSnap = await tx.get(ref.collection('registrations').limit(migration.expectedCount + 1));
        const registrations = registrationSnap.docs.map((doc) => {
          const item = doc.data() || {};
          if (doc.id !== String(item.registrationId || '')) throw new HttpsError('failed-precondition', 'inscrição sem ID estrutural');
          return item;
        });
        const accountUids = Array.from(new Set(registrations.filter((item) =>
          item.status !== 'withdrawn' && item.participantKind === 'account' && item.participantUid)
          .map((item) => String(item.participantUid))));
        if (accountUids.length > 400) throw new HttpsError('resource-exhausted', 'contas demais para esta edição');
        const accountSnaps = await Promise.all(accountUids.map((uid) => tx.get(db.collection('usersPublic').doc(uid))));
        if (accountSnaps.some((item) => !item.exists)) throw new HttpsError('failed-precondition', 'perfil de inscrito indisponível');
        const accountNames = accountSnaps.map((item) => String((item.data() || {}).displayName || '').trim());
        if (accountNames.some((name) => !name)) throw new HttpsError('failed-precondition', 'nome de inscrito indisponível');
        const [matchSnap, groupSnap, participantSnap, opponentHistorySnap, checkedInSnap,
          woClaimsSnap, woLogSnap] = await Promise.all([
          tx.get(ref.collection(_tSplitFn.colecaoDaParte('matches'))),
          tx.get(ref.collection(_tSplitFn.colecaoDaParte('grupos'))),
          tx.get(ref.collection(_tSplitFn.colecaoDaParte('participants'))),
          tx.get(ref.collection(_tSplitFn.colecaoDaParte('opponentHistory'))),
          tx.get(ref.collection(_tSplitFn.colecaoDaParte('checkedIn'))),
          tx.get(ref.collection(_tSplitFn.colecaoDaParte('woClaims'))),
          tx.get(ref.collection(_tSplitFn.colecaoDaParte('woLog'))),
        ]);
        let planned;
        try {
          planned = _renameCanonicalParticipant.plan(t, registrations,
            { oldName, newName, manualParticipantId }, accountNames,
            matchSnap.docs.concat(groupSnap.docs, participantSnap.docs, opponentHistorySnap.docs,
              checkedInSnap.docs, woClaimsSnap.docs, woLogSnap.docs)
              .map((doc) => ({ ref: doc.ref, data: doc.data() || {} })));
        } catch (err) { throw new HttpsError('failed-precondition', err.message); }
        if (!planned.changed) return { ok: true, changed: false };
        tx.update(registrationSnap.docs.find((doc) => doc.id === planned.target.registrationId).ref,
          { manualDisplayName: newName, manualNameKey: _historicalAthleteClaim.nameKey(newName), updatedAt: _FV.serverTimestamp() });
        planned.documents.forEach((item) => tx.set(item.ref, item.data));
        tx.update(ref, Object.assign({ updatedAt: _FV.serverTimestamp(),
          _phaseReadCertificate: _FV.delete() }, planned.rootPatch));
        recordNameChange();
        return { ok: true, changed: true, oldName, newName };
      }
      const hydrated = await _splitParts.hidratar(tx, ref, t);
      const before = JSON.parse(JSON.stringify(hydrated));
      let renamed;
      try { renamed = _participantRename.renameTournamentParticipant(hydrated, { oldName, newName, manualParticipantId }); }
      catch (err) { throw new HttpsError("failed-precondition", err && err.message ? err.message : "não foi possível renomear participante"); }
      if (!renamed.changed) return { ok: true, changed: false };
      _splitParts.gravar(tx, ref, before, Object.assign({}, renamed.update, { updatedAt: new Date().toISOString() }));
      recordNameChange();
      return { ok: true, changed: true, oldName, newName };
    });
  }
);

// CAMIS: nomes são inscrições manuais. Corrigir o rótulo mantém a identidade;
// substituir cria outra inscrição. A foto pós-sorteio muda na mesma transação,
// para que "Resetar teste" nunca ressuscite o nome anterior.
exports.editCamisManualParticipant = onCall(
  { region:'us-central1',memory:'1GiB',timeoutSeconds:540,cors:APP_ORIGINS },
  async request => {
    const uid = request.auth && request.auth.uid;
    if (uid !== _camisManualEdit.OWNER) throw new HttpsError('permission-denied','só a organização do CAMIS pode editar atletas');
    const data = request.data || {};
    if (String(data.tournamentId || '') !== _camisManualEdit.ID)
      throw new HttpsError('invalid-argument','torneio CAMIS inválido');
    const action = String(data.action || ''),oldName = String(data.oldName || '').trim();
    const newName = String(data.newName || '').trim();
    const manualParticipantId = String(data.manualParticipantId || '').trim();
    const now = admin.firestore.Timestamp.now();
    const newManualParticipantId = action === 'replace' ? 'manual-camis-sub-' + require('node:crypto').randomUUID() : '';
    const db = admin.firestore(),ref = db.collection('tournaments').doc(_camisManualEdit.ID);
    const baselineRef = db.collection('tournamentRehearsalBaselines').doc(_camisManualEdit.ID);
    const historyRef = db.collection('tournamentRosterHistory').doc(_camisManualEdit.ID);
    const historyId = require('node:crypto').randomUUID();
    return db.runTransaction(async tx => {
      const [rootSnap,baseSnap,historySnap] = await Promise.all([tx.get(ref),tx.get(baselineRef),tx.get(historyRef)]);
      if (!rootSnap.exists || !baseSnap.exists) throw new HttpsError('failed-precondition','torneio ou fotografia ausente');
      const [registrationSnap,matchSnap] = await Promise.all([
        tx.get(ref.collection('registrations')),tx.get(ref.collection('matches'))
      ]);
      let planned;
      try {
        planned = _camisManualEdit.plan({ tournament:{ id:_camisManualEdit.ID,...rootSnap.data() },
          baseline:baseSnap.data(),registrations:registrationSnap.docs.map(doc => ({ id:doc.id,data:doc.data() })),
          matches:matchSnap.docs.map(doc => ({ id:doc.id,data:doc.data() })),
          action,oldName,newName,manualParticipantId,newManualParticipantId,now });
      } catch (error) { throw new HttpsError('failed-precondition',error.message); }
      const targetRef = ref.collection('registrations').doc(planned.target.id);
      const nextRoot = { ...planned.nextRoot, updatedAt:now };
      if (Object.prototype.hasOwnProperty.call(rootSnap.data(), 'editorDraftV1'))
        nextRoot.editorDraftV1 = rootSnap.data().editorDraftV1;
      else delete nextRoot.editorDraftV1;
      tx.set(ref,nextRoot);
      tx.set(baselineRef,planned.nextBaseline);
      if (action === 'rename') {
        tx.update(targetRef,{ manualDisplayName:newName,manualNameKey:_historicalAthleteClaim.nameKey(newName),updatedAt:now });
      } else {
        if (planned.nextReg.participantKind !== 'manual' ||
            !_historicalAthleteClaim.nameKey(planned.nextReg.manualDisplayName) ||
            planned.nextReg.manualDisplayName !== newName) {
          throw new HttpsError('failed-precondition', 'inscrição substituta sem identidade manual válida');
        }
        tx.update(targetRef,{ status:'withdrawn',withdrawnReason:'replaced',updatedAt:now });
        tx.create(ref.collection('registrations').doc(planned.nextReg.registrationId),{
          ...planned.nextReg,manualNameKey:_historicalAthleteClaim.nameKey(planned.nextReg.manualDisplayName),
        });
      }
      planned.liveMatches.forEach(item => tx.set(ref.collection('matches').doc(item.id),item.data));
      tx.set(historyRef, { schema:1, updatedAt:now.toDate().toISOString(),
        events:_tournamentRosterHistory.append(historySnap.exists ? historySnap.data().events : [],
          { id:historyId, kind:action === 'replace' ? 'substitution' : 'rename',
            fromName:oldName, toName:newName, manualParticipantId:action === 'replace'
              ? newManualParticipantId : manualParticipantId, group:planned.group,
            category:planned.category, at:now.toDate().toISOString() }) });
      return { ok:true,action,oldName,newName,category:planned.category,group:planned.group,
        updatedGames:planned.liveMatches.length,completedGamesPreserved:planned.completedGames };
    });
  }
);

/* ═══ GRUPO GERAL DO TORNEIO · porta CF estreita ════════════════════════════════
 * O link geral mora no documento do torneio, mas ainda assim não pode ser salvo pela
 * fotografia da aba: uma edição atrasada apagaria dados que chegaram em outra sessão.
 * O cliente manda apenas link/null e operationId; autor, data e autorização pertencem
 * ao servidor. O grupo de JOGO continua na porta acima porque pode morar em subcoleção.
 */
exports.setTournamentWhatsAppGroup = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const pedido = request.data || {};
    const tournamentId = String(pedido.tournamentId || "");
    const operationId = String(pedido.operationId || "");
    const stampNotification = pedido.action === "stamp-notification";
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId é obrigatório");
    if (!_WA_UUID_V4_RE.test(operationId)) throw new HttpsError("invalid-argument", "operationId tem que ser um UUID v4");
    const apagar = !stampNotification && (pedido.link === null || pedido.link === undefined || String(pedido.link) === "");
    const link = apagar ? null : _waNormalizaLink(pedido.link);
    if (!stampNotification && !apagar && !link) throw new HttpsError("invalid-argument", "link inválido — só https://chat.whatsapp.com/<código>");

    const db = admin.firestore();
    let byName = String((request.auth.token && request.auth.token.name) || "");
    try {
      const user = await db.collection("users").doc(callerUid).get();
      if (user.exists) byName = String((user.data() || {}).displayName || byName || "");
    } catch (_e) { /* nome é só apresentação */ }
    const agora = Date.now();
    const ref = db.collection("tournaments").doc(tournamentId);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const t = snap.data() || {};
      if (!_isTournamentOrgCaller(t, callerUid)) throw new HttpsError("permission-denied", "só a organização altera o grupo geral");
      const atual = t.waGroup || null;
      if (stampNotification) {
        if (!atual || !atual.link) throw new HttpsError("failed-precondition", "grupo geral não existe");
        if (atual.lastNotificationOpId === operationId) return { ok: true, jaAplicado: true, waGroup: atual };
        const notifyLog = Array.isArray(atual.notifyLog) ? atual.notifyLog.slice(0, 19) : [];
        notifyLog.unshift({ at: agora, byUid: callerUid, byName: byName });
        const valorNotificado = Object.assign({}, atual, {
          notifiedAt: agora,
          notifyCount: (Number(atual.notifyCount) || 0) + 1,
          notifyLog: notifyLog,
          lastNotificationOpId: operationId
        });
        tx.update(ref, { waGroup: valorNotificado, updatedAt: new Date(agora).toISOString() });
        return { ok: true, jaAplicado: false, waGroup: valorNotificado };
      }
      if (atual && atual.opId === operationId) return { ok: true, jaAplicado: true, waGroup: atual };
      if (apagar && !atual) return { ok: true, jaAplicado: true, waGroup: null };
      const valor = apagar ? null : { link: link, byUid: callerUid, byName: byName, at: agora, opId: operationId };
      const FieldValue = admin.firestore.FieldValue;
      tx.update(ref, { waGroup: valor === null ? FieldValue.delete() : valor, updatedAt: new Date(agora).toISOString() });
      return { ok: true, jaAplicado: false, waGroup: valor };
    });
  }
);

/* ═══ PROPOR DATAS · a porta do AGENDAMENTO por jogo ═══════════════════════════════════
 * Gêmea de `setMatchWhatsAppGroup`, pelo MESMO buraco (medido no Confra em 03/set/2026):
 * `schedule-poll.js` gravava `m.schedule`/`scheduledAt` em memória e persistia com
 * `saveTournament(t)` → `.set(merge)` no DOCUMENTO. Num torneio DIVIDIDO os jogos moram na
 * subcoleção (`allow write: if false` pro cliente): a tela dizia "proposto", o card mostrava,
 * e NADA chegava ao banco — 9 jogos com schedule, todos de agosto (antes da divisão), zero
 * depois. Quem propôs não via mais; os outros nunca viram.
 * Regras: quem joga o confronto propõe/vota; organizador aponta (kind 'organizer') e roda a
 * grade ('estimate'); `espelharGrupo` copia scheduledAt/By/Kind pros irmãos do Rei/Rainha.
 * Aceita UM jogo ou um LOTE (`jogos[]`, ≤300 — a grade estimada escreve dezenas de uma vez).
 * Idempotente por `operationId` (UUID v4): o retry da quadra sem sinal não grava duas vezes. */
const _SCH_KINDS = ["estimate", "organizer", "consensus"];
// Regra legada das propostas/grupos. A agenda operacional tem a guarda adicional
// `_scheduleHasRealPlayAgenda`, espelhada por `_schPartidaImovel` no cliente/vendor.
function _scheduleHasRealPlay(m) {
  if (!m || typeof m !== "object") return false;
  if (m.liveScored === true || m.startedAt || m.resultAt || m.wo === true || m.winner != null) return true;
  if (Array.isArray(m.sets) && m.sets.length > 0) return true;
  return ((typeof m.scoreP1 === "number" && m.scoreP1 > 0) || (typeof m.scoreP2 === "number" && m.scoreP2 > 0)) && !m.wo;
}
function _scheduleHasRealPlayAgenda(m) {
  return _scheduleHasRealPlay(m) || !!(m && (m.completedAt || (m.pendingResult && m.pendingResult.proposedAt)));
}
function _scheduleDayInSaoPaulo(iso) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone:'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit'
  }).formatToParts(new Date(iso));
  const value = type => (parts.find(part => part.type === type) || {}).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}
function _schSaneiaSchedule(s) {
  if (s === null || s === undefined) return null;
  if (typeof s !== "object" || Array.isArray(s)) throw new HttpsError("invalid-argument", "schedule tem que ser objeto");
  const out = {};
  const opts = Array.isArray(s.options) ? s.options : [];
  if (opts.length > 80) throw new HttpsError("invalid-argument", "schedule.options: no máximo 80 propostas");
  out.options = opts.filter((o) => o && typeof o === "object").map((o) => {
    const q = { id: String(o.id || ""), kind: (o.kind === "weekly" ? "weekly" : "date"), time: String(o.time || ""), byUid: String(o.byUid || "") };
    if (q.kind === "date") q.dateISO = String(o.dateISO || "");
    else q.weekdays = (Array.isArray(o.weekdays) ? o.weekdays : []).map(String).slice(0, 7);
    return q;
  });
  out.votes = (s.votes && typeof s.votes === "object" && !Array.isArray(s.votes)) ? s.votes : {};
  out.dayVotes = (s.dayVotes && typeof s.dayVotes === "object" && !Array.isArray(s.dayVotes)) ? s.dayVotes : {};
  if (s.knownSides && typeof s.knownSides === "object") {
    out.knownSides = { p1: String(s.knownSides.p1 || "").slice(0, 500),
      p2: String(s.knownSides.p2 || "").slice(0, 500) };
  }
  if (s.enabledAt) out.enabledAt = String(s.enabledAt);
  if (JSON.stringify(out).length > 24000) throw new HttpsError("invalid-argument", "schedule grande demais");
  return out;
}
exports.setMatchSchedule = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const pedido = request.data || {};
    const tournamentId = String(pedido.tournamentId || "");
    const operationId = String(pedido.operationId || "");
    const sandbox = pedido.sandbox === true;
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId é obrigatório");
    if (sandbox !== tournamentId.startsWith("sb_")) throw new HttpsError("invalid-argument", "destino sandbox inválido");
    if (!_WA_UUID_V4_RE.test(operationId)) throw new HttpsError("invalid-argument", "operationId tem que ser um UUID v4");
    const espelharGrupo = !!pedido.espelharGrupo;
    const operational = pedido.operational === true;
    const baseScheduleRevision = pedido.baseScheduleRevision == null ? null : Number(pedido.baseScheduleRevision);
    if (baseScheduleRevision !== null && (!Number.isInteger(baseScheduleRevision) || baseScheduleRevision < 0)) throw new HttpsError("invalid-argument", "baseScheduleRevision inválida");
    // forma singular (um jogo) ou lote (`jogos[]`)
    const lote = Array.isArray(pedido.jogos) ? pedido.jogos
      : [{ matchId: pedido.matchId, schedule: pedido.schedule, scheduledAt: pedido.scheduledAt, scheduledBy: pedido.scheduledBy, scheduledKind: pedido.scheduledKind, court: pedido.court, scheduleLocked: pedido.scheduleLocked, scheduleSource: pedido.scheduleSource }];
    if (!lote.length || lote.length > 300) throw new HttpsError("invalid-argument", "jogos: entre 1 e 300");
    const itens = lote.map((j) => {
      if (!j || !j.matchId) throw new HttpsError("invalid-argument", "cada jogo precisa de matchId");
      const kind = (j.scheduledKind === null || j.scheduledKind === undefined || j.scheduledKind === "") ? null : String(j.scheduledKind);
      if (kind !== null && _SCH_KINDS.indexOf(kind) === -1) throw new HttpsError("invalid-argument", "scheduledKind inválido");
      const at = (j.scheduledAt === null || j.scheduledAt === undefined || j.scheduledAt === "") ? null : String(j.scheduledAt);
      if (at !== null && isNaN(new Date(at).getTime())) throw new HttpsError("invalid-argument", "scheduledAt não é uma data");
      const temScheduledGameNumber = j.scheduledGameNumber !== undefined;
      const scheduledGameNumber = temScheduledGameNumber ? Number(j.scheduledGameNumber) : null;
      if (temScheduledGameNumber && (!Number.isInteger(scheduledGameNumber) || scheduledGameNumber < 1)) throw new HttpsError("invalid-argument", "scheduledGameNumber inválido");
      const temCourt = j.court !== undefined;
      const court = temCourt && j.court != null ? String(j.court).trim() : null;
      if (court && court.length > 80) throw new HttpsError("invalid-argument", "quadra longa demais");
      const temScheduleLocked = j.scheduleLocked !== undefined;
      if (temScheduleLocked && typeof j.scheduleLocked !== "boolean") throw new HttpsError("invalid-argument", "scheduleLocked inválido");
      const temScheduleSource = j.scheduleSource !== undefined;
      const scheduleSource = temScheduleSource ? String(j.scheduleSource || "") : null;
      if (temScheduleSource && ["estimate", "organizer"].indexOf(scheduleSource) === -1) throw new HttpsError("invalid-argument", "scheduleSource inválido");
      const profileOptions = j.profileOptions === undefined ? null : j.profileOptions;
      if (profileOptions !== null && (!Array.isArray(profileOptions) || profileOptions.length > 24 || j.schedule != null || at != null || kind != null)) {
        throw new HttpsError("invalid-argument", "propostas do perfil inválidas");
      }
      return {
        matchId: String(j.matchId),
        // ⛔ só escreve `schedule` quando ele VEM como objeto. Ausente/null = não toca: o organizador
        // apontar a data (sem mandar schedule) NÃO pode apagar as propostas dos jogadores — o teste ⑤ pegou.
        temSchedule: !!(j.schedule && typeof j.schedule === "object" && !Array.isArray(j.schedule)),
        schedule: (j.schedule && typeof j.schedule === "object" && !Array.isArray(j.schedule)) ? _schSaneiaSchedule(j.schedule) : null,
        scheduledAt: at,
        temScheduledGameNumber: temScheduledGameNumber, scheduledGameNumber: scheduledGameNumber,
        scheduledBy: (j.scheduledBy === null || j.scheduledBy === undefined) ? null : String(j.scheduledBy),
        scheduledKind: kind,
        temCourt: temCourt, court: court,
        temScheduleLocked: temScheduleLocked, scheduleLocked: j.scheduleLocked,
        temScheduleSource: temScheduleSource, scheduleSource: scheduleSource,
        profileOptions: profileOptions,
      };
    });
    const db = admin.firestore();
    const agoraIso = new Date().toISOString();
    const docRef = db.collection(sandbox ? "sandboxes" : "tournaments").doc(tournamentId);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      if (sandbox) await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => tx.get(sourceRef));
      else if ((snap.data() || {}).isSandbox === true) throw new HttpsError("not-found", "torneio não existe");
      const t = await _tSplitFn.montarDoBanco(snap.data(), async (colecao) => {
        const s = await tx.get(docRef.collection(colecao));
        return s.docs.map((x) => x.data());
      });
      /* ⛔ ESCRITA DE JOGO USA AS PARTES CANÔNICAS, NÃO O MARCADOR LEGADO.
       * Sem `_semPesados`, `matches` continua fora do documento; gravar a data no pai cria
       * só uma cópia órfã que o montador ignora. [[project_torneio_nasce_dividido]] */
      const fora = _tSplitFn.partesDe(t);
      const regs = (_tSplitFn.dividir(JSON.parse(JSON.stringify(t)), ["matches"]) || {}).matches || [];
      const souOrg = _isTournamentOrgCaller(t, callerUid);
      if ((operational || baseScheduleRevision !== null) && !souOrg) throw new HttpsError("permission-denied", "só a organização reorganiza a agenda operacional");
      const scheduleRevision = Number(t.scheduleRevision || 0);
      const alvos = itens.map((it) => {
        const alvo = regs.find((r) => r && r.jogo && r.jogo.id != null && String(r.jogo.id) === it.matchId);
        if (!alvo) throw new HttpsError("not-found", "jogo " + it.matchId + " não existe neste torneio");
        // ⛔ O dia é propriedade da dupla sorteada, não sugestão da UI. Vale para
        // grade automática, escolha do organizador e proposta do participante.
        const requiredDay = String(alvo.jogo.requiredDay || "");
        if (requiredDay && it.scheduledAt && _scheduleDayInSaoPaulo(it.scheduledAt) !== requiredDay) {
          throw new HttpsError("failed-precondition", "jogo " + it.matchId + " deve ocorrer em " + requiredDay);
        }
        if (requiredDay && it.temSchedule && it.schedule.options.some((option) =>
          option.kind === "date" && String(option.dateISO || "").slice(0, 10) !== requiredDay)) {
          throw new HttpsError("failed-precondition", "proposta fora do dia obrigatório do jogo " + it.matchId);
        }
        const freshSides = _matchKnownSides(alvo.jogo);
        // A UI permite PROPOR com um lado só. CONFIRMAR por consenso é outra
        // operação: a porta também exige os dois lados, mesmo se chamada fora da UI.
        // Estimativas da grade e decisão expressa do organizador não são consenso.
        if (it.scheduledAt && it.scheduledKind !== "organizer" &&
            it.scheduledKind !== "estimate" &&
            (!freshSides.p1 || !freshSides.p2)) {
          throw new HttpsError("failed-precondition", "consenso exige os dois lados definidos");
        }
        if (it.temSchedule) {
          const currentSides = freshSides;
          // A organização pode preparar qualquer jogo futuro antes de conhecer
          // os lados; participante não pode propor data para um jogo vazio.
          // Nenhum dos dois pode abrir proposta depois de iniciado o jogo.
          if (alvo.jogo.isBye || alvo.jogo.isSitOut ||
              alvo.jogo.p1 === "BYE" || alvo.jogo.p2 === "BYE" ||
              (!currentSides.p1 && !currentSides.p2 && !souOrg) ||
              _scheduleHasRealPlayAgenda(alvo.jogo)) {
            throw new HttpsError("failed-precondition", "jogo não aceita propostas novas");
          }
          const oldSides = alvo.jogo.schedule && alvo.jogo.schedule.knownSides;
          if (!_matchKnownSidesValid(oldSides, currentSides, alvo.jogo) &&
              !_matchKnownSidesExact(it.schedule.knownSides, currentSides)) {
            throw new HttpsError("failed-precondition", "proposta do confronto anterior: recarregue o jogo");
          }
          // Carimbo é derivado do snapshot fresco, nunca da string do cliente.
          it.schedule.knownSides = _matchKnownSidesValid(oldSides, currentSides, alvo.jogo)
            ? _matchKnownSidesMerged(oldSides, currentSides) : currentSides;
        }
        if (!souOrg) {
          const elenco = _waRoster.matchRoster(t, alvo.jogo) || [];
          if (elenco.indexOf(callerUid) === -1) throw new HttpsError("permission-denied", "só quem joga este confronto — ou quem organiza o torneio — mexe nas datas");
          if (it.scheduledKind === "organizer" || it.scheduledKind === "estimate") throw new HttpsError("permission-denied", "só o organizador aponta ou estima horário");
        }
        if (it.profileOptions !== null) {
          const elenco = _waRoster.matchRoster(t, alvo.jogo) || [];
          if (elenco.indexOf(callerUid) === -1 || alvo.jogo.scheduledAt) throw new HttpsError("failed-precondition", "proposta de perfil exige jogador em jogo não agendado");
          const sanitized = _schSaneiaSchedule({ options: it.profileOptions }).options;
          const prefix = "sp_av_" + callerUid + "_";
          const seen = new Set();
          sanitized.forEach((o) => {
            const day = Number((o.weekdays || [])[0]);
            const expectedId = prefix + day + "_" + String(o.time || "").replace(":", "");
            if (o.kind !== "weekly" || o.byUid !== callerUid || o.weekdays.length !== 1 ||
                !Number.isInteger(day) || day < 0 || day > 6 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(o.time) ||
                o.id !== expectedId || seen.has(o.id)) throw new HttpsError("invalid-argument", "proposta semanal de perfil inválida");
            seen.add(o.id);
          });
          const fresh = alvo.jogo.schedule && _matchKnownSidesValid(alvo.jogo.schedule.knownSides, freshSides, alvo.jogo)
            ? _schSaneiaSchedule(alvo.jogo.schedule) : _schSaneiaSchedule({});
          const oldAuto = fresh.options.filter((o) => o.byUid === callerUid && o.id.startsWith(prefix));
          const kept = fresh.options.filter((o) => !(o.byUid === callerUid && o.id.startsWith(prefix)));
          if (kept.length + sanitized.length > 80) throw new HttpsError("failed-precondition", "limite de propostas deste jogo atingido");
          const removed = new Set(oldAuto.map((o) => o.id).filter((id) => !seen.has(id)));
          [fresh.votes, fresh.dayVotes].forEach((votes) => Object.keys(votes || {}).forEach((uid) => {
            removed.forEach((id) => { if (votes[uid]) delete votes[uid][id]; });
          }));
          fresh.options = kept.concat(sanitized);
          fresh.knownSides = freshSides;
          if (!fresh.enabledAt) fresh.enabledAt = agoraIso;
          it.schedule = _schSaneiaSchedule(fresh);
          it.temSchedule = true;
        }
        if ((it.temCourt || it.temScheduleLocked || it.temScheduleSource) && !souOrg) throw new HttpsError("permission-denied", "só a organização define quadra e trava agenda");
        if (operational && _scheduleHasRealPlayAgenda(alvo.jogo)) throw new HttpsError("failed-precondition", "jogo " + it.matchId + " já começou ou terminou e não pode ser realocado");
        return { it, alvo };
      });
      // idempotência: a MESMA operação já foi aplicada (retry da quadra sem sinal)
      if (alvos.every(({ alvo }) => alvo.jogo && alvo.jogo.scheduleOpId === operationId)) {
        return { ok: true, jaAplicado: true, scheduleRevision: scheduleRevision, jogos: alvos.map(({ alvo }) => ({ matchId: String(alvo.jogo.id), schedule: alvo.jogo.schedule || null, scheduledAt: alvo.jogo.scheduledAt || null, scheduledBy: alvo.jogo.scheduledBy || null, scheduledKind: alvo.jogo.scheduledKind || null, court: alvo.jogo.court || null })), espelhados: [] };
      }
      if (baseScheduleRevision !== null && baseScheduleRevision !== scheduleRevision) {
        throw new HttpsError("aborted", "a agenda foi alterada em outra tela", { code: "schedule-revision-stale", expected: baseScheduleRevision, actual: scheduleRevision });
      }
      const espelhados = [];
      const saida = [];
      const camposDe = (it) => {
        if (it.profileOptions !== null) return { schedule: it.schedule, scheduleOpId: operationId, scheduleTouchedAt: agoraIso };
        const c = { scheduledAt: it.scheduledAt, scheduledBy: it.scheduledBy, scheduledKind: it.scheduledKind, scheduleOpId: operationId, scheduleTouchedAt: agoraIso };
        if (it.temScheduledGameNumber) c.scheduledGameNumber = it.scheduledGameNumber;
        if (it.temSchedule) c.schedule = it.schedule;
        if (it.temCourt) c.court = it.court;
        if (it.temScheduleLocked) c.scheduleLocked = it.scheduleLocked;
        if (it.temScheduleSource) c.scheduleSource = it.scheduleSource;
        return c;
      };
      if (fora.indexOf("matches") !== -1) {
        const FieldPath = admin.firestore.FieldPath;
        const FieldValue = admin.firestore.FieldValue;
        const col = docRef.collection(_tSplitFn.colecaoDaParte("matches"));
        const grava = (reg, campos) => {
          const k = _tSplitFn.chaveDoRegistro(reg);
          if (!k) throw new HttpsError("failed-precondition", "jogo sem chave — recuso gravar sem identidade");
          const args = [];
          Object.keys(campos).forEach((campo) => {
            const v = campos[campo];
            args.push(new FieldPath("jogo", campo), (v === null || v === undefined) ? FieldValue.delete() : v);
          });
          tx.update.apply(tx, [col.doc(k)].concat(args));
        };
        alvos.forEach(({ it, alvo }) => {
          const campos = camposDe(it);
          grava(alvo, campos);
          saida.push({ matchId: it.matchId, schedule: it.temSchedule ? it.schedule : (alvo.jogo.schedule || null), scheduledAt: it.scheduledAt, scheduledBy: it.scheduledBy, scheduledKind: it.scheduledKind });
          if (espelharGrupo) {
            _waIrmaosDoGrupo(regs, alvo.jogo).filter((r) => r !== alvo).forEach((r) => {
              grava(r, { scheduledAt: it.scheduledAt, scheduledBy: it.scheduledBy, scheduledKind: it.scheduledKind });
              espelhados.push(String(r.jogo.id));
            });
          }
        });
        _splitParts.gravar(tx, docRef, t, { updatedAt: agoraIso, scheduleRevision: operational ? scheduleRevision + 1 : scheduleRevision });
      } else {
        const cfg = (_tSplitFn.dividir(JSON.parse(JSON.stringify(t)), fora) || {}).config || {};
        const upd = {};
        const aplica = (reg, campos) => {
          const slot = _waSlotDoJogo(cfg, reg._loc);
          const jogo = slot && slot.arr[slot.i];
          if (!jogo) throw new HttpsError("failed-precondition", "não achei o jogo na estrutura do torneio");
          Object.keys(campos).forEach((campo) => {
            if (campos[campo] === null || campos[campo] === undefined) delete jogo[campo]; else jogo[campo] = campos[campo];
          });
          upd[slot.campo] = cfg[slot.campo];
        };
        alvos.forEach(({ it, alvo }) => {
          aplica(alvo, camposDe(it));
          saida.push({ matchId: it.matchId, schedule: it.temSchedule ? it.schedule : (alvo.jogo.schedule || null), scheduledAt: it.scheduledAt, scheduledBy: it.scheduledBy, scheduledKind: it.scheduledKind });
          if (espelharGrupo) {
            _waIrmaosDoGrupo(regs, alvo.jogo).filter((r) => r !== alvo).forEach((r) => {
              aplica(r, { scheduledAt: it.scheduledAt, scheduledBy: it.scheduledBy, scheduledKind: it.scheduledKind });
              espelhados.push(String(r.jogo.id));
            });
          }
        });
        upd.updatedAt = agoraIso;
        if (operational) upd.scheduleRevision = scheduleRevision + 1;
        _splitParts.gravar(tx, docRef, t, upd);
      }
      return { ok: true, jaAplicado: false, scheduleRevision: operational ? scheduleRevision + 1 : scheduleRevision, jogos: saida, espelhados: espelhados };
    });
  }
);
function _pairInvitationForCaller(tournament, callerUid, opts, isOrganizer) {
  if (isOrganizer && tournament.manualPairing !== 'athletes_only') return null;
  if ((tournament.manualPairing !== 'open' && tournament.manualPairing !== 'athletes_only') || !opts.uid1 || !opts.uid2 || opts.manualId1 || opts.manualId2) {
    throw new HttpsError('failed-precondition', 'formação por participante exige convite entre duas contas inscritas');
  }
  const pair = new Set([String(opts.uid1), String(opts.uid2)]);
  if (pair.size !== 2 || !pair.has(callerUid)) {
    throw new HttpsError('permission-denied', 'só a pessoa convidada pode aceitar a dupla');
  }
  const matches = (Array.isArray(tournament.pairRequests) ? tournament.pairRequests : []).filter((item) =>
    item && String(item.inviteeUid || '') === callerUid &&
    pair.has(String(item.inviterUid || '')) &&
    String(item.inviterUid || '') !== callerUid &&
    String(item.id || '') &&
    (!opts.pairRequestId || String(item.id) === opts.pairRequestId));
  if (matches.length !== 1) {
    throw new HttpsError('failed-precondition', 'convite de dupla ausente, alterado ou ambíguo');
  }
  return matches[0];
}

exports.formPair = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");

    const tournamentId = String((request.data && request.data.tournamentId) || "");
    const d = request.data || {};
    const sandbox = d.sandbox === true;
    const opts = { uid1: d.uid1 || "", manualId1: d.manualId1 || "", name1: d.name1 || "", uid2: d.uid2 || "", manualId2: d.manualId2 || "", name2: d.name2 || "", categoryId: d.categoryId || "", pairRequestId: String(d.pairRequestId || ''), changeRule: !!d.changeRule };
    // Nome serve para exibir a dupla, nunca para selecionar quem será alterado.
    // Esta fronteira protege inclusive clientes antigos que ainda tenham JS em cache.
    if (!tournamentId || (!opts.uid1 && !opts.manualId1) || (!opts.uid2 && !opts.manualId2)) {
      throw new HttpsError("invalid-argument", "tournamentId e os dois IDs de participante são obrigatórios; nome não é identidade");
    }
    if (sandbox !== tournamentId.startsWith("sb_")) throw new HttpsError("not-found", "torneio não existe");

    const db = admin.firestore();
    const docRef = db.collection(sandbox ? "sandboxes" : "tournaments").doc(tournamentId);
    const out = await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const rawTournament = snap.data() || {};
      if (sandbox) await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => tx.get(sourceRef));
      else if (rawTournament.isSandbox === true) throw new HttpsError("not-found", "torneio não existe");
      const logicalId = sandbox ? String(rawTournament.sandboxOf) : tournamentId;
      if (_monarchPairPolicy.initialMonarchIndividualEnrollment(rawTournament)) {
        throw new HttpsError("failed-precondition", "Na fase inicial Rei/Rainha, as inscrições são individuais; as duplas só podem ser formadas depois da classificação.");
      }
      if (rawTournament.canonicalRegistrationMigration && rawTournament.canonicalRegistrationMigration.fingerprint) {
        if (opts.changeRule) throw new HttpsError("failed-precondition", "alteração de regra não faz parte da dupla canônica");
        if ((!opts.uid1 && !opts.manualId1) || (!opts.uid2 && !opts.manualId2)) {
          throw new HttpsError("invalid-argument", "dupla canônica exige UID ou ID manual; nome não é identidade");
        }
        const isOrg = sandbox || _isTournamentOrgCaller(rawTournament, callerUid);
        _pairInvitationForCaller(rawTournament, callerUid, opts, isOrg);
        const checked = await _loadCanonicalRosterForMutation(tx, docRef, rawTournament, logicalId);
        const reservations = Array.isArray(rawTournament.placeholderReservations) ? rawTournament.placeholderReservations : [];
        if ([opts.manualId1, opts.manualId2].filter(Boolean).some((id) => reservations.some((item) =>
          item && item.isPlaceholder === true && String(item.manualParticipantId || '') === String(id)))) {
          throw new HttpsError('failed-precondition', 'reserva precisa virar inscrição real antes de formar dupla');
        }
        if ([opts.uid1 ? 'uid:' + opts.uid1 : 'manual:' + opts.manualId1,
             opts.uid2 ? 'uid:' + opts.uid2 : 'manual:' + opts.manualId2].some((key) =>
          checked.registrations.some((item) => item && item.participantKey === key && item.isPlaceholder === true && item.status !== 'withdrawn'))) {
          throw new HttpsError('failed-precondition', 'placeholder não é inscrição real para formar dupla');
        }
        if (!opts.categoryId) throw new HttpsError("invalid-argument", "categoryId é obrigatório para formar dupla canônica");
        let decision;
        try {
          decision = _registrationMutations.pairParticipants(
            logicalId, checked.registrations,
            opts.uid1 ? { uid: opts.uid1 } : { manualParticipantId: opts.manualId1 },
            opts.uid2 ? { uid: opts.uid2 } : { manualParticipantId: opts.manualId2 },
            opts.categoryId
          );
        } catch (error) { throw new HttpsError("failed-precondition", error.message); }
        const pairRequests = Array.isArray(rawTournament.pairRequests)
          ? _pairCore.dropRequestsInvolving(rawTournament.pairRequests, [opts.uid1, opts.uid2].filter(Boolean)) : null;
        const next = _writeCanonicalRosterUpdates(tx, docRef, rawTournament, checked.registrations,
          decision.updates, logicalId, undefined, pairRequests ? { pairRequests } : undefined);
        return { outcome: "paired", participants: next.participants, pairRequests, canonical: true };
      }
      // Torneio DIVIDIDO: o elenco mora na subcoleção. Hidrata ANTES de decidir —
      // sem isto as regras rodam contra `participants: []`. Ver functions/split-parts.js.
      const t = await _splitParts.hidratar(tx, docRef, snap.data());
      _assertLegacyRosterStillAuthoritative(t);
      // Permissão: o organizador/co-host forma qualquer dupla; senão, o próprio (aceite de
      // convite) só pode formar dupla que INCLUA o seu uid.
      const isOrg = sandbox || _isTournamentOrgCaller(t, callerUid);
      _pairInvitationForCaller(t, callerUid, opts, isOrg);
      const r = _pairCore.computeFormPair(t, opts);
      if (r.updateData) _splitParts.gravar(tx, docRef, t, r.updateData);
      return r;
    });

    if (out.outcome === "alreadyPaired") {
      return { notFound: false, alreadyPaired: true, who: out.who || "", participants: out.participants };
    }
    if (out.outcome === "notFound") return { notFound: true, participants: out.participants };
    if (out.outcome === 'categoryRequired' || out.outcome === 'categoryMismatch' || out.outcome === 'mixedPairRequiresOneOfEachGender') {
      return { notFound: false, invalidPairing: out.outcome, participants: out.participants };
    }
    return { outcome: 'paired', notFound: false, participants: out.participants,
      pairRequests: out.canonical ? out.pairRequests : out.updateData && out.updateData.pairRequests,
      newName: out.newName };
  }
);

exports.splitPair = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");

    const tournamentId = String((request.data && request.data.tournamentId) || "");
    const d = request.data || {};
    const sandbox = d.sandbox === true;
    const opts = { id1: d.id1, id2: d.id2, uid1: d.uid1 || "", manualId1: d.manualId1 || "", uid2: d.uid2 || "", manualId2: d.manualId2 || "", categoryId: d.categoryId || "" };
    // Não aceitar id1/id2 textual: uma dupla só pode ser desfeita pelos dois
    // UID/manualParticipantId que a compõem.
    if (!tournamentId || (!opts.uid1 && !opts.manualId1) || (!opts.uid2 && !opts.manualId2)) {
      throw new HttpsError("invalid-argument", "tournamentId e os dois IDs de participante são obrigatórios; nome não é identidade");
    }
    if (sandbox !== tournamentId.startsWith("sb_")) throw new HttpsError("not-found", "torneio não existe");

    const db = admin.firestore();
    const docRef = db.collection(sandbox ? "sandboxes" : "tournaments").doc(tournamentId);
    const out = await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const rawTournament = snap.data() || {};
      if (sandbox) await _sandboxAutorizado(db, snap, callerUid, (sourceRef) => tx.get(sourceRef));
      else if (rawTournament.isSandbox === true) throw new HttpsError("not-found", "torneio não existe");
      const logicalId = sandbox ? String(rawTournament.sandboxOf) : tournamentId;
      if (rawTournament.canonicalRegistrationMigration && rawTournament.canonicalRegistrationMigration.fingerprint) {
        if (!opts.categoryId) throw new HttpsError("invalid-argument", "categoryId é obrigatório para desfazer dupla canônica");
        if ((!opts.uid1 && !opts.manualId1) || (!opts.uid2 && !opts.manualId2)) {
          throw new HttpsError("invalid-argument", "dupla canônica exige UID ou ID manual; nome não é identidade");
        }
        const checked = await _loadCanonicalRosterForMutation(tx, docRef, rawTournament, logicalId);
        let decision;
        try {
          decision = _registrationMutations.splitParticipants(
            logicalId, checked.registrations,
            opts.uid1 ? { uid: opts.uid1 } : { manualParticipantId: opts.manualId1 },
            opts.uid2 ? { uid: opts.uid2 } : { manualParticipantId: opts.manualId2 },
            opts.categoryId
          );
        } catch (error) { throw new HttpsError("failed-precondition", error.message); }
        const isOrg = sandbox || _isTournamentOrgCaller(rawTournament, callerUid);
        const isMember = opts.uid1 === callerUid || opts.uid2 === callerUid;
        if (!isOrg && !isMember) {
          throw new HttpsError("permission-denied", "só o organizador ou um membro da dupla podem desfazê-la");
        }
        const next = _writeCanonicalRosterUpdates(tx, docRef, rawTournament, checked.registrations, decision.updates, logicalId);
        return { outcome: "split", participants: next.participants, canonical: true };
      }
      // Torneio DIVIDIDO: o elenco mora na subcoleção. Hidrata ANTES de decidir —
      // sem isto as regras rodam contra `participants: []`. Ver functions/split-parts.js.
      const t = await _splitParts.hidratar(tx, docRef, snap.data());
      _assertLegacyRosterStillAuthoritative(t);
      const r = _pairCore.computeSplitPair(t, opts);
      // Permissão: organizador/co-host desfaz qualquer dupla; senão, um MEMBRO da dupla.
      const isOrg = sandbox || _isTournamentOrgCaller(t, callerUid);
      const isMember = r.outcome === "split" && (r.p1Uid === callerUid || r.p2Uid === callerUid);
      if (!isOrg && !isMember) {
        throw new HttpsError("permission-denied", "só o organizador ou um membro da dupla podem desfazê-la");
      }
      if (r.updateData) _splitParts.gravar(tx, docRef, t, r.updateData);
      return r;
    });

    if (out.outcome === "notFound") return { notFound: true, participants: out.participants };
    return { outcome: 'split', notFound: false, participants: out.participants };
  }
);

// ── Convite de CO-ORGANIZAÇÃO / TRANSFERÊNCIA → CF ────────────────────────────
// Aceitar convite estava 100% QUEBRADO no cliente (permission-denied determinístico):
// o aceite promove o co-host a 'active', o que MUDA adminUids, e a regra
// isCoHostAcceptanceDiff só permitia hasOnly(['coHosts','adminEmails']) — mas quem aceita
// AINDA NÃO é admin, então nenhuma cláusula cobria. Sentry SCOREPLACE-WEB-6R.
// A transferência, além disso, não conferia se quem aceitava era o DESTINATÁRIO.
// Aqui roda no Admin SDK: a regra deixa de ser o gate, esta função é.
// IDENTIDADE = UID SEMPRE (nunca e-mail/nome/telefone). Lógica pura em ./cohost-core.js.
// Deploy:  firebase deploy --only functions:respondHostInvite
const _coHostCore = require("./cohost-core");

// O e-mail fica somente no convite privado. O cargo é vinculado ao UID da conta
// que comprova esse endereço no Firebase Auth; o link sozinho não concede acesso.
exports.createTeamEmailInvite = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const role = String(data.role || "");
    const email = _tInvCore.normalizaEmail(data.email);
    if (!tournamentId || tournamentId.startsWith("sb_") || !_teamEmailInvite.roles[role] || !_tInvCore.emailValido(email)) {
      throw new HttpsError("invalid-argument", "torneio, cargo ou e-mail inválido");
    }
    const db = admin.firestore();
    const ref = db.collection("tournaments").doc(tournamentId);
    const secret = _teamEmailInvite.newSecret();
    const now = Date.now();
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const t = snap.data() || {};
      if (t.isSandbox === true || !_isTournamentOrgCaller(t, callerUid)) {
        throw new HttpsError("permission-denied", "só a organização envia convites");
      }
      const mailDoc = _teamEmailInvite.mailDoc({
        email, role, tournamentName: t.name, inviterName: t.organizerName,
        inviteId: secret.inviteId, token: secret.token, now
      });
      const reservation = await _tInvReserva.aplicarReserva(tx, {
        db, core: _tInvCore, uid: callerUid, tournamentId, email, cargo: role,
        agora: now, mailId: secret.mailId, mailDoc
      });
      if (!reservation.ok) return reservation;
      tx.set(db.collection("teamRoleInvites").doc(secret.inviteId), {
        tournamentId, role, email, identityKind: 'email', tokenHash: secret.tokenHash, senderUid: callerUid,
        mailId: secret.mailId, createdAtMs: now, expiresAtMs: now + _teamEmailInvite.EXPIRY_MS,
        consumedByUid: ""
      });
      return { ok: true };
    });
    if (!outcome.ok) {
      if (outcome.motivo === "invalido") throw new HttpsError("invalid-argument", "dados do convite inválidos");
      throw new HttpsError("resource-exhausted", outcome.motivo === "cooldown"
        ? "Aguarde dois minutos antes de reenviar para este e-mail."
        : "Limite diário de convites deste torneio atingido.");
    }
    return { ok: true };
  }
);

// Sem provedor de convite SMS no servidor: cria link limitado e devolve o texto
// para o compositor SMS do aparelho do organizador. Não afirma que enviou.
exports.createTeamPhoneInvite = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const role = String(data.role || "");
    const phone = _teamEmailInvite.normalizePhone(data);
    if (!tournamentId || tournamentId.startsWith("sb_") || !_teamEmailInvite.roles[role] || !phone) {
      throw new HttpsError("invalid-argument", "torneio, cargo ou telefone inválido");
    }
    const db = admin.firestore();
    const ref = db.collection("tournaments").doc(tournamentId);
    const secret = _teamEmailInvite.newSecret();
    const now = Date.now();
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      const t = snap.data() || {};
      if (t.isSandbox === true || !_isTournamentOrgCaller(t, callerUid)) {
        throw new HttpsError("permission-denied", "só a organização cria convites");
      }
      const reservation = await _tInvReserva.aplicarReserva(tx, {
        db, core: _tInvCore, uid: callerUid, tournamentId, phone,
        cargo: 'sms:' + role, agora: now, skipMail: true
      });
      if (!reservation.ok) return reservation;
      tx.set(db.collection("teamRoleInvites").doc(secret.inviteId), {
        tournamentId, role, phone, identityKind: 'phone', tokenHash: secret.tokenHash,
        senderUid: callerUid, createdAtMs: now, expiresAtMs: now + _teamEmailInvite.EXPIRY_MS,
        consumedByUid: ""
      });
      return { ok: true, name: String(t.name || 'torneio').slice(0, 120) };
    });
    if (!outcome.ok) {
      if (outcome.motivo === "invalido") throw new HttpsError("invalid-argument", "dados do convite inválidos");
      throw new HttpsError("resource-exhausted", outcome.motivo === "cooldown"
        ? "Aguarde dois minutos antes de gerar outro convite para este número."
        : "Limite diário de convites deste torneio atingido.");
    }
    const url = _teamEmailInvite.link(secret.inviteId, secret.token);
    return { ok: true, phone, smsText: 'Convite para ser ' + _teamEmailInvite.roles[role] +
      ' em ' + outcome.name + '. Entre no Scoreplace com este telefone verificado: ' + url };
  }
);

exports.claimTeamInvite = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const inviteId = String(data.inviteId || "");
    const token = String(data.token || "");
    if (!/^[a-f0-9]{36}$/.test(inviteId) || !/^[a-f0-9]{64}$/.test(token)) {
      throw new HttpsError("invalid-argument", "convite inválido");
    }
    const authUser = await admin.auth().getUser(callerUid);
    const verifiedEmail = authUser.emailVerified && !authUser.disabled
      ? _tInvCore.normalizaEmail(authUser.email) : "";
    const verifiedPhone = !authUser.disabled ? String(authUser.phoneNumber || '') : '';
    const db = admin.firestore();
    const inviteRef = db.collection("teamRoleInvites").doc(inviteId);
    const now = Date.now();
    return db.runTransaction(async (tx) => {
      const inviteSnap = await tx.get(inviteRef);
      if (!inviteSnap.exists) throw new HttpsError("not-found", "convite não encontrado");
      const invite = inviteSnap.data() || {};
      if (!_teamEmailInvite.matchesHash(invite.tokenHash, token)) {
        throw new HttpsError("permission-denied", "convite inválido");
      }
      if ((invite.identityKind === 'phone' && invite.phone !== verifiedPhone) ||
          (invite.identityKind !== 'phone' && invite.email !== verifiedEmail)) {
        throw new HttpsError("permission-denied", invite.identityKind === 'phone'
          ? "entre com o telefone convidado e confirme o SMS nesta conta"
          : "entre com o e-mail convidado e confirme esse e-mail nesta conta");
      }
      if (invite.consumedByUid) {
        if (invite.consumedByUid !== callerUid) throw new HttpsError("permission-denied", "convite já utilizado");
        return { ok: true, alreadyClaimed: true, tournamentId: invite.tournamentId, role: invite.role };
      }
      if (Number(invite.expiresAtMs) < now) throw new HttpsError("failed-precondition", "convite expirado");
      const tournamentRef = db.collection("tournaments").doc(String(invite.tournamentId || ""));
      const tournamentSnap = await tx.get(tournamentRef);
      if (!tournamentSnap.exists) throw new HttpsError("not-found", "torneio não existe");
      // memberUids depende dos inscritos; jogos e histórico não participam do convite.
      const t = await _splitParts.hidratar(tx, tournamentRef, tournamentSnap.data() || {}, ['participants']);
      if (t.isSandbox === true || !_isTournamentOrgCaller(t, invite.senderUid)) {
        throw new HttpsError("failed-precondition", "a organização deste convite mudou");
      }
      let update = null;
      if (invite.role === "cohost") {
        const result = _coHostCore.claimEmailCoHost(t, callerUid, new Date(now).toISOString());
        update = result.updateData;
      } else if (invite.role === "referee") {
        const profileSnap = await tx.get(db.collection("usersPublic").doc(callerUid));
        const profile = profileSnap.exists ? profileSnap.data() : {
          displayName: authUser.displayName || "Árbitro", photoURL: authUser.photoURL || ""
        };
        const result = _refereeRoster.claimEmail(t.arbitros, {
          action: "self-confirm", targetUid: callerUid, callerUid: invite.senderUid,
          profile, now: new Date(now).toISOString()
        });
        if (result.changed) update = {
          arbitros: result.arbitros,
          refereeUids: _testMode.refereeUids(t, result.arbitros.filter((entry) => entry.status === "confirmed").map((entry) => entry.uid).sort())
        };
      } else throw new HttpsError("failed-precondition", "cargo do convite inválido");
      if (update) _splitParts.gravar(tx, tournamentRef, t, Object.assign(update, { updatedAt: new Date(now).toISOString() }));
      tx.update(inviteRef, { consumedByUid: callerUid, consumedAtMs: now });
      if (invite.mailId) tx.delete(db.collection("mail").doc(String(invite.mailId)));
      return { ok: true, tournamentId: invite.tournamentId, role: invite.role };
    });
  }
);

exports.respondHostInvite = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");

    const d = request.data || {};
    const tournamentId = String(d.tournamentId || "");
    const inviteType = String(d.inviteType || "");
    const action = String(d.action || "");
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId é obrigatório");
    if (inviteType !== "cohost" && inviteType !== "transfer") {
      throw new HttpsError("invalid-argument", "inviteType deve ser cohost ou transfer");
    }
    if (action !== "accept" && action !== "reject") {
      throw new HttpsError("invalid-argument", "action deve ser accept ou reject");
    }

    // Perfil do caller (para preencher os campos DERIVADOS de exibição na transferência —
    // a identidade continua sendo só o uid).
    let callerName = (request.auth.token && request.auth.token.name) || "";
    const db = admin.firestore();
    try {
      const u = await db.collection("users").doc(callerUid).get();
      if (u.exists) {
        const ud = u.data() || {};
        callerName = ud.displayName || callerName || "";
      }
    } catch (_e) { /* perfil é só display; nunca derruba a resposta ao convite */ }

    const docRef = db.collection("tournaments").doc(tournamentId);
    const out = await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const inviteRef = inviteType === "cohost"
        ? db.collection("users").doc(callerUid).collection("notifications")
          .doc(_coHostCore.cohostInviteNotifId(tournamentId, callerUid)) : null;
      const inviteSnap = inviteRef ? await tx.get(inviteRef) : null;
      if (!snap.exists) {
        if (inviteSnap && inviteSnap.exists && (inviteSnap.data() || {}).inviteStatus === "pending") {
          tx.update(inviteRef, { inviteStatus: "canceled" });
        }
        return { outcome: "notFound" };
      }
      // Torneio DIVIDIDO: o elenco mora na subcoleção. Hidrata ANTES de decidir —
      // sem isto as regras rodam contra `participants: []`. Ver functions/split-parts.js.
      const t = await _splitParts.hidratar(tx, docRef, snap.data());
      const r = _coHostCore.computeRespondHostInvite(t, callerUid, inviteType, action);
      if (r.outcome !== "applied" || !r.updateData) {
        if (inviteSnap && inviteSnap.exists && (inviteSnap.data() || {}).inviteStatus === "pending") {
          tx.update(inviteRef, { inviteStatus: "canceled" });
        }
        return r;
      }

      const upd = Object.assign({}, r.updateData);
      // Transferência aceita: quem assume vira o organizador também nos campos de exibição.
      if (inviteType === "transfer" && action === "accept") {
        /* ⛔ QUEM ASSUME É UM UID E UM NOME (LGPD, 25/set/2026). A transferência regravava os três
         * campos de e-mail com o endereço de quem assume — reintroduzindo o dado no documento
         * público a cada troca de organizador. `creatorUid` (em `r.updateData`) é a identidade. */
        upd.organizerName = callerName || "";
      }
      upd.updatedAt = new Date().toISOString();
      _splitParts.gravar(tx, docRef, t, upd);
      if (inviteSnap && inviteSnap.exists && (inviteSnap.data() || {}).inviteStatus === "pending") {
        tx.update(inviteRef, { inviteStatus: "answered" });
      }
      return r;
    });

    if (out.outcome !== "applied") return { notFound: true };
    return {
      notFound: false, applied: true,
      inviteType, action,
      tournamentName: out.tournamentName || "",
      orgUid: out.orgUid || "",
      fromUid: out.fromUid || ""
    };
  }
);


/* ═══ CONVITES DE CO-ORGANIZAÇÃO · transação canônica ════════════════════════
 * Criar, cancelar e remover nunca grava a fotografia da aba. A resposta do convite
 * permanece em respondHostInvite, que autentica o destinatário. */
exports.mutateHostOrganization = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const action = String(data.action || "");
    const inviteType = String(data.inviteType || "");
    const targetUid = String(data.targetUid || "").trim();
    if (!tournamentId || !targetUid) throw new HttpsError("invalid-argument", "torneio e participante são obrigatórios");
    const db = admin.firestore();
    const sandbox = tournamentId.startsWith('sb_');
    const ref = db.collection(sandbox ? 'sandboxes' : 'tournaments').doc(tournamentId);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
      if (sandbox) {
        const raw = snap.data() || {};
        if (raw.isSandbox !== true || raw.sbState !== 'ready' || raw.notificationsMuted !== true ||
            raw.sandboxOwnerUid !== callerUid || !raw.sandboxOf) {
          throw new HttpsError('not-found', 'torneio não existe');
        }
      }
      const t = await _splitParts.hidratar(tx, ref, snap.data() || {});
      if (!_isTournamentOrgCaller(t, callerUid)) throw new HttpsError("permission-denied", "só a organização altera convites");
      let friendAccepted = false;
      let inviterName = "";
      let targetActive = true;
      let inviteRef = null;
      let inviteSnap = null;
      if (inviteType === "cohost" && action === "invite" && targetUid !== callerUid) {
        const friendRef = db.collection("friendships").doc(_amizadeAuth.pairId(callerUid, targetUid));
        const [friendSnap, targetSnap, callerSnap] = await Promise.all([
          tx.get(friendRef), tx.get(db.collection("users").doc(targetUid)), tx.get(db.collection("users").doc(callerUid))
        ]);
        const target = targetSnap.exists ? (targetSnap.data() || {}) : null;
        targetActive = !!target && target.deleted !== true && !target.deletedAt && !target.mergedInto;
        const caller = callerSnap.exists ? (callerSnap.data() || {}) : {};
        // Os caches antigos não concedem acesso a dados privados. Aqui servem apenas
        // para permitir um convite, que só se torna cargo após o destinatário aceitar.
        const reciprocalLegacy = !friendSnap.exists &&
          _coHostCore.canInviteHistoricalContact(caller, target, callerUid, targetUid);
        friendAccepted = targetActive && ((friendSnap.exists && (friendSnap.data() || {}).status === "accepted") || reciprocalLegacy);
        inviterName = callerSnap.exists ? String((callerSnap.data() || {}).displayName || "") : "";
      }
      if (inviteType === "cohost" && (action === "cancel" || action === "invite")) {
        inviteRef = db.collection("users").doc(targetUid).collection("notifications")
          .doc(_coHostCore.cohostInviteNotifId(tournamentId, targetUid));
        if (action === "cancel") inviteSnap = await tx.get(inviteRef);
      }
      const before = JSON.parse(JSON.stringify(t));
      const result = _coHostCore.computeMutateHostOrganization(t, callerUid, { action, inviteType, targetUid, friendAccepted });
      if (result.outcome === "forbidden") throw new HttpsError("permission-denied", "só o criador remove co-organizador");
      if (inviteType === "cohost" && action === "invite" && !targetActive) throw new HttpsError("failed-precondition", "conta destinatária indisponível");
      if (result.outcome === "invalidTarget") throw new HttpsError("failed-precondition", "participante inválido para organização");
      if (result.outcome !== "applied" || !result.updateData) return { ok: true, changed: false, tournamentName: t.name || "" };
      _splitParts.gravar(tx, ref, before, Object.assign({}, result.updateData, { updatedAt: new Date().toISOString() }));
      if (inviteRef && action === "invite" && !sandbox && !t.isSandbox && !_testMode.active(t)) {
        const now = new Date().toISOString();
        const baseUrl = "https://scoreplace.app/#cohost/";
        tx.set(inviteRef, {
          type: "cohost_invite", inviteStatus: "pending", tournamentId,
          tournamentName: String(t.name || "").slice(0, 240),
          fromUid: callerUid, fromName: inviterName, inviterName,
          message: (inviterName || "A organização") + " convidou você para organizar o torneio \"" + String(t.name || "").slice(0, 240) + "\".",
          level: "fundamental", read: false, createdAt: now,
          acceptUrl: baseUrl + "accept/" + encodeURIComponent(tournamentId) + "/cohost",
          rejectUrl: baseUrl + "reject/" + encodeURIComponent(tournamentId) + "/cohost"
        }, { merge: true });
      } else if (!sandbox && !t.isSandbox && inviteRef && action === "cancel" && inviteSnap && inviteSnap.exists &&
          (inviteSnap.data() || {}).inviteStatus === "pending") {
        tx.update(inviteRef, { inviteStatus: "canceled" });
      }
      return { ok: true, changed: true, action: result.action, inviteType: result.inviteType,
        targetUid: result.targetUid, targetName: result.targetName, tournamentName: result.tournamentName };
    });
  }
);

/* ⚰️ APOSENTADA EM 23/set/2026: `applyLetzplayScans`, e com ela o auto-preenchimento do navegador.
 *
 * ⛔ O QUE ELA FAZIA E POR QUE SAIU. Aplicava um scan do letzplay no PERFIL GLOBAL de cada inscrito
 * — gênero, categoria apurada, marca de procedência e histórico — por Admin SDK. E o documento que
 * ela lia, `letzplayScans/{uid}`, é escrito pelo NAVEGADOR: as Rules permitem que qualquer conta
 * autenticada escreva no scan de QUALQUER uid diferente da dela. Como criar torneio é livre, uma
 * conta qualquer alterava o cadastro de qualquer pessoa.
 *
 * ⛔ E NÃO DAVA PARA CONSERTAR COM CARIMBO. Duas saídas foram tentadas antes desta e caíram:
 *   · uma porta para a pessoa aplicar o PRÓPRIO scan PIORAVA o ataque — o scan forjado passaria a
 *     ser aplicado sozinho quando a vítima apenas abrisse o app (hoje as Rules barram a gravação);
 *   · carimbar procedência no servidor prova que UM ORGANIZADOR CHAMOU, não que o dado veio do
 *     letzplay: o payload é dele. Procedência de verdade exigiria o servidor falar com o letzplay.
 *
 * ⭐ A SAÍDA é a decisão do dono: o que o organizador traz vale DENTRO DO TORNEIO. A Análise lê o
 * scan direto (`scanMap`) e continua pintando sem ninguém logar — que era a regra original. O que
 * se perde é o scan preencher o perfil da pessoa; no perfil entra o que ela declarar.
 *
 * ⚠️ RESIDUAL declarado: app já instalado continua com a cópia velha e ainda grava o próprio
 * import até atualizar — inclusive por fila offline, depois do deploy.
 * ⛔ NÃO REINTRODUZIR: `tests/portas-aposentadas-nao-voltam.test.js` reprova o nome e o método no
 * servidor e nos três bundles, e o teste de emulador prova o ataque ponta a ponta.
 * [[project_categoria_do_organizador_vale_no_torneio]] */

// ─── Comunicado do organizador (fan-out server-side) ────────────────────────
// v2.4.61: ANTES o "Comunicar Inscritos" notificava cada inscrito num loop
// SEQUENCIAL no NAVEGADOR do organizador (~1 ida ao Firestore por pessoa).
// Em torneios grandes (Confra = 88 inscritos) isso (a) demorava ~30s travado em
// "Enviando…" sem feedback — parecia que "nada acontecia"; e (b) TRUNCAVA se a
// página fosse fechada/navegada antes do fim — comprovado: inscritos no fim da
// lista (com notificações LIGADAS) não recebiam o comunicado.
// Agora o cliente faz UMA chamada e o servidor entrega a todos de forma
// confiável e rápida, independente da página ficar aberta. Espelha exatamente
// _sendUserNotification + _dispatchChannels do cliente (plataforma + fila de
// e-mail digest).
exports.sendOrgCommunication = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 120, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");

    const tournamentId = String((request.data && request.data.tournamentId) || "");
    const rawMessage = String((request.data && request.data.message) || "").trim();
    const skipOpinionPollVoters = String((request.data && request.data.skipOpinionPollVoters) || "").trim();
    const skipCaller = !!(request.data && request.data.skipCaller);
    const targetUids = Array.isArray(request.data && request.data.targetUids) ? new Set((request.data.targetUids || []).map(String).filter(Boolean)) : null;
    let level = String((request.data && request.data.level) || "important");
    if (["fundamental", "important", "all"].indexOf(level) === -1) level = "important";
    if (!tournamentId || !rawMessage) {
      throw new HttpsError("invalid-argument", "tournamentId e message são obrigatórios");
    }

    const db = admin.firestore();
    // ⛔ ELENCO HIDRATADO — ver _lerTorneioComElenco. Lendo o doc CRU, num torneio dividido
    // `t.participants` é `[]`: a lista de destinatários saía VAZIA e o comunicado chegava
    // só no próprio organizador (que é acrescentado à lista logo abaixo) — sem erro nenhum
    // na tela, que é o que fazia isto passar despercebido.
    const t = await _lerTorneioComElenco(db, tournamentId);
    if (!t) throw new HttpsError("not-found", "torneio não existe");
    const skippedPoll = skipOpinionPollVoters && Array.isArray(t.opinionPolls)
      ? t.opinionPolls.find((p) => p && String(p.id) === skipOpinionPollVoters) : null;
    if (skipOpinionPollVoters && !skippedPoll) throw new HttpsError("not-found", "enquete não existe");
    const _hasPollVote = (uid) => {
      const v = skippedPoll && skippedPoll.votes && skippedPoll.votes[uid];
      if (Array.isArray(v)) return v.length > 0;
      return !!(v && typeof v === "object" && Object.keys(v).some((key) => {
        const answer = v[key]; return Array.isArray(answer) ? answer.length > 0 : !!(answer && ((answer.yes && answer.yes.length) || (answer.no && answer.no.length)));
      }));
    };

    // Sandbox/killswitch: torneio com notificações mudas não dispara comunicado.
    if (t && (t.testModeEnabled === true || t.isSandbox === true || t.notificationsMuted === true || t.organizerOnly === true)) {
      return { ok: true, muted: true, sent: 0 };
    }

    // Autorização: só organizador / co-organizador.
    const isOrg = _isTournamentOrgCaller(t, callerUid);
    if (!isOrg) throw new HttpsError("permission-denied", "só o organizador pode comunicar os inscritos");

    const fullMsg = '📢 Comunicado do organizador — "' + (t.name || "") + '": ' + rawMessage;

    // ── Coleta destinatários (todos os UIDs de cada inscrito; duplas têm 2) ──
    const parts = Array.isArray(t.participants)
      ? t.participants
      : (t.participants ? Object.values(t.participants) : []);
    const seenUids = {};
    const recipients = [];
    function _allUids(p) {
      if (typeof p !== "object" || !p) return [];
      const seen = {}; const out = [];
      function _add(u) { if (u && !seen[u]) { seen[u] = true; out.push(u); } }
      _add(p.uid); _add(p.p1Uid); _add(p.p2Uid);
      if (Array.isArray(p.participants)) p.participants.forEach((s) => { if (s) _add(s.uid); });
      return out;
    }
    parts.forEach((p) => {
      if (typeof p === "string") return;
      const uids = _allUids(p);
      uids.forEach((u) => {
        if (targetUids && !targetUids.has(String(u))) return;
        if ((skipCaller && u === callerUid) || (skippedPoll && _hasPollVote(u))) return;
        if (u && !seenUids[u]) { seenUids[u] = true; recipients.push({ uid: u }); }
      });
    });

    // v2.4.64: o organizador também RECEBE o próprio comunicado (como um inscrito)
    // pra conferir formatação/entrega e monitorar abertura no painel. Marca o
    // organizador na lista (ou adiciona, se ele não for inscrito).
    let orgInList = false;
    recipients.forEach((r) => {
      if (r.uid === callerUid) {
        r.isOrganizer = true; orgInList = true;
      }
    });
    if (!orgInList && !skipCaller && !targetUids) recipients.push({ uid: callerUid, isOrganizer: true });

    function _notifLevelAllowed(userLevel, notifLevel) {
      if (!userLevel || userLevel === "todas") return true;
      if (userLevel === "none") return false;
      if (userLevel === "importantes") return notifLevel === "fundamental" || notifLevel === "important";
      if (userLevel === "fundamentais") return notifLevel === "fundamental";
      return true;
    }

    const tUrl = "https://scoreplace.app/#tournaments/" + tournamentId;
    const _day = new Date().toISOString().slice(0, 10);
    function _msgHash(s) { let h = 0; for (let i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; } return (h >>> 0).toString(36); }
    function _notifDocId(uid) {
      const raw = ["organizer_communication", tournamentId, "", _day, _msgHash(fullMsg), uid].join("|");
      return raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 200);
    }

    const emails = [];
    let platformWritten = 0;
    const skipped = [];
    // v2.4.63: manifesto por destinatário pro painel de controle de comunicados.
    // Cada item: { uid, name, notifDocId, platform, email }.
    // "platform/email" = canal foi DISPARADO pra essa pessoa. A leitura (abriu) é
    // computada on-demand em getCommunicationStats (lê a notif), então o manifesto
    // é imutável — só registra o que foi enviado e por onde.
    // v1.2.9: o canal WhatsApp saiu — ver project_whatsapp_meta_2fa_block.
    const recipientDetails = [];

    // Resolve a PESSOA VIVA do inscrito → { uid, profile }, ou null. O inscrito guarda o
    // uid do dia da inscrição, e se a conta dele foi fundida depois esse uid virou LÁPIDE —
    // o doc ainda existe (`exists` é true), então o código antigo achava que tinha achado a
    // pessoa e mandava o comunicado pra uma caixa que ninguém abre. Custo zero: a porta lê o
    // mesmo `users/{uid}` que a linha seguinte já lia, e devolve o perfil junto.
    async function _resolvePessoa(r) {
      return r.uid ? await _userVivo.userVivo(db, String(r.uid)) : null;
    }

    // Concorrência limitada (chunks de 20) — rápido mesmo com centenas.
    const CHUNK = 20;
    for (let i = 0; i < recipients.length; i += CHUNK) {
      const slice = recipients.slice(i, i + CHUNK);
      await Promise.all(slice.map(async (r) => {
        try {
          const _pessoa = await _resolvePessoa(r);
          // Sem UID não existe conta a quem entregar; com UID sem resultado, o documento
          // sumiu ou a corrente de lápide está quebrada. Nunca resolver uma pessoa pelo
          // e-mail copiado no torneio evita que contato vire identidade.
          if (!_pessoa) {
            skipped.push({ uid: r.uid || "", reason: r.uid ? "no-user" : "no-uid" });
            return;
          }
          const uid = _pessoa.uid;
          const profile = _pessoa.data || {};
          const isOrganizer = r.isOrganizer === true || uid === callerUid;
          const userLevel = profile.notifyLevel || "todas";
          // Organizador recebe sempre o próprio comunicado (bypassa filtro de nível).
          if (!isOrganizer && !_notifLevelAllowed(userLevel, level)) { skipped.push({ uid, reason: "level-filtered" }); return; }

          const detail = {
            uid: uid,
            name: profile.displayName || profile.name || uid,
            isOrganizer: isOrganizer,
            notifDocId: "",
            platform: false,
            email: false,
          };

          // Notificação na plataforma (idempotente via doc ID determinístico).
          // Organizador sempre recebe a cópia in-app (mesmo com notifyPlatform off).
          if (isOrganizer || profile.notifyPlatform !== false) {
            const notifId = _notifDocId(uid);
            await db.collection("users").doc(uid).collection("notifications").doc(notifId).set({
              type: "organizer_communication",
              fromUid: callerUid,
              fromName: "",
              fromPhoto: "",
              tournamentId: tournamentId,
              tournamentName: t.name || "",
              message: fullMsg,
              createdAt: new Date().toISOString(),
              read: false,
            });
            platformWritten++;
            detail.platform = true;
            detail.notifDocId = notifId;
          }
          // Canal externo: e-mail (digest).
          // v2.4.86: guarda o endereço de e-mail no manifesto pra o painel
          // poder casar com bounces (delivery.state==='ERROR' na coleção `mail`)
          // e rebaixar o ✓✓ presumido só quando há negativa real de entrega.
          if (profile.notifyEmail !== false && profile.email) { emails.push(profile.email); detail.email = true; detail.emailAddr = String(profile.email).toLowerCase(); }
          recipientDetails.push(detail);
        } catch (e) {
          skipped.push({ uid: r.uid || "", reason: "error:" + (e && e.message || e) });
        }
      }));
    }

    // ── Fila de e-mail (digest consolidado por flushNotifEmailDigest) ──
    const WINDOWS = { fundamental: 5, important: 15, all: 30 };
    const mins = WINDOWS[level] != null ? WINDOWS[level] : 30;
    const nowMs = Date.now();
    /* ⛔⛔ O ID DO COMUNICADO É PRÉ-ALOCADO, e é por isto (24/set/2026).
     * A fila de e-mail era escrita ANTES de o comunicado existir (`.add()` gerava o id só
     * depois), então nada ligava um ao outro. Sem essa ligação, o relatório de entrega
     * atribuía a falha por ENDEREÇO + JANELA DE TEMPO — e um retorno de OUTRO comunicado ao
     * mesmo endereço, na mesma janela, entrava nesta conta.
     * Reservar o id antes custa nada e transforma "quem estava por perto" em "quem é deste
     * envio". [[feedback_chave_de_espelho_nunca_e_posicao]] */
    const commRef = db.collection("tournaments").doc(tournamentId)
      .collection("communications").doc();
    const commId = commRef.id;
    if (emails.length) {
      let batch = db.batch(); let n = 0;
      for (const email of emails) {
        const ref = db.collection("notif_email_queue").doc();
        batch.set(ref, {
          email: email,
          level: level,
          message: fullMsg,
          tournamentName: t.name || "",
          tournamentUrl: tUrl,
          createdAt: nowMs,
          flushAtMs: nowMs + mins * 60 * 1000,
          /* a procedência viaja com o item até o doc de `mail` (ver o digest) */
          commId: commId,
          tournamentId: String(tournamentId),
        });
        if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); }
      }
      if (n % 400 !== 0) await batch.commit();
    }

    // v1.2.9: a fila de WhatsApp saiu (número banido, portfólio Meta morto — ver
    // project_whatsapp_meta_2fa_block). O comunicado do organizador vai por
    // notificação in-app + e-mail. Sem canal, enfileirar só acumulava doc com
    // status:failed e mentia no painel ("enviado por WhatsApp").

    // ── Manifesto do comunicado (pro painel de controle do organizador) ──
    await commRef.set({
        rawMessage: rawMessage,
        fullMessage: fullMsg,
        level: level,
        sentByUid: callerUid,
        sentAt: new Date().toISOString(),
        sentAtMs: Date.now(),
        totalRecipients: recipientDetails.length,
        skippedCount: skipped.length,
        counts: {
          platformSent: recipientDetails.filter((d) => d.platform).length,
          emailSent: emails.length,
        },
        recipients: recipientDetails,
      });

    console.log("[sendOrgCommunication] torneio", tournamentId, "| comm", commRef.id,
      "| plataforma:", platformWritten, "| emails:", emails.length,
      "| pulados:", skipped.length);
    return {
      ok: true, commId: commRef.id,
      platform: platformWritten, emails: emails.length, phones: 0, skipped: skipped.length,
    };
  }
);

// ─── Estatísticas de um comunicado (painel de controle do organizador) ──────
// v2.4.63: computa on-demand a partir do manifesto imutável em
// tournaments/{tId}/communications/{commId}:
//   • plataforma: lê a notificação de cada destinatário → read? = "abriu".
//   • email: só "enviado" (entrega/abertura por e-mail não é rastreada nesta v1).
// v1.2.9: a perna de WhatsApp saiu. Comunicados ANTIGOS (pré-1.2.9) ainda têm
// whatsappQueueId/counts.whatsappSent no manifesto — o painel os lê como 0, que é
// a verdade: sem canal, nada foi entregue.
exports.getCommunicationStats = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 120, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");

    const tournamentId = String((request.data && request.data.tournamentId) || "");
    const commId = String((request.data && request.data.commId) || "");
    if (!tournamentId || !commId) throw new HttpsError("invalid-argument", "tournamentId e commId obrigatórios");

    const db = admin.firestore();
    const tSnap = await db.collection("tournaments").doc(tournamentId).get();
    if (!tSnap.exists) throw new HttpsError("not-found", "torneio não existe");
    const t = tSnap.data();
    const isOrg = _isTournamentOrgCaller(t, callerUid);
    if (!isOrg) throw new HttpsError("permission-denied", "só o organizador pode ver os comunicados");

    const cSnap = await db.collection("tournaments").doc(tournamentId)
      .collection("communications").doc(commId).get();
    if (!cSnap.exists) throw new HttpsError("not-found", "comunicado não existe");
    const comm = cSnap.data();
    const recips = Array.isArray(comm.recipients) ? comm.recipients : [];

    /* ── Entrega de E-MAIL: presumimos ENTREGUE (✓✓) quando NÃO há negativa.
     *
     * ⛔⛔ E "negativa" NÃO é todo erro (24/set/2026). Este comentário dizia que a negativa era
     * "e-mail inexistente, caixa cheia, rejeição SMTP" — e o código pegava TODO
     * `delivery.state === 'ERROR'`. MEDIDO na fila: 128 docs em erro, 75 pessoas, e nenhum é
     * disso: todos são `421-4.3.0 Temporary System Problem`, classe 4xx, transitório, o
     * provedor pedindo para tentar de novo. Resultado: 75 pessoas apareciam para o
     * organizador como "não recebeu" por um problema momentâneo de quem entrega.
     * ⛔ Só a falha PERMANENTE (5xx) conta como não-recebeu. Transitória e desconhecida vão
     * para um terceiro estado: não é "recebeu" nem "não recebeu", e inventar um dos dois é
     * afirmar o que não foi medido. Classificação em functions/email-failure-core.js.
     * ⛔⛔ E A ATRIBUIÇÃO PASSOU A SER POR REFERÊNCIA (2.3.104). Antes era por ENDEREÇO +
     * JANELA DE TEMPO, então o retorno de OUTRO comunicado ao mesmo endereço, na mesma janela,
     * entrava nesta conta. Agora o doc de `mail` carrega a lista de comunicados que ele
     * entregou (`spCommIds`, posta pelo digest), e a pergunta é exata.
     * ⛔ Doc LEGADO não tem a lista. Para ele a janela continua servindo de aproximação, mas a
     * falha NUNCA é contada como "não recebeu" — vai para o terceiro estado. Aproximação não
     * autoriza afirmação sobre uma pessoa. */
    const bouncedEmails = new Set();
    const emailsComFalhaIncerta = new Set();
    try {
      const errSnap = await db.collection("mail").where("delivery.state", "==", "ERROR").limit(1000).get();
      const sinceMs = (comm.sentAtMs || 0) - 60 * 1000; // buffer de 1 min antes do envio
      errSnap.forEach((d) => {
        const data = d.data() || {};
        /* ⛔ PROCEDÊNCIA PRIMEIRO: se o doc carrega a lista de comunicados que ele entregou,
         * a atribuição é EXATA — é dele ou não é, sem janela de tempo. */
        const refs = Array.isArray(data.spCommIds) ? data.spCommIds.map(String) : null;
        if (refs) { if (refs.indexOf(String(commId)) === -1) return; }
        else {
          /* Legado (doc criado antes de 2.3.104): não há referência. Cai na janela de tempo,
           * que é uma APROXIMAÇÃO — e é por isso que a falha sem referência nunca é contada
           * como "não recebeu", só como indeterminada (ver abaixo). */
          let createdMs = 0;
          try { createdMs = (data.createdAt && data.createdAt.toMillis) ? data.createdAt.toMillis() : 0; } catch (e2) { createdMs = 0; }
          if (createdMs && sinceMs && createdMs < sinceMs) return;
        }
        const tos = Array.isArray(data.to) ? data.to : (data.to ? [data.to] : []);
        const kind = _emailFail.classificarFalhaDeEmail(_emailFail.textoDaFalha(data));
        /* ⛔ Sem referência, nem uma falha PERMANENTE acusa a pessoa: a atribuição por janela
         * pode ter pegado o retorno de outro comunicado ao mesmo endereço. Permanente só é
         * "não recebeu" quando se sabe que o e-mail era DESTE envio. */
        const permanenteDaqui = kind === "permanente" && !!refs;
        tos.forEach((e) => {
          if (!e) return;
          const addr = String(e).toLowerCase();
          if (permanenteDaqui) bouncedEmails.add(addr);
          else emailsComFalhaIncerta.add(addr);
        });
      });
    } catch (e) { /* sem índice/sem erros → presume tudo entregue */ }
    /* quem tem negativa permanente sai do conjunto incerto — permanente é a informação mais forte */
    bouncedEmails.forEach((e) => emailsComFalhaIncerta.delete(e));
    const hasBounces = bouncedEmails.size > 0 || emailsComFalhaIncerta.size > 0;

    // "Abriu" na plataforma: lê a notificação de cada destinatário (chunks de 20).
    const out = [];
    let platformOpened = 0;
    let emailDelivered = 0; let emailBounced = 0; let emailIncerto = 0;
    const CHUNK = 20;
    for (let i = 0; i < recips.length; i += CHUNK) {
      const slice = recips.slice(i, i + CHUNK);
      await Promise.all(slice.map(async (r) => {
        let opened = false;
        if (r.platform && r.notifDocId && r.uid) {
          try {
            const nSnap = await db.collection("users").doc(r.uid)
              .collection("notifications").doc(r.notifDocId).get();
            opened = nSnap.exists && nSnap.data().read === true;
          } catch (e) { /* notif pode ter sido limpa */ }
        }
        if (opened) platformOpened++;

        // E-mail: presume entregue; só rebaixa se o endereço bateu num bounce.
        let emBounced = false, emIncerto = false;
        if (r.email && hasBounces) {
          let addr = (r.emailAddr || "").toLowerCase();
          // Comunicados antigos não guardavam emailAddr — busca no perfil só
          // quando há bounces a casar (caso raro), pra não custar reads à toa.
          if (!addr && r.uid) {
            try {
              const pf = await db.collection("users").doc(r.uid).get();
              if (pf.exists) addr = String((pf.data() || {}).email || "").toLowerCase();
            } catch (e) { /* sem perfil → presume entregue */ }
          }
          if (addr && bouncedEmails.has(addr)) emBounced = true;
          /* ⛔ TERCEIRO ESTADO: falha transitória ou de causa desconhecida NÃO é "não recebeu"
           * — mas também não é "recebeu". Havia uma negativa do provedor; ela só não diz que a
           * caixa recusou. Dobrar isso em ✓✓ ou em ✗ seria inventar. */
          if (!emBounced && addr && emailsComFalhaIncerta.has(addr)) emIncerto = true;
        }
        const emDelivered = !!r.email && !emBounced && !emIncerto;
        if (r.email) { if (emBounced) emailBounced++; else if (emIncerto) emailIncerto++; else emailDelivered++; }

        out.push({
          uid: r.uid, name: r.name || "", isOrganizer: !!r.isOrganizer,
          platform: !!r.platform, platformOpened: opened,
          email: !!r.email, emailDelivered: emDelivered, emailBounced: emBounced,
          emailIncerto: emIncerto,
        });
      }));
    }
    // Ordena por nome pra exibição estável.
    out.sort((a, b) => String(a.name).localeCompare(String(b.name)));

    return {
      ok: true,
      commId: commId,
      rawMessage: comm.rawMessage || "",
      level: comm.level || "all",
      sentAt: comm.sentAt || "",
      totalRecipients: comm.totalRecipients || recips.length,
      skippedCount: comm.skippedCount || 0,
      counts: {
        platformSent: (comm.counts && comm.counts.platformSent) || 0,
        platformOpened: platformOpened,
        emailSent: (comm.counts && comm.counts.emailSent) || 0,
        emailDelivered: emailDelivered,
        emailBounced: emailBounced,
        /* ⛔ contado à parte, e não somado a nenhum dos dois: é o terceiro estado. */
        emailIncerto: emailIncerto,
      },
      recipients: out,
    };
  }
);

// ─── Lista de comunicados de um torneio (painel de controle) ────────────────
exports.listCommunications = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "login necessário");
    const tournamentId = String((request.data && request.data.tournamentId) || "");
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId obrigatório");

    const db = admin.firestore();
    const tSnap = await db.collection("tournaments").doc(tournamentId).get();
    if (!tSnap.exists) throw new HttpsError("not-found", "torneio não existe");
    const t = tSnap.data();
    const isOrg = _isTournamentOrgCaller(t, callerUid);
    if (!isOrg) throw new HttpsError("permission-denied", "só o organizador pode ver os comunicados");

    const snap = await db.collection("tournaments").doc(tournamentId)
      .collection("communications").orderBy("sentAtMs", "desc").limit(100).get();
    const list = [];
    snap.forEach((d) => {
      const c = d.data();
      list.push({
        commId: d.id,
        rawMessage: c.rawMessage || "",
        level: c.level || "all",
        sentAt: c.sentAt || "",
        totalRecipients: c.totalRecipients || 0,
        counts: {
          platformSent: (c.counts && c.counts.platformSent) || 0,
          emailSent: (c.counts && c.counts.emailSent) || 0,
        },
      });
    });
    return { ok: true, communications: list };
  }
);

// v2.6.x: API key de SERVIDOR (restrita à Identity Toolkit API, SEM restrição de
// referer/IP) usada pra verificar senha server-side via accounts:signInWithPassword.
// A web key tem restrição de referer e dá 403 quando chamada do servidor. Criar:
//   gcloud services api-keys create --display-name=scoreplace-server-signin \
//     --api-target=service=identitytoolkit.googleapis.com
// e setar: firebase functions:secrets:set SIGNIN_API_KEY
const SIGNIN_API_KEY = defineSecret("SIGNIN_API_KEY");


// Sanitiza telefone pra E.164 sem '+'. Aceita "+55 11 99999-8888",
// "55 11 99999-8888", "11 99999-8888", "(11) 99999-8888". Sempre normaliza
// pra "5511999998888". Usado pelo login/verificação por celular (SMS).
function _normalizePhoneE164(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length < 10) return null; // muito curto pra ser número BR
  // Se já começa com 55 e tem 12-13 dígitos (DDD + 8/9 digit number), ok.
  if (digits.length === 12 || digits.length === 13) {
    if (digits.startsWith("55")) return digits;
  }
  // Se tem 10-11 dígitos (DDD+número, sem DDI), assume BR e prefixa 55.
  if (digits.length === 10 || digits.length === 11) {
    return "55" + digits;
  }
  // Outro DDI ou número internacional — devolve como veio (sem '+').
  return digits;
}

// ─── E-mail sintético para contas de CELULAR (v2.5.x) ────────────────────────
// Firebase só faz senha nativa atrelada a um e-mail. Pra dar "celular + senha"
// damos a cada conta de celular um e-mail sintético determinístico do número
// E.164 (só dígitos). Esse e-mail NUNCA é deliverável, NUNCA é mostrado ao
// usuário e NUNCA recebe verificação — o telefone é a prova de identidade.
function _syntheticEmailForPhone(phoneDigits) {
  const d = String(phoneDigits || "").replace(/\D/g, "");
  if (!d) return null;
  return "phone_" + d + "@phone.scoreplace.app";
}
function _isSyntheticEmail(email) {
  return typeof email === "string" && /@phone\.scoreplace\.app$/i.test(email.trim());
}
// E-mail "real" do usuário (não-sintético) — null se ausente ou sintético.
function _realEmailOf(userRecord) {
  const e = userRecord && userRecord.email;
  return (e && !_isSyntheticEmail(e)) ? e : null;
}
// Mascara e-mail/telefone pra UI sem vazar o valor cheio.
function _maskEmail(email) {
  if (!email || email.indexOf("@") < 0) return null;
  const parts = email.split("@");
  const local = parts[0];
  const head = local.slice(0, Math.min(2, local.length));
  return head + "***@" + parts[1];
}
function _maskPhone(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (d.length < 4) return null;
  const last2 = d.slice(-2);
  return "(••) •••••-••" + last2;
}
// Conta cujo provedor inclui senha?
function _hasPasswordProvider(userRecord) {
  return !!(userRecord && Array.isArray(userRecord.providerData) &&
    userRecord.providerData.some((p) => p && p.providerId === "password"));
}


// ─── Autenticação por celular no gate de verificação (v2.4.24) ───────────────
// Alternativa pro usuário cujo e-mail de confirmação não chega (ex.: UOL filtra
// e-mail transacional). Em vez de depender do link no e-mail, a pessoa confirma
// a conta provando que controla um telefone, via SMS:
//   • SMS  → Firebase linkWithPhoneNumber (código do Firebase, digitado no app).
//            O cliente faz o confirm() e depois chama verifyPhoneGate({afterPhoneLink:true}).
// v1.2.9: o canal WhatsApp (código próprio + botão ?gv=) saiu — ver
// project_whatsapp_meta_2fa_block. Sobrou o SMS.
// O caminho marca emailVerified=true (server-side, só Admin pode) e salva
// o telefone no perfil. O telefone é a prova de identidade — não há e-mail no loop.

// Aplica a verificação: marca o e-mail como confirmado no Auth e grava o
// telefone (E.164 com '+') no perfil.
async function _applyGateVerification(uid, phoneE164) {
  await admin.auth().updateUser(uid, { emailVerified: true });
  const update = { emailVerified: true, updatedAt: new Date().toISOString() };
  if (phoneE164) { update.phone = phoneE164; update.phoneCountry = "55"; }
  await admin.firestore().collection("users").doc(uid).set(update, { merge: true });
}


// Verifica o vínculo do telefone: { afterPhoneLink:true } → o SMS do Firebase já
// foi confirmado no cliente (linkWithPhoneNumber.confirm). Só confirmamos que o
// provider phone está vinculado e marcamos o e-mail.
// v1.2.9: o modo { code } (código que ia pelo WhatsApp) saiu com o canal.
exports.verifyPhoneGate = onCall(
  {
    region: "us-central1",
    memory: "256MiB",
    timeoutSeconds: 30,
    cors: APP_ORIGINS,
  },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "login necessário");
    const db = admin.firestore();
    const data = request.data || {};

    if (!data.afterPhoneLink) return { ok: false, reason: "no-phone-link" };
    const u = await admin.auth().getUser(uid);
    const hasPhone = !!u.phoneNumber ||
      (u.providerData || []).some((p) => p && p.providerId === "phone");
    if (!hasPhone) return { ok: false, reason: "phone-not-linked" };
    await _applyGateVerification(uid, u.phoneNumber || null);
    await db.collection("gateVerifications").doc(uid).delete().catch(() => {});
    console.log("[verifyPhoneGate] SMS OK, verified uid:", uid);
    return { ok: true };
  }
);


// ─── Redefinir senha por celular (v2.4.97) ───────────────────────────────────
// Alternativa ao link no e-mail pra quem NÃO consegue receber o e-mail de reset
// (ex.: UOL/Hotmail filtram transacional). A pessoa prova que controla o
// CELULAR JÁ CADASTRADO na conta e ganha o direito de definir uma nova senha.
//
// SEGURANÇA: o código/botão SÓ é enviado pro número JÁ cadastrado na conta
// (Auth phoneNumber OU users/{uid}.phone). Se o celular digitado não confere,
// ou a conta não tem celular cadastrado, NÃO enviamos nada — caso contrário
// qualquer um que soubesse o e-mail + tivesse um celular poderia sequestrar a
// conta. Canal: SMS → Firebase signInWithPhoneNumber no cliente (prova via
// idToken). v1.2.9: o canal WhatsApp saiu — ver project_whatsapp_meta_2fa_block.
// Verificado, marca emailVerified=true e devolve um custom token da conta do
// e-mail pra logar e gravar a nova senha (updatePassword).

// Compara dois telefones ignorando DDI/+/formatação: bate se os últimos 10-11
// dígitos (DDD+número) forem iguais.
function _phoneDigitsMatch(a, b) {
  const da = String(a || "").replace(/\D/g, "");
  const db = String(b || "").replace(/\D/g, "");
  if (da.length < 10 || db.length < 10) return false;
  const ta = da.slice(-11);
  const tb = db.slice(-11);
  // Aceita match em 11 (com 9º dígito) ou 10 (fixo/legado) dígitos finais.
  if (ta === tb) return true;
  return da.slice(-10) === db.slice(-10);
}

// Telefone cadastrado na conta: prefere o perfil (Firestore), cai no Auth.
async function _registeredPhoneFor(uid, userRecord) {
  try {
    const snap = await admin.firestore().collection("users").doc(uid).get();
    if (snap.exists) {
      const p = snap.data() || {};
      // ⛔ v1.9.97 — CELULAR REGISTRADO PELO ORGANIZADOR NÃO RECUPERA CONTA.
      // Aqui o telefone é CREDENCIAL: quem prova posse dele define uma senha nova. Um
      // número que a própria pessoa nunca confirmou por SMS pode ser de terceiro (erro
      // de digitação do organizador) — e aí o SMS de recuperação cairia no celular de
      // um estranho, que só precisaria saber o e-mail pra tomar a conta.
      // O organizador registra CONTATO; identidade continua sendo prova de posse.
      if (_contactPhone.isIdentityPhone(p)) return p.phone;
    }
  } catch (e) { /* ignore */ }
  return (userRecord && userRecord.phoneNumber) || null;
}

// v1.2.9: o canal WhatsApp saiu (número banido, portfólio Meta morto — ver
// project_whatsapp_meta_2fa_block). Esta função NÃO envia mais nada: ela valida
// que o celular digitado é mesmo o da conta e grava o PENDENTE. Quem entrega o
// código é o SMS do Firebase, disparado no cliente (signInWithPhoneNumber), e a
// prova volta como idToken pra verifyPasswordResetPhone. O pendente continua
// obrigatório — sem ele o verify devolve "no-pending" e o reset por SMS morre.
exports.sendPasswordResetPhone = onCall(
  {
    region: "us-central1",
    memory: "256MiB",
    timeoutSeconds: 30,
    cors: APP_ORIGINS,
  },
  async (request) => {
    const data = request.data || {};
    const email = String(data.email || "").trim().toLowerCase();
    const phoneDigits = _normalizePhoneE164(data.phone || "");
    if (!email || email.indexOf("@") < 0) return { ok: false, reason: "bad-email" };
    if (!phoneDigits) return { ok: false, reason: "bad-phone" };

    let userRecord;
    try {
      userRecord = await admin.auth().getUserByEmail(email);
    } catch (e) {
      return { ok: false, reason: "no-account" };
    }

    const registered = await _registeredPhoneFor(userRecord.uid, userRecord);
    if (!registered) return { ok: false, reason: "no-phone" };
    if (!_phoneDigitsMatch(registered, phoneDigits)) return { ok: false, reason: "phone-mismatch" };

    const phoneE164 = "+" + phoneDigits;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 min
    const db = admin.firestore();
    try {
      await db.collection("passwordResetPhone").doc(userRecord.uid).set({
        uid: userRecord.uid, email, phone: phoneE164, attempts: 0,
        createdAt: admin.firestore.FieldValue.serverTimestamp(), expiresAt,
      });
    } catch (err) {
      console.error("[sendPasswordResetPhone] store failed:", err.code || err.message);
      return { ok: false, reason: "store-error" };
    }

    console.log("[sendPasswordResetPhone] pendente gravado pra", phoneDigits, "uid:", userRecord.uid, "— entrega via SMS no cliente");
    return { ok: true };
  }
);

// Marca a verificação como aprovada e devolve um custom token da conta do
// e-mail. v1.2.9: o param `token` (doc em passwordResetTokens, consumido pelo
// botão ?pr= do WhatsApp) saiu junto com o canal WhatsApp — sobrou o caminho do
// SMS, que não usa token intermediário.
async function _approvePasswordResetPhone(uid, phoneE164) {
  const db = admin.firestore();
  // v2.5.x: se a conta de celular ainda não tem e-mail (OTP legado), cria o
  // e-mail sintético AGORA — sem um e-mail atrelado, o updatePassword do cliente
  // não tem onde fixar a senha. O telefone é a prova, então emailVerified=true.
  const authUpdate = { emailVerified: true };
  try {
    const ur = await admin.auth().getUser(uid);
    if (!ur.email && phoneE164) {
      const syn = _syntheticEmailForPhone(phoneE164);
      if (syn) authUpdate.email = syn;
    }
  } catch (e) { /* segue só com emailVerified */ }
  await admin.auth().updateUser(uid, authUpdate).catch(() => {});
  const upd = { emailVerified: true, updatedAt: new Date().toISOString() };
  if (phoneE164) { upd.phone = phoneE164; upd.phoneCountry = "55"; }
  await db.collection("users").doc(uid).set(upd, { merge: true }).catch(() => {});
  let customToken = null;
  try {
    customToken = await admin.auth().createCustomToken(uid, { source: "pw_reset_phone" });
  } catch (err) {
    console.error("[pwResetPhone] createCustomToken failed:", err.code || err.message);
  }
  await db.collection("passwordResetPhone").doc(uid).delete().catch(() => {});
  return customToken;
}

// Verifica a prova do SMS do Firebase: { email, idToken } — idToken da sessão de
// telefone criada por signInWithPhoneNumber no cliente. Confere se o phone_number
// do token bate com o pendente gravado por sendPasswordResetPhone.
// v1.2.9: o caminho { email, code } (código de 6 dígitos que ia pelo WhatsApp)
// saiu — sem canal WhatsApp, ninguém nunca recebia esse código.
exports.verifyPasswordResetPhone = onCall(
  {
    region: "us-central1",
    memory: "256MiB",
    timeoutSeconds: 30,
    cors: APP_ORIGINS,
  },
  async (request) => {
    const data = request.data || {};
    const email = String(data.email || "").trim().toLowerCase();
    if (!email || email.indexOf("@") < 0) return { ok: false, reason: "bad-email" };

    let userRecord;
    try {
      userRecord = await admin.auth().getUserByEmail(email);
    } catch (e) {
      return { ok: false, reason: "no-account" };
    }
    const uid = userRecord.uid;
    const db = admin.firestore();
    const ref = db.collection("passwordResetPhone").doc(uid);
    const snap = await ref.get();
    if (!snap.exists) return { ok: false, reason: "no-pending" };
    const v = snap.data();
    const exp = v.expiresAt && v.expiresAt.toDate ? v.expiresAt.toDate() : v.expiresAt;
    if (exp && new Date(exp) < new Date()) { await ref.delete().catch(() => {}); return { ok: false, reason: "expired" }; }

    if (!data.idToken) return { ok: false, reason: "no-idtoken" };
    let decoded;
    try {
      decoded = await admin.auth().verifyIdToken(String(data.idToken));
    } catch (e) {
      return { ok: false, reason: "bad-idtoken" };
    }
    const tokenPhone = decoded && decoded.phone_number;
    if (!tokenPhone || !_phoneDigitsMatch(tokenPhone, v.phone)) {
      return { ok: false, reason: "sms-mismatch" };
    }
    const ct = await _approvePasswordResetPhone(uid, v.phone || null);
    console.log("[verifyPasswordResetPhone] SMS ok, uid:", uid);
    return { ok: true, customToken: ct, email };
  }
);

// ⚠️ NOME ENGANOSO (legado): apesar do "Phone", esta função é o backend do link
// `?pr=TOKEN` que vai POR E-MAIL. Ela nasceu na v2.4.97 pro botão do WhatsApp, mas
// a v2.6.x fez o e-mail de "Esqueci minha senha" usar o MESMO wrapper — o `?pr=` é
// o link canônico do reset por e-mail (wrapper em vez do oobCode cru do Firebase,
// que os scanners anti-phishing consumiam antes do clique → "link expirado").
// Emissores VIVOS do token: sendPasswordReset (e-mail) e dispatchAccountRecovery
// (e-mail). NÃO remover junto com o WhatsApp: derruba o reset de senha por e-mail.
exports.verifyPasswordResetPhoneToken = onCall(
  {
    region: "us-central1",
    memory: "256MiB",
    timeoutSeconds: 30,
    cors: APP_ORIGINS,
  },
  async (request) => {
    const token = String((request.data && request.data.token) || "").trim();
    if (!token) return { ok: false, reason: "no-token" };
    const db = admin.firestore();
    const ref = db.collection("passwordResetTokens").doc(token);
    /* ⛔ L14.P3 — "USO ÚNICO" QUE DEPENDIA DE UM APAGAMENTO ENGOLIDO.
     * Como estava: lia o token, EMITIA a credencial e só então fazia
     * `ref.delete().catch(() => {})`. Dois furos:
     *   (a) se o apagamento falhasse, a falha era engolida e o link de redefinição de senha
     *       CONTINUAVA VALENDO — depois de já ter servido uma vez;
     *   (b) dois usos simultâneos do mesmo token passavam os dois pelo `exists` e emitiam
     *       credencial duas vezes, porque ler e apagar eram passos separados.
     * Agora o consumo é uma TRANSAÇÃO: quem consegue apagar é quem usa. Quem chegar depois
     * encontra o documento ausente e recebe "invalid-token" — sem corrida e sem reuso.
     * ⛔ E a credencial só é emitida DEPOIS do consumo confirmado: se o apagamento falhar,
     * ninguém entra. Preço aceito: uma falha de banco custa um link novo. O contrário é um
     * link de redefinição de senha que vale mais de uma vez. */
    const _consumo = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { ok: false, reason: "invalid-token" };
      const t = snap.data();
      const exp = t.expiresAt && t.expiresAt.toDate ? t.expiresAt.toDate() : t.expiresAt;
      if (exp && new Date(exp) < new Date()) { tx.delete(ref); return { ok: false, reason: "expired" }; }
      tx.delete(ref);
      return { ok: true, t: t };
    }).catch((e) => {
      console.error("[verifyPasswordResetPhoneToken] consumo falhou — NÃO emito credencial:", (e && e.message) || e);
      return { ok: false, reason: "indisponivel" };
    });
    if (!_consumo.ok) return { ok: false, reason: _consumo.reason };
    const t = _consumo.t;
    const ct = await _approvePasswordResetPhone(t.uid, t.phone || null);
    console.log("[verifyPasswordResetPhoneToken] token ok, uid:", t.uid);
    return { ok: true, customToken: ct, email: t.email };
  }
);


// ─── Login unificado (v2.5.x): checkAccount / registerPhonePassword / ─────────
// dispatchAccountRecovery. Backend do campo único (e-mail OU celular) + senha.

// v2.6.x: acha o uid de uma conta pelo e-mail no PERFIL (Firestore), cobrindo
// e-mail primário (email_lower/email) E e-mails SECUNDÁRIOS/VINCULADOS (linkedEmails).
// Resolve o gap em que getUserByEmail (Auth) só acha pelo e-mail primário.
async function _uidByProfileEmail(db, raw) {
  const lower = String(raw || "").trim().toLowerCase();
  if (!lower) return null;
  const tries = [
    { f: "email_lower", op: "==", v: lower },
    { f: "email", op: "==", v: lower },
    { f: "linkedEmails", op: "array-contains", v: lower },
    { f: "linkedEmails", op: "array-contains", v: String(raw).trim() },
  ];
  for (const t of tries) {
    try {
      // ⚠️ limit(8) + porta, não limit(1) + docs[0]: a lápide guarda o MESMO e-mail do
      // sobrevivente, e sem ordenação o Firestore pode entregar justamente a morta. O que
      // acontecia então NÃO era mandar login pra conta errada — o Auth da absorvida foi
      // apagado na fusão, então o `getUser` de quem chama aqui falhava e a resposta virava
      // "conta não encontrada" pra uma pessoa que EXISTE. Um erro vira o outro, e o de
      // agora é pior de diagnosticar.
      const snap = await db.collection("users").where(t.f, t.op, t.v).limit(8).get();
      const uid = await _userVivo.uidVivo(db, snap);
      if (uid) return uid;   // sem conta viva nesta tentativa → tenta a próxima
    } catch (e) { /* índice ausente/erro → tenta próximo */ }
  }
  return null;
}
// Acha o uid pelo telefone (E.164) no PERFIL — cobre conta cujo número está só no
// perfil Firestore, não no phoneNumber do Auth. Cobre TAMBÉM celulares SECUNDÁRIOS/
// VINCULADOS (linkedPhones[]), espelhando _uidByProfileEmail → linkedEmails. Assim
// qualquer celular que a pessoa vinculou no perfil funciona pra login/reset/checkAccount.
async function _uidByProfilePhone(db, phoneE164) {
  if (!phoneE164) return null;
  const tries = [
    { f: "phone", op: "==", v: phoneE164 },
    { f: "linkedPhones", op: "array-contains", v: phoneE164 },
  ];
  for (const t of tries) {
    try {
      // Mesma razão do _uidByProfileEmail: o telefone é o campo que MAIS repete entre lápide
      // e sobrevivente (o caso da base — M. Delia Fernandez — são dois docs com o mesmo
      // +5511996019191). Ver a nota lá.
      const snap = await db.collection("users").where(t.f, t.op, t.v).limit(8).get();
      const uid = await _userVivo.uidVivo(db, snap);
      if (uid) return uid;   // sem conta viva nesta tentativa → tenta a próxima
    } catch (e) { /* índice ausente/erro → tenta próximo */ }
  }
  return null;
}

// Resolve um identificador (e-mail ou celular) → UserRecord. Tenta o Auth primeiro
// (e-mail/telefone primário + e-mail sintético) e, se falhar, cai no PERFIL Firestore
// (e-mail vinculado / telefone do perfil) → uid → getUser. Assim qualquer e-mail ou
// celular que a pessoa cadastrou funciona pra login, reset e checkAccount.
async function _resolveAccount(identifier) {
  const raw = String(identifier || "").trim();
  if (!raw) return null;
  const db = admin.firestore();
  if (raw.indexOf("@") >= 0) {
    // 1) e-mail primário do Auth
    try { return await admin.auth().getUserByEmail(raw.toLowerCase()); } catch (e) { /* fallback abaixo */ }
    // 2) e-mail secundário/vinculado no perfil
    const euid = await _uidByProfileEmail(db, raw);
    if (euid) { try { return await admin.auth().getUser(euid); } catch (e) { /* nada */ } }
    return null;
  }
  const digits = _normalizePhoneE164(raw);
  if (!digits) return null;
  // 1) phoneNumber do Auth
  try { return await admin.auth().getUserByPhoneNumber("+" + digits); }
  catch (e) { /* tenta sintético/perfil abaixo */ }
  // 2) e-mail sintético
  const syn = _syntheticEmailForPhone(digits);
  if (syn) { try { return await admin.auth().getUserByEmail(syn); } catch (e) { /* nada */ } }
  // 3) telefone no perfil Firestore
  const puid = await _uidByProfilePhone(db, "+" + digits);
  if (puid) { try { return await admin.auth().getUser(puid); } catch (e) { /* nada */ } }
  return null;
}

// Rate-limit por chave (janela de 60s). true = bloqueado. Fail-open em erro.
async function _throttleHit(db, coll, key, maxPerMin) {
  const crypto = require("crypto");
  const id = crypto.createHash("sha256").update(String(key)).digest("hex");
  const ref = db.collection(coll).doc(id);
  const now = Date.now();
  let blocked = false;
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const d = snap.exists ? snap.data() : null;
      const winStart = (d && d.windowStart) || 0;
      let count = (d && d.count) || 0;
      if (now - winStart > 60000) {
        tx.set(ref, { windowStart: now, count: 1 });
      } else {
        count += 1;
        if (count > maxPerMin) blocked = true;
        tx.set(ref, { windowStart: winStart || now, count: count }, { merge: true });
      }
    });
  } catch (e) {
    /* ⛔ L14.P1 — O LIMITADOR SE DERROTAVA SOZINHO.
     * Aqui havia `catch (e) { /* fail-open *\/ }`: qualquer erro liberava a chamada, calado.
     * O problema não é teórico e vem da própria forma: o contador vive num documento
     * chaveado pelo IDENTIFICADOR, e é atualizado em TRANSAÇÃO. Um ataque de força bruta
     * martela o MESMO documento — o que produz DISPUTA, que aborta a transação, que caía
     * aqui e liberava. Quanto mais rápido o ataque, menos ele era limitado. É a família do
     * "não consegui olhar virou não achei" (L16), agora numa porta de LOGIN.
     * A distinção que conserta sem derrubar ninguém: DISPUTA é evidência de volume — trata
     * como batida. Os outros erros (rede, indisponibilidade) seguem liberando, porque um
     * soluço do Firestore não pode trancar quem só quer entrar — mas agora APARECEM no log.
     * ⚠️ Um usuário legítimo praticamente não disputa o próprio documento: ele o toca uma vez
     * por tentativa de login. */
    var _cod = String((e && (e.code || e.message)) || '');
    var _disputa = /ABORTED|aborted|contention|too much contention|failed-precondition|deadline/i.test(_cod);
    if (_disputa) {
      blocked = true;
      console.warn('[throttle] ' + coll + ': disputa no contador — tratando como batida (volume alto):', _cod);
    } else {
      console.error('[throttle] ' + coll + ': falhou e LIBEROU a chamada:', _cod);
    }
  }
  return blocked;
}

// Existência de conta + canais (mascarados). Oráculo de enumeração ACEITO pela
// UX (distinguir "logar" de "cadastrar"); por isso rate-limit + resposta mascarada.
exports.checkAccount = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30,
    cors: APP_ORIGINS },
  async (request) => {
    const identifier = String((request.data && request.data.identifier) || "").trim();
    if (!identifier) throw new HttpsError("invalid-argument", "identifier vazio");
    const db = admin.firestore();
    if (await _throttleHit(db, "checkAccountThrottle", identifier.toLowerCase(), 20)) {
      throw new HttpsError("resource-exhausted", "muitas tentativas — aguarde");
    }
    const ur = await _resolveAccount(identifier);
    if (!ur) return { exists: false };
    const realEmail = _realEmailOf(ur);
    const phone = await _registeredPhoneFor(ur.uid, ur);
    // v2.6.x: provedores sociais (Google/Apple/Facebook) — pra UI oferecer "Entrar
    // com Google" quando a pessoa digita a senha do Google (que o Firebase não
    // conhece) numa conta criada via provedor social.
    var socialProviders = (ur.providerData || [])
      .map(function (p) { return p && p.providerId; })
      .filter(function (id) { return id === "google.com" || id === "apple.com" || id === "facebook.com"; });
    return {
      exists: true,
      hasPassword: _hasPasswordProvider(ur),
      socialProviders: socialProviders,
      channels: {
        email: realEmail ? _maskEmail(realEmail) : null,
        phone: phone ? _maskPhone(phone) : null,
      },
    };
  }
);

// Define e-mail sintético + senha numa conta de CELULAR. Só roda APÓS prova de
// posse: o cliente já está logado como o usuário do telefone (signInWithPhoneNumber
// OU custom token do WhatsApp). Cobre cadastro novo E 1ª senha de OTP legado.
exports.registerPhonePassword = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30,
    cors: APP_ORIGINS },
  async (request) => {
    const auth = request.auth;
    if (!auth || !auth.uid) throw new HttpsError("unauthenticated", "sessão de telefone ausente");
    const data = request.data || {};
    const password = String(data.password || "");
    const displayName = String(data.displayName || "").trim().replace(/\s+/g, " ");
    const phoneIn = _normalizePhoneE164(data.phone || "");
    if (password.length < 6) throw new HttpsError("invalid-argument", "senha precisa de 6+ caracteres");
    if (!phoneIn) throw new HttpsError("invalid-argument", "telefone inválido");

    // Prova de posse: o número da sessão (claim phone_number do OTP, OU o
    // phoneNumber do usuário no caso do custom token do WhatsApp) tem que bater.
    let verifiedPhone = (auth.token && auth.token.phone_number) || null;
    if (!verifiedPhone) {
      try { const u = await admin.auth().getUser(auth.uid); verifiedPhone = u.phoneNumber || null; } catch (e) { /* nada */ }
    }
    if (!verifiedPhone || !_phoneDigitsMatch(verifiedPhone, phoneIn)) {
      throw new HttpsError("permission-denied", "telefone não confere com a sessão verificada");
    }

    const uid = auth.uid;
    const synthetic = _syntheticEmailForPhone(phoneIn);
    const phoneE164 = "+" + phoneIn;
    try {
      const owner = await admin.auth().getUserByEmail(synthetic);
      if (owner && owner.uid !== uid) throw new HttpsError("already-exists", "número já vinculado a outra conta");
    } catch (e) {
      if (e instanceof HttpsError) throw e; // user-not-found = ok
    }

    // Reserva o nome antes de mexer na credencial. Esta também é a porta do
    // primeiro cadastro por SMS; deixá-la escrever users/{uid} diretamente
    // recriaria o furo que permitia homônimos fora do cadastro por e-mail.
    const db = admin.firestore();
    const profileRef = db.collection("users").doc(uid);
    const identityRef = db.collection("accountIdentity").doc(uid);
    let canonicalDisplayName = displayName;
    await db.runTransaction(async (tx) => {
      const [current, identity] = await Promise.all([
        tx.get(profileRef),
        tx.get(identityRef),
      ]);
      const old = current.exists ? (current.data() || {}) : {};
      canonicalDisplayName = displayName || String(old.displayName || "").trim().replace(/\s+/g, " ");
      if (!canonicalDisplayName && !current.exists) {
        throw new HttpsError("invalid-argument", "informe um nome de exibição válido");
      }
      if (canonicalDisplayName && _nameUnique.isUnfriendlyName(canonicalDisplayName)) {
        throw new HttpsError("invalid-argument", "informe um nome de exibição válido");
      }
      if (canonicalDisplayName) {
        const reservation = await _nameUnique.reserveDisplayName(
          tx, db, uid, canonicalDisplayName, String(old.displayName || ""));
        if (!reservation.ok) throw new HttpsError("already-exists", "nome de exibição já está em uso");
      }
      const prof = Object.assign(
        { phone: phoneE164, phoneCountry: "55", authProvider: "phone+password",
          updatedAt: admin.firestore.FieldValue.serverTimestamp() },
        _contactPhone.apagarCarimboDeTerceiro(admin.firestore.FieldValue)
      );
      if (!current.exists) prof.createdAt = admin.firestore.FieldValue.serverTimestamp();
      if (canonicalDisplayName) _nameUnique.denormalizeDisplayName(prof, canonicalDisplayName);
      tx.set(profileRef, prof, { merge: true });
      // Cadastro por telefone é uma porta de criação tão canônica quanto
      // e-mail/senha: nunca pode deixar users/{uid} sem seu estado privado.
      // Em perfil histórico, inicializa apenas o estado `legacy`, sem inferir
      // identidade, alterar credencial ou tomar decisão de fusão.
      if (!identity.exists) tx.create(identityRef, _identityState.initial(new Date().toISOString()));
    });

    const upd = { email: synthetic, emailVerified: true, password: password, phoneNumber: phoneE164 };
    if (canonicalDisplayName) upd.displayName = canonicalDisplayName;
    try {
      await admin.auth().updateUser(uid, upd);
    } catch (err) {
      // O perfil já é válido e a reserva é segura. A próxima tentativa retoma a
      // sincronização do Auth sem criar outro UID nem liberar o nome.
      console.error("[registerPhonePassword] updateUser failed:", err.code || err.message);
      throw new HttpsError("internal", "não foi possível salvar: " + (err.code || err.message));
    }
    /* Uma conta que chega por SMS pode corresponder a um registro de contato
     * anterior. Isso é um sinal para a porta explícita de fusão, nunca uma
     * autorização para este cadastro absorver outro UID por inferência. A
     * fusão exige a prova de posse conferida em mergePhoneAccount. */
    /* ⛔ O NÚMERO ACABOU DE SER PROVADO — o carimbo do organizador morre aqui.
     * Sem isto a conta ficava com telefone verificado E selo de "posto por terceiro", e as
     * travas de identidade seguiam recusando o que já tinha sido provado. Era o caminho que
     * faltava: só o ramo do SMS limpava. [[project_celular_contato_vs_identidade]] */
    console.log("[registerPhonePassword] perfil e reserva confirmados para uid:", uid);
    return { ok: true };
  }
);

// ─── Login por celular uid-first (v2.6.x) ────────────────────────────────────
// Resolve o identificador (celular OU e-mail) → conta/uid pelo NÚMERO/e-mail
// (independe do e-mail sintético), verifica a senha SERVER-SIDE contra a
// credencial REAL da conta (seja ela o e-mail real ou o sintético) e devolve um
// custom token. Conserta o bug: conta de celular que vinculou e-mail real tinha
// o e-mail primário trocado do sintético→real, mas o login por celular no cliente
// entrava contra o sintético (que deixou de existir) → "senha errada". Aqui o
// e-mail nunca volta pro cliente; o cliente só recebe o token. uid-first.
exports.phonePasswordLogin = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30,
    cors: APP_ORIGINS,
    secrets: [SIGNIN_API_KEY] },
  async (request) => {
    const data = request.data || {};
    const identifier = String(data.phone || data.identifier || "").trim();
    const password = String(data.password || "");
    if (!identifier) throw new HttpsError("invalid-argument", "identificador vazio");
    if (password.length < 6) throw new HttpsError("invalid-argument", "senha precisa de 6+ caracteres");

    const db = admin.firestore();
    // Rate-limit por identificador (15/min) — fail-open em erro.
    if (await _throttleHit(db, "phoneLoginThrottle", identifier.toLowerCase(), 15)) {
      throw new HttpsError("resource-exhausted", "muitas tentativas — aguarde um momento");
    }

    // Resolve conta pelo número (getUserByPhoneNumber) ou e-mail — independe do
    // e-mail sintético ter sido substituído pelo real.
    const ur = await _resolveAccount(identifier);
    if (!ur) return { ok: false, reason: "no-account" };
    const signInEmail = ur.email; // e-mail REAL de login do Firebase Auth (real ou sintético)
    if (!signInEmail || !_hasPasswordProvider(ur)) return { ok: false, reason: "no-password" };

    // Verifica a senha server-side contra a credencial real da conta.
    let verifyOk = false; let verifyLocalId = null;
    try {
      const apiKey = SIGNIN_API_KEY.value();
      const resp = await fetch(
        "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + encodeURIComponent(apiKey),
        { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: signInEmail, password: password, returnSecureToken: false }) }
      );
      if (resp.ok) {
        const j = await resp.json();
        verifyOk = true; verifyLocalId = j.localId || null;
      } else {
        // 400 = senha errada / e-mail inexistente (esperado). Outros = logar.
        if (resp.status !== 400) {
          const body = await resp.text().catch(() => "");
          console.error("[phonePasswordLogin] signInWithPassword status:", resp.status, body.slice(0, 200));
        }
      }
    } catch (e) {
      console.error("[phonePasswordLogin] verify error:", (e && (e.code || e.message)) || e);
      throw new HttpsError("internal", "falha ao verificar a senha");
    }

    if (!verifyOk) return { ok: false, reason: "wrong-password" };
    // Sanidade: a credencial verificada tem que ser a MESMA conta resolvida.
    if (verifyLocalId && verifyLocalId !== ur.uid) {
      console.error("[phonePasswordLogin] uid mismatch resolve=", ur.uid, "verify=", verifyLocalId);
      return { ok: false, reason: "mismatch" };
    }

    const token = await admin.auth().createCustomToken(ur.uid, { source: "phone_password_login" });
    console.log("[phonePasswordLogin] ok uid:", ur.uid);
    return { ok: true, token: token };
  }
);

// Recuperação automática (senha errada/ausente): dispara o e-mail de redefinição,
// com cooldown de 10 min/conta. v1.2.9: a perna de WhatsApp saiu (canal morto).
exports.dispatchAccountRecovery = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 45,
    cors: APP_ORIGINS },
  async (request) => {
    const identifier = String((request.data && request.data.identifier) || "").trim();
    if (!identifier) throw new HttpsError("invalid-argument", "identifier vazio");
    const db = admin.firestore();
    const ur = await _resolveAccount(identifier);
    /* ⛔ L14.P2 — O SILÊNCIO PRECISA TER O MESMO FORMATO DO SUCESSO.
     * Aqui já havia a defesa contra enumeração — responder `ok` mesmo sem achar a conta —, mas
     * ela vazava pela FORMA: o caminho de sucesso devolve `{ ok, channels: { email: "r***@..." } }`
     * e este devolvia `{ ok }` SEM a chave. Bastava olhar se `channels` veio para saber se o
     * identificador existe, e o e-mail mascarado ainda dava uma pista do endereço.
     * Agora as duas respostas têm o MESMO desenho. A tela não muda: ela já cai em
     * "seus contatos cadastrados" quando não há canal (js/views/auth.js,
     * `_entrarShowRecovery`) — foi conferido antes de mexer. */
    if (!ur) return { ok: true, channels: { email: null, phone: null } };

    const realEmail = _realEmailOf(ur);
    const phone = await _registeredPhoneFor(ur.uid, ur);

    // Cooldown por conta (10 min).
    const throttleRef = db.collection("recoveryThrottle").doc(ur.uid);
    const tSnap = await throttleRef.get().catch(() => null);
    const last = (tSnap && tSnap.exists && tSnap.data().lastSentAt) || 0;
    if (last && (Date.now() - last) < 10 * 60 * 1000) {
      // v1.2.10: `phone` SEMPRE null — esta função não tem canal de celular (a perna
      // era 100% WhatsApp e saiu na v1.2.9; ver comentário na perna de e-mail abaixo).
      // O caminho normal já devolve phone:null via `out`; só o throttled continuava
      // mandando o número mascarado, e o cliente renderiza isso como "enviamos por
      // SMS (••) •••••-••11". Ou seja: quem tocasse 2x em 10 min — justo quem não
      // recebeu o e-mail — ficava esperando um SMS que nunca foi enviado.
      return { ok: true, throttled: true,
        channels: { email: realEmail ? _maskEmail(realEmail) : null, phone: null } };
    }

    const out = { email: null, phone: null };

    // Canal e-mail (só com e-mail REAL). v2.6.x: usa o wrapper `?pr=TOKEN` (token
    // no Firestore) em vez do oobCode CRU do Firebase. Scanners anti-phishing
    // (Gmail/Outlook/UOL) pré-carregam o link do e-mail e consumiam o oobCode de
    // uso único → a pessoa clicava e dava "link expirado". O wrapper resolve do
    // o mesmo redirecionamento da confirmação: scanner faz GET na URL, não
    // executa JS, então nunca alcança o código real.
    if (realEmail) {
      try {
        const crypto = require("crypto");
        const token = crypto.randomBytes(18).toString("base64url");
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1h
        const phoneE164r = phone ? ("+" + _normalizePhoneE164(phone)) : null;
        await db.collection("passwordResetTokens").doc(token).set({
          uid: ur.uid, email: realEmail, phone: phoneE164r, expiresAt,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        const wrapperUrl = "https://scoreplace.app/?pr=" + encodeURIComponent(token);
        await _queuePasswordResetEmail(db, realEmail, wrapperUrl, (ur.displayName || ""));
        out.email = _maskEmail(realEmail);
      } catch (e) { console.warn("[dispatchAccountRecovery] email leg:", e.message || e); }
    }

    // v1.2.9: a perna do CELULAR saiu junto com o WhatsApp (número banido, portfólio
    // Meta morto — ver project_whatsapp_meta_2fa_block). Ela era 100% WhatsApp: só
    // marcava out.phone se o envio desse certo, e este fluxo não tem perna de SMS,
    // então sem o canal ela gravava um pendente que ninguém consumia e não entregava
    // nada. A recuperação segue pelo e-mail. Quem só tem celular usa "Esqueci minha
    // senha" → sendPasswordResetPhone (pendente) + SMS do Firebase no cliente.

    await throttleRef.set({ lastSentAt: Date.now() }, { merge: true }).catch(() => {});
    return { ok: true, channels: out };
  }
);

// v2.5.x: login pós-merge. O Firebase não move credenciais entre uids, então a
// credencial (celular/e-mail) da conta antiga continua nela após o merge. Se a
// pessoa loga por esse identificador, cai no uid tombstoned (mergedInto). Esta
// função devolve um custom token do SOBREVIVENTE pra o cliente re-logar nele —
// só funciona pra quem JÁ provou ser dono da conta antiga (está autenticado nela).
exports.resolveMergedLogin = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30,
    cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "login obrigatório");
    const db = admin.firestore();
    const snap = await db.collection("users").doc(uid).get();
    const mergedInto = snap.exists && snap.data().mergedInto;
    if (!mergedInto || typeof mergedInto !== "string" || mergedInto === uid) return { merged: false };

    // v1.2.9 — DEFESA EM PROFUNDIDADE contra o sequestro de conta (provado no emulador em
    // 15/jul/2026). Esta função dá um CUSTOM TOKEN do uid apontado por `mergedInto`, ou
    // seja, trata um campo do perfil como PROVA. As rules agora impedem o cliente de
    // escrevê-lo (tests/rules-privileged-fields.test.js), mas confiar SÓ nelas é frágil:
    // uma regressão numa rule volta a abrir a conta de todo mundo, silenciosamente.
    // `mergedAt` só existe via serverTimestamp() do Admin SDK nos writes de merge — um
    // tombstone forjado (ou legado) não tem Timestamp aqui, e sem prova não há token.
    const _mergedAt = snap.data().mergedAt;
    if (!_mergedAt || typeof _mergedAt.toDate !== "function") {
      console.warn("[resolveMergedLogin] mergedInto SEM mergedAt(Timestamp) em " + uid +
        " → tombstone não foi escrito pelo servidor. Token NEGADO.");
      return { merged: false };
    }
    // Segue a cadeia (caso o sobrevivente também tenha sido mesclado depois) pela PORTA.
    // ⚠️ O laço à mão que morava aqui tinha um buraco provado: ele parava no 5º salto e
    // seguia usando `target` — que numa corrente mais longa AINDA É LÁPIDE. Como
    // createCustomToken não confere se o uid existe, o desfecho era emitir credencial de uma
    // conta morta. Ciclo (A→B→A) dava no mesmo: girava até o guard e caía com lápide na mão.
    // A porta recusa os dois casos, e recusar é o certo — sem conta viva não há a quem logar.
    // `snap` entra direto (a porta aceita DocumentSnapshot), então não há releitura.
    const _alvo = await _userVivo.uidVivo(db, snap);
    if (!_alvo || _alvo === uid) return { merged: false };
    const target = _alvo;
    let customToken;
    try {
      customToken = await admin.auth().createCustomToken(target, { source: "merged_login_redirect" });
    } catch (err) {
      console.error("[resolveMergedLogin] createCustomToken failed:", err.code || err.message);
      throw new HttpsError("internal", "não foi possível redirecionar o login");
    }
    return { merged: true, survivorUid: target, customToken };
  }
);


// v1.2.9 — LOGIN COM A CREDENCIAL DA CONTA ABSORVIDA.
//
// Quando duas contas do MESMO tipo são fundidas (duas Google, p.ex.), a credencial do
// absorvido não migra: o Firebase não põe dois provedores do mesmo tipo numa conta, e a conta
// dele foi apagada. A pessoa clica "Entrar com Google", escolhe aquele e-mail, o Google
// autentica e o Firebase **cria uma conta nova e vazia** — uma duplicata. O resolveMergedLogin
// não cobre: ele exige logar na conta que tem o tombstone, e essa não existe mais.
//
// Aqui o merge deixou `loginRedirects/{email|phone}` → dono. Esta função troca a conta vazia
// recém-criada pela conta certa, via custom token. Pedido do dono (jul/2026): "o mecanismo que
// resolve o login já vê que a conta se relaciona com a outra e faz o login pela outra sem o
// usuário ter que se preocupar se entra com uma ou com outra".
//
// SEGURANÇA — de onde vem cada coisa importa:
//   • o identificador vem do TOKEN (request.auth.token), verificado pelo provedor — nunca
//     do corpo da chamada, que o cliente controla;
//   • o dono vem de `loginRedirects`, que só o Admin SDK escreve (rules: deny-all). Usar
//     `linkedEmails`/`email` do perfil seria um sequestro pronto: o cliente escreve esses
//     campos e poderia reivindicar o e-mail de outro. Ver
//     [[project_privileged_fields_never_client_writable]];
//   • só age em conta SEM perfil — quem já tem perfil é dono de si e segue o fluxo normal.
exports.resolveLoginRedirect = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "login obrigatório");
    const db = admin.firestore();
    const tok = (request.auth && request.auth.token) || {};

    // 1) Conta com perfil é dona de si — nunca redireciona.
    const own = await db.collection("users").doc(uid).get();
    if (own.exists && !own.data().mergedInto) return { redirected: false, reason: "has_profile" };

    // 2) Chaves candidatas, SÓ do token verificado.
    const keys = [];
    if (tok.email && tok.email_verified === true) keys.push(String(tok.email).toLowerCase());
    if (tok.phone_number) keys.push(String(tok.phone_number));
    if (!keys.length) return { redirected: false, reason: "no_verified_identifier" };

    // 3) Acha o dono na fonte confiável.
    let target = null;
    for (const k of keys) {
      const snap = await db.collection("loginRedirects").doc(k).get();
      if (snap.exists && snap.data().ownerUid) { target = snap.data().ownerUid; break; }
    }
    if (!target || target === uid) return { redirected: false, reason: "no_redirect" };

    // 4) O dono também pode ter sido mesclado depois — segue a cadeia pela PORTA (mesma
    // regra do resolveMergedLogin; o laço à mão que morava aqui parava no 5º salto e podia
    // sair com uma lápide na mão. Aqui o getUser do passo 5 mascarava o defeito, mas
    // recusar por "conta viva não encontrada" é mais honesto que por "Auth sumiu").
    target = await _userVivo.uidVivo(db, String(target));
    if (!target) return { redirected: false, reason: "owner_gone" };
    if (target === uid) return { redirected: false, reason: "self" };

    // 5) A conta de destino tem que estar viva no Auth.
    try { await admin.auth().getUser(target); }
    catch (e) { return { redirected: false, reason: "owner_auth_gone" }; }

    let customToken;
    try {
      customToken = await admin.auth().createCustomToken(target, { source: "login_redirect" });
    } catch (err) {
      console.error("[resolveLoginRedirect] createCustomToken falhou:", err.code || err.message);
      throw new HttpsError("internal", "não foi possível redirecionar o login");
    }

    // 6) Limpa a conta vazia recém-criada pelo provedor. Só depois do token na mão, e só
    //    porque ela não tem perfil (nada a perder). Se falhar, o redirect segue — a conta
    //    órfã fica pro cleanupAbandonedAuth.
    try { await admin.auth().deleteUser(uid); }
    catch (e) { console.warn("[resolveLoginRedirect] deleteUser(órfã) falhou:", e.code || e.message); }

    console.log(`[resolveLoginRedirect] ${uid} (conta vazia) → ${target} via ${keys.join("|")}`);
    return { redirected: true, survivorUid: target, customToken };
  }
);

// ─── Retroactive Trophy Backfill ─────────────────────────────────────────────
// Callable function that sweeps ALL existing users and awards trophies/milestones
// based on their historical Firestore data.  Uses Admin SDK so it bypasses
// Firestore security rules (no user login required per target uid).
//
// Only callable by the app owner (rstbarth@gmail.com).
// Expected runtime: a few minutes for tens of users; ~5-10 min for hundreds.
//
// Trophies that depend on real-time event payload (madrugador, noturno, virada)
// are SKIPPED in backfill — they will be awarded going forward on new events.
//
// Returns: { processed, trophiesAwarded, milestonesAwarded, errors, counts }
//
// Trigger from the app: click "🔧 Backfill Troféus" on the admin dashboard panel.

// ── Inline trophy conditions (ported from trophy-catalog.js) ─────────────────
// Only includes trophies that CAN be retroactively verified from stored data.
const BACKFILL_TROPHY_DEFS = [
  // PERFIL
  { id: "perfil_completo",    check: (u, s) => !!(u.displayName && u.preferredSports && u.preferredSports.length > 0 && u.gender && u.city && (u.skill || (u.skillBySport && Object.keys(u.skillBySport).length > 0))) },
  { id: "perfil_foto",        check: (u, s) => !!(u.photoURL && u.photoURL.length > 0) },
  { id: "perfil_local",       check: (u, s) => !!(u.preferredLocations && u.preferredLocations.length > 0) },
  { id: "perfil_skills",      check: (u, s) => !!(u.skillBySport && Object.keys(u.skillBySport).length >= 3) },
  // CASUAIS
  { id: "casual_primeira",            check: (u, s) => (s.casualMatchesPlayed || 0) >= 1 },
  { id: "casual_primeira_vitoria",    check: (u, s) => (s.casualMatchesWon || 0) >= 1 },
  { id: "casual_multimodalidade",     check: (u, s) => (s.casualSportsPlayed || 0) >= 3 },
  { id: "casual_maratonista",         check: (u, s) => (s.casualActiveDaysThisMonth || 0) >= 7 },
  // especial_all_modalities
  { id: "especial_all_modalities",    check: (u, s) => (s.casualSportsPlayed || 0) >= 9 },
  // TORNEIOS
  { id: "torneio_primeiro_inscrito",  check: (u, s) => (s.tournamentsEnrolled || 0) >= 1 },
  { id: "torneio_campeao",            check: (u, s) => (s.tournamentWins || 0) >= 1 },
  { id: "torneio_liga",               check: (u, s) => (s.ligaParticipations || 0) >= 1 },
  { id: "torneio_criou_primeiro",     check: (u, s) => (s.tournamentsCreated || 0) >= 1 },
  { id: "especial_organizador_serie", check: (u, s) => (s.tournamentsWithTenPlus || 0) >= 5 },
  // PRESENÇA
  { id: "presenca_primeira",          check: (u, s) => (s.checkinsTotal || 0) >= 1 },
  { id: "presenca_planejou",          check: (u, s) => (s.plansCreated || 0) >= 1 },
  { id: "presenca_3_locais",          check: (u, s) => (s.uniqueVenuesVisited || 0) >= 3 },
  { id: "presenca_toda_semana",       check: (u, s) => (s.checkInWeekStreak || 0) >= 4 },
  // SOCIAL
  { id: "social_primeiro_amigo",      check: (u, s) => (s.friendsCount || 0) >= 1 },
  { id: "social_encontrou_amigos",    check: (u, s) => (s.friendsCount || 0) >= 5 },
  { id: "social_10_amigos",           check: (u, s) => (s.friendsCount || 0) >= 10 },
  { id: "social_convidou",            check: (u, s) => (s.invitesSent || 0) >= 1 },
  { id: "social_notificou_amigos",    check: (u, s) => (s.friendNotifications || 0) >= 5 },
  // ESPECIAL FUNDADOR (criou conta antes de 2026-06-01)
  { id: "especial_fundador",          check: (u, s) => {
    if (!u.createdAt) return false;
    return new Date(u.createdAt) < new Date("2026-06-01T00:00:00Z");
  }},
];

// Milestones: id, metric, step, startAt
const BACKFILL_MILESTONES = [
  { id: "milestone_casual_jogadas",              metric: "casualMatchesPlayed",  step: 25, startAt: 25 },
  { id: "milestone_casual_vitorias",             metric: "casualMatchesWon",     step: 25, startAt: 25 },
  { id: "milestone_torneios_participados",       metric: "tournamentsEnrolled",  step: 3,  startAt: 3  },
  { id: "milestone_torneios_campeao",            metric: "tournamentWins",       step: 2,  startAt: 2  },
  { id: "milestone_torneios_criados",            metric: "tournamentsCreated",   step: 3,  startAt: 3  },
  { id: "milestone_partidas_torneio_vitorias",   metric: "tournamentMatchesWon", step: 25, startAt: 25 },
  { id: "milestone_checkins",                    metric: "checkinsTotal",        step: 10, startAt: 10 },
  { id: "milestone_locais_visitados",            metric: "uniqueVenuesVisited",  step: 5,  startAt: 5  },
  { id: "milestone_amigos",                      metric: "friendsCount",         step: 5,  startAt: 5  },
];

// Category-complete trophies: awarded when ALL required trophies in a category are earned.
// cat_casual/torneio exclude trophies that require real-time event data (virada, madrugador, noturno)
// because those can only be awarded when the event happens. Once the user has earned those
// via real-time flow, the category becomes completable by the next scheduled check.
const BACKFILL_CAT_TROPHIES = [
  { id: "cat_perfil",   required: ["perfil_completo","perfil_foto","perfil_local","perfil_skills"] },
  { id: "cat_casual",   required: ["casual_primeira","casual_primeira_vitoria","casual_virada","casual_sequencia_5","casual_maratonista","casual_multimodalidade"] },
  { id: "cat_torneio",  required: ["torneio_primeiro_inscrito","torneio_primeira_vitoria","torneio_campeao","torneio_podio","torneio_criou_primeiro","torneio_50_inscritos","torneio_liga"] },
  { id: "cat_presenca", required: ["presenca_primeira","presenca_planejou","presenca_3_locais","presenca_madrugador","presenca_noturna","presenca_toda_semana"] },
  { id: "cat_social",   required: ["social_primeiro_amigo","social_convidou","social_encontrou_amigos","social_10_amigos","social_notificou_amigos"] },
  { id: "cat_especial", required: ["especial_streak_30","especial_all_modalities","especial_organizador_serie"] },
];

function _milestoneTierFromLevel(level) {
  if (level <= 4)  return "bronze";
  if (level <= 8)  return "prata";
  if (level <= 12) return "ouro";
  return "platina";
}

function _trophyTierFromPct(pct) {
  if (pct > 60) return "bronze";
  if (pct > 20) return "prata";
  if (pct > 5)  return "ouro";
  return "platina";
}

// Compute all user stats from Firestore collections
async function _computeBackfillStats(db, uid, userData) {
  const email = (userData.email || "").toLowerCase();
  const stats = {
    friendsCount:              (userData.friends && userData.friends.length) || 0,
    invitesSent:               userData.invitesSent || 0,
    friendNotifications:       userData.friendNotifications || 0,
    activityDayStreak:         userData.activityDayStreak || 0,
    checkInWeekStreak:         userData.checkInWeekStreak || 0,
    casualActiveDaysThisMonth: userData.casualActiveDaysThisMonth || 0,
    casualMatchesPlayed:       0,
    casualMatchesWon:          0,
    casualSportsPlayed:        0,
    tournamentsEnrolled:       0,
    tournamentWins:            0,
    tournamentPodiums:         0,
    ligaParticipations:        0,
    tournamentsWithTenPlus:    0,
    tournamentsCreated:        0,
    tournamentMatchesWon:      0,
    checkinsTotal:             0,
    uniqueVenuesVisited:       0,
    plansCreated:              0,
  };

  // Participação classificatória vem do contrato de fases. O texto de formato só
  // existe como compatibilidade para um documento excepcional sem `phases`.
  function _hasClassificationPhase(t) {
    const phases = Array.isArray(t && t.phases) ? t.phases.filter((phase) => phase && phase.kind) : [];
    if (phases.length) return phases.some((phase) => phase.kind === "classification");
    const format = String((t && t.format) || "");
    return ["Liga", "Ranking", "Suíço", "Suico", "Swiss"].some((keyword) => format.includes(keyword));
  }

  // ── Anti-fraude (mesmo núcleo do navegador) ──────────────────────────────
  const DAILY_MATCH_LIMIT = 5;

  function _isTournamentQualified(t) {
    if (t.status !== "finished") return false;
    // v1.2.2: participants é a fonte; memberUids como reserva (memberEmails saiu).
    const count = (t.participants && t.participants.length) ||
                  (t.memberUids && t.memberUids.length) || 0;
    return count >= 4;
  }

  // Coleta pelo índice canônico playerUids, com createdBy como complemento
  // para salas legadas. Não há hostUid/guestUid no esquema da coleção.
  const _casualMap = {};  // docId → data

  const queries = [
    // Salas criadas pelo usuário (complemento dos documentos legados)
    db.collection("casualMatches")
      .where("createdBy", "==", uid)
      .get()
      .then((snap) => {
        snap.forEach((doc) => {
          if (!_casualMap[doc.id]) _casualMap[doc.id] = doc.data();
        });
      })
      .catch(() => {}),

    // Salas em que o usuário participou (índice canônico)
    db.collection("casualMatches")
      .where("playerUids", "array-contains", uid)
      .get()
      .then((snap) => {
        snap.forEach((doc) => {
          if (!_casualMap[doc.id]) _casualMap[doc.id] = doc.data();
        });
      })
      .catch(() => {}),

    // Tournaments the user is enrolled in
    // v1.2.2: UID ONLY (era memberEmails — que nunca capturou slot de dupla, então
    // subcontava torneios de quem joga em dupla).
    ...(uid ? [
      db.collection("tournaments")
        .where("memberUids", "array-contains", uid)
        .get()
        .then((snap) => {
          snap.forEach((doc) => {
            const t = doc.data();
            stats.tournamentsEnrolled++;
            if (_hasClassificationPhase(t)) {
              stats.ligaParticipations++;
            }
            // Vitória só conta em torneios com >= 4 participantes (anti-fraude)
            if (_isTournamentQualified(t)) {
              /* ⛔ SÓ UID (cânone do dono, 26/ago). Isto contava vitória comparando o
               * campeão por NOME ou por E-MAIL — dois xarás dividiam troféu, e quem
               * trocasse o nome perdia o dele. `winnerUid`/`winnerUids` já são carimbados
               * no jogo desde a 2.0.1 ("o vencedor deixa de ser um NOME").
               * ⚠️ Medido: ZERO torneios têm `t.winner` hoje, então este ramo já não
               * disparava pra ninguém — trocar não tira troféu de ninguém. */
              const _wUids = Array.isArray(t.winnerUids) ? t.winnerUids
                : (t.winnerUid ? [t.winnerUid] : []);
              if (_wUids.indexOf(uid) !== -1) {
                stats.tournamentWins++;
              }
            }
            // Organizer with 10+ participants
            /* ⛔ SÓ UID. ⚠️ E aqui `t.organizerUid` NÃO EXISTE em torneio nenhum
             * (medido: 0 de 39) — ou seja o único caminho que funcionava de verdade era o
             * e-mail, e tirar sem trocar zeraria a conquista pra todo mundo.
             * O campo que existe é `creatorUid` (39 de 39) + `adminUids`. */
            if (t.creatorUid === uid ||
                (Array.isArray(t.adminUids) && t.adminUids.indexOf(uid) !== -1)) {
              const count = (t.participants && t.participants.length) || 0;
              if (count >= 10) stats.tournamentsWithTenPlus++;
            }
          });
        })
        .catch(() => {})
    ] : []),

    // Tournaments created
      /* ⛔ CONSULTA POR UID (cânone do dono, 26/ago). `organizerEmail` como chave de busca
       * tem dois defeitos: (a) acha torneio de quem TEVE aquele e-mail um dia, e (b) não
       * acha nada de quem entrou por telefone (sem e-mail). `creatorUid` existe em 39 de
       * 39 torneios da base — medido. `organizerUid` fica na lista por precaução mas NÃO
       * existe em torneio nenhum (0 de 39). */
    ...(uid ? [
      db.collection("tournaments")
        .where("creatorUid", "==", uid)
        .get()
        .then((snap) => { stats.tournamentsCreated = snap.size; })
        .catch(() => {})
    ] : []),

    // Presences
    db.collection("presences")
      .where("uid", "==", uid)
      .where("type", "in", ["checkin", "plan"])
      .get()
      .then((snap) => {
        const venueSet = {};
        snap.forEach((doc) => {
          const d = doc.data();
          if (d.type === "checkin") {
            stats.checkinsTotal++;
            if (d.placeId) venueSet[d.placeId] = true;
          }
          if (d.type === "plan") stats.plansCreated++;
        });
        stats.uniqueVenuesVisited = Object.keys(venueSet).length;
      })
      .catch(() => {}),
  ];

  await Promise.all(queries);

  // ── Processa casual matches com o núcleo compartilhado ────────────────────
  {
    const qualified = Object.keys(_casualMap)
      .map((docId) => _casualMap[docId])
      .filter(_casualStats.isQualified);
    const limited = _casualStats.applyDailyLimit(qualified, DAILY_MATCH_LIMIT);

    // 3. Conta stats a partir do conjunto limitado
    const sportsSet = {};
    let played = 0, won = 0;
    for (const d of limited) {
      played++;
      if (_casualStats.didUidWin(d, uid)) won++;
      if (d.sport) sportsSet[d.sport] = true;
    }
    stats.casualMatchesPlayed = played;
    stats.casualMatchesWon    = won;
    stats.casualSportsPlayed  = Object.keys(sportsSet).length;
  }

  return stats;
}

/*
 * A única porta de escrita dos troféus de uma pessoa. Ela não recebe ids,
 * níveis, placares ou qualquer "prova" do navegador: recalcula tudo a partir
 * do perfil e das coleções canônicas. É idempotente por construção e serve ao
 * bootstrap, à ação em tempo real e à rotina agendada.
 */
async function _reconcileTrophiesForUser(db, uid, userData, source) {
  const profileRef = db.collection("users").doc(uid);
  const stats = await _computeBackfillStats(db, uid, userData || {});
  const trophiesRef = profileRef.collection("trophies");
  const milestonesRef = profileRef.collection("milestones");
  const [trophySnap, milestoneSnap] = await Promise.all([trophiesRef.get(), milestonesRef.get()]);
  const existingTrophies = {};
  trophySnap.forEach((doc) => { existingTrophies[doc.id] = doc.data() || {}; });
  const existingMilestones = {};
  milestoneSnap.forEach((doc) => { existingMilestones[doc.id] = doc.data() || {}; });

  const awarded = [];
  for (const def of BACKFILL_TROPHY_DEFS) {
    if (existingTrophies[def.id]) continue;
    try {
      if (def.check(userData || {}, stats)) awarded.push(def.id);
    } catch (error) {
      _trofeuQueFalhou(def.id, error);
    }
  }
  const earned = Object.assign({}, existingTrophies);
  awarded.forEach((id) => { earned[id] = true; });
  for (const category of BACKFILL_CAT_TROPHIES) {
    if (!earned[category.id] && category.required.every((id) => earned[id])) {
      awarded.push(category.id);
      earned[category.id] = true;
    }
  }

  const now = new Date().toISOString();
  const batch = db.batch();
  let writes = 0;
  awarded.forEach((id) => {
    batch.set(trophiesRef.doc(id), { awardedAt: now, tier: "bronze", reconciledBy: source });
    writes++;
  });

  const milestonesAwarded = [];
  for (const milestone of BACKFILL_MILESTONES) {
    const value = stats[milestone.metric] || 0;
    if (value < milestone.startAt) continue;
    const newLevel = Math.floor((value - milestone.startAt) / milestone.step) + 1;
    const previous = (existingMilestones[milestone.id] && existingMilestones[milestone.id].level) || 0;
    if (newLevel <= previous) continue;
    for (let level = previous + 1; level <= newLevel; level++) {
      const levelId = milestone.id + "_" + level;
      if (existingMilestones[levelId]) continue;
      batch.set(milestonesRef.doc(levelId), {
        level,
        threshold: milestone.startAt + milestone.step * (level - 1),
        tier: _milestoneTierFromLevel(level),
        awardedAt: now,
        metric: milestone.metric,
        value,
        reconciledBy: source,
      });
      milestonesAwarded.push(levelId);
      writes++;
    }
    batch.set(milestonesRef.doc(milestone.id), { level: newLevel, awardedAt: now, reconciledBy: source }, { merge: true });
    writes++;
  }

  const allTrophyIds = Object.keys(existingTrophies);
  awarded.forEach((id) => { if (!allTrophyIds.includes(id)) allTrophyIds.push(id); });
  const rankStats = {
    casualMatchesPlayed: stats.casualMatchesPlayed || 0,
    checkinsTotal: stats.checkinsTotal || 0,
    tournamentsEnrolled: stats.tournamentsEnrolled || 0,
    tournamentWins: stats.tournamentWins || 0,
  };
  batch.update(profileRef, { _rankStats: rankStats, _trophyIds: allTrophyIds });
  writes++;
  if (writes > 500) throw new HttpsError("resource-exhausted", "Reconciliação excedeu o limite de escrita");
  await batch.commit();
  return { awarded, milestonesAwarded, rankStats };
}

/* ⛔ CONTADOR DE TROFÉU NÃO SE SOMA — SE RECONTA.
 *
 * MEDIDO em 12/set/2026, comparando `_meta/trophyStats.counts` com a contagem real de
 * `collectionGroup('trophies')`: **15 dos 17 ids divergem**. O pior, `perfil_foto`, marcava
 * **297** contra **149** documentos reais — quase o dobro. A soma de todos: 891 no contador,
 * **1.007** de verdade.
 *
 * POR QUE DERIVOU: era um agregado mantido por INCREMENTO, com três escritores sem
 * combinação entre si e com a gravação sempre engolida (`.catch(() => {})`):
 *   ① `backfillAllUserTrophies` — onRequest/onCall, pode ser rodada de novo, e cada rodada
 *      somava outra vez o que premiou;
 *   ② `scheduledTrophyCheck` — o agendado, que o Firebase entrega ao menos uma vez;
 *   ③ `js/trophies.js#_incrementTrophyStat` — no NAVEGADOR. Esta nunca funcionou: `_meta`
 *      não tem regra no firestore.rules e é negada por padrão (medido: 403). A escrita
 *      falhava calada desde sempre.
 * E um incremento perdido não se recupera: na volta seguinte o troféu já existe, ninguém
 * conta, e o número fica errado para sempre.
 *
 * ⭐ A CONTA É DERIVADA — o dono dela são os documentos, não a soma. Recontar 1.007
 * documentos é barato e é certo por construção: roda duas vezes, dá o mesmo número.
 * [[feedback_a_defesa_vaza_pela_borda]] */
async function _recontarTrofeus(db, deOnde) {
  const contagem = {};
  const snap = await db.collectionGroup("trophies").get();
  snap.forEach((d) => { contagem[d.id] = (contagem[d.id] || 0) + 1; });
  const usersSnap = await db.collection("users").get();
  const totalUsers = usersSnap.docs.filter((d) => d.data() && d.data().email).length;
  /* `set` SEM merge no campo `counts`: um id que zerou (troféu revogado, conta apagada) tem
   * de SUMIR do mapa. Com merge ele ficaria lá para sempre com o valor velho — que é
   * exatamente o defeito que estamos tirando. */
  await db.collection("_meta").doc("trophyStats").set(
    { counts: contagem, totalUsers: Math.max(totalUsers, 1), recontadoEm: new Date().toISOString(), recontadoPor: deOnde },
    { merge: true }
  );
  console.log(`[${deOnde}] contador RECONTADO: ${snap.size} troféus em ${Object.keys(contagem).length} ids · ${totalUsers} perfis`);
  return { ids: Object.keys(contagem).length, trofeus: snap.size, totalUsers };
}

/* ⛔⛔ LER A CONTA: "NÃO EXISTE" É A ÚNICA RESPOSTA QUE A EXCEÇÃO PODE DAR.
 *
 * `admin.auth().getUser(uid)` falha por DOIS motivos muito diferentes: a conta não existe
 * (e aí a exceção É a resposta) ou a leitura não deu (rede, cota, prazo). Um `catch` que
 * engole os dois transforma "não consegui olhar" em "não tem" — e foi assim que uma leitura
 * com prazo estourado virou "ninguém autenticou esse telefone" nesta mesma semana.
 *
 * ⭐ Esta porta separa os dois: devolve a conta, ou `null` quando ela comprovadamente não
 * existe, ou LANÇA quando não deu para saber. Quem chama decide o que fazer com cada caso —
 * mas não pode mais confundir os dois sem querer.
 * [[feedback_engolir_erro_custa_horas_do_dono]] [[feedback_nao_afirmar_causa_sem_medir]] */
async function _contaOuNulo(uid, onde) {
  try {
    return await admin.auth().getUser(uid);
  } catch (e) {
    if (String((e && e.code) || "") === "auth/user-not-found") return null;
    console.error("[" + onde + "] não deu para ler a conta " + uid + ":", (e && (e.code || e.message)) || e);
    throw new HttpsError("unavailable", "Não foi possível concluir agora. Tente de novo em instantes.");
  }
}

/* ⛔ UM TROFÉU QUEBRADO APARECE UMA VEZ, NÃO A CADA PESSOA.
 *
 * A varredura roda sobre a base inteira: registrar a cada falha encheria o log com centenas
 * de linhas iguais e o ruído esconderia o resto. Guardando quais já reclamaram, cada troféu
 * com defeito rende UMA linha por execução — visível e suportável. */
const _trofeusJaReclamados = {};
function _trofeuQueFalhou(id, e) {
  if (_trofeusJaReclamados[id]) return;
  _trofeusJaReclamados[id] = true;
  console.error("[trofeus] a regra do troféu \"" + id + "\" falhou e ele NÃO está sendo " +
    "concedido a ninguém:", (e && (e.message || e.code)) || e);
}

exports.backfillAllUserTrophies = onCall(
  {
    region: "us-central1",
    memory: "512MiB",
    timeoutSeconds: 540,
    cors: APP_ORIGINS,
  },
  async (request) => {
    // ── Auth guard: only owner ───────────────────────────────────────────────
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login required");

    const db = admin.firestore();
    const callerDoc = await db.collection("users").doc(callerUid).get().catch(() => null);
    if (!callerDoc || !callerDoc.exists) throw new HttpsError("permission-denied", "No profile");
    const callerData = callerDoc.data() || {};
    if (callerData.email !== "rstbarth@gmail.com") {
      throw new HttpsError("permission-denied", "Owner only");
    }

    // ── Fetch all user docs ──────────────────────────────────────────────────
    const usersSnap = await db.collection("users").get();
    const totalUsers = usersSnap.docs.filter((d) => d.data() && d.data().email).length;
    console.log(`[backfill] Starting trophy backfill: ${totalUsers} users with profiles`);

    // ⚠️ O `totalUsers` era gravado AQUI, no começo, com a falha engolida. Saiu: quem grava
    // é a recontagem do fim (`_recontarTrofeus`), junto com os counts, numa escrita só e sem
    // `.catch` mudo — se ela falhar, a função falha e a gente fica sabendo.

    let processed = 0;
    let trophiesAwarded = 0;
    let milestonesAwarded = 0;
    let errors = 0;
    const trophyCounts = {};  // trophyId → how many new awards

    for (const userDoc of usersSnap.docs) {
      const uid = userDoc.id;
      const userData = userDoc.data() || {};
      if (!userData.email) continue;  // skip incomplete/ghost docs

      try {
        // ── 1. Compute stats ───────────────────────────────────────────────
        const stats = await _computeBackfillStats(db, uid, userData);

        // ── 2. Load existing trophies (idempotent) ─────────────────────────
        const existTrophySnap = await db.collection("users").doc(uid)
          .collection("trophies").get().catch(() => null);
        const existTrophies = {};
        if (existTrophySnap) existTrophySnap.forEach((d) => { existTrophies[d.id] = true; });

        // ── 3. Check and award trophies ────────────────────────────────────
        const newTrophies = [];
        for (const def of BACKFILL_TROPHY_DEFS) {
          if (existTrophies[def.id]) continue;
          try {
            if (def.check(userData, stats)) newTrophies.push(def.id);
          } catch (e) {
            /* ⛔ TROFÉU COM DEFEITO DEIXAVA DE SER CONCEDIDO PARA TODO MUNDO, CALADO.
             * Engolir aqui é certo — um troféu quebrado não pode derrubar a concessão dos
             * outros. O que estava errado era o SILÊNCIO: a regra com defeito nunca premiava
             * ninguém e nada no registro dizia qual era. Dizer QUAL troféu falhou transforma
             * "os troféus pararam" em uma linha que se conserta. [[feedback_engolir_erro_custa_horas_do_dono]] */
            _trofeuQueFalhou(def.id, e);
          }
        }

        // ── 3.5. Check category-completion trophies ────────────────────────
        // Build the set of all earned trophies (existing + newly awarded)
        const allEarnedSet = Object.assign({}, existTrophies);
        newTrophies.forEach((t) => { allEarnedSet[t] = true; });
        for (const catDef of BACKFILL_CAT_TROPHIES) {
          if (allEarnedSet[catDef.id]) continue;
          if (catDef.required.every((r) => allEarnedSet[r])) {
            newTrophies.push(catDef.id);
            allEarnedSet[catDef.id] = true;
          }
        }

        if (newTrophies.length > 0) {
          const now = new Date().toISOString();
          // Use batched writes (max 500 per batch)
          for (let i = 0; i < newTrophies.length; i += 400) {
            const batch = db.batch();
            const chunk = newTrophies.slice(i, i + 400);
            for (const tid of chunk) {
              // Tier starts as bronze; will be recalculated client-side when user opens trophies page
              const ref = db.collection("users").doc(uid).collection("trophies").doc(tid);
              batch.set(ref, { awardedAt: now, tier: "bronze", backfilled: true });
              trophyCounts[tid] = (trophyCounts[tid] || 0) + 1;
            }
            await batch.commit();
            trophiesAwarded += chunk.length;
          }
        }

        // ── 4. Check milestones ────────────────────────────────────────────
        const existMilestoneSnap = await db.collection("users").doc(uid)
          .collection("milestones").get().catch(() => null);
        const existMilestones = {};
        if (existMilestoneSnap) existMilestoneSnap.forEach((d) => {
          existMilestones[d.id] = d.data() || {};
        });

        const milestoneBatch = db.batch();
        let hasMilestoneBatch = false;

        for (const ms of BACKFILL_MILESTONES) {
          const currentValue = stats[ms.metric] || 0;
          if (currentValue < ms.startAt) continue;

          const newLevel = Math.floor((currentValue - ms.startAt) / ms.step) + 1;
          if (newLevel <= 0) continue;

          const prevLevel = (existMilestones[ms.id] && existMilestones[ms.id].level) || 0;
          if (newLevel <= prevLevel) continue;

          const now = new Date().toISOString();

          // Award individual level documents for new levels
          for (let lvl = prevLevel + 1; lvl <= newLevel; lvl++) {
            // Check if this level doc already exists
            const levelId = ms.id + "_" + lvl;
            if (existMilestones[levelId]) continue;  // already awarded
            const threshold = ms.startAt + ms.step * (lvl - 1);
            const tier = _milestoneTierFromLevel(lvl);
            const ref = db.collection("users").doc(uid).collection("milestones").doc(levelId);
            milestoneBatch.set(ref, { level: lvl, threshold, tier, awardedAt: now, metric: ms.metric, value: currentValue, backfilled: true });
            hasMilestoneBatch = true;
            milestonesAwarded++;
          }

          // Update root milestone doc
          const rootRef = db.collection("users").doc(uid).collection("milestones").doc(ms.id);
          milestoneBatch.set(rootRef, { level: newLevel, awardedAt: new Date().toISOString(), backfilled: true }, { merge: true });
          hasMilestoneBatch = true;
        }

        if (hasMilestoneBatch) await milestoneBatch.commit();

        // ── 4.5. Write _rankStats snapshot to user doc ─────────────────────
        // Persisted as a direct field so _loadFriendRanking (client-side)
        // can read cross-user metrics in a single users collection query.
        const rankStats = {
          casualMatchesPlayed: stats.casualMatchesPlayed || 0,
          checkinsTotal:       stats.checkinsTotal       || 0,
          tournamentsEnrolled: stats.tournamentsEnrolled  || 0,
          tournamentWins:      stats.tournamentWins       || 0
        };
        // Build complete _trophyIds list from existTrophies + newly awarded
        const allTrophyIdsForDoc = Object.keys(Object.assign({}, existTrophies));
        newTrophies.forEach((t) => { if (!allTrophyIdsForDoc.includes(t)) allTrophyIdsForDoc.push(t); });
        await db.collection("users").doc(uid).update({ _rankStats: rankStats, _trophyIds: allTrophyIdsForDoc }).catch(() => {});

      } catch (e) {
        console.warn(`[backfill] uid=${uid} email=${userData.email} error:`, e.message || e);
        errors++;
      }

      processed++;
      if (processed % 10 === 0) {
        console.log(`[backfill] progress: ${processed} / ${totalUsers} users processed`);
      }
    }

    // ── 5. O contador global é RECONTADO, não somado — ver `_recontarTrofeus`.
    await _recontarTrofeus(db, "backfill");

    console.log(`[backfill] DONE: processed=${processed} trophiesAwarded=${trophiesAwarded} milestonesAwarded=${milestonesAwarded} errors=${errors}`);
    return { ok: true, processed, trophiesAwarded, milestonesAwarded, errors, trophyCounts };
  }
);


// ─── Scheduled daily trophy check ────────────────────────────────────────────────
// Roda diariamente às 02:00 BRT. Verifica todos os usuários e concede troféus
// e marcos que qualificam — sem precisar que o usuário abra o app.
// Isso resolve "o sistema não deve depender do login do usuário para dar o troféu".
//
// Lógica idêntica ao backfillAllUserTrophies mas:
//   1. Roda automaticamente (cron, sem auth check)
//   2. Envia push notification (FCM) para novos troféus
//   3. Processa só usuários com fcmToken (candidatos a notificação)
//      + todos os outros sem push (só award silencioso)
exports.scheduledTrophyCheck = onSchedule(
  {
    schedule: "every day 02:00",
    timeZone: "America/Sao_Paulo",
    region: "us-central1",
    timeoutSeconds: 540,
    memory: "512MiB",
  },
  async () => {
    const db = admin.firestore();
    const usersSnap = await db.collection("users").get();
    const totalUsers = usersSnap.docs.filter((d) => d.data() && d.data().email).length;
    console.log(`[scheduledTrophyCheck] starting: ${totalUsers} users`);

    // Update totalUsers for rarity calculations
    await db.collection("_meta").doc("trophyStats").set(
      { totalUsers: Math.max(totalUsers, 1) },
      { merge: true }
    ).catch(() => {});

    let processed = 0, trophiesAwarded = 0, milestonesAwarded = 0, pushSent = 0, errors = 0;
    const trophyCounts = {};

    for (const userDoc of usersSnap.docs) {
      const uid = userDoc.id;
      const userData = userDoc.data() || {};
      if (!userData.email) continue;

      try {
        const stats = await _computeBackfillStats(db, uid, userData);

        const existTrophySnap = await db.collection("users").doc(uid)
          .collection("trophies").get().catch(() => null);
        const existTrophies = {};
        if (existTrophySnap) existTrophySnap.forEach((d) => { existTrophies[d.id] = true; });

        const newTrophies = [];
        for (const def of BACKFILL_TROPHY_DEFS) {
          if (existTrophies[def.id]) continue;
          /* Mesmo motivo do backfill: engolir sim, calar não. */
          try { if (def.check(userData, stats)) newTrophies.push(def.id); }
          catch (e) { _trofeuQueFalhou(def.id, e); }
        }

        // Category-completion trophies (second pass)
        const allEarnedSet = Object.assign({}, existTrophies);
        newTrophies.forEach((t) => { allEarnedSet[t] = true; });
        for (const catDef of BACKFILL_CAT_TROPHIES) {
          if (allEarnedSet[catDef.id]) continue;
          if (catDef.required.every((r) => allEarnedSet[r])) {
            newTrophies.push(catDef.id);
            allEarnedSet[catDef.id] = true;
          }
        }

        if (newTrophies.length > 0) {
          const now = new Date().toISOString();
          for (let i = 0; i < newTrophies.length; i += 400) {
            const batch = db.batch();
            const chunk = newTrophies.slice(i, i + 400);
            for (const tid of chunk) {
              const ref = db.collection("users").doc(uid).collection("trophies").doc(tid);
              batch.set(ref, { awardedAt: now, tier: "bronze", scheduled: true });
              trophyCounts[tid] = (trophyCounts[tid] || 0) + 1;
            }
            await batch.commit();
            trophiesAwarded += chunk.length;
          }

          // Send FCM push notification for new trophies
          const fcmToken = userData.fcmToken;
          if (fcmToken && newTrophies.length > 0) {
            try {
              const firstTrophyId = newTrophies[0];
              const title = newTrophies.length === 1
                ? "🏆 Novo troféu desbloqueado!"
                : `🏆 ${newTrophies.length} troféus desbloqueados!`;
              const body = newTrophies.length === 1
                ? `Você ganhou "${firstTrophyId.replace(/_/g, " ")}" — abra o app para ver!`
                : "Você ganhou novos troféus — abra o app para ver!";
              await admin.messaging().send({
                token: fcmToken,
                notification: { title, body },
                data: { link: "/", type: "trophy_awarded", trophyId: firstTrophyId },
                android: { priority: "normal" },
                apns: { payload: { aps: { badge: 1 } } },
              });
              pushSent++;
            } catch (pushErr) {
              // Invalid token is common (user revoked) — don't fail the whole run
              console.warn(`[scheduledTrophyCheck] push failed uid=${uid}:`, pushErr.code || pushErr.message);
            }
          }
        }

        // Milestones
        const existMilestoneSnap = await db.collection("users").doc(uid)
          .collection("milestones").get().catch(() => null);
        const existMilestones = {};
        if (existMilestoneSnap) existMilestoneSnap.forEach((d) => {
          existMilestones[d.id] = d.data() || {};
        });

        const milestoneBatch = db.batch();
        let hasMilestoneBatch = false;
        for (const ms of BACKFILL_MILESTONES) {
          const currentValue = stats[ms.metric] || 0;
          if (currentValue < ms.startAt) continue;
          const newLevel = Math.floor((currentValue - ms.startAt) / ms.step) + 1;
          if (newLevel <= 0) continue;
          const prevLevel = (existMilestones[ms.id] && existMilestones[ms.id].level) || 0;
          if (newLevel <= prevLevel) continue;
          const now = new Date().toISOString();
          for (let lvl = prevLevel + 1; lvl <= newLevel; lvl++) {
            const levelId = ms.id + "_" + lvl;
            if (existMilestones[levelId]) continue;
            const threshold = ms.startAt + ms.step * (lvl - 1);
            const tier = _milestoneTierFromLevel(lvl);
            const ref = db.collection("users").doc(uid).collection("milestones").doc(levelId);
            milestoneBatch.set(ref, { level: lvl, threshold, tier, awardedAt: now, metric: ms.metric, value: currentValue, scheduled: true });
            hasMilestoneBatch = true;
            milestonesAwarded++;
          }
          const rootRef = db.collection("users").doc(uid).collection("milestones").doc(ms.id);
          milestoneBatch.set(rootRef, { level: newLevel, awardedAt: new Date().toISOString(), scheduled: true }, { merge: true });
          hasMilestoneBatch = true;
        }
        if (hasMilestoneBatch) await milestoneBatch.commit();

        // Write _rankStats + _trophyIds snapshot
        const rankStats = {
          casualMatchesPlayed: stats.casualMatchesPlayed || 0,
          checkinsTotal:       stats.checkinsTotal       || 0,
          tournamentsEnrolled: stats.tournamentsEnrolled  || 0,
          tournamentWins:      stats.tournamentWins       || 0
        };
        const allTrophyIds = Object.keys(Object.assign({}, existTrophies));
        newTrophies.forEach((t) => { if (!allTrophyIds.includes(t)) allTrophyIds.push(t); });
        await db.collection("users").doc(uid).update({ _rankStats: rankStats, _trophyIds: allTrophyIds }).catch(() => {});

      } catch (e) {
        console.warn(`[scheduledTrophyCheck] uid=${uid} error:`, e.message || e);
        errors++;
      }

      processed++;
      if (processed % 10 === 0) {
        console.log(`[scheduledTrophyCheck] progress: ${processed}/${totalUsers}`);
      }
    }

    // O contador global é RECONTADO, não somado — ver `_recontarTrofeus`.
    await _recontarTrofeus(db, "scheduledTrophyCheck");

    console.log(`[scheduledTrophyCheck] DONE: processed=${processed} trophiesAwarded=${trophiesAwarded} milestonesAwarded=${milestonesAwarded} pushSent=${pushSent} errors=${errors}`);
  }
);

// ─── União de contas por E-MAIL (v3.0.59) ──────────────────────────────────────
// Bidirecional + mantém a conta MAIS ANTIGA. O usuário (logado na conta A — tipicamente
// criada por celular) adiciona no perfil um e-mail que pertence a outra conta B dele.
// Em vez de mandar "entre na outra conta" (o cara nem lembra da outra conta), enviamos
// um link de confirmação PRO E-MAIL (prova de posse de B). Ao clicar, confirmEmailMerge
// funde A+B via _mergeAccountsKeepOlder — sem fricção, sem precisar logar na outra conta.
// Deploy: firebase deploy --only functions:requestEmailMerge,functions:confirmEmailMerge

// ─── EXCLUSÃO DE CONTA — CÂNONE NO SERVIDOR (v1.2.8) ─────────────────────────
// Antes isto rodava no CLIENTE (auth.js `_executeDeleteAccount`, ~13 escritas do celular
// da pessoa). Três problemas, todos reais:
//   1. VERSÃO: cada usuário rodava a lógica do app que tinha em cache — o filtro lá era
//      solo-only (p.uid/p.email) e não via membro de DUPLA, então a conta sumia e a
//      inscrição ficava órfã (caso Michelle). Com iOS/Android nas lojas, uma versão velha
//      pode viver meses no aparelho. Aqui, a regra é uma só pra todo mundo, sempre.
//   2. PERMISSÃO: o cliente precisa que as RULES autorizem mexer em torneio de terceiro.
//      checkedIn/absent/vips/votos NÃO estão em isEnrollmentOnlyDiff → o Firestore negava,
//      o catch engolia, e a conta era apagada deixando lixo. Admin SDK ignora rules.
//   3. ATOMICIDADE: 13 escritas do celular; rede caindo no meio = conta apagada com
//      inscrições vivas — o órfão que caçamos o dia inteiro.
//
// REGRA DO DONO (jul/2026): "onde estiver o uid, merja ou exclui. TUDO" + "mantém
// resultados com conta excluída".
//
// O QUE APAGA vs O QUE MANTÉM:
//   • users/{uid} → vira TOMBSTONE MÍNIMO { deleted: true, deletedAt }. Sem nome, e-mail,
//     telefone, foto, aniversário, amigos. O uid sobra como âncora ANÔNIMA: string opaca
//     que não liga a pessoa nenhuma (é o que a página pública chama de "registros que não
//     identificam você"). O tombstone é o que deixa a UI dizer "Conta excluída" em vez de
//     "Jogador sem perfil" (que é o rótulo de uid órfão por DEFEITO, não por escolha).
//   • torneio SEM sorteio → a inscrição sai inteira (ninguém depende dela).
//   • torneio COM jogos → a entrada FICA, reduzida a { uid, deleted }. Sem isto o placar e
//     a classificação DOS ADVERSÁRIOS mudariam retroativamente. É a decisão do dono.
//     Os nomes gravados nos slots (m.p1/team1[]) são limpos — nome é dado pessoal.
//   • friends[] de OUTRAS pessoas → o uid sai (senão elas ficam com amigo fantasma).
//   • presences, notificações, torneios que ela organizou → apagados.
//   • faceTemplates/{uid} → APAGADO, sem lápide. O vetor do rosto é dado sensível e só serve
//     para reconhecer a pessoa; quem saiu não pode continuar reconhecível (nem ser barrado ao
//     voltar, o que seria o oposto de ter saído).
//
// Iniciais ("E. M.") foram descartadas de propósito: num torneio pequeno, iniciais + data +
// adversários re-identificam a pessoa — é pseudonimização, e a LGPD trata isso como dado
// pessoal. A página pública promete anonimizar, então "Conta excluída" é o que cumpre.
exports.deleteAccount = onCall(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 540, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "login obrigatório");
    const db = admin.firestore();
    const out = { uid, tournamentsLeft: 0, tournamentsAnonymized: 0, tournamentsDeleted: 0,
      canonicalRegistrationsAnonymized: 0,
      friendsCleaned: 0, presencesDeleted: 0, notificationsDeleted: 0, casualLeft: 0 };

    /* ⛔ 9ª auditoria (ponto 2): FASE E LOCK ANTES DA PRIMEIRA ESCRITA.
     * A ordem anterior era: conferir torneios → APAGAR os organizados → REESCREVER os que
     * participa → só então conferir a fase e adquirir `deleting`. Ou seja, "em manutenção o
     * delete nem começa" era falso: ele já tinha destruído torneios. E um merge concorrente
     * só disputava o uid DEPOIS disso.
     * Agora: fase → lock → revalidar sob o lock → guard SÓ-LEITURA → e só então escrever.
     * Se o guard recusar, o lock é liberado e NADA foi escrito. */
    await _amizadeFase.exigirLiberado(db, HttpsError, "deleteAccount");

    /* ⛔ 11ª auditoria (ponto 1): A RETOMADA VEM ANTES DO LOCK.
     * Se uma tentativa anterior gravou o tombstone e o `deleteUser` falhou, o lifecycle
     * ficou TERMINAL (`deleted`) — e `adquirir` recusa terminal, por desenho. Ou seja: com
     * a retomada dentro do lock, ela nunca era alcançada e a pessoa ficava presa com
     * profile morto e login vivo.
     * Aqui não há o que coordenar: os dados já foram destruídos e a autoridade de amizade
     * já foi limpa na tentativa anterior. Falta UM passo, no Auth. Nada de torneios,
     * amizades ou presenças é repetido. */
    {
      const _pre = await db.collection("users").doc(uid).get();
      const _pd = _pre.exists ? (_pre.data() || {}) : null;
      if (_pd && (_pd.deleted === true || _pd.deletedAt)) {
        /* ⛔ AQUI O SILÊNCIO DIZIA "JÁ FOI EXCLUÍDA" quando o que houve foi uma leitura que
         * não deu. A pessoa ouvia que a conta dela não existe mais — sobre uma conta viva. */
        const _authVivo = !!(await _contaOuNulo(uid, "deleteAccount/retomada"));
        if (!_authVivo) throw new HttpsError("failed-precondition", "esta conta já foi excluída");
        console.warn("[deleteAccount] " + uid + ": tombstone existe e o Auth sobreviveu — retomando SÓ o passo do Auth");
        try { await admin.auth().deleteUser(uid); }
        catch (e) {
          /* ⛔ NÃO limpa nem altera o lifecycle: ele já é `deleted` e continua correto.
           * Mexer aqui só poderia piorar (ressuscitar um terminal). */
          throw new HttpsError("internal", "conta não pôde ser removida do login: " + (e.code || e.message));
        }
        return Object.assign({ ok: true, retomado: true }, out);
      }
    }

    let _posseDel;
    try {
      _posseDel = await _amizadeLock.adquirir(db, [uid], "deleting");
    } catch (e) {
      if (e && e.contingency) throw new HttpsError("failed-precondition", e.message);
      if (e && e.migracao) throw new HttpsError("unavailable", e.message);
      if (e && e.lifecycle) throw new HttpsError("aborted", e.message);
      throw e;
    }

    let email = "";
    try {
      /* ⭐ REVALIDA SOB O LOCK (ponto 5): o perfil é relido AGORA, com a conta já travada.
       * Entre a autenticação e a aquisição cabe uma fusão inteira — apagar uma conta que
       * acabou de virar lápide destruiria dados do sobrevivente. */
      const _meuDoc = await db.collection("users").doc(uid).get();
      if (_meuDoc.exists) {
        const _m = _meuDoc.data() || {};
        if (_m.mergedInto) {
          throw new HttpsError("failed-precondition",
            "sua conta foi unificada com outra — entre de novo e exclua a conta atual");
        }
        if (_m.deleted === true || _m.deletedAt) {
          // (a retomada é tratada ANTES do lock — ver o bloco no topo da função)
          throw new HttpsError("failed-precondition", "esta conta já foi excluída");
        }
      }
      /* O e-mail é do AVISO de exclusão. Falhar a leitura e seguir sem ele fazia a pessoa
       * não ser avisada de que a própria conta foi apagada. */
      const _au = await _contaOuNulo(uid, "deleteAccount");
      email = ((_au && _au.email) || "").toLowerCase();

    // 0) PORTA — jogo pendente BLOQUEIA a exclusão (ordem do dono, ago/2026).
    // Sem isto, a pessoa apaga a conta estando SORTEADA e leva o grupo dos outros
    // junto: foi o caso Denise Mamesso (R1 Grupo A do Confra, 3 jogos marcados,
    // zero placar) — o cascade arrancou o uid de dentro da chave, deixou o nome,
    // os outros 3 ficaram sem adversária e o organizador não foi avisado de nada.
    // O direito de apagar continua garantido; o que muda é a ORDEM: sair do
    // torneio primeiro (o que dispara o W.O. e avisa o organizador), depois
    // apagar. Roda ANTES de qualquer escrita — recusar no meio deixaria a conta
    // pela metade, que é pior que não começar.
    // Duas razões INDEPENDENTES: organizar (o torneio ficaria sem dono e sumiria
    // pros inscritos) e ter jogo pendente (o grupo ficaria sem adversário). Quem só
    // organiza não tem jogo — por isso são medidas em separado, senão a mensagem
    // mandaria dar W.O. num jogo inexistente.
    const organizados = new Map();
    const pertenceAoUid = (t) => t.creatorUid === uid || t.organizerUid === uid;
    {
      const vistos = new Map();
      const add = (d) => {
        const tournament = Object.assign({}, d.data(), { id: d.id });
        vistos.set(d.id, tournament);
        if (pertenceAoUid(tournament)) organizados.set(d.id, d.ref);
      };
      for (const q of [
        db.collection("tournaments").where("creatorUid", "==", uid),
        db.collection("tournaments").where("organizerUid", "==", uid),
        // ⛔ a consulta por `organizerEmail` saiu (cânone do dono): achava torneio de quem
        // TEVE aquele e-mail e não achava nada de quem entrou por telefone.
        db.collection("tournaments").where("memberUids", "array-contains", uid),
      ]) {
        /* ⛔ L16.P3 — GUARDA NÃO PODE FALHAR ABERTA.
         * Estas três consultas decidem se a exclusão é BLOQUEADA por a pessoa organizar
         * torneio. Com `catch (e) {}`, a consulta que falhasse simplesmente não trazia nada:
         * `organizando` ficava vazio e a conta era APAGADA — justamente porque ninguém
         * conseguiu conferir. "Não achei" e "não consegui olhar" davam a mesma resposta, e a
         * resposta errada era a destrutiva.
         * Agora a falha interrompe com `unavailable`: a pessoa tenta de novo em vez de perder
         * torneio. Preço aceito por escrito: um erro transitório de leitura adia uma exclusão.
         * O contrário — apagar conta de quem organiza torneio vivo — não tem volta.
         * [[feedback_fallback_local_recria_a_divergencia]] (NÃO FECHAR > fechar ERRADO) */
        try { (await q.get()).docs.forEach(add); } catch (e) {
          console.error("[deleteAccount] guarda: consulta de torneios falhou —", (e && e.message) || e);
          throw new HttpsError("unavailable",
            "Não consegui conferir se você organiza algum torneio agora. Tente de novo em instantes.");
        }
      }
      const lockRefs = Array.from(organizados.keys(), (id) => db.collection("offlineTournamentLocks").doc(id));
      // Conferir todos antes de apagar a primeira raiz, inclusive torneios solo.
      for (let i = 0; i < lockRefs.length; i += 100) {
        const locks = await db.getAll(...lockRefs.slice(i, i + 100));
        if (locks.some((lock) => lock.exists)) {
          throw new HttpsError("failed-precondition", "Sua conta organiza um torneio protegido pelo Modo Quadra.");
        }
      }
      const todos = Array.from(vistos.values());
      const organizando = _delGuard.torneiosQueOrganiza(todos, uid, email);
      const comJogo = _delGuard.torneiosQueBloqueiam(todos.filter((t) => _delGuard.temJogoPendente(t, uid)), uid);
      if (organizando.length || comJogo.length) {
        console.log("[deleteAccount] BLOQUEADO " + uid + " → organiza=" + JSON.stringify(organizando) + " jogos=" + JSON.stringify(comJogo));
        throw new HttpsError("failed-precondition", _delGuard.mensagemBloqueio(comJogo, organizando),
          { tournaments: comJogo, organizing: organizando });
      }
    }

    // 1) Torneios próprios que passaram pela pré-verificação.
    for (const [id, ref] of organizados) {
      const deleted = await db.runTransaction(async (tx) => {
        const current = await tx.get(ref);
        if (!current.exists || !pertenceAoUid(current.data())) return false;
        await _assertTournamentDeletable(tx, db, id);
        tx.delete(ref);
        return true;
      });
      if (deleted) out.tournamentsDeleted++;
    }

    // 2) Torneios em que ela PARTICIPA — o cânone acha o uid onde ele estiver.
    // Decisão deliberada: falha de transação interrompe esta exclusão antes da
    // lápide e do Auth. Continuar apagaria a conta com referências financeiras
    // ou de participação órfãs; a pessoa permanece autenticada para tentar de
    // novo quando o torneio estiver acessível.
    const snap = await db.collection("tournaments").get();
    const cleanParticipantTournament = require("./delete-account-tournament-core").cleanParticipantTournament;
    const cleanupNowIso = new Date().toISOString();
    for (const doc of snap.docs) {
      if (organizados.has(doc.id)) continue;
      // O censo acima só lista candidatos. O avanço de fase pode gravar uma
      // classificação entre ele e esta iteração: ler e regravar a foto antiga
      // apagaria o retrato. Recalcular a limpeza sobre o documento FRESCO na
      // mesma transação torna essa corrida um retry do Firestore, não perda.
      const outcome = await cleanParticipantTournament(db, doc.ref, uid, {
        findUidPaths: _uidSweep.findUidPaths,
        hasPlayedMatches: _tournamentHasPlayedMatches,
        anonymizeEntries: _anonymizeEntries,
        stripNamesInMatches: _stripNamesInMatches,
        purgeUidEverywhere: _purgeUidEverywhere,
        nowIso: cleanupNowIso,
      });
      // Só contar o fato que efetivamente foi confirmado; erro rejeita a
      // chamada e impede a lápide e a exclusão no Auth.
      if (outcome === "anonymized") out.tournamentsAnonymized++;
      if (outcome === "left") out.tournamentsLeft++;
    }

    // 3a) Inscrições canônicas: fato histórico anonimizado, nunca documento apagado.
    out.canonicalRegistrationsAnonymized = await _anonymizeCanonicalRegistrations(db, uid);

    // 3b) A AUTORIDADE da amizade (v2.1.48): relações + as DUAS direções da projeção.
    // ⛔ Antes daqui só se limpava o CACHE (`friends[]` dos outros, logo abaixo). Isso
    // deixaria `friendships/{pairId}` e `friendAccess/{outro}/accepted/{uid}` de pé —
    // projeção órfã de conta apagada continua CONCEDENDO leitura. Autoridade sem dono
    // é o pior resíduo possível.
    /* ⛔ 6ª auditoria (ponto 2): AQUI NÃO SE ENGOLE ERRO.
     * Antes era try/catch com log, e a exclusão SEGUIA — gravava a lápide e apagava o Auth
     * mesmo se a limpeza da amizade tivesse falhado. Conta viva com exclusão incompleta é
     * recuperável: a pessoa tenta de novo. Conta MORTA com `friendAccess` órfão é uma
     * autorização de leitura sem dono, e não há mais quem a limpe pelo fluxo normal.
     * Então a falha sobe e a exclusão PARA antes de tornar a conta morta. */
    /* ⛔ 10ª auditoria (ponto 1): AQUI HAVIA UMA SEGUNDA AQUISIÇÃO DO MESMO LOCK.
     * A fase e o `deleting` já são adquiridos no TOPO desta função, antes da primeira
     * escrita. Este bloco (resto da correção anterior, que eu achei ter substituído)
     * adquiria de novo — e a segunda aquisição via o próprio lock da primeira e falhava.
     * Resultado: o CAMINHO FELIZ do delete travava contra si mesmo, depois de já ter
     * apagado torneios. Os testes não pegaram porque só exercitavam caminhos de RECUSA.
     * `_excluirAmizade` roda sob a posse que já existe. */
    const amz = await _excluirAmizade(db, uid);
    out.friendshipsDeleted = amz.relacoesApagadas;
    out.friendAccessDeleted = amz.acessosApagados;

    /* 3) ⛔ v2.1.48 (4ª auditoria, ponto 4C) — O SEGUNDO WRITER SAIU DAQUI.
     * Havia uma limpeza manual: query `friends array-contains uid` + arrayRemove nos docs
     * de terceiros. Duas autoridades escrevendo o mesmo cache é a duplicidade que produz
     * recorrência — e esta ficava com uma visão parcial (só `friends`, nunca `sent`/
     * `received`/`sentAt`). Quem limpa é o `_excluirAmizade` acima, que projeta os quatro
     * campos do cânone e ainda DESCOBRE quem carrega o uid mesmo depois de a relação já
     * ter sido apagada (retry após falha parcial). */

    // 4) Presenças/check-ins.
    try { out.presencesDeleted = await _batchDeleteQuery(db.collection("presences").where("uid", "==", uid)); }
    catch (e) { console.error("[deleteAccount] presences:", e.message); }

    /* ⛔⛔ O VETOR DO ROSTO SAI COM A CONTA — SEM EXCEÇÃO E SEM TOMBSTONE (25/set/2026).
     * O vetor do rosto é dado pessoal SENSÍVEL pela LGPD. Ao contrário do `users/{uid}`, que
     * fica como lápide anônima para o placar dos adversários não mudar, aqui não há nada a
     * preservar: o vetor só serve para reconhecer a pessoa, e a pessoa pediu para sair.
     * ⛔ Deixá-lo seria guardar biometria de quem apagou a conta — e ainda faria a pessoa ser
     * reconhecida e barrada se um dia voltasse, o que é o oposto de ter saído.
     * ⚠️ Esta linha entra ANTES de existir vetor nenhum, de propósito: a porta de saída precede
     * a porta de entrada. Ligar a coleta primeiro e o apagamento depois é como este projeto
     * acumulou dado que ninguém sabia estar guardando. */
    try {
      await db.collection("faceTemplates").doc(uid).delete();
      out.faceTemplateDeleted = true;
    } catch (e) { console.error("[deleteAccount] faceTemplates:", e.message); out.faceTemplateFailed = true; }

    /* ⛔⛔ E AS CHAVES DE ACESSO SAEM TAMBÉM — achado na revisão de 25/set/2026.
     * Eu apagava o vetor do rosto e deixava as passkeys. A chave PARA de entrar (o perfil virou
     * lápide), mas o que fica guardado é chave pública, marca do aparelho e contador de uso: dado de
     * quem pediu para sair, guardado para sempre, em coleção que ninguém revisita.
     * ⚠️ E se a pessoa voltasse com conta nova, a credencial antiga do MESMO aparelho continuaria
     * ocupando o id — o cadastro novo bateria numa credencial de dono que não existe mais.
     * ⇒ Apagar aqui é a única saída: a lista de aparelhos mora na conta, e a conta acabou. */
    try { out.passkeysDeleted = await _batchDeleteQuery(db.collection(_PASSKEYS).where("uid", "==", uid)); }
    catch (e) { console.error("[deleteAccount] passkeys:", e.message); out.passkeysFailed = true; }

    // 5) Partidas casuais — sai dos participantes; a sala fica pros outros.
    try {
      const cs = await db.collection("casualMatches").where("playerUids", "array-contains", uid).get();
      for (const d of cs.docs) {
        const swept = _purgeUidEverywhere(d.data(), uid, false);
        await d.ref.set(swept).catch(() => {});
        out.casualLeft++;
      }
    } catch (e) { console.error("[deleteAccount] casual:", e.message); }

    // 6) Notificações + perfil → TOMBSTONE mínimo (zero dado pessoal).
    /* ⛔ L16.P1 — CONTADOR SÓ CONTA O QUE FOI COMMITADO.
     * MEDIDO na L16.P0: `out.notificationsDeleted++` acontecia DENTRO do laço, antes do
     * `commit()`, e a falha do commit era engolida por um catch vazio. O retorno da exclusão
     * de conta dizia quantas notificações foram apagadas mesmo quando NENHUMA foi — e este é
     * o caminho onde um número errado vira promessa de privacidade não cumprida.
     * Agora o incremento é por LOTE CONFIRMADO, e a falha aparece no log e no retorno. */
    try {
      const nt = await db.collection("users").doc(uid).collection("notifications").get();
      let b = db.batch(), n = 0;
      for (const d of nt.docs) {
        b.delete(d.ref); n++;
        if (n >= 400) { await b.commit(); out.notificationsDeleted += n; b = db.batch(); n = 0; }
      }
      if (n) { await b.commit(); out.notificationsDeleted += n; }
    } catch (e) {
      out.notificationsFailed = true;
      console.error("[deleteAccount] notificações:", (e && e.message) || e);
    }
    /* ⚠️ `_FV` (subpath `firebase-admin/firestore`) e não `admin.firestore.FieldValue`:
     * dentro do runtime do emulador de Functions o namespace vem sem `.FieldValue`, e esta
     * linha derrubava o caminho feliz do delete com 500 — achado pelo teste de happy path.
     * O subpath é o caminho documentado e funciona nos dois runtimes. */
    await db.collection("users").doc(uid).set({
      deleted: true,
      deletedAt: _FV.serverTimestamp(),
    });   // set SEM merge: sobrescreve o doc inteiro — todo dado pessoal some aqui

    // 7) Auth por último: se algo acima falhar, a pessoa ainda consegue re-tentar logada.
    try { await admin.auth().deleteUser(uid); }
    catch (e) { console.error("[deleteAccount] deleteUser:", e.code || e.message); throw new HttpsError("internal", "conta não pôde ser removida do login: " + (e.code || e.message)); }

    /* ⛔ 9ª auditoria (ponto 3): TERMINAL, não `active`. A conta acabou de virar lápide de
     * exclusão — devolvê-la pra `active` deixaria uma operação que fez a validação antes
     * chegar depois e escrever sobre um uid morto. `deleted` não expira por lease. */
    await _amizadeLock.finalizar(db, _posseDel, { [uid]: "deleted" }).catch((e) =>
      console.error("[deleteAccount] finalização do lifecycle falhou:", e && e.message));

    console.log("[deleteAccount] " + JSON.stringify(out));
    return Object.assign({ ok: true }, out);
    } catch (e) {
      /* ⛔ 10ª auditoria (ponto 3): o desfecho vem do FATO GRAVADO, não de "deu erro".
       * Se o tombstone já foi persistido e o `deleteUser` falhou depois, devolver o
       * lifecycle pra `active` criaria o limbo: profile morto, Auth vivo, lifecycle vivo.
       * `finalizarPeloFato` lê `users/{uid}` e conclui — `deleted`/`merged` quando é o
       * caso, `active` só se a conta estiver mesmo viva (guard de jogo pendente, por
       * exemplo, que é só leitura e não escreveu nada). */
      await _amizadeLock.finalizarPeloFato(db, _posseDel).catch(() => {});
      throw e;
    }
  }
);

// A pessoa tem jogo COM RESULTADO neste torneio? (BYE/folga não conta — não é jogo dela)
function _tournamentHasPlayedMatches(t, uid) {
  const temResultado = (m) => m && !m.isSitOut && !m.isBye &&
    (m.winner || m.winnerUid || (Array.isArray(m.sets) && m.sets.length) ||
     typeof m.scoreP1 === "number" || typeof m.scoreP2 === "number");
  const daPessoa = (m) => _uidSweep.findUidPaths(m, uid).length > 0;
  const todos = [];
  (t.matches || []).forEach((m) => todos.push(m));
  (t.rounds || []).forEach((r) => { (r.matches || []).forEach((m) => todos.push(m));
    (r.monarchGroups || []).forEach((g) => (g.matches || []).forEach((m) => todos.push(m))); });
  (t.groups || []).forEach((g) => (g.matches || []).forEach((m) => todos.push(m)));
  (t.rodadas || []).forEach((r) => (r.matches || []).forEach((m) => todos.push(m)));
  if (t.thirdPlaceMatch) todos.push(t.thirdPlaceMatch);
  return todos.some((m) => temResultado(m) && daPessoa(m));
}

// Entrada de inscrito → { uid, deleted } (mantém o slot, mata o dado pessoal).
function _anonymizeEntries(t, uid) {
  if (!Array.isArray(t.participants)) return t;
  const parts = t.participants.map((p) => {
    if (!p || typeof p !== "object" || !_uidSweep.findUidPaths(p, uid).length) return p;
    const q = {};
    // preserva SÓ o que a chave/classificação precisa: uid e a posição na dupla
    ["uid", "p1Uid", "p2Uid", "enrollSeq", "p1Seq", "p2Seq", "category", "categories"].forEach((k) => {
      if (p[k] !== undefined) q[k] = p[k];
    });
    if (Array.isArray(p.participants)) {
      q.participants = p.participants.map((s) => (s && s.uid === uid) ? { uid: uid, deleted: true } : s);
    }
    if (p.uid === uid || p.p1Uid === uid || p.p2Uid === uid) q.deleted = true;
    return q;
  });
  return Object.assign({}, t, { participants: parts });
}

// Nome gravado no slot do jogo é dado pessoal — sai. O uid fica (âncora anônima) e a UI
// resolve pro rótulo "Conta excluída" via tombstone.
function _stripNamesInMatches(t, uid) {
  const ROTULO = "Conta excluída";
  const fix = (m) => {
    if (!m || typeof m !== "object") return m;
    let q = m, hit = false;
    const set = (k, v) => { if (!hit) { q = Object.assign({}, m); hit = true; } q[k] = v; };
    if (m.p1Uid === uid && m.p1) set("p1", ROTULO);
    if (m.p2Uid === uid && m.p2) set("p2", ROTULO);
    ["team1", "team2"].forEach((nk) => {
      const uk = nk + "Uids";
      if (!Array.isArray(m[nk]) || !Array.isArray(m[uk])) return;
      const i = m[uk].indexOf(uid);
      if (i === -1 || !m[nk][i]) return;
      const arr = m[nk].slice(); arr[i] = ROTULO; set(nk, arr);
    });
    if (m.winnerUid === uid && m.winner) set("winner", ROTULO);
    return q;
  };
  const next = Object.assign({}, t);
  if (Array.isArray(next.matches)) next.matches = next.matches.map(fix);
  ["rounds", "groups", "rodadas"].forEach((k) => {
    if (!Array.isArray(next[k])) return;
    next[k] = next[k].map((it) => {
      if (!it || typeof it !== "object") return it;
      const o = Object.assign({}, it);
      if (Array.isArray(o.matches)) o.matches = o.matches.map(fix);
      if (Array.isArray(o.monarchGroups)) o.monarchGroups = o.monarchGroups.map((g) =>
        (g && Array.isArray(g.matches)) ? Object.assign({}, g, { matches: g.matches.map(fix) }) : g);
      return o;
    });
  });
  if (next.thirdPlaceMatch) next.thirdPlaceMatch = fix(next.thirdPlaceMatch);
  return next;
}

// Tira o uid de mapas/arrays. Se `manterSlots`, preserva os slots de identidade dos JOGOS
// (senão o placar dos adversários quebra) — some só do estado por-pessoa.
function _purgeUidEverywhere(node, uid, manterSlots) {
  const SLOTS_DE_JOGO = new Set(["p1Uid", "p2Uid", "winnerUid", "team1Uids", "team2Uids",
    "winnerUids", "playersUids", "uid", "p1Seq", "p2Seq", "enrollSeq"]);
  function walk(v, key) {
    if (v === null || typeof v !== "object") return v;
    if (!_uidSweep.isPlainContainer(v)) return v;
    if (Array.isArray(v)) {
      if (manterSlots && SLOTS_DE_JOGO.has(key)) return v;   // team1Uids etc: intacto
      return v.filter((x) => x !== uid).map((x) => walk(x, key));
    }
    // v1.7.78 — ARRAYS PAREADOS PRIMEIRO. `team1Uids`/`playersUids` andam colados
    // com `team1`/`players` pelo ÍNDICE. Filtrar só o lado dos uids (o que o walk
    // genérico abaixo faz) DESALINHA os dois e o nome vira fantasma — foi o que
    // aconteceu com a Denise Mamesso (08/ago/2026): uid removido, nome mantido,
    // 4 nomes / 3 uids. Ela era a última e por sorte ninguém mais quebrou; na
    // primeira posição, cada nome passaria a apontar pro uid do vizinho.
    // Aqui os dois lados caem juntos, no mesmo índice. Regra pura e testada em
    // uid-sweep.paresParaRemover/removerPares.
    const pareados = manterSlots ? {} : _uidSweep.removerPares(v, uid);
    const out = {};
    for (const k of Object.keys(v)) {
      if (k === uid) continue;                                // chave de mapa por-pessoa
      if (Object.prototype.hasOwnProperty.call(pareados, k)) { out[k] = pareados[k]; continue; }
      if (manterSlots && SLOTS_DE_JOGO.has(k) && v[k] === uid) { out[k] = v[k]; continue; }
      if (!manterSlots && SLOTS_DE_JOGO.has(k) && v[k] === uid) continue;
      out[k] = walk(v[k], k);
    }
    return out;
  }
  return walk(node, "");
}

/* ═══════════════════════════════════════════════════════════════════════════════
 * E-MAIL SECUNDÁRIO — CAPABILITIES ESPECÍFICAS  (L1.1, 2.1.65)
 *
 * ⛔ POR QUE NÃO UMA FUNCTION GENÉRICA de e-mail. Uma CF que aceitasse `to`, `subject` e
 * `html` do cliente moveria a regra de lugar sem mudar quem decide: qualquer autenticado
 * seguiria escolhendo destinatário e conteúdo, só que com o carimbo do servidor por cima —
 * o que é PIOR, porque passa a parecer confiável. Aqui existem duas portas estreitas, cada
 * uma com um trabalho só, e o corpo do e-mail é fixo no servidor.
 *
 * ⚠️ O QUE ESTE FLUXO DE FATO CONCEDE: `linkedEmails` é PROVA DE POSSE. `index.js:5968`
 * aceita `via: "email-vinculado"` como prova numa fusão de contas, e `_uidByProfileEmail`
 * (index.js:4283) resolve LOGIN por ele. Vincular um e-mail mexe em quem entra na conta —
 * por isso o token é CSPRNG, o banco guarda só o hash, e a vinculação usa o `ownerUid`
 * gravado no PEDIDO, nunca o uid de quem clica no link.
 * ═══════════════════════════════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════════════════════════════
 * CONVITE AVULSO DE TORNEIO POR E-MAIL — capability específica  (L1.3a, 2.1.69)
 *
 * ⛔ O QUE ISTO SUBSTITUI. `js/views/tournaments-sharing.js` chamava
 * `FirestoreDB.queueEmail(email, subject, html)`: endereço de INPUT LIVRE validado por
 * `indexOf('@')`, assunto e corpo montados no CLIENTE, e `/mail` aberto a qualquer
 * autenticado nas rules. A UI que expõe o campo é montada em `tournaments.js` dentro de
 * `if (tournamentId)` e ANTES de `if (isOrg)` — sem gate de organizador. Somando: qualquer
 * pessoa logada mandava e-mail arbitrário, do remetente do produto, pra qualquer endereço.
 *
 * ⭐ Agora o cliente manda `tournamentId` e UM e-mail. O servidor resolve torneio, permissão,
 * URL, remetente, assunto e HTML. ⛔ Nada de `to`/`subject`/`html` vindo de fora.
 *
 * ⚠️ ESTA capability aceita um endereço do cliente, ao contrário do e-mail secundário, e é
 * deliberado: o convidado NÃO TEM CONTA, então não há uid pra resolver — o endereço é o dado
 * do convite. O que a torna segura é o conjunto: autorização de organizador, cota diária,
 * cooldown por destinatário e corpo fixo no servidor.
 * ═══════════════════════════════════════════════════════════════════════════════ */
exports.sendTournamentInvite = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const tid = String((request.data && request.data.tournamentId) || "").trim();
    if (!tid) throw new HttpsError("invalid-argument", "sem tournamentId");

    const email = _tInvCore.normalizaEmail((request.data && request.data.email) || "");
    if (!_tInvCore.emailValido(email)) return { ok: false, motivo: "email-invalido" };

    const db = admin.firestore();
    const snap = await db.collection("tournaments").doc(tid).get();
    if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
    const t = snap.data() || {};
    if (_testMode.active(t)) return { ok:false, motivo:'tournament-test' };

    /* ⭐ A RÉGUA É A CANÔNICA, não uma cópia. `_partesPerm.ehOrganizador` é a mesma que
     * `aplicarNoTorneio` usa — criador, adminUids ou co-host ativo/aceito. Escrever um
     * segundo critério aqui seria pôr a autorização em dois lugares, que é como as duas
     * versões divergem em silêncio. [[project_cohost_same_power_as_organizer]] */
    if (!_partesPerm.ehOrganizador(t, callerUid)) {
      throw new HttpsError("permission-denied", "só o organizador ou co-organizador pode convidar por e-mail");
    }

    /* nome de quem convida: do PERFIL, não do que o cliente mandar */
    let inviterName = "";
    try {
      const u = await db.collection("users").doc(callerUid).get();
      inviterName = (u.exists && (u.data() || {}).displayName) || "";
    } catch (e) { /* nome é enfeite; a falta dele não impede o convite */ }

    const agora = Date.now();
    const r = await _tInvReserva.reservarConvite({
      db: db, core: _tInvCore, uid: callerUid, tournamentId: tid, email: email, agora: agora,
      dadosDoEmail: {
        tournamentName: t.name || "Torneio",
        inviterName: inviterName,
        dateText: _tInvCore.textoDaData(t),
        venue: t.venueName || t.venue || ""
      }
    });
    if (!r.ok) return { ok: false, motivo: r.motivo, usadosHoje: r.usadosHoje };
    console.log("[sendTournamentInvite] " + tid + " por " + callerUid + " · " + r.usadosHoje + "/" + _tInvCore.LIMITE_DIARIO + " hoje");
    return { ok: true, usadosHoje: r.usadosHoje, restamHoje: _tInvCore.LIMITE_DIARIO - r.usadosHoje };
  }
);

/* ══ L1.1 · CONVITE DE DUPLA E DE CO-ORGANIZAÇÃO SAEM DO CLIENTE ═══════════════
 *
 * ⛔ ATÉ A 2.1.74 os dois e-mails eram montados no NAVEGADOR — assunto, HTML, deep-links e
 * lista de destinatários — e gravados direto em `/mail`, que `firestore.rules` abre a
 * qualquer autenticado. Não era "convite", era um relay: quem chamasse escolhia pra quem,
 * com que assunto e com que corpo, saindo do remetente do produto.
 *
 * ⭐ AGORA o cliente manda só IDENTIFICADORES. E a autorização não é um campo do payload:
 * é o CONVITE PERSISTIDO no documento do torneio. Sem o registro, recusa.
 *
 * ⚠️ AS DUAS RECUSAM SEM CONTAR O QUE NÃO EXISTE: quando não há convite, a resposta é a
 * mesma para "não existe" e "não é seu" — a porta não vira oráculo de quem convidou quem.
 */

/** Manda o e-mail do convite de DUPLA que JÁ está gravado em `pairRequests`. */
exports.sendPairInviteEmail = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const tid = String((request.data && request.data.tournamentId) || "").trim();
    const inviteeUid = String((request.data && request.data.inviteeUid) || "").trim();
    if (!tid || !inviteeUid) throw new HttpsError("invalid-argument", "sem tournamentId/inviteeUid");

    const db = admin.firestore();
    const snap = await db.collection("tournaments").doc(tid).get();
    if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
    const t = snap.data() || {};

    /* ⭐ A AUTORIZAÇÃO É O REGISTRO. Só existe e-mail se houver um convite gravado de QUEM
     * CHAMA para ESTE convidado. Adulterar `inviteeUid` não encontra registro nenhum. */
    if (_testMode.active(t)) return { ok: false, motivo: 'tournament-test' };
    const req = _invEmail.achaConvitePar(t, callerUid, inviteeUid);
    if (!req) return { ok: false, motivo: "convite-inexistente" };

    /* ⛔ O DESTINATÁRIO VEM DO PERFIL, NO SERVIDOR — nunca do payload. E respeita o
     * opt-out `notifyEmail`, com a MESMA régua que o cliente usava. */
    let perfil = {};
    try {
      const u = await db.collection("users").doc(inviteeUid).get();
      if (u.exists) perfil = u.data() || {};
    } catch (e) { /* sem perfil: sem e-mail, e o convite in-app já existe */ }
    const destinatarios = _invEmail.destinatariosDoPerfil(perfil);
    if (!destinatarios.length) return { ok: false, motivo: "sem-destinatario" };

    let inviterName = "";
    try {
      const me = await db.collection("users").doc(callerUid).get();
      if (me.exists) inviterName = String((me.data() || {}).displayName || "");
    } catch (e) { /* nome é ornamento; a falta dele não impede o convite */ }

    /* ⭐ ID DETERMINÍSTICO PELO CONVITE, não pelo instante: reentrega cai no MESMO
     * documento (`create` recusa) e não duplica; recusar e convidar de novo gera um
     * registro com `createdAt` novo, logo chave nova, logo e-mail novo. */
    const mailId = _invEmail.mailDocIdDoPar(_invEmail.chaveDoConvitePar(tid, req));
    const doc = _invEmail.montaEmailPar({
      tournamentId: tid, tournamentName: t.name || "", requestId: req.id,
      inviterName: inviterName, destinatarios: destinatarios, agora: Date.now(),
    });
    try {
      await db.collection("mail").doc(mailId).create(doc);
    } catch (e) {
      if (e && (e.code === 6 || String(e.message || "").indexOf("ALREADY_EXISTS") !== -1)) {
        return { ok: true, jaEnfileirado: true };
      }
      throw e;
    }
    return { ok: true, destinatarios: destinatarios.length };
  }
);

/** Manda o e-mail do convite de CO-ORGANIZAÇÃO que JÁ está gravado em `coHosts`. */
exports.sendCoHostInviteEmail = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const tid = String((request.data && request.data.tournamentId) || "").trim();
    const targetUid = String((request.data && request.data.targetUid) || "").trim();
    if (!tid || !targetUid) throw new HttpsError("invalid-argument", "sem tournamentId/targetUid");

    const db = admin.firestore();
    const snap = await db.collection("tournaments").doc(tid).get();
    if (!snap.exists) throw new HttpsError("not-found", "torneio não existe");
    const t = snap.data() || {};
    if (_testMode.active(t)) return { ok: false, motivo: 'tournament-test' };

    /* ⭐ DUAS CONDIÇÕES, e a régua de quem convida é a CANÔNICA (`ehOrganizador`, a mesma
     * de `aplicarNoTorneio` e de `sendTournamentInvite`) — escrever um segundo critério é
     * como as duas versões divergem em silêncio. */
    if (!_partesPerm.ehOrganizador(t, callerUid)) {
      throw new HttpsError("permission-denied", "só o organizador ou co-organizador pode convidar");
    }
    const entry = _invEmail.achaCoHostPendente(t, targetUid);
    if (!entry) return { ok: false, motivo: "convite-inexistente" };

    let perfil = {};
    try {
      const u = await db.collection("users").doc(targetUid).get();
      if (u.exists) perfil = u.data() || {};
    } catch (e) { /* idem sendPairInviteEmail */ }
    const destinatarios = _invEmail.destinatariosDoPerfil(perfil);
    if (!destinatarios.length) return { ok: false, motivo: "sem-destinatario" };

    let inviterName = "";
    try {
      const me = await db.collection("users").doc(callerUid).get();
      if (me.exists) inviterName = String((me.data() || {}).displayName || "");
    } catch (e) { /* ornamento */ }

    /* A chave sai do `invitedAt` da ENTRADA: recusar e convidar de novo cria uma entrada
     * nova, com carimbo novo — e-mail novo. Reentrega da mesma: mesmo id, sem duplicar. */
    const mailId = _invEmail.mailDocIdDoCoHost(_invEmail.chaveDoConviteCoHost(tid, entry));
    const doc = _invEmail.montaEmailCoHost({
      tournamentId: tid, tournamentName: t.name || "",
      inviterName: inviterName, destinatarios: destinatarios, agora: Date.now(),
    });
    try {
      await db.collection("mail").doc(mailId).create(doc);
    } catch (e) {
      if (e && (e.code === 6 || String(e.message || "").indexOf("ALREADY_EXISTS") !== -1)) {
        return { ok: true, jaEnfileirado: true };
      }
      throw e;
    }
    return { ok: true, destinatarios: destinatarios.length };
  }
);

exports.requestSecondaryEmail = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const emailBruto = (request.data && request.data.email) || "";
    const db = admin.firestore();
    const agora = Date.now();

    const perfilSnap = await db.collection("users").doc(callerUid).get();
    const perfil = perfilSnap.exists ? (perfilSnap.data() || {}) : {};

    /* ⛔ A DECISÃO DE PEDIDO (formato, principal, já-vinculado) fica AQUI, fora da transação:
     * ela depende do perfil e não participa da corrida. O COOLDOWN saiu daqui de propósito —
     * ele é a trava da concorrência e só vale se for lido e gravado dentro da transação. */
    const d = _secEmail.decidePedido({
      email: emailBruto, perfil: perfil, agora: agora, ultimoEnvioMs: 0,
      emailDoToken: (request.auth.token && request.auth.token.email) || ""
    });
    /* ⚠️ Estes motivos falam do PEDIDO de quem chama (formato, o próprio principal, a própria
     * lista) — nenhum deles conta nada sobre OUTRAS contas. É a linha que a invariante 6
     * protege: nada aqui pode virar oráculo de "este e-mail existe no sistema". */
    if (!d.ok) return { ok: false, motivo: d.motivo };

    /* ⭐ RESERVA ATÔMICA (L1.1.1). Antes isto era ler-throttle → decidir → criar verificação →
     * gravar throttle → `.add()` no outbox, tudo solto: duas chamadas simultâneas do MESMO uid
     * pro MESMO e-mail liam o throttle vazio, ambas passavam, e saíam DOIS e-mails com DOIS
     * links válidos. Agora as três escritas e a leitura do throttle vivem numa transação só —
     * a concorrente é abortada pelo Firestore, re-executa, lê o throttle recém-gravado e cai
     * no cooldown. O documento do outbox tem id derivado da reserva, então a re-execução
     * interna reescreve o mesmo doc em vez de criar outro. */
    const r = await _secReserva.reservarEnvio({
      db: db, core: _secEmail, uid: callerUid, email: d.email, agora: agora
    });
    if (!r.ok) return { ok: false, motivo: r.motivo };

    console.log("[requestSecondaryEmail] uid=" + callerUid + " pedido enfileirado");
    return { ok: true };
  }
);

/* ⛔ A CONFIRMAÇÃO NÃO EXIGE SESSÃO, e é decisão, não esquecimento. O link chega na CAIXA do
 * e-mail candidato e pode ser aberto em qualquer navegador — exigir login aqui quebraria o
 * caso comum (o fluxo antigo também não exigia). A posse do token É a prova, e o destino da
 * vinculação vem do registro (`ownerUid`), então estar logado em outra conta não muda nada:
 * o e-mail vai para a conta que PEDIU. */
/* ⛔ L4.P11 — REMOVER E-MAIL VINCULADO SAI DA MÃO DO CLIENTE.
 * MEDIDO: `linkedEmails` é PROVA DE POSSE. O servidor o aceita como prova numa fusão de contas
 * (`via: "email-vinculado"`) e resolve conta por ele no login por senha e no reset
 * (`_uidByProfileEmail` → `_resolveAccount` → `checkAccount`). A ADIÇÃO já era server-only
 * desde a L1.1 — só entra com token de e-mail confirmado. Mas a REMOÇÃO continuava um
 * `users/{uid}.update({ linkedEmails })` cru do cliente (js/views/auth.js), e a MESMA Rule que
 * deixa remover deixa gravar **qualquer** array: bastava escrever o e-mail de outra pessoa
 * para o servidor passar a tratar aquela caixa como prova de posse da MINHA conta.
 * Das portas abertas do inventário, era a única cuja consequência é ENTRAR NA CONTA ALHEIA.
 * ⛔ ESTA PORTA SÓ TIRA, NUNCA PÕE: ela remove um e-mail que JÁ ESTÁ na lista do PRÓPRIO
 * chamador. Não aceita lista vinda do cliente — é o array do cliente que era o problema.
 * ⏳ Fechar a Rule (mover `linkedEmails` para privilegedUserFields) é o passo seguinte e NÃO
 * é feito aqui: o parque instalado ainda chama o caminho antigo, e fechar antes de a versão
 * nova circular quebraria a remoção para quem está numa build velha. */
exports.unlinkSecondaryEmail = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Entre na sua conta para continuar.");
    const alvo = _secEmail.normalizaEmail(String((request.data && request.data.email) || ""));
    if (!alvo) throw new HttpsError("invalid-argument", "E-mail obrigatório.");

    const db = admin.firestore();
    const uref = db.collection("users").doc(uid);
    /* transação: ler e reescrever a lista sem corrida com a confirmação de um outro vínculo */
    const out = await db.runTransaction(async (tx) => {
      const snap = await tx.get(uref);
      if (!snap.exists) return { ok: false, motivo: "sem-perfil" };
      const atual = snap.data() || {};
      const linked = Array.isArray(atual.linkedEmails) ? atual.linkedEmails : [];
      const restam = linked.filter((e) => _secEmail.normalizaEmail(String(e || "")) !== alvo);
      if (restam.length === linked.length) return { ok: false, motivo: "nao-vinculado" };
      tx.update(uref, { linkedEmails: restam });
      return { ok: true, restam: restam.length };
    });

    if (out.ok) console.log("[unlinkSecondaryEmail] uid=" + uid + " removeu 1, restam " + out.restam);
    else console.log("[unlinkSecondaryEmail] uid=" + uid + " recusado: " + out.motivo);
    return out;
  }
);

exports.confirmSecondaryEmail = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const token = String((request.data && request.data.token) || "");
    if (!token) return { ok: false, motivo: "invalido" };
    const db = admin.firestore();
    const ref = db.collection("emailVerifications").doc(_secEmail.hashToken(token));

    /* ⭐ TRANSAÇÃO: marcar usado e vincular têm que acontecer JUNTOS. Separados, dois cliques
     * simultâneos no mesmo link vinculariam duas vezes, e um erro no meio deixaria o token
     * queimado sem ter vinculado nada. */
    const out = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const dec = _secEmail.decideConfirmacao(snap.exists ? (snap.data() || {}) : null, Date.now());
      if (!dec.ok) return dec;

      const uref = db.collection("users").doc(dec.ownerUid);
      const usnap = await tx.get(uref);
      if (!usnap.exists) return { ok: false, motivo: "invalido" };
      const atual = usnap.data() || {};
      const linked = Array.isArray(atual.linkedEmails) ? atual.linkedEmails.slice() : [];
      const jaTem = linked.map(_secEmail.normalizaEmail).indexOf(dec.email) !== -1;
      if (!jaTem) linked.push(dec.email);

      tx.update(ref, { used: true, verified: true, usedAt: new Date().toISOString() });
      if (!jaTem) tx.update(uref, { linkedEmails: linked });
      return { ok: true, email: dec.email, ownerUid: dec.ownerUid, jaTem: jaTem };
    });

    if (out.ok) console.log("[confirmSecondaryEmail] vinculado a uid=" + out.ownerUid);
    /* ⚠️ Devolve o e-mail só no sucesso — e quem chega aqui com sucesso é quem tem o token,
     * ou seja, quem controla aquela caixa. Nos demais casos, só o motivo. */
    return out.ok ? { ok: true, email: out.email } : { ok: false, motivo: out.motivo };
  }
);

exports.requestEmailMerge = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const email = String((request.data && request.data.email) || "").trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError("invalid-argument", "e-mail inválido");
    if (_isSyntheticAuthEmail(email)) throw new HttpsError("invalid-argument", "e-mail interno");

    const db = admin.firestore();
    // Acha a conta B dona desse e-mail (Auth primeiro, depois Firestore).
    let targetUid = null;
    try { const tu = await admin.auth().getUserByEmail(email); targetUid = tu && tu.uid; } catch (e) { /* not-found */ }
    if (!targetUid) {
      // limit(8): o e-mail casa lápide + sobrevivente; a porta escolhe a viva e colapsa.
      const s = await db.collection("users").where("email", "==", email).limit(8).get();
      targetUid = await _userVivo.uidVivo(db, s);
    } else {
      // O uid veio do AUTH e mesmo assim passa pela porta: a fusão apaga o Auth do absorvido
      // em best-effort (`deleteUser` dentro de try/catch, index.js:774) — quando essa deleção
      // falha, o e-mail continua resolvendo no Auth pra um uid que no Firestore já é LÁPIDE.
      targetUid = (await _userVivo.uidVivo(db, String(targetUid))) || targetUid;
    }
    if (!targetUid) return { ok: false, reason: "no-account" };   // não existe → caller só vincula o e-mail (verifyBeforeUpdateEmail no cliente)
    // ⚠️ A comparação com o caller vem DEPOIS de resolver, de propósito — o oposto do que os
    // outros caminhos de fusão fazem. Excluir o próprio uid ANTES economizaria uma leitura,
    // mas apagaria a distinção que importa aqui: uma lápide de e-mail cujo sobrevivente sou
    // EU resolve pra mim, e isso é "same-account" (mensagem acionável), não "no-account".
    if (targetUid === callerUid) return { ok: false, reason: "same-account" };

    await _sendMergeProofEmail(db, callerUid, targetUid, email);
    console.log("[requestEmailMerge] token p/", email, "req=", callerUid, "target=", targetUid);
    return { ok: true, sent: true };
  }
);

// PROVA DE POSSE por e-mail: gera o token de fusão e manda o link pra caixa da outra conta.
// É o ponto único de criação de mergeTokens para os fluxos de fusão por credencial.
// Quem recebe o link é quem tem posse da caixa; nome nunca autoriza fusão.
async function _sendMergeProofEmail(db, requesterUid, targetUid, email) {
  const crypto = require("crypto");
  const token = crypto.randomBytes(24).toString("base64url");
  await db.collection("mergeTokens").doc(token).set({
    requesterUid: requesterUid, targetUid: targetUid, email: email,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    used: false,
  });
  const link = "https://scoreplace.app/?mh=" + encodeURIComponent(token);
  const html =
    '<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;">' +
    '<h2 style="color:#0f172a;">Unir suas contas</h2>' +
    '<p style="color:#1f2937;font-size:15px;line-height:1.5;">Você pediu pra unir esta conta de e-mail à sua outra conta no scoreplace.app. Clique pra confirmar — seus torneios, partidas e histórico ficam todos numa conta só. Você poderá entrar pelo e-mail OU pelo celular.</p>' +
    '<p style="text-align:center;margin:28px 0;"><a href="' + link + '" style="background:#10b981;color:#fff;text-decoration:none;padding:14px 28px;border-radius:10px;font-weight:700;font-size:16px;display:inline-block;">Unir minhas contas</a></p>' +
    '<p style="color:#64748b;font-size:13px;">O link expira em 1 hora. Se não foi você, ignore este e-mail.</p>' +
    '</div>';
  const text = "Una suas contas no scoreplace.app: " + link + " (expira em 1h; se não foi você, ignore).";
  await _enqueueMail(db, { to: [email], message: { subject: "Una suas contas no scoreplace.app", html, text } });
  return token;
}

// Dispara a prova para a outra conta. O detector de segunda conta usa sinais de
// contato e o alvo é resolvido apenas no servidor; displayName nunca participa.
// Rate limit por caller impede que o fluxo gere spam.
/* ⛔⛔ O "SIM, É MINHA OUTRA CONTA" TEM DE AGIR — ANTES ELE SÓ ABRIA O PERFIL.
 *
 * Ordem do dono (13/set/2026): _"temos que reforcar isso. mandar email, sms o que for e
 * colocar um popup na conta nao abandonada para ela tomar a providencia de confirmar e dai
 * fazer a mesclagem... do sistema ser inteligente e funcional. facilitar a vida das pessoas
 * e nao dificultar."_
 *
 * ⛔ O BECO SEM SAÍDA, MEDIDO no caso real (Deborah, 25/ago): a pergunta apareceu nas DUAS
 * contas em 90 segundos e continua pendurada 19 dias depois. Responder "sim" levava a pessoa
 * ao perfil com a instrução de "confirmar a posse da outra conta pelo e-mail ou pelo celular".
 * Só que o e-mail da outra conta é mostrado MASCARADO (`p8***@…`, e está certo que seja) — e
 * a porta de união pedia que ela DIGITASSE esse endereço. Ela não tem como saber. Não havia
 * caminho nenhum, por desenho.
 *
 * ⭐ AQUI O SERVIDOR FAZ O QUE SÓ ELE PODE: ele já sabe qual é a outra conta (redescobre pelo
 * mesmo detector, e o uid nunca sai daqui), então manda a prova ELE MESMO para o contato
 * daquela conta. A pessoa só precisa abrir o e-mail e tocar no botão — a união acontece pela
 * porta de sempre (`confirmEmailMerge` → `_mergeAccountsKeepOlder`), que leva histórico,
 * credencial e torneios junto.
 *
 * ⚠️ A PROVA CONTINUA SENDO EXIGIDA. Dizer "sim" não une nada: quem une é quem RECEBE a
 * mensagem na outra conta. Sem isso, bastaria um homônimo dizer "sim" para engolir a conta
 * alheia. [[project_duplicata_o_sim_tem_que_agir]] */
async function _pedirProvaDaSegundaConta(db, callerUid) {
    const me = await db.collection("users").doc(callerUid).get();
    if (!me.exists) throw new HttpsError("failed-precondition", "perfil não encontrado");

    /* O cliente NUNCA manda quem é o suspeito — ele nem sabe. Redescobrir aqui também
     * garante que a decisão usa o estado de AGORA, não o retrato de quando a pergunta
     * nasceu, que pode ter dias. */
    const alvo = await _detectarDuplicataNaBase(db, callerUid, me.data() || {});
    if (!alvo || !alvo.uid) return { ok: false, reason: "no-suspect" };

    // Mesmo limite da prova por homônimo: 3 envios por hora.
    const rlRef = db.collection("mergeProofLimits").doc(callerUid);
    const rl = await rlRef.get();
    const agora = Date.now();
    const janela = (rl.exists && rl.data().windowStart && rl.data().windowStart.toMillis)
      ? rl.data().windowStart.toMillis() : 0;
    const n = (rl.exists && janela && (agora - janela) < 3600000) ? (rl.data().count || 0) : 0;
    if (n >= 3) throw new HttpsError("resource-exhausted", "Muitas tentativas. Tente de novo daqui a pouco.");

    /* ⛔ O ENDEREÇO VEM DO AUTH PRIMEIRO. O campo do perfil pode estar velho, e é o Auth que
     * diz por onde a pessoa realmente entra. E-mail interno (o sintético de conta por
     * telefone) não é endereço de ninguém — ninguém recebe nada lá. */
    let email = "";
    try {
      const c = await admin.auth().getUser(alvo.uid);
      if (c && c.email && !_isSyntheticAuthEmail(c.email)) email = c.email;
    } catch (e) {
      const cod = String((e && e.code) || "");
      if (cod !== "auth/user-not-found") {
        console.error("[pedirProvaDaSegundaConta] não deu para ler a outra conta:", cod, e && e.message);
        throw new HttpsError("unavailable", "Não foi possível agora. Tente de novo em instantes.");
      }
    }
    if (!email) {
      const p = await db.collection("users").doc(alvo.uid).get();
      const pe = String(((p.exists && p.data()) || {}).email || "");
      if (pe && !_isSyntheticAuthEmail(pe)) email = pe;
    }

    if (!email) {
      /* A outra conta não tem endereço nenhum — entrou só por telefone. A prova possível ali
       * é entrar nela pelo celular; quem diz isso à pessoa é o cliente, com o número
       * MASCARADO que já veio na pergunta. */
      return { ok: false, reason: "so-por-celular", maskedPhone: alvo.maskedPhone || null };
    }

    await _sendMergeProofEmail(db, callerUid, alvo.uid, email);
    await rlRef.set({
      count: n + 1,
      windowStart: (n === 0) ? admin.firestore.FieldValue.serverTimestamp() : (rl.data() || {}).windowStart,
    }, { merge: true });
    console.log(`[pedirProvaDaSegundaConta] prova enviada: req=${callerUid} target=${alvo.uid}`);
    return { ok: true, sent: true, canal: "email", masked: _nameUnique.maskEmail(email) };
}

exports.pedirProvaDaSegundaConta = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    return _pedirProvaDaSegundaConta(admin.firestore(), callerUid);
  }
);

// Confirma a união ao clicar no link do e-mail. SEM exigir login (o token, enviado só
// pro e-mail da conta B, é a prova de posse). Funde mantendo a conta mais antiga.
/* ⛔ O AVISO DE QUE AS CONTAS FORAM UNIDAS — com o caminho de volta.
 *
 * Vai para TODOS os endereços conhecidos das duas contas: quem clicou no link pode não ser
 * quem usa a conta no dia a dia, e é justamente a pessoa que NÃO clicou que precisa saber.
 * [[project_fusao_indevida_cilone]] */
async function _avisarFusaoFeita(db, sobreviveuUid, absorvidaUid) {
  const und = await db.collection("mergeUndo").doc(absorvidaUid).get();
  const u = und.exists ? (und.data() || {}) : {};
  const podeDesfazer = u.completo === true;
  const dias = _desfazer.JANELA_DIAS;

  const prof = await db.collection("users").doc(sobreviveuUid).get();
  const p = prof.exists ? (prof.data() || {}) : {};
  const nome = p.displayName || "";

  const link = "https://scoreplace.app/?desfazer=" + encodeURIComponent(absorvidaUid);
  const html =
    '<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;">' +
    '<h2 style="color:#0f172a;">Suas contas foram unidas</h2>' +
    '<p style="color:#1f2937;font-size:15px;line-height:1.5;">Pronto' + (nome ? (", " + nome) : "") +
    ': suas duas contas no scoreplace.app viraram uma só. Seus torneios, jogos e histórico ' +
    'estão todos juntos agora, e você continua entrando do jeito que preferir.</p>' +
    (podeDesfazer
      ? ('<p style="color:#1f2937;font-size:15px;line-height:1.5;"><strong>Não era para ter acontecido?</strong> ' +
         'Dá para separar as duas de novo nos próximos <strong>' + dias + ' dias</strong>.</p>' +
         '<p style="text-align:center;margin:24px 0;"><a href="' + link + '" style="background:#475569;color:#fff;' +
         'text-decoration:none;padding:12px 24px;border-radius:10px;font-weight:700;font-size:15px;display:inline-block;">' +
         'Separar as contas de novo</a></p>' +
         '<p style="color:#64748b;font-size:13px;">Passados os ' + dias + ' dias a união fica definitiva. ' +
         'Separar devolve o que a união moveu — o que você fizer daqui para a frente fica na conta onde aconteceu.</p>')
      : '<p style="color:#64748b;font-size:13px;">Se algo não parecer certo, fale com a gente em contato@barthlabs.com.</p>') +
    '</div>';
  const text = "Suas contas no scoreplace.app foram unidas." +
    (podeDesfazer ? (" Para separar de novo (até " + dias + " dias): " + link) : "");

  /* Todos os endereços que conhecemos dos dois lados, sem repetir e sem os internos. */
  const alvos = {};
  [p.email, (u.perfilAbsorvido || {}).email].concat(
    Array.isArray(p.linkedEmails) ? p.linkedEmails : []
  ).forEach((e) => {
    const x = String(e || "").trim().toLowerCase();
    if (x && !_isSyntheticAuthEmail(x)) alvos[x] = true;
  });
  const lista = Object.keys(alvos);
  if (!lista.length) {
    console.warn("[fusao-feita] nenhuma conta tem endereço — ninguém foi avisado por e-mail");
    return false;
  }
  await _enqueueMail(db, { to: lista, message: { subject: "Suas contas no scoreplace.app foram unidas", html, text } });
  console.log("[fusao-feita] avisados:", lista.length, "endereço(s)");
  return true;
}

/* ⛔⛔ SEPARAR DE NOVO AS CONTAS UNIDAS — dentro do prazo, e só o que a união moveu.
 *
 * Ordem do dono (13/set/2026): _"essa mesclagem deveria ter uma possivel reversão dentro de 30
 * dias caso a pessoa responda sim equivocadamente"_.
 *
 * ⛔ QUEM PODE PEDIR: quem está logado na conta SOBREVIVENTE. É a única pessoa que, por
 * definição, tem acesso às duas — foi ela que provou a posse para unir. Aceitar o pedido de
 * qualquer um seria entregar a chave de separar contas alheias.
 *
 * ⚠️ O QUE ELA DESFAZ, e o que está dito no e-mail e na tela: o que a UNIÃO moveu. O que a
 * pessoa fez depois, já na conta unida, aconteceu ali e fica ali. Prometer "volta tudo como
 * era" seria mentira. [[feedback_nao_prometer_no_botao_o_que_nao_se_pode_conferir]]
 */
exports.desfazerFusao = onCall(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 540, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const absorvida = String((request.data && request.data.absorvida) || "").trim();
    if (!absorvida) throw new HttpsError("invalid-argument", "falta dizer qual união desfazer");

    const db = admin.firestore();
    const ref = db.collection("mergeUndo").doc(absorvida);
    const snap = await ref.get();
    if (!snap.exists) return { ok: false, reason: "sem-registro" };
    const u = snap.data() || {};
    if (u.desfeita) return { ok: false, reason: "ja-desfeita" };
    if (u.sobreviveu !== callerUid) throw new HttpsError("permission-denied", "só de dentro da conta que sobreviveu");
    if (u.completo !== true) return { ok: false, reason: "registro-incompleto" };
    if (!_desfazer.dentroDoPrazo(u.emMs, Date.now())) {
      return { ok: false, reason: "fora-do-prazo", dias: 0 };
    }

    /* ⛔ A TRAVA É A MESMA DA FUSÃO. Separar mexe nos mesmos documentos que unir — deixar as
     * duas correrem juntas embaralharia os dois uids em metade das coleções. */
    /* ⛔ `aceitaTerminal: ['merged']` — a conta absorvida está marcada como unificada, e esse
     * estado não expira. É correto que não expire; e é correto que ESTA operação, que existe
     * para desfazer a união, seja a única a poder assumi-la. */
    const posse = await _amizadeLock.adquirir(db, [u.sobreviveu, absorvida], "merging",
      { aceitaTerminal: ["merged"] });
    try {
      const DEL = admin.firestore.FieldValue.delete();

      /* ① Devolve os documentos ao que eram, pelo registro.
       *
       * ⛔ DUAS PASSADAS, E A ORDEM IMPORTA. MEDIDO em 14/set/2026 no emulador: numa passada
       * só, o Firestore recusa o lote inteiro com "Cannot delete then update an entity in the
       * same request" — o espelho `participants/{uid}` aparece nas DUAS formas de anotação
       * (mudou de nome E teve campo trocado), e apagar e alterar o mesmo documento no mesmo
       * lote é proibido. Primeiro os campos, depois os nomes: assim o documento que vai ser
       * apagado nunca é alterado no mesmo lote.
       *
       * ⚠️ E o que vai ser apagado é PULADO na passada de campos — alterar um documento que
       * some em seguida é trabalho jogado fora, e era o que colidia. */
      let voltaram = 0;
      const passos = await ref.collection("passos").get();
      const renomear = [];
      const vaoSumir = {};
      const porPasso = passos.docs.map((p) => ((p.data() || {}).itens || []));
      const historicosCasuais = porPasso.flat().filter(it => it?.kind === 'casualHistoryCreated');
      porPasso.forEach((itens) => itens.forEach((it) => {
        if (it && it.mudouDeNome) {
          renomear.push(it);
          if (!it.jaExistia) vaoSumir[String(it.col) + "/" + String(it.para)] = true;
        }
      }));

      // passada 1 — campos
      for (const itens of porPasso) {
        let b = db.batch(); let n = 0;
        for (const it of itens) {
          if (!it || !it.col || !it.id || it.mudouDeNome || it.kind === 'casualHistoryCreated') continue;
          if (vaoSumir[String(it.col) + "/" + String(it.id)]) continue;
          b.update(db.collection(it.col).doc(it.id), _desfazer.reverterCampos(it.antes, DEL));
          n++; voltaram++;
          if (n >= 400) { await b.commit(); b = db.batch(); n = 0; }
        }
        if (n) await b.commit();
      }

      // passada 2 — documentos que mudaram de nome
      {
        let b = db.batch(); let n = 0;
        for (const it of renomear) {
          const plano = _desfazer.planejarVoltaDoNome(it);
          b.set(db.collection(plano.recriar.col).doc(plano.recriar.id), plano.recriar.dados);
          n++; voltaram++;
          if (plano.apagar) { b.delete(db.collection(plano.apagar.col).doc(plano.apagar.id)); n++; }
          if (n >= 400) { await b.commit(); b = db.batch(); n = 0; }
        }
        if (n) await b.commit();
      }

      voltaram += await undoCasualHistories(db, historicosCasuais, u.sobreviveu);

      /* ② O perfil do sobrevivente volta ao retrato de antes da união, e o da conta
       * absorvida deixa de ser lápide. */
      if (u.perfilSobreviventeAntes) {
        await db.collection("users").doc(u.sobreviveu).set(u.perfilSobreviventeAntes);
      }
      if (u.perfilAbsorvido) {
        const p = Object.assign({}, u.perfilAbsorvido);
        delete p.mergedInto; delete p.mergedAt;
        await db.collection("users").doc(absorvida).set(p);
      }
      await db.collection("users").doc(absorvida).update({ mergedInto: DEL, mergedAt: DEL });

      /* ③ A conta de autenticação volta a existir de verdade: religada, com a credencial
       * que ela tinha — tirada de volta da sobrevivente, que só a tem porque a união a
       * moveu. E os provedores federados religados pelo identificador guardado. */
      const volta = _desfazer.planejarVolta(u.guardado, u.recebidasPelaSobrevivente, u.sobreviveu);
      if (Object.keys(volta.tirarDaSobrevivente).length) {
        try { await admin.auth().updateUser(u.sobreviveu, volta.tirarDaSobrevivente); }
        catch (e) { console.error("[desfazerFusao] soltar credencial do sobrevivente:", e.code || e.message); }
      }
      try { await admin.auth().updateUser(absorvida, volta.paraOAbsorvido); }
      catch (e) {
        /* ⛔ SEM A CONTA DE AUTENTICAÇÃO A SEPARAÇÃO NÃO SE COMPLETA — e ficar calado aqui
         * deixaria a pessoa com um cadastro por onde não se entra. */
        console.error("[desfazerFusao] religar a conta absorvida FALHOU:", e.code || e.message);
        throw new HttpsError("failed-precondition",
          "Não foi possível reativar a conta separada. Fale com a gente em contato@barthlabs.com.");
      }
      for (const pv of volta.provedores) {
        try { await admin.auth().updateUser(absorvida, { providerToLink: pv }); }
        catch (e) { console.warn("[desfazerFusao] religar provedor", pv.providerId, e.code || e.message); }
      }

      /* ④ Os desvios de login apontavam para a sobrevivente; sem isso, entrar pela credencial
       * devolvida cairia de novo na conta unida.
       *
       * ⛔ AS CREDENCIAIS VÊM DAS DUAS FONTES, E ISSO NÃO É REDUNDÂNCIA. A união acontece por
       * dois caminhos: o interativo, que desliga a conta absorvida e anota o que tirou dela
       * (`guardado`); e o AUTOMÁTICO, disparado por gatilho, que não mexe na autenticação e
       * portanto não anota nada. Os dois gravam desvio de login. Limpar só pelo `guardado`
       * deixava o caminho automático sem volta — a pessoa separava as contas e continuava
       * caindo na unida ao entrar. O perfil absorvido, que está no caderno, cobre esse caso. */
      const _absorvido = u.perfilAbsorvido || {};
      const _creds = [
        u.guardado && u.guardado.email, u.guardado && u.guardado.phoneNumber,
        _absorvido.email, _absorvido.phone,
      ];
      for (const cred of _creds) {
        if (!cred) continue;
        try { await db.collection("loginRedirects").doc(String(cred).toLowerCase()).delete(); }
        catch (e) { console.warn("[desfazerFusao] desvio de login", e && e.message); }
      }

      await ref.set({
        desfeita: true, desfeitaEm: admin.firestore.FieldValue.serverTimestamp(),
        documentosDevolvidos: voltaram,
      }, { merge: true });
      console.log(`[desfazerFusao] ${absorvida} separada de ${u.sobreviveu} — ${voltaram} documento(s)`);
      return { ok: true, separada: absorvida, documentos: voltaram };
    } finally {
      try { await _amizadeLock.liberar(db, posse); } catch (e) { console.error("[desfazerFusao] soltar trava:", e && e.message); }
    }
  }
);

exports.confirmEmailMerge = onCall(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 300, cors: APP_ORIGINS },
  async (request) => {
    // v4.4.116: usa _repairTournaments/_replaceNameInMatches uid-scoped (marcador força redeploy).
    const confirmerUid = request.auth && request.auth.uid;
    if (!confirmerUid) throw new HttpsError("unauthenticated", "entre na conta que recebeu a confirmação");
    const token = String((request.data && request.data.token) || "").trim();
    if (!token) throw new HttpsError("invalid-argument", "token ausente");
    const db = admin.firestore();
    const ref = db.collection("mergeTokens").doc(token);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError("not-found", "link inválido ou já usado");
    const t = snap.data();
    if (t.used) throw new HttpsError("failed-precondition", "este link já foi usado");
    const exp = (t.expiresAt && t.expiresAt.toMillis) ? t.expiresAt.toMillis() : Number(t.expiresAt || 0);
    if (exp && exp < Date.now()) throw new HttpsError("deadline-exceeded", "link expirado — peça de novo no perfil");
    // A solicitante já provou a sessão ao pedir o token. O link nunca é, por si,
    // autorização de uma operação destrutiva: a conta destinatária também precisa
    // estar autenticada neste aparelho e coincidir com o alvo imutável do token.
    if (confirmerUid !== t.targetUid) {
      throw new HttpsError("permission-denied", "entre na conta que recebeu a confirmação");
    }

    const res = await _mergeAccountsKeepOlder(db, t.requesterUid, t.targetUid);
    await ref.set({ used: true, usedAt: admin.firestore.FieldValue.serverTimestamp(), survivorUid: res.survivorUid }, { merge: true });
    console.log("[confirmEmailMerge] survivor=", res.survivorUid, "dropped=", res.droppedUid, "already=", res.already);
    /* ⛔ AVISAR DEPOIS DE FEITO, COM A SAÍDA JUNTO.
     * Ordem do dono (13/set/2026): _"um email de confirmacao com a possibilidade de reversao
     * pode ajudar"_. Unir contas é irreversível na prática se ninguém souber que aconteceu —
     * e quem clicou pode ter clicado errado. O aviso diz o que foi feito e traz o caminho de
     * volta, enquanto ele existe. */
    if (res.droppedUid) {
      await _avisarFusaoFeita(db, res.survivorUid, res.droppedUid).catch((e) =>
        console.error("[confirmEmailMerge] aviso da fusão falhou:", e && e.message));
    }
    return { ok: true, survivorUid: res.survivorUid, dropped: res.droppedUid, already: res.already };
  }
);

// ─── mergePhoneAccount ────────────────────────────────────────────────────────
// Chamada pelo client quando o usuário salva seu telefone no perfil e o sistema
// detecta uma conta anterior criada via SMS com o mesmo número.
// Transfere inscrições em torneios, partidas casuais e presença para a conta
// atual. Marca a conta antiga com mergedInto para desativação.
//
// Deploy: firebase deploy --only functions:mergePhoneAccount
/* ⛔ 7ª auditoria (ponto 2): `mergePhoneAccount` é uma fusão INDEPENDENTE e estava fora do
 * protocolo de lock — só `_executeMerge` estava coberto, e este caminho não passa por ele.
 * A operação inteira (perfil, amizade, lápide, credenciais) agora roda sob a MESMA
 * aquisição de OLD + KEEP, liberada só pelo `operationId` dela.
 * ⚠️ `dryRun` NÃO adquire lock de escrita: ensaio não pode trancar a conta de ninguém. */
/* ⛔ 11ª auditoria (ponto 4): A PROVA DE POSSE VIRA FUNÇÃO, pra ser conferida ANTES de
 * adquirir o lock e DE NOVO depois dele. Antes, o lock era adquirido primeiro e a prova
 * conferida depois — então uma chamada SEM prova nenhuma já escrevia em `userLifecycle`,
 * marcando `merging` em duas contas alheias e podendo travá-las até o lease vencer.
 * A regra em si não mudou: token de posse do `oldUid`, ou identificador provado no próprio
 * token do caller que o `oldUid` possui. */
async function _provaDePosseDeOld(request, callerUid, oldUid, oldData) {
  const proof = request.data && request.data.proofIdToken;
  if (proof) {
    try {
      const dec = await admin.auth().verifyIdToken(String(proof));
      if (dec && dec.uid === oldUid) return { proven: true, via: "proofIdToken", oldAuth: null };
    } catch (e) { /* inválido */ }
  }
  let oldAuth = null;
  try { oldAuth = await admin.auth().getUser(oldUid); } catch (e) { /* sem Auth record */ }

  const email = String((request.auth.token && request.auth.token.email) || "").toLowerCase();
  const fone = request.auth.token && request.auth.token.phone_number;
  if (email) {
    if (oldAuth && oldAuth.emailVerified && request.auth.token.email_verified === true &&
        oldAuth.email && oldAuth.email.toLowerCase() === email) return { proven: true, via: "email-auth", oldAuth };
  }
  if (fone) {
    if (oldAuth && oldAuth.phoneNumber && _phoneDigitsMatch(fone, oldAuth.phoneNumber)) return { proven: true, via: "phone-auth", oldAuth };
  }
  return { proven: false, via: null, oldAuth };
}

exports.mergePhoneAccount = onCall(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 300 },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");

    const oldUid = request.data && request.data.oldUid;
    if (!oldUid || typeof oldUid !== "string") throw new HttpsError("invalid-argument", "oldUid obrigatório");
    if (oldUid === callerUid) throw new HttpsError("invalid-argument", "oldUid deve ser diferente da conta atual");

    // v2.5.x: dryRun=true → calcula e RELATA tudo que mudaria, sem escrever nada.
    const dryRun = !!(request.data && request.data.dryRun);

    // ponto 4: em manutenção, nem o ensaio nem a fusão passam
    await _amizadeFase.exigirLiberado(admin.firestore(), HttpsError, "mergePhoneAccount");

    /* ⛔ 11ª auditoria (ponto 4): PROVA ANTES DO LOCK. Sem isto, uma chamada sem prova
     * nenhuma já marcava `merging` em duas contas — inclusive alheias — e as travava até o
     * lease vencer. Leitura é de graça; escrever em `userLifecycle` não é. */
    {
      const _preOld = await admin.firestore().collection("users").doc(oldUid).get();
      const _pv = await _provaDePosseDeOld(request, callerUid, oldUid,
        _preOld.exists ? (_preOld.data() || {}) : {});
      if (!_pv.proven) {
        console.warn("[mergePhoneAccount] RECUSADO sem prova de posse — nada foi escrito:", callerUid, "→", oldUid);
        throw new HttpsError("permission-denied", "sem prova de posse da conta a mesclar");
      }
    }

    let _posseFone = null;
    let _fusaoFoneOk = false;
    if (!dryRun) {
      try {
        _posseFone = await _amizadeLock.adquirir(admin.firestore(), [oldUid, callerUid], "merging");
      } catch (e) {
        if (e && e.migracao) throw new HttpsError("unavailable", e.message);
        if (e && e.lifecycle) throw new HttpsError("aborted", e.message);
        throw e;
      }
      /* ponto 5: revalida DEPOIS do lock — entre a chamada e a aquisição cabe outra fusão */
      const _dbRev = admin.firestore();
      const [_ro, _rc] = await Promise.all([
        _dbRev.collection("users").doc(oldUid).get(),
        _dbRev.collection("users").doc(callerUid).get(),
      ]);
      if (_ro.exists && (_ro.data() || {}).mergedInto) {
        throw new HttpsError("aborted", "a conta antiga já foi unificada por outra operação");
      }
      if (_rc.exists && (_rc.data() || {}).mergedInto) {
        throw new HttpsError("failed-precondition", "sua conta foi unificada — entre de novo para continuar");
      }
      if ((_ro.exists && (_ro.data() || {}).deleted === true) || (_rc.exists && (_rc.data() || {}).deleted === true)) {
        throw new HttpsError("failed-precondition", "uma das contas foi excluída");
      }
    }
    try {
    const db = admin.firestore();
    const report = {
      dryRun, tournaments: 0, memberUidsFixed: 0, casualMatches: 0,
      friendRefsRepointed: 0, presences: 0, venues: 0, reviews: 0,
      notifications: 0, matchHistoryDocs: 0, templates: 0, emailVerifications: 0,
      profileUnion: false,
    };

    // ── 1. Carrega dados de ambas as contas ──────────────────────────────────
    const [newSnap, oldSnap] = await Promise.all([
      db.collection("users").doc(callerUid).get(),
      db.collection("users").doc(oldUid).get(),
    ]);

    // v2.6.x: SEM MERGE. A "conta antiga" é um fantasma de Auth (telefone
    // autenticado pelo OTP, mas sem perfil/dados no Firestore) — caso típico de
    // verificar um celular NOVO, que não é de mais ninguém. Não há o que mesclar:
    // só reivindica o número pro caller e marca verificado (✅). Exige prova de
    // posse (proofIdToken da sessão do telefone == oldUid).
    if (!oldSnap.exists) {
      let ghProven = false;
      const ghProof = request.data && request.data.proofIdToken;
      if (ghProof) {
        try { const _d = await admin.auth().verifyIdToken(String(ghProof)); if (_d && _d.uid === oldUid) ghProven = true; } catch (e) { /* inválido */ }
      }
      if (!ghProven) throw new HttpsError("permission-denied", "sem prova de posse do número");
      const orfas = await _mergeCasualMatches(db, oldUid, callerUid, { dryRun: true, phoneMerge: true });
      if (orfas.length) {
        throw new HttpsError("failed-precondition",
          "A conta antiga ainda tem partidas vinculadas e está sem perfil. Recupere o perfil antes de reivindicar o número.");
      }
      let ghPhone = null;
      try { const _gu = await admin.auth().getUser(oldUid); ghPhone = _gu.phoneNumber || null; } catch (e) { /* nada */ }
      if (dryRun) return { ok: true, merged: false, claimedPhone: ghPhone };
      if (ghPhone) {
        /* ⛔ 11ª auditoria (ponto 4): FALHA AQUI NÃO VIRA SUCESSO.
         * Antes, os dois passos eram `try/catch` que só logavam — e a função devolvia
         * `{ ok: true, claimedPhone }` mesmo quando o número NÃO tinha sido transferido.
         * O cliente marcava o telefone como reivindicado, e ele continuava no fantasma.
         * ⚠️ Os dois passos são do Auth, não do Firestore: não há transação. A ordem
         * importa — libera o número primeiro (senão o `updateUser` bate em
         * `phone-number-already-exists`), e se a segunda parte falhar a exceção sobe. */
        try { await admin.auth().deleteUser(oldUid); }
        catch (e) {
          console.error("[mergePhoneAccount] ghost: deleteUser falhou:", (e && (e.code || e.message)) || e);
          throw new HttpsError("internal", "não foi possível liberar o número da conta antiga: " + ((e && (e.code || e.message)) || e));
        }
        try { await admin.auth().updateUser(callerUid, { phoneNumber: ghPhone }); }
        catch (e) {
          console.error("[mergePhoneAccount] ghost: set phone on caller falhou:", (e && (e.code || e.message)) || e);
          throw new HttpsError("internal", "o número foi liberado mas não pôde ser vinculado à sua conta: " + ((e && (e.code || e.message)) || e));
        }
        await db.collection("users").doc(callerUid).set(
          {
            phone: ghPhone, phoneCountry: "55", updatedAt: new Date().toISOString(),
            // v1.9.97: o número acabou de ser PROVADO por SMS. Se antes havia um
            // registrado pelo organizador, a procedência morre aqui — senão a conta
            // ficaria com telefone verificado e carimbo de "posto por terceiro", e os
            // guards de identidade continuariam recusando o que já foi provado.
            // ⚠️ `_FV` (subpath) e não `admin.firestore.FieldValue`: no runtime do emulador
            // de Functions o namespace vem sem `.FieldValue` e derrubava o ramo ghost com
            // 500 — o mesmo tropeço já corrigido no deleteAccount.
            // ⭐ pela porta única (`apagarCarimboDeTerceiro`) — os três campos num lugar só.
            ..._contactPhone.apagarCarimboDeTerceiro(_FV),
            // notifyWhatsApp é derivado de ter celular (cânone v1.9.68) — sem isto,
            // um false residual de antes do número deixaria o canal 💬 caído.
            notifyWhatsApp: true,
          }, { merge: true }
        ).catch(() => {});
      }
      /* ⚠️ O ghost NÃO é fusão: nada foi absorvido, só um número mudou de dono.
       * Ele roda SOB o lock (o `finally` da função vai chamar `finalizarPeloFato`), e é
       * justamente por isso que o ponto 3 importa: `oldUid` não tem perfil, então
       * `estadoFinalPeloFato` devolve DESCONHECIDO e o lifecycle dele NÃO vira `deleted`.
       * Inventar terminal aqui marcaria como morta uma identidade que pode estar viva —
       * e terminal não se desfaz. Sem perfil, sem conclusão. */
      console.log("[mergePhoneAccount] ghost claim — phone", ghPhone, "→ caller", callerUid);
      return { ok: true, merged: false, claimedPhone: ghPhone };
    }
    if (newSnap.exists && newSnap.data().mergedInto) throw new HttpsError("failed-precondition", "Conta atual já foi mesclada em outra");

    const newData = newSnap.exists ? newSnap.data() : {};
    const oldData = oldSnap.data();
    if (oldData.mergedInto) throw new HttpsError("failed-precondition", "Conta antiga já foi mesclada");

    // v2.5.x SEGURANÇA: prova de posse de oldUid. Sem isso, qualquer um poderia
    // absorver a conta de outra pessoa só passando o uid. Aceita duas provas:
    //  (a) proofIdToken — ID token de quem se autenticou COMO oldUid (perfil:
    //      a pessoa autentica o identificador novo numa instância separada);
    //  (b) implícita — o caller se autenticou com um identificador (e-mail OU
    //      celular no próprio token) que oldUid possui (cobre o auto-merge do
    //      login por cross-ref, onde a posse do identificador já foi provada).
    /* ponto 4: REVALIDA a prova agora, já sob o lock — entre a conferência de cima e a
     * aquisição, o identificador que provava a posse pode ter mudado de dono. */
    const _pvLock = await _provaDePosseDeOld(request, callerUid, oldUid, oldData);
    const _oldAuth = _pvLock.oldAuth;
    if (!_pvLock.proven) throw new HttpsError("permission-denied", "sem prova de posse da conta a mesclar");

    const newName = newData.displayName || newData.name || "";
    const newEmail = (newData.email || "").toLowerCase();
    const oldEmailRaw = oldData.email || "";
    const oldEmail = (oldData.email || oldData.phone || "").toLowerCase();
    const oldName = oldData.displayName || oldData.name || "";

    console.log(`[mergePhoneAccount] ${dryRun ? "DRY-RUN " : ""}Merging oldUid=${oldUid} (${oldName}/${oldEmail}) → newUid=${callerUid} (${newName}/${newEmail})`);

    if (isSocialProjectionOnly(oldData)) {
      throw new HttpsError("failed-precondition", "A conta antiga está sem perfil. Recupere o perfil antes de mesclar as contas.");
    }
    const casualAnalysis = await _mergeCasualMatches(db, oldUid, callerUid, { dryRun: true, phoneMerge: true });
    if (dryRun) report.casualMatches = casualAnalysis.length;

    // ── 2. Torneios: re-aponta exclusivamente referências pelo oldUid ──────────
    const tourSnaps = await db.collection("tournaments").get();
    let batch1 = db.batch();
    let batchCount = 0;

    for (const tourDoc of tourSnaps.docs) {
      const t = tourDoc.data();
      let changed = false;
      const update = {};

      // v1.2.2: memberEmails[] saiu do schema — quem é membro é o uid (2a-bis abaixo).

      // 2a-bis. memberUids[] (v2.5.x — antes não era migrado; quebrava visibilidade)
      if (Array.isArray(t.memberUids) && t.memberUids.indexOf(oldUid) !== -1) {
        const mu = t.memberUids.filter(x => x !== oldUid);
        if (mu.indexOf(callerUid) === -1) mu.push(callerUid);
        update.memberUids = mu;
        changed = true;
        report.memberUidsFixed++;
      }
      /* 2a-ter. creatorUid / coHosts
       * ⛔⛔ A TROCA DE UID FICA; O E-MAIL SAI (LGPD, 25/set/2026).
       * Duas coisas moravam juntas aqui e são diferentes: trocar o `uid` do organizador e do
       * co-organizador é o CONSERTO (sem ele a pessoa fica presa à conta absorvida), e regravar
       * `creatorEmail`/`organizerEmail`/`coHosts[].email` era só copiar endereço para dentro de um
       * documento público. Apagar o bloco inteiro quebraria o conserto — por isso só a parte do
       * e-mail saiu, e o registro de co-organização que a troca grava vai SANEADO: com uid, sem
       * endereço e sem nome (o nome pertence ao perfil e é resolvido na tela). */
      if (t.creatorUid === oldUid) { update.creatorUid = callerUid; changed = true; }
      if (Array.isArray(t.coHosts)) {
        let chHit = false;
        const ch = t.coHosts.map(c => {
          if (c && c.uid === oldUid) {
            chHit = true;
            const out = Object.assign({}, c, { uid: callerUid });
            ["email", "phone", "name", "displayName"].forEach((f) => { delete out[f]; });
            return out;
          }
          return c;
        });
        if (chHit) { update.coHosts = ch; changed = true; }
      }

      // 2b. participants[] — atualiza somente UID/slots UID. Nome e e-mail são
      // projeções de perfil ou contato, nunca chaves de uma inscrição.
      const participants = Array.isArray(t.participants) ? t.participants.map(p => {
        if (typeof p !== "object" || !p) return p;
        const pUid = p.uid || p.id || "";
        const matches = pUid && pUid === oldUid;
        let upd = p;
        if (matches) {
          changed = true;
          upd = Object.assign({}, p);
          if (callerUid) upd.uid = callerUid;
        }
        // p1Uid/p2Uid de duplas
        if (upd.p1Uid === oldUid || upd.p2Uid === oldUid) {
          changed = true;
          upd = (upd === p) ? Object.assign({}, p) : upd;
          if (upd.p1Uid === oldUid) upd.p1Uid = callerUid;
          if (upd.p2Uid === oldUid) upd.p2Uid = callerUid;
        }
        return upd;
      }) : null;
      if (participants) update.participants = participants;

      // 2c. Jogos e projeções derivados re-apontados POR UID — nunca por nome.
      // A troca de uid não depende de uma troca de nome: duas contas podem ter o
      // mesmo displayName, e ainda assim a conta absorvida precisa sair de todos
      // os slots estruturais. Entradas legadas sem uid continuam visíveis, mas não
      // são reivindicadas por uma fusão de contas.
      if (oldUid && callerUid) {
        const projectedName = newName || oldName;
        // v4.4.116: jogos re-apontados POR UID (oldUid → callerUid), não por nome. Cobre
        // t.matches, rounds/groups/rodadas[].matches E rounds[].monarchGroups[].matches.
        if (Array.isArray(t.matches)) {
          const r = _replaceNameInMatches(t.matches, oldUid, projectedName, callerUid);
          if (r.hit) { update.matches = r.arr; changed = true; }
        }
        ["rounds", "groups", "rodadas"].forEach(structKey => {
          if (!Array.isArray(t[structKey])) return;
          let structHit = false;
          const arr = t[structKey].map(col => {
            if (!col || typeof col !== "object") return col;
            let c = col;
            if (Array.isArray(col.matches)) {
              const r = _replaceNameInMatches(col.matches, oldUid, projectedName, callerUid);
              if (r.hit) { structHit = true; c = Object.assign({}, c, { matches: r.arr }); }
            }
            if (Array.isArray(col.monarchGroups)) {
              const mg = col.monarchGroups.map(g => {
                if (!g || !Array.isArray(g.matches)) return g;
                const r = _replaceNameInMatches(g.matches, oldUid, projectedName, callerUid);
                if (r.hit) { structHit = true; return Object.assign({}, g, { matches: r.arr }); }
                return g;
              });
              c = Object.assign({}, c, { monarchGroups: mg });
            }
            return c;
          });
          if (structHit) { update[structKey] = arr; changed = true; }
        });
        // standings[] pode conter uma projeção visual, mas só é migrada se o
        // registro carregar também a referência UID. Nome igual nunca prova pessoa.
        if (Array.isArray(t.standings)) {
          let sHit = false;
          const st = t.standings.map(s => {
            if (!s || typeof s !== "object") return s;
            const hasUid = s.uid === oldUid || s.playerUid === oldUid || s.participantUid === oldUid;
            if (hasUid) {
              sHit = true;
              const nextStanding = Object.assign({}, s);
              if (nextStanding.uid === oldUid) nextStanding.uid = callerUid;
              if (nextStanding.playerUid === oldUid) nextStanding.playerUid = callerUid;
              if (nextStanding.participantUid === oldUid) nextStanding.participantUid = callerUid;
              if (projectedName && (nextStanding.name === oldName || nextStanding.displayName === oldName)) {
                if (nextStanding.name === oldName) nextStanding.name = projectedName;
                if (nextStanding.displayName === oldName) nextStanding.displayName = projectedName;
              }
              return nextStanding;
            }
            return s;
          });
          if (sHit) { update.standings = st; changed = true; }
        }
        // waitlist / standbyParticipants: só objetos com uid são canônicos.
        // Strings e objetos sem uid são entradas manuais/legadas e não pertencem a
        // nenhuma conta até uma migração explícita e verificada.
        ["waitlist", "standbyParticipants"].forEach(wk => {
          if (!Array.isArray(t[wk])) return;
          let wHit = false;
          const arr = t[wk].map(w => {
            if (typeof w === "string") return w;
            if (w && typeof w === "object") {
              let ww = w;
              if (w.uid === oldUid) {
                wHit = true; ww = Object.assign({}, w);
                if (projectedName && ww.name === oldName) ww.name = projectedName;
                if (projectedName && ww.displayName === oldName) ww.displayName = projectedName;
                if (ww.uid === oldUid) ww.uid = callerUid;
              }
              return ww;
            }
            return w;
          });
          if (wHit) { update[wk] = arr; changed = true; }
        });
      }

      if (changed) {
        if (!dryRun) batch1.update(tourDoc.ref, update);
        report.tournaments++;
        batchCount++;
        if (batchCount >= 400) {
          if (!dryRun) await batch1.commit();
          batch1 = db.batch();
          batchCount = 0;
        }
      }
    }
    if (!dryRun && batchCount > 0) await batch1.commit();

    // ── 4. users sobrevivente: UNIÃO de amigos/pedidos/e-mails/locais/sports ──
    const unionArr = (a, b) => {
      const out = Array.isArray(a) ? a.slice() : [];
      (Array.isArray(b) ? b : []).forEach(x => { if (out.indexOf(x) === -1) out.push(x); });
      return out;
    };
    const locKey = (l) => (l && typeof l === "object")
      ? [String(l.label || "").trim().toLowerCase(), (l.lat != null ? Number(l.lat).toFixed(4) : ""), (l.lng != null ? Number(l.lng).toFixed(4) : "")].join("|")
      : String(l);
    const unionLocations = (a, b) => {
      const out = Array.isArray(a) ? a.slice() : [];
      const seen = {}; out.forEach(l => { seen[locKey(l)] = 1; });
      (Array.isArray(b) ? b : []).forEach(l => { const k = locKey(l); if (!seen[k]) { seen[k] = 1; out.push(l); } });
      return out;
    };
    const surv = {};
    // ⛔ 2.1.24 — UNIR OS TRÊS E RECONCILIAR. Antes eram três uniões INDEPENDENTES: quem já
    // era amigo por um lado e tinha convite pendente pelo outro terminava nos dois arrays.
    /* ⛔ 3ª auditoria (pontos 1 e 2): AQUI HAVIA UM SEGUNDO MOTOR DE MERGE DE AMIZADE.
     * Ele unia `friends`/`friendRequestsSent`/`friendRequestsReceived` dos dois docs com
     * `unionArr` e reconciliava a invariante — sem nunca tocar em `friendships` nem em
     * `friendAccess`. Resultado: o cânone ficava pra trás e o cache virava a única
     * "verdade", justamente o arranjo que a 2.1.48 veio desfazer. E união preserva o uid
     * MORTO, que é o que não pode sobrar.
     * ⭐ Agora os quatro campos NÃO entram em `surv`: quem os escreve é
     * `_amizadeNoMerge` → `_reconstruirCacheAmizade`, chamado logo depois da gravação do
     * sobrevivente, a partir das relações canônicas já resolvidas.
     * (A invariante "amigo não é convite" vive agora em `projetarCache`, aplicada na
     * SAÍDA — ver tests/amigo-nao-e-convite-pendente.test.js.) */

    // v1.7.61 — a regra de "o e-mail da conta absorvida vira vínculo" MORAVA AQUI, inline, e
    // só aqui: o caminho comum de fusão (_executeMerge) não tinha equivalente, e por isso a
    // Fabiana saiu de uma fusão sem `linkedEmails`. Agora é UMA função pura, usada pelos dois.
    surv.linkedEmails = unionArr(newData.linkedEmails, oldData.linkedEmails);
    const _linkPhone = _profileMerge.computeLinkedIdentifiers(
      { email: newEmail, linkedEmails: surv.linkedEmails }, oldEmailRaw, null);
    if (_linkPhone.linkedEmails) surv.linkedEmails = _linkPhone.linkedEmails;
    surv.preferredSports = unionArr(newData.preferredSports, oldData.preferredSports);
    /* ⛔ `unionArr` DESTRUÍA ESTE CAMPO. Ele começa com `Array.isArray(a) ? a.slice() : []`,
     * e `preferredCeps` é gravado como STRING pelo editor de perfil — conferido:
     * `unionArr("04533-010,01310-000", undefined)` devolve `[]`. Ou seja, fundir contas
     * apagava os CEPs da pessoa E trocava o tipo do campo, e o tipo trocado depois matava
     * `_checkNearbyTournaments` com TypeError. MEDIDO em 13/set/2026: 42 perfis com string,
     * 3 com array — os três VAZIOS, que é a assinatura exata deste apagamento.
     * A união agora passa pela regra única, que aceita as duas formas. */
    surv.preferredCeps = _cepsCore.unirCeps(newData.preferredCeps, oldData.preferredCeps);
    surv.preferredLocations = unionLocations(newData.preferredLocations, oldData.preferredLocations);
    surv.skillBySport = Object.assign({}, oldData.skillBySport || {}, newData.skillBySport || {});
    /* ⛔ AQUI NÃO BASTA GRAVAR O MAPA CALCULADO — e isso foi MEDIDO, não suposto. Este `surv`
     * vai por `set(..., {merge:true})`, e o merge do Firestore é PROFUNDO: ele funde o mapa
     * CHAVE A CHAVE com o que já está lá. Gravar `{BT, Padel, Squash}` por cima de
     * `{BT, Padel, Vôlei}` deixava `Vôlei` VIVO — a marca que a fusão tinha acabado de
     * decidir apagar sobrevivia calada. Medido em 22/set/2026 pelo teste que exercita a
     * fusão de dois perfis de verdade.
     * ⛔ Então cada chave que SAIU vai explicitamente como `delete()`. Os outros escritores
     * desta marca usam `update()`, que substitui o campo inteiro; este é o único que não.
     * [[feedback_a_defesa_vaza_pela_borda]] — a regra estava certa e vazava na GRAVAÇÃO. */
    const _fonteAlvo = _skillSource.reconciliarMerge({
      categoriaKeep: newData.skillBySport, fonteKeep: newData.skillBySportSource,
      categoriaDrop: oldData.skillBySport, fonteDrop: oldData.skillBySportSource,
      categoriaFinal: surv.skillBySport,
    });
    const _fonteAtual = (newData.skillBySportSource && typeof newData.skillBySportSource === "object")
      ? newData.skillBySportSource : {};
    surv.skillBySportSource = Object.assign({}, _fonteAlvo);
    Object.keys(_fonteAtual).forEach((sport) => {
      if (!Object.prototype.hasOwnProperty.call(_fonteAlvo, sport)) {
        surv.skillBySportSource[sport] = admin.firestore.FieldValue.delete();
      }
    });
    // matchHistory (campo-array legado): união por matchId
    if (Array.isArray(oldData.matchHistory) && oldData.matchHistory.length) {
      const mh = Array.isArray(newData.matchHistory) ? newData.matchHistory.slice() : [];
      oldData.matchHistory.forEach(e => { if (!mh.some(x => x.matchId === e.matchId)) mh.push(e); });
      surv.matchHistory = mh;
    }
    // Preenche lacunas de perfil (sobrevivente mantém o que já tem)
    ["displayName", "photoURL", "city", "birthDate", "gender"].forEach(k => {
      if ((newData[k] === undefined || newData[k] === null || newData[k] === "") && oldData[k]) surv[k] = oldData[k];
    });
    // v2.5.x: TELEFONE — se o sobrevivente não tem celular e o antigo tem, herda
    // (ex.: mescla conta-celular numa conta-e-mail → resultado fica com os dois).
    var _oldPhone = oldData.phone || (_oldAuth && _oldAuth.phoneNumber) || null;
    // v1.9.97: celular VERIFICADO vence celular REGISTRADO PELO ORGANIZADOR. Sem esta
    // condição, quem tinha o contato posto pelo organizador e depois confirmava o
    // próprio número por SMS ficava com o número do organizador — o campo já estava
    // "preenchido" e a herança nem tentava. Prova de posse não pode perder pra registro.
    const _survSemIdentidade = !_contactPhone.isIdentityPhone(newData);
    if (_survSemIdentidade && _oldPhone) {
      surv.phone = _oldPhone;
      surv.phoneCountry = oldData.phoneCountry || "55";
      // notifyWhatsApp é derivado de ter celular (cânone v1.9.68): o sobrevivente
      // acabou de ganhar um número — um false residual não pode derrubar o canal 💬.
      surv.notifyWhatsApp = true;
      // o número passou a ser o VERIFICADO — a procedência de organizador morre aqui
      if (newData.phoneSource === 'organizer') {
        surv.phoneSource = admin.firestore.FieldValue.delete();
        surv.phoneSetBy = admin.firestore.FieldValue.delete();
        surv.phoneSetAt = admin.firestore.FieldValue.delete();
      }
    } else if (_oldPhone) {
      // A prova SMS de oldUid foi revalidada acima. Com telefone principal já
      // existente, o número absorvido só pode entrar como identificador secundário.
      const secondary = _profileMerge.computeLinkedIdentifiers(newData, null, _oldPhone);
      if (secondary.linkedPhones) surv.linkedPhones = secondary.linkedPhones;
    }
    // PLANO/Pro — nunca rebaixar: Pro vence; mantém a validade mais longa.
    const _exp = (d) => { const v = d && d.planExpiresAt; const n = v ? Date.parse(v) : 0; return isNaN(n) ? 0 : n; };
    if (oldData.plan === "pro" && (newData.plan !== "pro" || _exp(oldData) > _exp(newData))) {
      surv.plan = "pro";
      if (oldData.planExpiresAt) surv.planExpiresAt = oldData.planExpiresAt;
    }
    // TERMOS — se o sobrevivente ainda não aceitou e o antigo aceitou, herda.
    if (!newData.acceptedTerms && oldData.acceptedTerms === true) {
      surv.acceptedTerms = true;
      if (oldData.acceptedTermsAt) surv.acceptedTermsAt = oldData.acceptedTermsAt;
      if (oldData.acceptedTermsVersion) surv.acceptedTermsVersion = oldData.acceptedTermsVersion;
    }
    report.profileUnion = true;
    if (!dryRun) await db.collection("users").doc(callerUid).set(surv, { merge: true });

    /* ── 5. AMIZADE: a porta ÚNICA ────────────────────────────────────────────
     * ⛔ 3ª auditoria (ponto 1): aqui havia a TERCEIRA implementação independente de
     * migração de amizade — um full scan de `users` repontando `friends`/requests de
     * terceiros campo a campo, sem nunca tocar em `friendships`/`friendAccess`.
     * Três motores decidindo a mesma coisa é exatamente a duplicidade de autoridade que
     * produz recorrência. Agora `_executeMerge`, as duas ramificações de
     * `_mergeAccountsKeepOlder` e este caminho chamam a MESMA rotina, que:
     *   · rekeya `friendships/{pairId}` (a chave é o par — o sweep genérico corromperia);
     *   · resolve colisão quando old e keep têm relação com a mesma terceira pessoa;
     *   · recria `friendAccess` nas duas direções e apaga a do uid morto;
     *   · reconstrói o cache dos DOIS e de todo terceiro afetado A PARTIR DO CÂNONE.
     * ⚠️ `dryRun` continua respeitado: nada é escrito no ensaio. */
    if (!dryRun) {
      const _amz = await _amizadeNoMerge(db, oldUid, callerUid, { impedirCriacaoDoAbsorvido: true });
      report.friendRefsRepointed = (_amz.relacoesReescritas || 0) + (_amz.relacoesApagadas || 0);
      report.friendCachesRebuilt = (_amz.afetados || []).length;
    }

    // ── 6. Presenças ──────────────────────────────────────────────────────────
    const presSnap = await db.collection("presences").where("uid", "==", oldUid).get();
    if (!presSnap.empty) {
      let pbatch = db.batch();
      presSnap.docs.forEach(d => {
        const u = { uid: callerUid };
        if (newName) u.displayName = newName;
        if (!dryRun) pbatch.update(d.ref, u);
      });
      if (!dryRun) await pbatch.commit();
      report.presences = presSnap.size;
    }

    // ── 7. Venues: ownerUid/createdByUid + review do oldUid ───────────────────
    const venSnap = await db.collection("venues").get();
    let vbatch = db.batch(); let vcount = 0;
    for (const vd of venSnap.docs) {
      const v = vd.data(); const vu = {}; let vChanged = false;
      if (v.ownerUid === oldUid) { vu.ownerUid = callerUid; if (newEmail) vu.ownerEmail = newEmail; vChanged = true; }
      if (v.createdByUid === oldUid) { vu.createdByUid = callerUid; if (newName) vu.createdByName = newName; vChanged = true; }
      if (vChanged) {
        if (!dryRun) vbatch.update(vd.ref, vu);
        report.venues++; vcount++;
        if (vcount >= 400) { if (!dryRun) await vbatch.commit(); vbatch = db.batch(); vcount = 0; }
      }
      const rev = await vd.ref.collection("reviews").doc(oldUid).get();
      if (rev.exists) {
        report.reviews++;
        if (!dryRun) {
          const rdata = Object.assign({}, rev.data(), { uid: callerUid });
          if (newName) rdata.displayName = newName;
          await vd.ref.collection("reviews").doc(callerUid).set(rdata, { merge: true });
          await vd.ref.collection("reviews").doc(oldUid).delete();
        }
      }
    }
    if (!dryRun && vcount > 0) await vbatch.commit();

    // ── 8. Copia subcoleções do oldUid → sobrevivente ────────────────────────
    for (const sub of ["notifications", "matchHistory", "templates"]) {
      const ssnap = await db.collection("users").doc(oldUid).collection(sub).get();
      if (ssnap.empty) continue;
      let sbatch = db.batch(); let scount = 0;
      for (const sdoc of ssnap.docs) {
        const origem = sdoc.data();
        // As projeções casuais confirmadas passam pela transação que move as vagas.
        if (sub === "matchHistory" && isOwnedCasualHistory(sdoc.id, origem, oldUid)) continue;
        if (!dryRun) sbatch.set(db.collection("users").doc(callerUid).collection(sub).doc(sdoc.id), origem, { merge: true });
        scount++;
        if (scount >= 400) { if (!dryRun) await sbatch.commit(); sbatch = db.batch(); scount = 0; }
      }
      if (!dryRun && scount > 0) await sbatch.commit();
      if (sub === "notifications") report.notifications = ssnap.size;
      else if (sub === "matchHistory") report.matchHistoryDocs = ssnap.size;
      else report.templates = ssnap.size;
    }

    // ── 9. emailVerifications pendentes do oldUid ─────────────────────────────
    const evSnap = await db.collection("emailVerifications").where("ownerUid", "==", oldUid).get();
    if (!evSnap.empty) {
      let ebatch = db.batch();
      evSnap.docs.forEach(d => { if (!dryRun) ebatch.update(d.ref, { ownerUid: callerUid }); });
      if (!dryRun) await ebatch.commit();
      report.emailVerifications = evSnap.size;
    }

    if (!dryRun) {
      const casualChanges = await _mergeCasualMatches(db, oldUid, callerUid, {
        phoneMerge: true, phoneMergedAt: _FV.serverTimestamp(), reversible: false
      });
      report.casualMatches = casualChanges.length;
      // loginRedirects: logar depois com a credencial da conta antiga cai no caller (item 9).
      await _recordLoginRedirects(db, callerUid, _oldAuth && _oldAuth.email, _oldAuth && _oldAuth.phoneNumber);
    }

    if (!dryRun) _fusaoFoneOk = true;     // a lápide foi gravada acima: lifecycle terminal
    console.log(`[mergePhoneAccount] ${dryRun ? "DRY-RUN " : ""}DONE ` + JSON.stringify(report));
    // Compat: mantém os campos antigos (tournaments/casualMatches) no retorno.
    return Object.assign({ ok: true, merged: true }, report, { casualMatches: report.casualMatches });
    } finally {
      /* ⛔ 9ª auditoria (ponto 3): no sucesso o `oldUid` vira TERMINAL (`merged`) — ele
       * acabou de receber a lápide. Voltar a `active` deixaria uma operação com validação
       * velha escrever sobre uid morto. No fracasso os dois voltam a `active`, pra a
       * pessoa poder tentar de novo. Ownership-aware nos dois casos. */
      /* ponto 3: idem — e cobre também o "ghost" (Auth sem doc): se o oldUid deixou de
       * existir como identidade, `finalizarPeloFato` conclui `deleted`, nunca `active`. */
      if (_posseFone) {
        await _amizadeLock.finalizarPeloFato(admin.firestore(), _posseFone).catch((e) =>
          console.error("[mergePhoneAccount] finalização do lifecycle falhou:", e && e.message));
      }
    }
  }
);

// ─── fixMergedParticipants (one-shot) ─────────────────────────────────────────
// Repara torneios onde participantes da conta antiga ainda aparecem com identidade
// antiga. Funciona em dois modos:
//
// Modo 1 — UIDs explícitos (para corrigir caso específico como Zilda):
//   curl '...fixMergedParticipants?secret=...&oldUid=AAA&newUid=BBB'
//
// Modo 2 — varredura por mergedInto (pós-merge automático):
//   curl '...fixMergedParticipants?secret=...'
//
// Modo 3 — varredura por pares de phone duplicados (sem mergedInto):
//   curl '...fixMergedParticipants?secret=...&scanPhone=1'
exports.fixMergedParticipants = onRequest(
  { region: "us-central1", timeoutSeconds: 540, memory: "512MiB" },
  async (req, res) => {
    // v3.0.x: endpoint admin one-shot (mai/2026, já executado) DESATIVADO. Segredo
    // hardcoded em repo PÚBLICO → qualquer um podia reescrever participantes em massa.
    res.status(410).json({ error: "gone — endpoint admin desativado" });
    return;
    const SECRET = null; // (inalcançável)
    if (req.query.secret !== SECRET) { res.status(403).json({ error: "forbidden" }); return; }

    const db = admin.firestore();

    // ── Função auxiliar: aplica a substituição em todos os torneios ───────────
    async function repairTournaments(oldUid, oldEmail, oldName, newUid, newEmail, newName) {
      const tourSnaps = await db.collection("tournaments").get();
      let tourFixed = 0;

      function replaceNameInMatches(matches) {
        if (!Array.isArray(matches)) return { arr: matches, hit: false };
        let hit = false;
        const arr = matches.map(m => {
          const nm = Object.assign({}, m);
          if (nm.p1 === oldName) { nm.p1 = newName; hit = true; }
          if (nm.p2 === oldName) { nm.p2 = newName; hit = true; }
          if (nm.winner === oldName) { nm.winner = newName; hit = true; }
          if (Array.isArray(nm.team1)) nm.team1 = nm.team1.map(x => x === oldName ? (hit = true, newName) : x);
          if (Array.isArray(nm.team2)) nm.team2 = nm.team2.map(x => x === oldName ? (hit = true, newName) : x);
          return nm;
        });
        return { arr, hit };
      }

      for (const tourDoc of tourSnaps.docs) {
        const t = tourDoc.data();
        let changed = false;
        const update = {};

        // v1.2.2: memberEmails saiu do schema — membro é uid (memberUids, tratado abaixo).

        // participants[]
        if (Array.isArray(t.participants)) {
          const participants = t.participants.map(p => {
            const pUid = p.uid || p.id || "";
            const pEmail = (p.email || p.displayName || "").toLowerCase();
            const matches = (pUid && pUid === oldUid) ||
                            (oldEmail && pEmail === oldEmail.toLowerCase());
            if (!matches) return p;
            changed = true;
            const updated = Object.assign({}, p);
            if (newUid) updated.uid = newUid;
            if (newEmail) updated.email = newEmail;
            if (newName) { updated.displayName = newName; updated.name = newName; }
            return updated;
          });
          if (changed) update.participants = participants;
        }

        // p1/p2/winner strings em matches/rounds/groups/rodadas
        if (oldName && newName && oldName !== newName) {
          if (Array.isArray(t.matches)) {
            const r = replaceNameInMatches(t.matches);
            if (r.hit) { update.matches = r.arr; changed = true; }
          }
          if (Array.isArray(t.rounds)) {
            let hit = false;
            const rounds = t.rounds.map(rod => {
              const r = replaceNameInMatches(rod.matches);
              if (r.hit) hit = true;
              return Object.assign({}, rod, { matches: r.arr });
            });
            if (hit) { update.rounds = rounds; changed = true; }
          }
          if (Array.isArray(t.groups)) {
            let hit = false;
            const groups = t.groups.map(g => {
              const r = replaceNameInMatches(g.matches);
              if (r.hit) hit = true;
              return Object.assign({}, g, { matches: r.arr });
            });
            if (hit) { update.groups = groups; changed = true; }
          }
          if (Array.isArray(t.rodadas)) {
            let hit = false;
            const rodadas = t.rodadas.map(rod => {
              const r = replaceNameInMatches(rod.matches);
              if (r.hit) hit = true;
              return Object.assign({}, rod, { matches: r.arr });
            });
            if (hit) { update.rodadas = rodadas; changed = true; }
          }
        }

        if (changed) { await tourDoc.ref.update(update); tourFixed++; }
      }
      return tourFixed;
    }

    // ── Modo 1: UIDs explícitos ───────────────────────────────────────────────
    if (req.query.oldUid && req.query.newUid) {
      const oldUid = req.query.oldUid;
      const newUid = req.query.newUid;
      const [oldDoc, newDoc] = await Promise.all([
        db.collection("users").doc(oldUid).get(),
        db.collection("users").doc(newUid).get(),
      ]);
      if (!oldDoc.exists) { res.status(404).json({ error: "oldUid não encontrado" }); return; }
      if (!newDoc.exists) { res.status(404).json({ error: "newUid não encontrado" }); return; }
      const oldData = oldDoc.data();
      const newData = newDoc.data();
      const oldEmail = oldData.email || oldData.phone || "";
      const oldName  = oldData.displayName || oldData.name || "";
      const newEmail = newData.email || "";
      const newName  = newData.displayName || newData.name || "";
      console.log(`[fixMergedParticipants] Modo explícito: ${oldUid} (${oldName}) → ${newUid} (${newName})`);
      const tourFixed = await repairTournaments(oldUid, oldEmail, oldName, newUid, newEmail, newName);
      // Marca conta antiga como mesclada
      await db.collection("users").doc(oldUid).set({ mergedInto: newUid, mergedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      res.json({ ok: true, mode: "explicit", oldUid, newUid, oldName, newName, tourFixed });
      return;
    }

    // ── Modo 3: varredura por pares de phone duplicados ───────────────────────
    if (req.query.scanPhone) {
      const allUsersSnap = await db.collection("users").get();
      const byPhone = {};
      allUsersSnap.docs.forEach(doc => {
        const d = doc.data();
        if (!d.phone || d.mergedInto) return;
        const phone = d.phone.replace(/\s+/g, "");
        if (!byPhone[phone]) byPhone[phone] = [];
        byPhone[phone].push({ id: doc.id, data: d });
      });
      const duplicates = Object.entries(byPhone).filter(([, docs]) => docs.length > 1);
      if (duplicates.length === 0) {
        res.json({ ok: true, message: "Nenhum par de phone duplicado encontrado" });
        return;
      }
      const report = [];
      for (const [phone, docs] of duplicates) {
        // "novo" = tem displayName real (não é número), ou tem email real
        const sorted = docs.sort((a, b) => {
          const aIsPhone = /^\+?[0-9\s\-()]+$/.test(a.data.displayName || "");
          const bIsPhone = /^\+?[0-9\s\-()]+$/.test(b.data.displayName || "");
          if (aIsPhone && !bIsPhone) return 1;  // b é novo
          if (!aIsPhone && bIsPhone) return -1; // a é novo
          return 0;
        });
        const newDoc = sorted[0];
        const oldDocs = sorted.slice(1);
        for (const oldDoc of oldDocs) {
          const oldEmail = oldDoc.data.email || oldDoc.data.phone || "";
          const oldName  = oldDoc.data.displayName || oldDoc.data.name || "";
          const newEmail = newDoc.data.email || "";
          const newName  = newDoc.data.displayName || newDoc.data.name || "";
          console.log(`[fixMergedParticipants] Phone pair: ${oldDoc.id} (${oldName}) → ${newDoc.id} (${newName})`);
          const tourFixed = await repairTournaments(oldDoc.id, oldEmail, oldName, newDoc.id, newEmail, newName);
          await db.collection("users").doc(oldDoc.id).set({ mergedInto: newDoc.id, mergedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
          report.push({ phone, oldUid: oldDoc.id, oldName, newUid: newDoc.id, newName, tourFixed });
        }
      }
      res.json({ ok: true, mode: "scanPhone", report });
      return;
    }

    // ── Modo 4: varredura por email duplicados ────────────────────────────────
    if (req.query.scanEmail) {
      const results = await _scanAndMergeByField(db, "email");
      if (results.length === 0) {
        res.json({ ok: true, message: "Nenhum par de email duplicado encontrado" });
        return;
      }
      res.json({ ok: true, mode: "scanEmail", results });
      return;
    }

    // ── Modo 2: varredura por mergedInto ──────────────────────────────────────
    // user-vivo:isento — esta É a varredura de lápides; seguir a corrente aqui apagaria
    // justamente o que ela precisa enxergar (o par morto→vivo a repontar).
    const mergedSnap = await db.collection("users").where("mergedInto", "!=", null).get();
    if (mergedSnap.empty) { res.json({ ok: true, message: "Nenhum usuário mesclado encontrado" }); return; }

    const report = [];

    for (const oldDoc of mergedSnap.docs) {
      const oldUid = oldDoc.id;
      const oldData = oldDoc.data();
      const newUid = oldData.mergedInto;
      if (!newUid) continue;

      const newDoc = await db.collection("users").doc(newUid).get();
      if (!newDoc.exists) { report.push({ oldUid, error: "newUid doc not found" }); continue; }

      const newData = newDoc.data();
      const oldEmail = oldData.email || oldData.phone || "";
      const oldName = oldData.displayName || oldData.name || "";
      const newEmail = newData.email || "";
      const newName = newData.displayName || newData.name || "";

      console.log(`[fixMergedParticipants] Modo mergedInto: ${oldUid} (${oldName}) → ${newUid} (${newName})`);
      const tourFixed = await repairTournaments(oldUid, oldEmail, oldName, newUid, newEmail, newName);
      report.push({ oldUid, oldName, newUid, newName, tourFixed });
    }

    res.json({ ok: true, mode: "mergedInto", report });
  }
);

// ─── accountSummaryEmail (Firestore trigger, v1.8.40) ──────────────────────
// Pedido do dono (13/ago/2026): _"o sistema mandar automaticamente um email dizendo
// como a pessoa escolheu logar"_ + _"sempre que mudar algo consolida e envia
// novamente um email de confirmação"_. É o registro PESQUISÁVEL contra o "esqueci
// como entrei e criei outra conta": a pessoa busca "scoreplace" na caixa e encontra
// a foto atual da conta (nome, e-mail, celular, formas de entrar).
//
// DISPARO POR ASSINATURA, não por escrita: users/{uid} muda o tempo todo (tema,
// preferências, stats) — só os campos de IDENTIDADE (accountDocSig: nome, e-mail,
// celular) contam. A assinatura enviada fica gravada em `accountEmailSig`; escrita
// com a mesma assinatura (inclusive a NOSSA, do próprio marcador) é ignorada —
// é isso que impede o loop e o spam. O conteúdo/assinatura vivem em
// functions/account-email-core.js (PURO — o mesmo construtor do backfill
// scripts/send-account-summary-emails.js e dos testes).
//
// Os provedores saem do Firebase AUTH (Admin SDK) — não do doc, que no instante do
// nascimento pode ainda não ter authProvider. Vínculo de provedor NOVO não passa
// por aqui (não muda o doc): o cliente avisa na hora (_notifyLoginMethodAdded).
// replyTo = contato@barthlabs.com ([[feedback_contact_email_always_barthlabs]]).
//
// ⚠️ LIMITE CONHECIDO (documentado, não esquecido): e-mail @privaterelay.appleid.com
// (Apple "Ocultar meu e-mail") só é ENCAMINHADO pela Apple quando o REMETENTE está
// registrado no Private Email Relay Service (Apple Developer) com SPF/DKIM num
// domínio nosso. Enquanto o SMTP da extensão for o Gmail, essas contas provavelmente
// NÃO recebem. Registrar domínio/remetente é ação do dono; enviamos mesmo assim.
const _accountEmail = require("./account-email-core.js");
exports.accountSummaryEmail = onDocumentWritten(
  { document: "users/{uid}", region: "us-central1", memory: "256MiB", timeoutSeconds: 60 },
  async (event) => {
    try {
      const after = event.data && event.data.after;
      if (!after || !after.exists) return;                 // deleção — nada a mandar
      const p = after.data() || {};
      if (p.mergedInto) return;                            // conta absorvida
      const uid = event.params.uid;

      const sig = _accountEmail.accountDocSig(p);
      if (p.accountEmailSig === sig) return;               // identidade não mudou (ou é o nosso próprio marcador)
      const isNew = !(event.data.before && event.data.before.exists);

      let providers = [];
      let authEmail = "";
      try {
        const ur = await admin.auth().getUser(uid);
        authEmail = ur.email || "";
        providers = (ur.providerData || []).map((x) => x && x.providerId).filter(Boolean);
      } catch (e) {
        return; // sem conta no Auth (doc órfão/backfill) → não há a quem escrever
      }
      const email = (authEmail && !_isSyntheticAuthEmail(authEmail)) ? authEmail
        : ((p.email && !_isSyntheticAuthEmail(p.email)) ? String(p.email) : "");

      // Conta sem e-mail real (só-celular): grava a assinatura e para — senão toda
      // escrita do doc re-tentaria pra sempre.
      if (!email) { await after.ref.set({ accountEmailSig: sig }, { merge: true }); return; }

      const mail = _accountEmail.buildAccountEmail({
        name: p.displayName || "",
        email: email,
        phone: p.phone || "",
        providers: providers,
        authProviderFallback: p.authProvider || "",
        isNew: isNew,
      });
      // ORDEM: enfileira PRIMEIRO, assinatura DEPOIS — se o enfileiramento falhar, a
      // assinatura não é gravada e a próxima escrita re-tenta (perder o e-mail em
      // silêncio seria pior que, raramente, mandar duas vezes).
      /* ⚠️ `_FV` (subpath `firebase-admin/firestore`) e NÃO `admin.firestore.FieldValue`:
       * no runtime do emulador de Functions esse namespace vem sem `.FieldValue`, e a linha
       * derrubava o gatilho INTEIRO no catch de best-effort — o e-mail de boas-vindas /
       * confirmação nunca era enfileirado, `accountEmailSig` nunca era gravado (a ordem é
       * enfileirar primeiro), e o log repetia "[accountSummaryEmail] falhou (best-effort):
       * Cannot read properties of undefined (reading 'serverTimestamp')" com a suíte verde.
       * Mesmo caminho já adotado em `deleteAccount` e em `accountDeletionEmail`. */
      // Id determinístico por conta + assinatura: duas escritas concorrentes do mesmo
      // perfil podem disparar o gatilho antes de `accountEmailSig` ser persistido. `add()`
      // criava dois e-mails; `create()` permite que somente a primeira execução enfileire.
      const crypto = require("crypto");
      const mailId = "acctsum_" + crypto.createHash("sha256")
        .update(uid + "\n" + sig).digest("hex");
      const mailRef = admin.firestore().collection("mail").doc(mailId);
      try {
        await mailRef.create({
        to: [email],
        replyTo: "contato@barthlabs.com",
        message: { subject: mail.subject, html: mail.html, text: mail.text },
        createdAt: _FV.serverTimestamp(),
        });
      } catch (e) {
        // Outra execução concorrente já enfileirou exatamente esta versão da identidade.
        // Só esse conflito é idempotência; qualquer outra falha precisa manter a assinatura
        // ausente para que uma escrita futura tente novamente.
        if (!(e && (e.code === 6 || e.code === "already-exists" || e.code === "ALREADY_EXISTS"))) throw e;
      }
      await after.ref.set({ accountEmailSig: sig }, { merge: true });
      console.log("[accountSummaryEmail]", isNew ? "nascimento" : "mudança", "→", email);
    } catch (e) {
      console.error("[accountSummaryEmail] falhou (best-effort):", e && e.message);
    }
  }
);

// ─── accountDeletionEmail (Firestore trigger) ──────────────────────────────
// Ordem do dono (13/ago/2026): _"sempre que qualquer conta for excluída no app
// (por qualquer motivo — solicitação do usuário, admin, etc.), o sistema deve
// automaticamente enviar e-mail de confirmação"_ → titular + rstbarth@gmail.com,
// CC contato@barthlabs.com.
//
// POR QUE AQUI, e não dentro do deleteAccount: a mesma lição do syncMatchRosters —
// o gatilho vê TODA escrita, de QUALQUER origem (a CF deleteAccount, um script de
// admin, o console do Firebase, uma limpeza agendada). Pendurar o e-mail só na CF
// deixaria de fora justamente as exclusões feitas "por fora", que são as que mais
// precisam de registro. O Auth de 2ª geração não tem gatilho onDelete — o doc do
// Firestore é o ponto de observação disponível.
//
// ⚠️ A IDENTIDADE SAI DO `before`. A exclusão canônica grava o tombstone com `set`
// SEM merge: no mesmo instante o doc perde nome e e-mail. Quem lê o `after` fica
// sem destinatário. O evento traz os dois lados — é o `before` que sabe quem era.
//
// ⚠️ FUSÃO NÃO É EXCLUSÃO. O merge grava `mergedInto`, e o cleanupAbandonedAuth
// APAGA esse doc 7 dias depois; sem o descarte, quem apenas uniu contas receberia
// "sua conta foi excluída" com a conta sobrevivente viva. A regra mora no core e
// está travada por teste.
//
// O relatório do dono termina com uma VARREDURA DE SOBRAS (consultas indexadas,
// nunca full scan): relatório que só afirma "apagado" não prova nada — o que prova
// é a conferência feita depois. Ela também pega o caso clássico do Firestore em que
// alguém apaga users/{uid} pelo console e as SUBCOLEÇÕES continuam vivas.
const _delEmail = require("./account-deletion-email-core.js");

const _espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function _sweepDeletionLeftovers(db, uid, kind) {
  /* ⛔ L16.P1 — "NÃO ACHEI" E "NÃO CONSEGUI OLHAR" NÃO PODEM DAR A MESMA RESPOSTA.
   * MEDIDO na L16.P0 (11/set/2026): este auditor tinha CINCO `catch` completamente vazios em
   * nove consultas. A consulta que falhava simplesmente não entrava em `sobras[]`, e o
   * resultado saía como `sobras=0` no log e no e-mail de exclusão de conta — ou seja, o
   * relatório dizia "está tudo limpo" justamente quando NÃO tinha conseguido conferir.
   * Num caminho de exclusão de conta isso é o pior tipo de número: o que não se pode provar.
   * Aqui toda verificação passa por `olha()`. Falha vira entrada VISÍVEL em `sobras[]` — e
   * isso é de propósito: quem lê o relatório precisa agir igual, seja porque sobrou coisa,
   * seja porque ninguém conseguiu olhar. O consumidor só REPORTA (log + e-mail), nunca apaga
   * a partir desta lista, então marcar a falha aqui não dispara ação destrutiva nenhuma. */
  const sobras = [];
  const naoConsegui = [];
  const olha = async (label, fn) => {
    try { await fn(); } catch (e) {
      naoConsegui.push(label);
      console.error("[sweepLeftovers] NÃO CONSEGUI OLHAR " + label + ":", (e && e.message) || e);
    }
  };
  const conta = (label, q) => olha(label, async () => {
    const s = await q.get();
    if (!s.empty) sobras.push(label + " (" + s.size + ")");
  });

  // ⚠️ ESPERA DELIBERADA, e ela é o que faz o aviso valer alguma coisa. A CF
  // deleteAccount grava o tombstone no passo 6 e só apaga o Auth no passo 7 —
  // este gatilho dispara no passo 6 e GANHARIA a corrida, acusando "Auth ainda
  // existe" em TODA exclusão legítima. Aviso que sempre aparece é aviso que
  // ninguém lê. Os demais passos (torneios, amizades, presenças, casuais) já
  // terminaram antes do tombstone, então só o Auth precisa desta folga.
  await _espera(5000);

  // Auth: se o login sobreviveu à exclusão do perfil, a pessoa ainda "existe".
  // Segunda chance antes de acusar — a primeira pode ser só lentidão do Admin SDK.
  let authVivo = false;
  try { await admin.auth().getUser(uid); authVivo = true; } catch (e) { /* a exceção É a resposta: não existe no Auth. Deliberado — L16.P0 classificou como sinal legítimo. */ }
  if (authVivo) {
    await _espera(5000);
    try { await admin.auth().getUser(uid); } catch (e) { authVivo = false; }
  }
  if (authVivo) sobras.push("Firebase Auth — conta de login ainda existe");

  /* ⛔ 6ª auditoria (ponto 2): a autoridade NOVA também entra na conta de sobras. Antes só
   * `users.friends[]` era conferido — e é justamente `friendships`/`friendAccess` que
   * concede leitura. Órfão ali é autorização sem dono. */
  await conta("friendships.uidA (relação com uid morto)", db.collection("friendships").where("uidA", "==", uid));
  await conta("friendships.uidB (relação com uid morto)", db.collection("friendships").where("uidB", "==", uid));
  await olha("friendAccess/" + uid + "/accepted", async () => {
    const meus = await db.collection("friendAccess").doc(uid).collection("accepted").get();
    if (!meus.empty) sobras.push("friendAccess/" + uid + "/accepted (" + meus.size + ")");
  });
  await olha("friendAccess reverso", async () => {
    // projeção REVERSA: alguém ainda concede acesso PARA o uid morto
    const rev = await db.collectionGroup("accepted").where("friendUid", "==", uid).get();
    if (!rev.empty) sobras.push("friendAccess reverso apontando pro uid (" + rev.size + ")");
  });

  await conta("tournaments.memberUids", db.collection("tournaments").where("memberUids", "array-contains", uid));
  await conta("tournaments.creatorUid", db.collection("tournaments").where("creatorUid", "==", uid));
  await conta("tournaments.organizerUid", db.collection("tournaments").where("organizerUid", "==", uid));
  await conta("presences.uid", db.collection("presences").where("uid", "==", uid));
  await conta("casualMatches.playerUids", db.collection("casualMatches").where("playerUids", "array-contains", uid));
  // user-vivo:isento — busca reversa por uid (contagem de vínculos de terceiros).
  await conta("users.friends[] de terceiros", db.collection("users").where("friends", "array-contains", uid));
  // Após a migração E05, results foi esvaziado; só matches guarda jogos de torneio.
  await conta("matches.playerUids", db.collectionGroup("matches").where("playerUids", "array-contains", uid));
  await olha("letzplayScans/" + uid, async () => {
    const d = await db.collection("letzplayScans").doc(uid).get();
    if (d.exists) sobras.push("letzplayScans/" + uid);
  });

  // Subcoleções de users/{uid}: o Firestore NÃO as apaga junto com o doc pai.
  await olha("subcoleções de users/" + uid, async () => {
    const cols = await db.collection("users").doc(uid).listCollections();
    for (const c of cols) {
      const s = await c.limit(1).get();
      if (!s.empty) sobras.push("users/" + uid + "/" + c.id + " — subcoleção órfã");
    }
  });

  // Tombstone é o estado ESPERADO da exclusão canônica — não é sobra.
  if (kind === "hard") {
    await olha("users/" + uid + " (doc recriado)", async () => {
      const d = await db.collection("users").doc(uid).get();
      if (d.exists) sobras.push("users/" + uid + " — doc recriado");
    });
  }
  /* A falha entra na MESMA lista que o relatório lê. Sem isto, o conserto acima morreria no
   * console: quem recebe o e-mail de exclusão continuaria vendo `sobras=0`. */
  if (naoConsegui.length) {
    sobras.push("⛔ " + naoConsegui.length + " verificação(ões) NÃO puderam ser feitas (resultado INCONCLUSIVO): " + naoConsegui.join(" | "));
  }
  return sobras;
}

exports.accountDeletionEmail = onDocumentWritten(
  { document: "users/{uid}", region: "us-central1", memory: "256MiB", timeoutSeconds: 300 },
  async (event) => {
    try {
      const uid = event.params.uid;
      const bs = event.data && event.data.before;
      const as = event.data && event.data.after;
      const before = (bs && bs.exists) ? (bs.data() || {}) : null;
      const after = (as && as.exists) ? (as.data() || {}) : null;

      const d = _delEmail.decideDeletionNotice(before, after);
      if (!d.notify) return;                       // escrita comum, fusão, repetição
      console.log("[accountDeletionEmail] " + uid + " → " + d.kind + " (" + d.reason + ")");

      const db = admin.firestore();
      const nome = String(before.displayName || "");
      const docEmail = (before.email && !_isSyntheticAuthEmail(before.email)) ? String(before.email) : "";

      // Auth pode já ter sido apagado (a CF apaga por último) — best-effort.
      let providers = [], createdAt = null, lastSignIn = null, authEmail = "";
      try {
        const ur = await admin.auth().getUser(uid);
        authEmail = (ur.email && !_isSyntheticAuthEmail(ur.email)) ? ur.email : "";
        providers = (ur.providerData || []).map((x) => x && x.providerId).filter(Boolean);
        createdAt = ur.metadata && ur.metadata.creationTime;
        lastSignIn = ur.metadata && ur.metadata.lastSignInTime;
      } catch (e) { /* já removido do Auth — o esperado */ }
      if (!providers.length && before.authProvider) providers = [before.authProvider];
      const destinatario = docEmail || authEmail;

      // O que existia — lido do `before`, que é o último retrato real do perfil.
      const campos = Object.keys(before).filter((k) => k !== "deleted" && k !== "deletedAt");
      const items = ["Perfil (users/" + uid + ") — " + campos.length + " campo(s)"];
      if (nome) items.push("Nome e e-mail de login");
      if (before.photoURL) items.push("Foto de perfil");
      if (before.phone) items.push("Celular cadastrado");
      if (Array.isArray(before.friends) && before.friends.length) items.push(before.friends.length + " amizade(s)");
      if (Array.isArray(before._trophyIds) && before._trophyIds.length) items.push(before._trophyIds.length + " troféu(s)");
      items.push(d.kind === "hard" ? "Documento removido por completo"
                                   : "Documento reduzido a marcador anônimo (sem dado pessoal)");

      const leftovers = await _sweepDeletionLeftovers(db, uid, d.kind);
      const info = {
        uid, name: nome, email: destinatario, phone: before.phone || "",
        providers, createdAt, lastSignIn, deletedAt: new Date(),
        items, leftovers, swept: true, origin: "exclusão de conta (" + d.reason + ")",
      };

      // ids determinísticos + create(): reentrega do gatilho não vira e-mail dobrado.
      const idMail = _delEmail.mailDocId(uid);
      const põe = async (docId, doc) => {
        try { await db.collection("mail").doc(docId).create(doc); return true; }
        catch (e) {
          if (e && (e.code === 6 || String(e.message || "").indexOf("ALREADY_EXISTS") !== -1)) {
            console.log("[accountDeletionEmail] " + docId + " já enfileirado — ignorado"); return false;
          }
          throw e;
        }
      };

      // O DETALHE OPERACIONAL VIVE NO LOG, não numa caixa de e-mail. Com o
      // relatório interno removido (regra: "nenhum outro destinatário"), é aqui
      // que ficam uid, provedores, datas e os caminhos de sobra. Sobra é ERRO de
      // propósito: some no meio de log comum, e é justamente o que exige ação.
      console.log("[accountDeletionEmail] " + JSON.stringify({
        uid, nome, providers, criada: createdAt, ultimoAcesso: lastSignIn,
        itens: items, sobras: leftovers.length,
      }));
      if (leftovers.length) {
        console.error("[accountDeletionEmail] SOBRARAM referências de " + uid +
          " — limpeza manual: " + leftovers.join(" | "));
      }

      // UM e-mail por exclusão, sempre — quem recebe é decisão do core, pra
      // "nenhum outro destinatário" ser verificável num lugar só:
      //   com e-mail → confirmação pra pessoa (CC caixa da empresa);
      //   só celular → relatório pra caixa da empresa (o titular não é avisado,
      //                porque avisá-lo exigiria SMS, que o sistema não envia).
      // Os dois nunca saem juntos: o relatório SUBSTITUI a confirmação.
      const alvos = _delEmail.mailTargets(destinatario);
      const ehRelatorio = !alvos.user;
      const alvo = alvos.user || alvos.report;
      const m = ehRelatorio ? _delEmail.buildReportEmail(info) : _delEmail.buildUserEmail(info);
      /* ⚠️ `_FV` (subpath `firebase-admin/firestore`) e NÃO `admin.firestore.FieldValue`:
       * no runtime do emulador de Functions esse namespace vem sem `.FieldValue`, e a linha
       * derrubava o gatilho INTEIRO no catch de best-effort — o e-mail de exclusão nunca era
       * enfileirado e o log dizia "[accountDeletionEmail] falhou: Cannot read properties of
       * undefined (reading 'serverTimestamp')", com a suíte verde porque nada conferia a
       * fila `mail`. Mesmo caminho já adotado no tombstone de `deleteAccount`. */
      await põe(idMail, Object.assign({}, alvo, {
        message: { subject: m.subject, html: m.html, text: m.text },
        createdAt: _FV.serverTimestamp(),
      }));
      console.log("[accountDeletionEmail] enfileirado (" + (ehRelatorio ? "relatório — conta sem e-mail" : "confirmação ao titular") +
        ") → " + alvo.to.join(",") + " (cc " + (alvo.cc.join(",") || "—") + ") | sobras=" + leftovers.length);
    } catch (e) {
      // best-effort: a conta já foi apagada; falhar aqui não pode reverter nada.
      console.error("[accountDeletionEmail] falhou:", e && e.message);
    }
  }
);

// ─── autoMergeOnProfileUpdate (sinal privado; não funde) ───────────────────
// Dispara quando phone ou email muda e registra possível duplicidade para
// revisão. Coincidência de contato nunca altera, remove ou redireciona um UID.
exports.autoMergeOnProfileUpdate = onDocumentWritten(
  { document: "users/{uid}", region: "us-central1", memory: "256MiB", timeoutSeconds: 120 },
  async (event) => {
    const after  = event.data.after;
    const before = event.data.before;

    if (!after.exists) return; // doc deletado — nada a fazer

    const afterData  = after.data();
    const beforeData = before.exists ? (before.data() || {}) : {};

    if (afterData.mergedInto) return; // conta já mesclada — ignorar

    const phoneChanged = afterData.phone && afterData.phone !== beforeData.phone;
    const emailChanged = afterData.email && afterData.email !== beforeData.email;
    if (!phoneChanged && !emailChanged) return; // mudança irrelevante

    const db  = admin.firestore();
    const uid = event.params.uid;
    console.log(`[autoMergeOnProfileUpdate] uid=${uid} phoneChanged=${phoneChanged} emailChanged=${emailChanged}`);

    const checkFields = [];
    if (phoneChanged) checkFields.push({ field: "phone", value: afterData.phone });
    if (emailChanged) checkFields.push({ field: "email", value: afterData.email });

    for (const { field, value } of checkFields) {
      const key = _dedupKey(field, value);
      if (!key || key.length < 5) continue;

      // user-vivo:isento — esta é uma varredura de sinais de duplicidade. Lápides
      // são descartadas como candidatas; não se resolve um UID para agir sobre ele.
      // Busca outros usuários com o mesmo valor. Lápides não são candidatas novas.
      const snap = await db.collection("users").where(field, "==", value).get();
      const others = snap.docs.filter(d => d.id !== uid && !d.data().mergedInto);

      // Para phone: tenta também a versão normalizada (sem espaços/traços)
      if (field === "phone") {
        const normalized = value.replace(/[\s\-()]/g, "");
        if (normalized !== value) {
          const snap2 = await db.collection("users").where(field, "==", normalized).get();
          snap2.docs.forEach(d => {
            if (d.id !== uid && !d.data().mergedInto && !others.find(o => o.id === d.id)) {
              others.push(d);
            }
          });
        }
      }

      if (others.length === 0) continue;

      for (const other of others) {
        const caseId = await _recordIdentityReviewCase(db, {
          source: "profile_duplicate_signal",
          field,
          value,
          uids: [uid, other.id],
        });
        console.log(`[autoMergeOnProfileUpdate] possível duplicidade ${uid} × ${other.id} → caso ${caseId}`);
      }
    }
  }
);

// ─── (removido em v4.5.73) propagateProfileNameChange + reconcileParticipantNames ──
// Sob identidade-por-uid, o cliente resolve o nome exibido do perfil vivo (users/{uid})
// e NUNCA lê o nome gravado no inscrito/match — então reescrever nomes velhos nos
// torneios virou trabalho morto (espelha a remoção de _autoFixStaleNames/_propagateNameChange
// no cliente, v4.5.72). O texto das notificações de sorteio passou a resolver o nome pelo
// uid do slot no momento do envio (functions-autodraw).

// ─── Índices e sinalização complementar de perfil ──────────────────────────
// A exclusividade de displayName é decidida ANTES da escrita, pela reserva
// transacional em initializeUserProfile/updateOwnProfile. Este gatilho não é
// um segundo portão de identidade: conserva índices de busca e abre revisão
// para sinais de conta duplicada (telefone/e-mail), sem renomear nem fundir.
// ─── DUPLICATA NO CADASTRO — a mesma pergunta, fora de torneio (v1.8.3) ──────────
// Regra do dono (11/ago/2026): _"essa verificação deve acontecer quando a pessoa se
// cadastra"_. Até aqui a detecção só rodava na INSCRIÇÃO EM TORNEIO — quem criava a
// segunda conta e não se inscrevia em nada nunca era perguntado, e a duplicata só aparecia
// mais tarde (no Confra levou 8 dias, e só porque a fila formou grupo).
//
// A detecção de semelhança não bloqueia cadastro: ela apenas pergunta se há uma segunda
// conta. A reserva já barra NOME IGUAL; ampliar isso para nomes apenas parecidos criaria
// falsos positivos. Perguntar por sinais de identidade e bloquear nome exato são portas
// separadas de propósito.
//
// Rigor BASE (não o de torneio): o universo é a base inteira, onde quem se parece com você
// provavelmente não tem nada a ver. Ver compararNomes.
async function _detectarDuplicataNaBase(db, uid, meu) {
  try {
    if (!meu || meu.mergedInto) return null;
    const nome = String(meu.displayName || "").trim();
    // user-vivo:isento (vale pro bloco de `consultas` abaixo) — isto LISTA candidatos pra um
    // julgamento de duplicata, não resolve UMA pessoa pra agir sobre ela. Passar pela porta
    // seria errado aqui, por dois motivos: a lápide precisa ser DESCARTADA e não seguida (uma
    // conta já fundida não é uma duplicata a resolver), e colapsar lápide+sobrevivente
    // esconderia justamente o par que o julgamento existe pra enxergar. O descarte é
    // explícito logo abaixo (`if (x.mergedInto) return;`), junto com o do próprio caller.
    const telCanon = _dupPerson.normalizarTelefone(meu.phone);
    const consultas = [];
    if (nome && !_nameUnique.isUnfriendlyName(nome.toLowerCase())) {
      const chaves = _dupPerson.chavesDeBusca(nome).slice(0, 10);
      const sobren = _dupPerson.chaveSobrenome(nome);
      if (chaves.length) {
        consultas.push(db.collection("users").where("displayName_keys", "array-contains-any", chaves).limit(20).get());
      }
      if (sobren) consultas.push(db.collection("users").where("displayName_lastkey", "==", sobren).limit(40).get());
      if (_dupPerson.temInicialAbreviada(nome)) {
        const pk = _dupPerson.chavePrimeiroNome(nome);
        if (pk) consultas.push(db.collection("users").where("displayName_firstkey", "==", pk).limit(40).get());
      }
      // v1.8.38 — NOME DE UM TOKEN SÓ ("Betânia", "Luciana"): nenhuma das consultas acima
      // alcança quem tem esse token no MEIO do nome ("maria BETANIA roberto faria").
      // `_keys` é o nome inteiro concatenado e `_firstkey`/`_lastkey` são as pontas. Foi
      // esse buraco que deixou a mesma pessoa em dois grupos do Confra. Só disparamos
      // quando o nome tem 1 token — fora daí seria trazer meia base à toa.
      if (_dupPerson.tokensNome(nome).length === 1) {
        const tk = _dupPerson.tokensNome(nome)[0];
        if (tk) consultas.push(db.collection("users").where("displayName_tokens", "array-contains", tk).limit(30).get());
      }
    }
    if (telCanon) consultas.push(db.collection("users").where("phone", "==", meu.phone).limit(8).get());
    const _mailMeu = _dupPerson.normalizarEmail(meu.email);
    if (_mailMeu) consultas.push(db.collection("users").where("email", "==", meu.email).limit(8).get());
    if (!consultas.length) return null;

    const snaps = await Promise.all(consultas.map((p) => p.catch(() => null)));
    const vistos = {};
    const pessoas = [];
    for (const snap of snaps) {
      if (!snap) continue;
      snap.forEach((d) => {
        if (d.id === uid || vistos[d.id]) return;
        const x = d.data() || {};
        if (x.mergedInto) return;
        vistos[d.id] = true;
        pessoas.push({ uid: d.id, nome: x.displayName || "", telefone: x.phone || "",
          telefoneProvado: _contactPhone.isIdentityPhone(x),  // SMS confirmado × digitado
          authProvider: x.authProvider || "",   // vira a pista "entra com a Apple" na pergunta
          email: x.email || "", linkedEmails: x.linkedEmails || [],
          letzplayHandle: x.letzplayHandle || "" });
      });
    }
    if (!pessoas.length) return null;

    // v1.8.38 — raridade do token: MESMO helper que o caminho da inscrição usa.
    const freqTokens = await _freqDosTokensSoltos(db, _dupPerson, nome, pessoas);

    const r = _dupPerson.detectarMesmaPessoa({
      uid: uid, nome: nome, telefone: meu.phone || "", email: meu.email || "",
      telefoneProvado: _contactPhone.isIdentityPhone(meu),   // SMS confirmado × digitado
      linkedEmails: meu.linkedEmails || [], letzplayHandle: meu.letzplayHandle || "",
      dispensados: [].concat(
        Array.isArray(meu.dupDismissedInfo) ? meu.dupDismissedInfo : [],
        Array.isArray(meu.dupDismissed) ? meu.dupDismissed : []),
    }, pessoas, { freqTokens: freqTokens });
    if (!r.suspeito) return null;

    // Mesmo quando o sinal vem de uma credencial autenticada, ele só abre caso de
    // revisão. Login comprovado não prova que duas contas devem ser fundidas e nunca
    // autoriza tombstone ou transferência automática de inscrições.
    await _recordIdentityReviewCase(db, {
      source: "registration_duplicate_signal",
      field: r.suspeito.motivo === "celular" ? "phone" :
        (r.suspeito.motivo === "email" ? "email" : "profile"),
      value: r.suspeito.motivo === "celular" ? meu.phone :
        (r.suspeito.motivo === "email" ? meu.email : nome),
      uids: [uid, r.suspeito.uid],
    });

    const alvo = pessoas.filter((p) => p.uid === r.suspeito.uid)[0] || {};
    const emailReal = (alvo.email && !_nameUnique.isSyntheticEmail(alvo.email)) ? alvo.email : "";

    /* ⛔⛔ UMA PISTA QUE A PESSOA RECONHEÇA — SEM ISSO A PERGUNTA NÃO COMUNICA NADA.
     *
     * Ordem do dono (13/set/2026): _"se ela esta entrando na conta nova e nao esta dizendo nem
     * sim nem nao a comunicacao nao esta clara e efetiva"_.
     *
     * ⛔ MEDIDO no caso real: a pergunta identificava a outra conta por
     * `p8***@privaterelay.appleid.com` — o e-mail OCULTO da Apple, que a pessoa nunca viu na
     * vida e não tem como associar a nada. Ela abriu o aplicativo várias vezes em 19 dias e
     * não respondeu nem sim nem não: não dava para reconhecer do que se tratava.
     *
     * ⭐ O QUE ELA RECONHECE É O TORNEIO. "A conta que está inscrita na Confra BT Alta da
     * Clínica 2026" é uma frase que qualquer pessoa entende e confere sozinha. Quando não há
     * torneio, a segunda melhor pista é POR ONDE aquela conta entra (Apple, Google, celular) —
     * ainda concreto, ainda sem revelar contato de ninguém.
     *
     * ⚠️ Nada aqui vaza dado alheio: nome do torneio é público para quem está nele, e "entrou
     * com a Apple" não é contato. O uid continua nunca saindo do servidor. */
    let pista = null;
    try {
      const [ts, meus] = await Promise.all([
        db.collection("tournaments").where("memberUids", "array-contains", r.suspeito.uid).limit(4).get(),
        db.collection("tournaments").where("memberUids", "array-contains", uid).limit(4).get(),
      ]);
      const prov = String(alvo.authProvider || "");
      pista = {
        torneios: ts.docs.map((d) => String((d.data() || {}).name || "")).filter(Boolean).slice(0, 3),
        euTenhoTorneios: meus.size,
        comoEntra: /apple/.test(prov) ? "Apple"
          : /google/.test(prov) ? "Google"
            : /phone/.test(prov) ? "celular" : "",
      };
    } catch (e) {
      console.warn("[dup-cadastro] não deu para montar a pista:", e && e.message);
    }

    return {
      uid: r.suspeito.uid, motivo: r.suspeito.motivo, semelhanca: r.suspeito.semelhanca || null,
      nome: alvo.nome || "",
      pista: pista,
      maskedEmail: _nameUnique.maskEmail(emailReal) || null,
      maskedPhone: _nameUnique.maskPhone(alvo.telefone) || null,
    };
  } catch (e) {
    console.error("[dup-cadastro] fail-open:", e && e.message);
    return null;   // nunca barra nada
  }
}

exports.enforceUniqueDisplayName = onDocumentWritten(
  { document: "users/{uid}", region: "us-central1", memory: "256MiB", timeoutSeconds: 60 },
  async (event) => {
    const after = event.data.after;
    if (!after.exists) return;
    const a = after.data() || {};
    const b = event.data.before.exists ? (event.data.before.data() || {}) : {};

    if (a.mergedInto) return;                       // tombstone de fusão — fora da disputa
    const nome = String(a.displayName || "").trim();
    if (!nome) return;

    const db = admin.firestore();
    const uid = event.params.uid;

    // ── v1.8.3 · AS CHAVES DE BUSCA SÃO MANTIDAS PELO SERVIDOR ──────────────────
    // `displayName_keys`/`displayName_lastkey` são o índice da detecção de duplicata
    // (ver _detectarDuplicataNoTorneio). Elas NÃO são calculadas no cliente de propósito:
    // duplicar a regra de normalização em dois lugares foi exatamente o que produziu o
    // incidente — havia uma normalização forte pra comparar e uma fraca pra buscar, e a
    // fraca decidia. Aqui o cliente só DISPARA (grava o nome) e o servidor mantém o
    // derivado, do mesmo jeito que o espelho do roster (v1.7.98). Vale pra TODA escrita,
    // de QUALQUER cliente — inclusive o app NATIVO publicado, que não tem auto-update.
    //
    // De brinde, é o BACKFILL: perfil legado ganha as chaves na primeira vez que for
    // tocado, sem migração à parte.
    //
    // ⚠️ ANTI-LOOP: este write re-dispara o trigger. Só grava quando o que está no doc
    // DIVERGE do esperado — na segunda passada bate e não escreve. Roda ANTES do
    // "nome não mudou → return" justamente pra alcançar o legado.
    try {
      const kEsperado = _dupPerson.chavesDeBusca(nome);
      const sEsperado = _dupPerson.chaveSobrenome(nome);
      const fEsperado = _dupPerson.chavePrimeiroNome(nome);
      // v1.8.38: `displayName_tokens` — os tokens SOLTOS do nome ("maria","betania",
      // "roberto","faria"). As outras três chaves não alcançam token do MEIO: `_keys` é o
      // nome inteiro concatenado, `_firstkey`/`_lastkey` são as pontas. Foi por isso que
      // "Betânia" nunca encontrou "maria betania roberto faria" — a MESMA pessoa em dois
      // grupos do Confra (12/ago). Este índice serve as duas pontas do sinal novo:
      // ACHAR o candidato (array-contains) e MEDIR a raridade do token (count).
      const tEsperado = _dupPerson.tokensNome(nome);
      const kAtual = Array.isArray(a.displayName_keys) ? a.displayName_keys : null;
      const tAtual = Array.isArray(a.displayName_tokens) ? a.displayName_tokens : null;
      const divergiu = !kAtual || !tAtual ||
        kAtual.length !== kEsperado.length ||
        kEsperado.some((x, i) => kAtual[i] !== x) ||
        tAtual.length !== tEsperado.length ||
        tEsperado.some((x, i) => tAtual[i] !== x) ||
        String(a.displayName_lastkey || "") !== sEsperado ||
        String(a.displayName_firstkey || "") !== fEsperado;
      if (divergiu) {
        await db.collection("users").doc(uid).set(
          { displayName_keys: kEsperado, displayName_lastkey: sEsperado,
            displayName_firstkey: fEsperado, displayName_tokens: tEsperado }, { merge: true });
        console.log(`[enforceUniqueDisplayName] uid=${uid}: chaves de busca atualizadas ` +
          `(${JSON.stringify(kEsperado)} / ${sEsperado})`);
      }
    } catch (e) {
      console.error("[enforceUniqueDisplayName] chaves de busca falharam (best-effort):", e && e.message);
    }

    // ─── DUPLICATA NO CADASTRO (v1.8.3) ────────────────────────────────────────
    // Regra do dono: _"essa verificação deve acontecer quando a pessoa se cadastra"_.
    // Roda quando o NOME, o CELULAR ou o E-MAIL mudam — que é quando aparece dado novo
    // capaz de revelar a segunda conta. Grava `dupSuspect` (só o contato MASCARADO), que
    // o cliente lê e transforma em pergunta. O detector também abre caso privado, mas
    // nunca funde as contas por conta própria.
    // `dupSuspect` é apenas um sinal: mesmo nome ou nome parecido não muda UID,
    // não bloqueia cadastro e nunca funde contas automaticamente.
    try {
      const _mudouIdent = nome !== String(b.displayName || "").trim() ||
        String(a.phone || "") !== String(b.phone || "") ||
        String(a.email || "") !== String(b.email || "");
      if (_mudouIdent) {
        const _dup = await _detectarDuplicataNaBase(db, uid, a);
        if (_dup) {
          await db.collection("users").doc(uid).set({
            dupSuspect: {
              nome: _dup.nome, motivo: _dup.motivo, semelhanca: _dup.semelhanca,
              // ⭐ a pista é o que torna a pergunta reconhecível — ver _detectarDuplicataNaBase
              pista: _dup.pista || null,
              maskedEmail: _dup.maskedEmail, maskedPhone: _dup.maskedPhone,
              at: new Date().toISOString(),
            },
          }, { merge: true });
          await _avisarSegundaContaNoCadastro(db, uid, a, _dup);
          console.log(`[enforceUniqueDisplayName] uid=${uid}: possível segunda conta ` +
            `(${_dup.motivo}/${_dup.semelhanca || "-"}) → dupSuspect gravado + avisada`);
        } else if (a.dupSuspect) {
          // Resolvido (fundiu, dispensou, ou a outra sumiu) → o sinal não pode ficar pendurado.
          await db.collection("users").doc(uid).set(
            { dupSuspect: admin.firestore.FieldValue.delete() }, { merge: true });
        }
      }
    } catch (e) {
      console.error("[enforceUniqueDisplayName] duplicata no cadastro (best-effort):", e && e.message);
    }

    // A antiga reserva global de nomes não é mais lida nem escrita. Registros históricos
    // ficam intactos até uma limpeza própria, auditada e sem impacto no perfil. Possível
    // segunda conta continua sendo tratada acima por `dupSuspect`, que nunca bloqueia, renomeia ou funde automaticamente.
  }
);

// ─── scheduledAutoMergeCleanup (sinais diários, 04:45 BRT) ─────────────────
// Varre a coleção users e registra casos privados para contatos duplicados.
// Não funde, remove, tombstona ou redireciona contas.
exports.scheduledAutoMergeCleanup = onSchedule(
  {
    // v4.4.117: BUG corrigido — o cron "45 7" estava em UTC (07:45) mas o timeZone é
    // Sao_Paulo, então rodava 07:45 BRT (3h ATRASADO). Agora "04:45" no fuso Sao_Paulo,
    // igual aos outros scheduled. Fireava 3h fora do pretendido.
    schedule:  "every day 04:45",  // 04:45 BRT (timeZone Sao_Paulo)
    timeZone:  "America/Sao_Paulo",
    region:    "us-central1",
    memory:    "512MiB",
    timeoutSeconds: 540,
  },
  async () => {
    const db = admin.firestore();
    console.log("[scheduledAutoMergeCleanup] Iniciando varredura diária de sinais de duplicidade");

    const [phoneResults, emailResults] = await Promise.all([
      _scanAndMergeByField(db, "phone"),
      _scanAndMergeByField(db, "email"),
    ]);

    const total = phoneResults.length + emailResults.length;
    console.log(
      `[scheduledAutoMergeCleanup] Concluído: phone_cases=${phoneResults.length} ` +
      `email_cases=${emailResults.length}`
    );
    if (total > 0) {
      console.log("[scheduledAutoMergeCleanup] phone:", JSON.stringify(phoneResults));
      console.log("[scheduledAutoMergeCleanup] email:", JSON.stringify(emailResults));
    }
  }
);

// ═══════════════════════════════════════════════════════════════════════════
// syncDiscoveryFeed — mantém a coleção leve `discoveryFeed` para descoberta
// pública em tempo real. NÃO é a fonte de verdade: o frontend continua lendo de
// `tournaments`. Este doc serve só como GATILHO (o cliente escuta discoveryFeed
// e, ao mudar, re-busca o feed real) + resumo leve. Só escreve quando um campo
// RELEVANTE à descoberta muda — assim updates de placar/presença/etc. (a maioria
// esmagadora das escritas) NÃO disparam fan-out para todos os clientes.
// ═══════════════════════════════════════════════════════════════════════════
function _discoverySummary(t) {
  if (!t) return null;
  const hasDraw = !!(
    (Array.isArray(t.matches) && t.matches.length) ||
    (Array.isArray(t.rounds) && t.rounds.length) ||
    (Array.isArray(t.groups) && t.groups.length)
  );
  return {
    name: t.name || "",
    sport: t.sport || "",
    format: t.format || "",
    status: t.status || "",
    isPublic: t.isPublic === true,
    startDate: t.startDate || null,
    endDate: t.endDate || null,
    hasDraw: hasDraw
  };
}

// ─── PROPAGAÇÃO DE NOME ───────────────────────────────────────────────────────
// Ordem do dono (ago/2026): "quando a pessoa troca o nome de perfil, isso tem que
// ser atualizado em todo o banco de dados".
// MEDIDO na base: 495 slots guardam (uid + rótulo) e 14 estavam desatualizados —
// Fabi2401@→Dani Bataglia, Marina Turri→Marina Cegal, Mariana C→Mariana Ciocci,
// RODRIGO UNGER PIRES DA SILVA→Rodrigo Unger, Adriana→Adriana Rosa.
//
// ⚠️ ISTO NÃO É A REDE — é a limpeza. A rede é o uid: desde a 1.7.79 a chave
// NASCE do uid e o rótulo não sustenta mais nada na tela. A propagação nunca é
// completa nem instantânea (doc offline, torneio antigo, escrita que falha no
// meio), então nada pode voltar a DEPENDER dela.
//
// só por uid, nunca por nome — e array desalinhado é recusado por inteiro em vez
// de adivinhado (foi assim que a saída da Denise quase renomeou o vizinho).
/* ⛔ ESPELHO PÚBLICO DO PERFIL — a saída para o que Rule nenhuma resolve.
 *
 * `users/{uid}` é `allow read: if request.auth != null`: qualquer pessoa logada lê o
 * documento INTEIRO de qualquer outra. MEDIDO em 13/set/2026 — **279 perfis, 94 campos,
 * 260 e-mails, 180 celulares, 101 datas de nascimento**, inclusive os **131 perfis que
 * marcaram "não mostrar meu e-mail"**.
 *
 * E não há regra que conserte: Rules autorizam DOCUMENTO, não projetam CAMPO. A saída é
 * MOVER — `usersPublic/{uid}` carrega o que a tela de terceiro precisa e deixa e-mail e
 * telefone para trás. A lista mora em `perfil-publico-core.js`, que é puro e testado.
 *
 * ⚠️ UM ÚNICO ESCRITOR, e é este. Duas autoridades escrevendo a mesma projeção é a
 * duplicidade que este projeto já pagou caro em `friends[]`. A Rule de `usersPublic` é
 * `write: if false` — nem o cliente nem outra Function escrevem lá.
 *
 * ⚠️ REENTREGA: o Firebase entrega gatilho ao menos uma vez. Este é idempotente por
 * construção — grava o MESMO documento derivado do mesmo perfil, com `set`. Rodar duas
 * vezes dá o mesmo resultado. [[feedback_a_defesa_vaza_pela_borda]]
 *
 * ⛔ ESTA LEVA NÃO FECHA `users`. O espelho nasce e passa a ser mantido; o cliente só
 * migra na leva seguinte, e fechar a leitura de `users` depende de versão nativa
 * publicada — o bundle das lojas lê `users` direto. Fechar antes cortaria quem está na
 * loja. [[project_travar_as_rules_em_9_setembro]]
 */
const _perfilPublico = require("./perfil-publico-core.js");
const _cepsCore = require("./ceps-core.js");

exports.espelhoDoPerfilPublico = onDocumentWritten(
  { document: "users/{uid}", region: "us-central1", memory: "256MiB", timeoutSeconds: 120 },
  async (event) => {
    const uid = event.params.uid;
    const espelhoRef = admin.firestore().collection("usersPublic").doc(uid);
    const before = event.data && event.data.before;
    const after = event.data && event.data.after;

    // Perfil apagado ⇒ espelho some junto. Espelho órfão é pessoa que não existe mais
    // continuando a aparecer em busca e lista.
    if (!after || !after.exists) {
      await espelhoRef.delete();
      console.log("[espelho-perfil] " + uid + " apagado junto com o perfil");
      return;
    }

    const depois = after.data() || {};
    const antes = (before && before.exists) ? (before.data() || {}) : null;
    // ⚠️ Sem esta porta o espelho reescreveria a CADA toque no perfil — `lastSeenAt` sozinho
    // dispara o gatilho toda vez que alguém abre o app.
    if (antes && !_perfilPublico.espelhoPrecisaMudar(antes, depois)) return;

    await espelhoRef.set(_perfilPublico.perfilPublico(depois));
    console.log("[espelho-perfil] " + uid + " atualizado");
  }
);

/*
 * Não existe mais propagação de displayName para torneios.
 *
 * Um nome de perfil é dado vivo de users/{uid}; varrer `tournaments` numa troca de
 * nome criava uma segunda fonte de verdade e concorria com placar, agenda e sorteio.
 * Inscrições autenticadas são sanitizadas para uid-only, o sorteio reidrata em memória
 * e os renderizadores resolvem o perfil por uid. Rótulos históricos de jogos podem
 * permanecer como snapshot/fallback, mas nunca são usados para localizar ou modificar
 * uma conta. A ausência deliberada deste gatilho é protegida por
 * tests/profile-name-never-writes-tournaments.test.js.
 */

async function _blockedRehearsalRootEvent(event, tid) {
  const before = event.data && event.data.before && event.data.before.exists ? event.data.before.data() : null;
  const after = event.data && event.data.after && event.data.after.exists ? event.data.after.data() : null;
  const state = t => t && t.rehearsal && t.rehearsal.state;
  if (['capturing', 'resetting'].includes(state(before)) || ['capturing', 'resetting'].includes(state(after))) return true;
  const marker = (after && after.rehearsal) || (before && before.rehearsal);
  if (marker && marker.state === 'active') {
    const snap = await admin.firestore().collection('tournaments').doc(tid).get();
    const current = snap.exists ? snap.data() : null;
    if (!current || !current.rehearsal || current.rehearsal.state !== 'active' ||
        current.rehearsal.epoch !== marker.epoch) return true;
  }
  return false;
}

exports.syncDiscoveryFeed = onDocumentWritten(
  { document: "tournaments/{tid}", region: "us-central1", memory: "256MiB", timeoutSeconds: 60 },
  async (event) => {
    const tid = event.params.tid;
    const after  = event.data.after.exists  ? (event.data.after.data()  || {}) : null;
    const before = event.data.before.exists ? (event.data.before.data() || {}) : null;
    if (await _blockedRehearsalRootEvent(event, tid)) return;
    const feedRef = admin.firestore().collection("discoveryFeed").doc(tid);

    // O evento pode chegar fora de ordem. A transação decide pela raiz atual,
    // inclusive quando o modo Teste foi ativado enquanto este gatilho aguardava.
    const sa = after ? _discoverySummary(after) : null;
    const sb = before ? _discoverySummary(before) : null;
    if (after && after.testModeEnabled !== true && sb && JSON.stringify(sa) === JSON.stringify(sb)) {
      return; // mudança irrelevante (placar/presença/etc.) — não dispara fan-out
    }
    await admin.firestore().runTransaction(async tx => {
      const root = await tx.get(admin.firestore().collection('tournaments').doc(tid));
      const current = root.exists ? (root.data() || {}) : null;
      if (!current || current.testModeEnabled === true || current.isPublic !== true || current.organizerOnly === true) {
        tx.delete(feedRef);
        return;
      }
      const summary = _discoverySummary(current);
      summary.tid = tid;
      summary.syncedAt = _FV.serverTimestamp();
      tx.set(feedRef, summary, { merge: true });
    });
  }
);

// Vigia da raiz: conserva roster de participantes e concilia W.O. nos jogos físicos.
exports.syncMatchRosters = onDocumentWritten(
  { document: "tournaments/{tid}", region: "us-central1", memory: "256MiB", timeoutSeconds: 60 },
  async (event) => {
    const tid = event.params.tid;
    const after  = event.data.after.exists  ? (event.data.after.data()  || {}) : null;
    const before = event.data.before.exists ? (event.data.before.data() || {}) : null;
    if (await _blockedRehearsalRootEvent(event, tid)) return;
    if (!after) return; // torneio deletado — nada a sincronizar

    // ── v1.7.36 · VIGIA ESTRUTURAL (modo OBSERVAÇÃO) ───────────────────────
    // Os guards de perda por save atrasado moram no CLIENTE QUE GRAVA e só valem pra
    // quem os carrega. O app NATIVO não tem auto-update, então existe uma janela com
    // gente em 1.6.3/1.7.9 gravando no mesmo torneio. Aqui o servidor vê TODO MUNDO.
    // O gatilho do Firestore não carrega a identidade de quem escreveu — quem separa
    // autoridade de acidente é o `rosterRev`, contador de documento FORA da allowlist
    // do participante (firestore.rules usa `hasOnly([...])`, lista fechada).
    // NÃO REVERTE NADA nesta fase: primeiro medir quantos casos reais aparecem e de
    // que clientes. Reverter escalação errado no meio de um torneio ao vivo é pior do
    // que o defeito. Roda antes do early-return de baixo pra observar toda escrita.
    try {
      const _rw = _rosterWatch.detectarTrocaDeEscalacao(before, after);
      if (_rw.suspeitos.length) {
        console.error("[vigia-escalacao] " + tid + " · " + _rw.suspeitos.length +
          " jogo(s) tiveram os JOGADORES trocados sem o contador subir (" +
          "rosterRev " + _rw.revAntes + "→" + _rw.revDepois + "; " + _rw.motivo + "): " +
          JSON.stringify(_rw.suspeitos.slice(0, 5)));
      }
    } catch (_rwErr) { /* o vigia NUNCA derruba o gatilho */ }

    // ── v1.7.99 · ESPELHO DO ROSTER — AGORA AQUI, E SÓ AQUI ────────────────
    // `tournaments/{id}/participants/{uid}` é a REDE contra perda de inscrito (Gersom,
    // 1.7.29). Ele vivia no CLIENTE e MEDIDO em 10/ago: **não existe regra pra essa
    // subcoleção**, então toda escrita de cliente voltava `permission-denied` — a rede
    // nunca existiu de fato. Cânone do dono: tudo roda na CF, o cliente só dispara.
    //
    // Aqui é o lugar CERTO, e não só o permitido: este gatilho vê TODA escrita, de
    // QUALQUER cliente — inclusive o app NATIVO antigo, que não tem auto-update e nunca
    // vai chamar CF nenhuma. Ele cobre o que a `enrollParticipant` não cobre: os
    // MOVIMENTOS (W.O., promoção da fila, saída) e a inscrição que cai no fallback do
    // cliente quando a CF falha.
    //
    // Roda em toda mudança da raiz: alteração de roster pode não mudar jogo algum.
    // Best-effort e isolado: falhar aqui não pode derrubar o gatilho nem o save que já
    // aconteceu — o array no doc do torneio segue sendo a fonte da verdade.
    try {
      const _plano = _rosterMirror.planRosterMirror(before, after);
      if (_plano.total) {
        // ⚠️ handle PRÓPRIO, não o `db` da função: ele é `const` declarado MAIS ABAIXO,
        // e `const` fica em zona morta temporal até a linha dele — usá-lo aqui estoura
        // com "Cannot access 'db' before initialization". Foi exatamente o que o log da
        // 1ª tentativa acusou; o `catch` conteve, mas o espelho não escrevia nada.
        const _db = admin.firestore();
        const _col = _db.collection("tournaments").doc(tid).collection("participants");
        await Promise.all(_plano.writes.map((w) =>
          _col.doc(w.uid).set(w.doc, { merge: true })
            .catch((e) => console.error("[espelho-roster] " + tid + "/" + w.uid + ": " + (e && e.message)))));
        console.log("[espelho-roster] " + tid + " · " + _plano.total + " doc(s) atualizados");
      }
    } catch (_rmErr) {
      console.error("[espelho-roster] " + tid + " falhou:", _rmErr && _rmErr.message);
    }

    /* ── O W.O. CHEGA NAS SUBCOLEÇÕES (2.1.63) ──────────────────────────────
     * `mutateTournament` — a porta do W.O. — roda o mutator sobre o documento CRU. Num
     * torneio DIVIDIDO isso é o documento MAGRO: elenco vazio e nenhum jogo. Então o W.O.
     * entra no `woLog` e na classificação e NÃO entra nem no elenco nem no jogo. Medido no
     * Confra: a Nathalya seguiu escalada nos 3 jogos do grupo depois do W.O. dela, e três
     * substitutos (Fábio Ruggiero, Tiago Lima, Erika Benedet) sumiram do elenco.
     * E o cliente NÃO pode ser o conserto: as regras negam escrita dele em
     * `inscritos`/`matches`. Cânone: tudo roda na CF, o cliente só dispara.
     *
     * ⭐ AQUI, e não numa chamável: este gatilho vê TODA escrita, de QUALQUER cliente —
     * inclusive o app NATIVO, que não tem auto-update e nunca vai chamar CF nenhuma.
     * Mesma razão pela qual o espelho do roster mora logo acima.
     *
     * ⭐ E SÓ SOBRE O DELTA do `woLog`: reconciliar o histórico inteiro reabriria decisão
     * antiga. No ensaio do reparo manual isso apareceu na hora — três ausentes de W.O.
     * pré-divisão estavam ativos DE PROPÓSITO, um deles reativado à mão pelo organizador.
     *
     * Best-effort e isolado, como os vizinhos: falhar aqui não derruba o gatilho nem
     * desfaz o save que já aconteceu. [[project_wo_nao_escreve_nas_subcolecoes]] */
    try {
      if (_woReconcile.precisaReconciliar(after) &&
          _woReconcile.novasEntradasDeWo(before, after).length) {
        const _db2 = admin.firestore();
        const _ref2 = _db2.collection("tournaments").doc(tid);
        const _colIns = _ref2.collection(_tSplitFn.colecaoDaParte("participants"));
        const _colJog = _ref2.collection(_tSplitFn.colecaoDaParte("matches"));
        const [_sIns, _sJog] = await Promise.all([_colIns.get(), _colJog.get()]);
        const _ins = _sIns.docs.map((d) => Object.assign({ _id: d.id }, d.data()));
        const _jog = _sJog.docs.map((d) => Object.assign({ _id: d.id }, d.data()));
        const plano = _woReconcile.planejar(before, after, _ins, _jog);
        if (!plano.nada) {
          await _db2.runTransaction(async (tx) => {
          // O evento pode ser anterior à ativação do modo Teste. Ler a raiz dentro
          // da transação impede que um evento atrasado reabra o elenco público.
          const currentSnap = await tx.get(_ref2);
          if (!currentSnap.exists) return;
          const current = currentSnap.data() || {};
          plano.novosInscritos.forEach((n) => tx.set(_colIns.doc(n._id), { _k: n._k, _idx: n._idx, item: n.item }, { merge: true }));
          plano.desativar.forEach((d) => tx.set(_colIns.doc(d._id), { _k: d._k, _idx: d._idx, item: d.item }, { merge: true }));
          plano.patchesDeJogo.forEach((p) => {
            // O plano veio de leitura anterior ao lote: atualizar o mapa `jogo`
            // inteiro apagaria replay/placar escritos nesse intervalo. Somente
            // campos do slot mudam; documento removido faz o batch falhar fechado.
            tx.update(_colJog.doc(p._id), p.camposAlterados);
          });
          /* ⛔ O MARCADOR TEM QUE ACOMPANHAR. `_nPartes.participants` é o que faz o app
           * decidir se busca o elenco; deixá-lo para trás depois de acrescentar gente
           * recria a divergência que este gatilho existe pra fechar. */
          const _rootPatch = {};
          if (plano.patchesDeJogo.length) {
            // O lote pode criar um jogo com merge; a marca de leitura por fase
            // precisa cair atomicamente mesmo sem novos inscritos.
            _rootPatch._phaseReadCertificate = _FV.delete();
          }
          if (plano.novosInscritos.length) {
            const _nP = Object.assign({}, current._nPartes || {}, { participants: _ins.length + plano.novosInscritos.length });
            const _mem = current.organizerOnly === true
              ? Array.from(new Set([current.creatorUid].concat(current.adminUids || []).filter(Boolean)))
              : Array.from(new Set((current.memberUids || []).concat(plano.novosInscritos.map((n) => n.item.uid))));
            _rootPatch._nPartes = _nP;
            _rootPatch.memberUids = _testMode.memberUids(current, _mem);
          }
          if (Object.keys(_rootPatch).length) tx.update(_ref2, _rootPatch);
          });
          console.log("[wo-reconcilia] " + tid + " · " + plano.eventos + " evento(s) · +" +
            plano.novosInscritos.length + " inscrito(s) · " + plano.desativar.length + " desativado(s) · " +
            plano.patchesDeJogo.length + " jogo(s)" +
            (plano.recusados.length ? " · " + plano.recusados.length + " recusado(s) por placar já lançado" : ""));
        }
      }
    } catch (_woErr) {
      console.error("[wo-reconcilia] " + tid + " falhou:", _woErr && _woErr.message);
    }


  }
);

// ─── FOTO DO LOCAL: o Google é chamado UMA VEZ, o app lê do NOSSO servidor (v1.7.53) ───
// INCIDENTE (06/ago/2026): o orçamento de R$100/mês bateu 90% em 5 dias e o relatório de
// faturamento mostrou que R$91,00 dos R$92,09 eram UM SKU só — "Places API Place Details
// Photos". Medido no Monitoring: 89.927 GetPhotoMedia + 65.733 GetPlace em 30 dias, para
// **2 placeIds distintos na base inteira**. Ou seja: o app re-comprava as MESMAS DUAS fotos
// dezenas de milhares de vezes, porque o cache do cliente (_venueFreshPhoto, TTL 6h) era
// invalidado pelo onerror sempre que o token da URI do Places expirava — e a URI expira
// bem antes das 6h. É a SEGUNDA vez que a Places drena o orçamento (a 1ª foi a busca, na
// v4.5.65); a memória daquele incidente já registrava a saída: "o caminho é proxy/snapshot
// da foto (que também cortaria custo)".
//
// Agora: esta CF baixa a foto pelo placeId e guarda o JPEG em base64 em venuePhotos/{placeId}.
// O cliente lê SÓ esse doc — nunca mais fala com o Google para desenhar foto. Efeito colateral
// bom: conserta a foto no iOS NATIVO, que nunca carregou porque a origem capacitor:// jamais
// casa com a restrição de referrer da chave de browser (project_venue_photo_referrer).
//
// ⚠️ A escrita é EXCLUSIVA do Admin SDK (firestore.rules nega escrita do cliente): se o
// cliente pudesse escrever, um bug de render voltaria a virar tempestade de chamadas pagas.
// ⚠️ TTL de 7 dias (decisão do dono, 06/ago): renova a foto 1×/semana por local. Com os 2
// locais da base isso dá ~8 chamadas/MÊS contra as 65 mil de antes — o custo é ruído e a
// foto nunca fica velha. O TTL também evita tratar o conteúdo do Places como cópia
// permanente nossa. Quem paga a renovação é o 1º acesso depois de vencida, nunca o render.
const PLACES_SERVER_KEY = defineSecret("PLACES_SERVER_KEY");
const _VP_TTL_MS = 7 * 24 * 3600 * 1000;
// Tamanhos tentados em ordem: o maior render é o hero do Modo TV (1200×600). O doc do
// Firestore tem teto de 1 MiB e base64 infla ~33%, então caímos de largura até caber com
// folga — foto menor é melhor que doc rejeitado.
const _VP_WIDTHS = [1200, 900, 700];
const _VP_MAX_BYTES = 650 * 1024;

async function _fetchPlacePhotoDataUrl(placeId, key) {
  const det = await fetch(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?fields=photos&key=${key}`
  );
  if (!det.ok) throw new Error(`places details HTTP ${det.status}`);
  const dj = await det.json();
  const photo = (dj.photos || [])[0];
  if (!photo || !photo.name) return null;           // local sem foto — não é erro
  for (const w of _VP_WIDTHS) {
    const med = await fetch(
      `https://places.googleapis.com/v1/${photo.name}/media` +
      `?maxWidthPx=${w}&maxHeightPx=${Math.round(w / 2)}&skipHttpRedirect=true&key=${key}`
    );
    if (!med.ok) throw new Error(`places media HTTP ${med.status}`);
    const mj = await med.json();
    if (!mj.photoUri) throw new Error("sem photoUri");
    // O download do photoUri é servido pelo googleusercontent e NÃO é cobrado de novo.
    const img = await fetch(mj.photoUri);
    if (!img.ok) throw new Error(`download HTTP ${img.status}`);
    const buf = Buffer.from(await img.arrayBuffer());
    if (buf.length <= _VP_MAX_BYTES) {
      return {
        dataUrl: "data:image/jpeg;base64," + buf.toString("base64"),
        bytes: buf.length,
        width: w,
        photoName: photo.name,
        // Atribuição do Places — quem tirou a foto. Guardada junto pra a tela poder creditar.
        attributions: Array.isArray(photo.authorAttributions)
          ? photo.authorAttributions.map((a) => String(a.displayName || "")).filter(Boolean)
          : [],
      };
    }
  }
  return null;                                       // não coube em nenhuma largura
}

exports.cacheVenuePhoto = onCall(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 60, cors: APP_ORIGINS, secrets: [PLACES_SERVER_KEY] },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const placeId = String((request.data && request.data.placeId) || "").trim();
    // placeId do Google é opaco mas tem alfabeto conhecido — barra lixo antes de gastar chamada.
    if (!placeId || !/^[A-Za-z0-9_-]{6,255}$/.test(placeId)) {
      throw new HttpsError("invalid-argument", "placeId inválido");
    }

    const db = admin.firestore();
    const ref = db.collection("venuePhotos").doc(placeId);
    const snap = await ref.get();
    const cur = snap.exists ? snap.data() : null;
    const at = cur && cur.at ? Number(cur.at) : 0;
    if (cur && (cur.dataUrl || cur.semFoto) && (Date.now() - at) < _VP_TTL_MS) {
      return { ok: true, cached: true, semFoto: !!cur.semFoto };
    }

    let foto = null;
    try {
      foto = await _fetchPlacePhotoDataUrl(placeId, PLACES_SERVER_KEY.value());
    } catch (e) {
      console.error(`[cacheVenuePhoto] ${placeId} falhou: ${e && e.message}`);
      // Falha de rede/cota NÃO pode virar re-tentativa infinita do cliente: se já existe
      // versão antiga, ela continua valendo (melhor foto velha que tempestade de chamadas).
      if (cur && cur.dataUrl) return { ok: true, cached: true, stale: true };
      throw new HttpsError("unavailable", "não foi possível obter a foto agora");
    }

    if (!foto) {
      // Marca "este local não tem foto" para o cliente parar de pedir — o TTL faz reavaliar
      // daqui a 30 dias, caso o local ganhe foto depois.
      await ref.set({ semFoto: true, at: Date.now(), placeId }, { merge: true });
      return { ok: true, semFoto: true };
    }

    await ref.set({
      placeId,
      dataUrl: foto.dataUrl,
      bytes: foto.bytes,
      width: foto.width,
      photoName: foto.photoName,
      attributions: foto.attributions,
      semFoto: false,
      at: Date.now(),
    }, { merge: true });
    console.log(`[cacheVenuePhoto] ${placeId} gravado: ${foto.bytes} bytes @${foto.width}px`);
    return { ok: true, gravado: true, bytes: foto.bytes };
  }
);

// ─── purgeTournamentCopies (12/ago/2026 · CF-only) ────────────────────────────────────────────
// APAGAR UM TORNEIO APAGA AS CÓPIAS DELE NAS PESSOAS.
// Ordem do dono (12/ago/2026): _"um dia posso resolver apagá-lo e daí ele deve sumir de
// todos os dados dos que participaram."_
//
// MEDIDO ANTES DE ESCREVER: `FirestoreDB.deleteTournament` (js/firebase-db.js) limpa
// `results`, `letzplayScans`, `discoveryFeed/{tid}` e o doc do torneio — e NÃO limpa
// `users/{uid}/matchHistory`, que é a CÓPIA DESNORMALIZADA gravada por participante no
// lançamento do placar. O efeito era o oposto do pedido, e assimétrico: some da ficha dos
// OUTROS (que leem `collectionGroup('results')`, apagado) e FICA na ficha da PRÓPRIA
// pessoa (que lê o próprio matchHistory, intocado).
//
// POR QUE CF: `firestore.rules` só deixa o dono escrever no próprio matchHistory — o
// organizador que aperta Apagar não alcança os outros 121 inscritos. A regra está certa;
// quem limpa tem que ser o Admin SDK. E, como é gatilho, vale pra QUALQUER cliente,
// inclusive o app NATIVO publicado, que não tem auto-update.
//
// DE BRINDE, o segundo órfão: `tournaments/{tid}/participants` (o espelho do roster) também
// ficava pendurado — e não dava pra resolver no cliente, porque não existe regra pra essa
// subcoleção e o Firestore nega por omissão (achado da 1.7.97). Mesma classe dos 151
// `results` órfãos da 1.6.78.
//
// Deploy: scripts/deploy-functions.sh main   (NUNCA `firebase deploy --only functions` puro)
const _purge = require("./tournament-purge-core");
exports.purgeTournamentCopies = onDocumentDeleted(
  { document: "tournaments/{tid}", region: "us-central1", memory: "256MiB", timeoutSeconds: 540 },
  async (event) => {
    const tid = event.params.tid;
    // Handle PRÓPRIO: o `const db` do módulo é declarado abaixo e `const` fica em zona
    // morta temporal — foi exatamente assim que o espelho do roster nasceu mudo (1.7.99).
    const _db = admin.firestore();
    const t = (event.data && typeof event.data.data === "function" ? event.data.data() : null) || null;
    const conta = {};

    /* ── (0) O LOG DA EXCLUSÃO — ordem do dono (04/set/2026) ────────────────────────────
     * _"o histórico/log do torneio deveria ter isso. torneio apagado em tal data e hora"_.
     *
     * ⭐ NÃO É LÁPIDE, e a diferença é o que o dono recusou: lápide é um documento POR
     * DEFUNTO que o app CONSULTA antes de escrever — é isso que vira cemitério. Esta linha
     * ninguém consulta pra decidir nada; se ela sumir amanhã, o comportamento do app não
     * muda em nada. Quem impede a volta é o `allow create` das rules, FECHADO ao cliente
     * (`if false`) — que não guarda e não pergunta nada sobre os mortos.
     * Ela existe porque em 04/set o dono perguntou "cadê aquele torneio?" e a resposta
     * custou três medições forenses no `createTime` do servidor.
     *
     * ⛔ Escreve DEPOIS de nada e ANTES de tudo, e NUNCA derruba a limpeza: um log que
     * falha não pode impedir as cópias de serem apagadas. */
    try {
      await _db.collection("tournamentDeletions").add({
        tournamentId: tid,
        nome: (t && t.name) || null,
        organizador: (t && t.organizerName) || null,   // ⛔ sem e-mail (LGPD, 25/set/2026)
        creatorUid: (t && t.creatorUid) || null,
        status: (t && t.status) || null,
        criadoEm: (t && t.createdAt) || null,
        inscritos: t && Array.isArray(t.participants) ? t.participants.length : null,
        apagadoEm: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (e) {
      console.error(`[purgeTournamentCopies] log da exclusão falhou em ${tid}:`, e && e.message);
    }

    // Apaga um punhado de refs em lotes de 400 (o teto do batch é 500).
    const apagarRefs = async (refs, rotulo) => {
      let n = 0;
      for (const lote of _purge.emLotes(refs, 400)) {
        const batch = _db.batch();
        lote.forEach((r) => batch.delete(r));
        try { await batch.commit(); n += lote.length; }
        catch (e) { console.error(`[purgeTournamentCopies] ${rotulo} falhou em ${tid}:`, e && e.message); }
      }
      if (n) conta[rotulo] = (conta[rotulo] || 0) + n;
      return n;
    };

    // ── (1) CÓPIAS NAS PESSOAS ────────────────────────────────────────────────
    // matchHistory tem id DETERMINÍSTICO (`t_<tid>_<matchId>`), então a rota por
    // REFERÊNCIA funciona sem consulta e sem índice. A VARREDURA vem por cima porque
    // alcança quem a referência não vê — o caso real é quem levou W.O. e foi
    // SUBSTITUÍDO: sumiu do elenco e dos slots, mas o registro do jogo que jogou ficou
    // com ele. `notifications` não tem id derivável e depende só da varredura.
    const planoA = _purge.planPurgePorReferencia(tid, t);
    for (const sub of _purge.USER_SUBCOLLECTIONS_BY_TOURNAMENT) {
      const achados = [];
      try {
        const snap = await _db.collectionGroup(sub).where("tournamentId", "==", tid).get();
        snap.forEach((d) => {
          const dono = d.ref.parent.parent;                   // users/{uid}/<sub>/{id}
          if (dono && dono.id) achados.push({ uid: dono.id, recordId: d.id });
        });
      } catch (e) {
        console.error(`[purgeTournamentCopies] varredura de ${sub} falhou em ${tid}:`, e && e.message);
      }
      // A referência direta só vale pra matchHistory — é a única com id determinístico.
      const base = (sub === "matchHistory") ? planoA : { refs: [] };
      const plano = _purge.unirPlanos(base, achados);
      await apagarRefs(
        plano.refs.map((r) => _db.collection("users").doc(r.uid).collection(sub).doc(r.recordId)),
        sub
      );
    }

    // ── (2) COLEÇÕES DE TOPO que apontam pro torneio (planos de presença) ────
    for (const col of _purge.TOPLEVEL_COLLECTIONS_BY_TOURNAMENT) {
      try {
        const snap = await _db.collection(col).where("tournamentId", "==", tid).get();
        await apagarRefs(snap.docs.map((d) => d.ref), col);
      } catch (e) {
        console.error(`[purgeTournamentCopies] ${col} falhou em ${tid}:`, e && e.message);
      }
    }

    // Recibos de importação contêm nomes revisados. Apagar só o documento-pai
    // deixaria blocks/{index} órfão; recursiveDelete remove ambos.
    try {
      const imports = await _db.collection("tournamentImports").where("tournamentId", "==", tid).get();
      for (const imported of imports.docs) await _db.recursiveDelete(imported.ref);
      if (imports.size) conta.tournamentImports = imports.size;
    } catch (e) {
      console.error(`[purgeTournamentCopies] tournamentImports falhou em ${tid}:`, e && e.message);
    }

    // ── (3) FILA DE E-MAIL — não tem tournamentId, só a URL ─────────────────
    // Coleção transitória e pequena (o flush a drena): varrer inteira sai mais barato
    // que manter índice. Sem isto, e-mail de um torneio apagado ainda sairia com link morto.
    try {
      const snap = await _db.collection("notif_email_queue").get();
      const ids = _purge.filaDoTorneio(tid, snap.docs.map((d) => ({ id: d.id, tournamentUrl: (d.data() || {}).tournamentUrl })));
      await apagarRefs(ids.map((id) => _db.collection("notif_email_queue").doc(id)), "notif_email_queue");
    } catch (e) {
      console.error(`[purgeTournamentCopies] fila de e-mail falhou em ${tid}:`, e && e.message);
    }

    // ── (4) SUBCOLEÇÕES DO TORNEIO — ENUMERADAS, nunca listadas à mão ───────
    // O Firestore não apaga subcoleção junto com o pai, e o cliente só alcança as que
    // têm regra. A lista à mão dele já deixou passar DUAS (`participants` e
    // `communications`), ambas descobertas medindo o banco. Enumerar mata a classe:
    // subcoleção nova nasce coberta. Funciona com o doc PAI já apagado — a subcoleção
    // existe de forma independente dele.
    try {
      const subs = await _db.collection("tournaments").doc(tid).listCollections();
      for (const col of subs) {
        for (let volta = 0; volta < 50; volta++) {            // teto de segurança (20 mil docs)
          const snap = await col.limit(400).get();
          if (snap.empty) break;
          const batch = _db.batch();
          snap.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          conta["sub:" + col.id] = (conta["sub:" + col.id] || 0) + snap.size;
          if (snap.size < 400) break;
        }
      }
    } catch (e) {
      console.error(`[purgeTournamentCopies] subcoleções falharam em ${tid}:`, e && e.message);
    }

    /* ── (5) o doc de índice do feed ─────────────────────────────────────────
     * ⛔ ESTE PASSO ERA O ÚNICO MUDO DOS CINCO. Era `catch (e) {}`: não registrava o erro
     * e não entrava no `conta`, então o resumo do log não dizia UMA PALAVRA sobre o feed.
     * Hoje ele não falha; no dia em que falhar, o torneio some de todo lugar MENOS da
     * descoberta — e ninguém fica sabendo, porque o log diz exatamente o mesmo nos dois
     * casos. Os outros quatro passos já registravam e contavam; este virou irmão deles.
     * ⚠️ `delete()` num doc inexistente NÃO falha no Firestore, então "apagado" aqui quer
     * dizer "a exclusão foi aceita", não "havia algo lá". A informação que importa é a
     * outra: se FALHOU, o resumo grita. [[feedback_a_defesa_vaza_pela_borda]] */
    try {
      await _db.collection("discoveryFeed").doc(tid).delete();
      conta.discoveryFeed = "apagado";
    } catch (e) {
      conta.discoveryFeed = "FALHOU";
      console.error(`[purgeTournamentCopies] discoveryFeed falhou em ${tid}:`, e && e.message);
    }

    const resumo = Object.keys(conta).map((k) => `${k}=${conta[k]}`).join(" · ") || "nada a apagar";
    console.log(`[purgeTournamentCopies] ${tid} → ${resumo}`);
  }
);

// ─── getTournamentRosterContacts (etapa 7) ────────────────────────────────────
// A organização pode ver SOMENTE os dados de contato necessários do SEU elenco.
// A autorização não vem do botão que a tela decidiu mostrar: ela é refeita aqui,
// contra o torneio hidratado, antes de qualquer perfil ser lido.
exports.getTournamentRosterContacts = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");

    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId é obrigatório");

    const db = admin.firestore();
    const tournament = await _lerTorneioComElenco(db, tournamentId);
    if (!tournament) throw new HttpsError("not-found", "Torneio não encontrado");
    if (!_testMode.canAccess(tournament, callerUid)) throw new HttpsError("not-found", "Torneio não encontrado");
    if (!_isTournamentOrgCaller(tournament, callerUid)) {
      throw new HttpsError("permission-denied", "Só a organização pode consultar o contato do elenco");
    }

    const elenco = _tournamentContacts.uidsDoElenco(tournament);
    const elegiveis = new Set(elenco);
    const requested = Array.isArray(data.uids) ? data.uids.map((uid) => String(uid || '').trim()) : elenco;
    const uids = [];
    const seen = new Set();
    requested.forEach((uid) => {
      if (uid && elegiveis.has(uid) && !seen.has(uid)) { seen.add(uid); uids.push(uid); }
    });

    const contacts = {};
    // getAll em lotes limita a leitura e evita que um torneio grande exceda o
    // tamanho de uma chamada. Cada resposta passa pela allowlist do módulo puro.
    for (let i = 0; i < uids.length; i += 250) {
      const refs = uids.slice(i, i + 250).map((uid) => db.collection("users").doc(uid));
      const docs = refs.length ? await db.getAll(...refs) : [];
      docs.forEach((snap) => {
        if (!snap.exists) return;
        const profile = snap.data() || {};
        if (profile.mergedInto) return;
        contacts[snap.id] = _tournamentContacts.contatoDoPerfil(profile);
      });
    }
    return { contacts, count: Object.keys(contacts).length };
  }
);


// ═══ DUPLICATA NO ELENCO — O ORGANIZADOR PASSA A VER (leva 1 da reforma) ═══════════
//
// ⛔ O DEFEITO. A detecção de conta duplicada já existe, já roda no cadastro e já pergunta
// à própria pessoa. Mas `dupSuspect` só é lido em tela de ATLETA. Quem tem as duas
// inscrições lado a lado — o organizador — NUNCA era avisado. É por isso que a mesclagem
// falhou em todos os incidentes.
//
// ⛔ ISTO É SÓ LEITURA. Não funde, não pede fusão, não devolve uid, e-mail ou telefone.
// "Pedir a união" é leva própria: exige revalidação por uid, par derivado no servidor e
// registro auditável — o organizador não pode disparar prova em nome de terceiro.

const _dupRoster = require("./duplicate-roster-core");
const DUP_CURSOR_SECRET = defineSecret("DUP_CURSOR_SECRET");

// Tetos de servidor. Valores de PARTIDA, ancorados no maior torneio real conhecido (a
// Confra, com 111 inscritos). Cada fronteira é travada em teste.
const DUP_MAX_UIDS = 300;
const DUP_MAX_PARES = 45000;
const DUP_MAX_TOKENS_RAROS = 150;
const DUP_MAX_DISMISSAL_TARGETS = 600;
const DUP_POOL = 8;                    // pool das count() de token
const DUP_POOL_VIVO = 8;               // pool SEPARADO das resoluções de conta viva
const DUP_PAGE_PADRAO = 50;
const DUP_PAGE_TETO = 200;

// Executa `tarefas` com no máximo `limite` em voo. Falha de qualquer uma FALHA tudo:
// rebaixar credencial em silêncio entregaria ao organizador um par mais fraco do que ele é.
async function _emLotesConcorrentes(itens, limite, fn) {
  const saida = new Array(itens.length);
  let i = 0;
  const trabalhadores = new Array(Math.min(limite, itens.length)).fill(0).map(async () => {
    while (i < itens.length) {
      const meu = i++;
      saida[meu] = await fn(itens[meu], meu);
    }
  });
  await Promise.all(trabalhadores);
  return saida;
}

function _hmac(segredo, texto) {
  return require("crypto").createHmac("sha256", segredo).update(String(texto)).digest("hex");
}

/* ⛔ LEITURA DO ELENCO **LIMITADA**, e não `splitParts.hidratar`.
 * `hidratar` faz `col.get()` SEM `limit()`: um elenco legado enorme consumiria leituras,
 * memória e os 30 s ANTES de o teto ser consultado, e o `resource-exhausted` chegaria
 * tarde demais para proteger. Aqui a consulta para no primeiro registro acima do teto. */
async function _lerElencoLimitado(db, tournamentId, teto) {
  const ref = db.collection("tournaments").doc(tournamentId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const data = snap.data() || {};
  const divididas = _splitParts.partesDivididas(data);
  if (divididas.indexOf("participants") === -1) {
    if ((data.participants || []).length > teto) {
      throw new HttpsError("resource-exhausted", "Elenco grande demais para a análise de duplicata");
    }
    return data;
  }
  const col = ref.collection(_tSplitFn.colecaoDaParte("participants"));
  const parcial = await col.limit(teto + 1).get();
  if (parcial.size > teto) {
    throw new HttpsError("resource-exhausted", "Elenco grande demais para a análise de duplicata");
  }
  const montado = _tSplitFn.remontar({ config: { participants: [] }, participants: parcial.docs.map((d) => d.data()) });
  if (!montado) throw new HttpsError("internal", "remontar do elenco falhou");
  data.participants = montado.participants || [];
  return data;   // ⛔ NÃO chamar hidratar depois: desfaria o limite que acabou de valer.
}

exports.getTournamentDuplicateAccounts = onCall(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 60, cors: APP_ORIGINS, secrets: [DUP_CURSOR_SECRET] },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId é obrigatório");
    const pageSize = Math.min(DUP_PAGE_TETO, Math.max(1, parseInt(data.pageSize, 10) || DUP_PAGE_PADRAO));

    // ⛔ Segredo SEM fallback: assinar com valor padrão é NÃO assinar.
    const segredo = DUP_CURSOR_SECRET.value();
    if (!segredo) throw new HttpsError("failed-precondition", "segredo do cursor não provisionado");

    const db = admin.firestore();

    // ── (a) PRÉ-AUTORIZAÇÃO no documento cru ────────────────────────────────────────
    // Barra a leitura pesada de quem não tem nada a ver com o torneio. Autorizar só DEPOIS
    // de hidratar deixaria qualquer autenticado provocar a leitura da subcoleção inteira.
    const cru = await db.collection("tournaments").doc(tournamentId).get();
    if (!cru.exists) throw new HttpsError("not-found", "Torneio não encontrado");
    if (!_isTournamentOrgCaller(cru.data() || {}, callerUid)) {
      throw new HttpsError("permission-denied", "Só a organização do torneio pode ver esta análise");
    }

    // ── (b) elenco, por leitura LIMITADA ────────────────────────────────────────────
    const t = await _lerElencoLimitado(db, tournamentId, DUP_MAX_UIDS);
    if (!t) throw new HttpsError("not-found", "Torneio não encontrado");

    // ── (c) RE-AUTORIZAÇÃO: co-org removido durante a hidratação não passa ───────────
    if (!_isTournamentOrgCaller(t, callerUid)) {
      throw new HttpsError("permission-denied", "Só a organização do torneio pode ver esta análise");
    }

    // ── elenco INSCRITO canônico ────────────────────────────────────────────────────
    // A análise é de "contas duplicadas entre os inscritos". Fila de espera, espelhos
    // de Rei/Rainha e vagas operacionais NÃO são inscrição adicional: misturá-los aqui
    // inflou o aviso para 144 num torneio que tem 96 pessoas no elenco principal.
    const entradas = [].concat(t.participants || []);
    const elenco = _dupRoster.montarElenco(entradas);
    if (elenco.uids.length > DUP_MAX_UIDS) {
      throw new HttpsError("resource-exhausted", "Elenco grande demais para a análise de duplicata");
    }
    const paresPrevistos = (elenco.uids.length * (elenco.uids.length - 1)) / 2;
    if (paresPrevistos > DUP_MAX_PARES) {
      throw new HttpsError("resource-exhausted", "Elenco grande demais para a análise de duplicata");
    }
    let unmeasuredCount = elenco.unmeasuredCount;

    // ── conta VIVA, em modo ESTRITO, e deduplicação pelo uid CANÔNICO ────────────────
    // ⛔ Lápide não se descarta: `mergedInto` APONTA para a conta viva. E sem deduplicar
    // depois de resolver, uid antigo e sobrevivente no mesmo elenco virariam um "par" que
    // é a mesma conta.
    const resolvidos = await _emLotesConcorrentes(elenco.uids, DUP_POOL_VIVO, async (uid) => {
      return await _userVivo.uidVivo(db, uid, { strict: true });   // erro de leitura SOBE
    });
    const canonicos = [];
    const vistosCanon = new Set();
    resolvidos.forEach((uid) => {
      if (!uid) { unmeasuredCount++; return; }        // ausente, ciclo ou corrente quebrada
      if (vistosCanon.has(uid)) return;
      vistosCanon.add(uid);
      canonicos.push(uid);
    });

    // ── perfis (lotes de 250) ───────────────────────────────────────────────────────
    const perfis = new Map();
    for (let i = 0; i < canonicos.length; i += 250) {
      const refs = canonicos.slice(i, i + 250).map((uid) => db.collection("users").doc(uid));
      const docs = refs.length ? await db.getAll(...refs) : [];
      docs.forEach((snap) => { if (snap.exists) perfis.set(snap.id, snap.data() || {}); });
    }

    // ── Auth (lotes de 100 — teto da biblioteca; a ordem NÃO é preservada) ───────────
    const auths = new Map();
    for (let i = 0; i < canonicos.length; i += 100) {
      const ids = canonicos.slice(i, i + 100).map((uid) => ({ uid: uid }));
      if (!ids.length) continue;
      const r = await admin.auth().getUsers(ids);   // falha de lote ABORTA (não rebaixa)
      (r.users || []).forEach((u) => { if (u && u.uid) auths.set(u.uid, u); });
    }

    // ── adaptador: CREDENCIAL vem do Auth, nunca do texto do perfil ─────────────────
    const pessoas = [];
    canonicos.forEach((uid) => {
      const perfil = perfis.get(uid);
      if (!perfil) { unmeasuredCount++; return; }
      const auth = auths.get(uid) || null;
      const telPerfil = _dupPerson.normalizarTelefone(perfil.phone || "");
      const telAuth = auth ? _dupPerson.normalizarTelefone(auth.phoneNumber || "") : "";
      // ⛔ `isIdentityPhone()` NÃO serve aqui: ela aceita qualquer número com 8 dígitos cuja
      // procedência não seja `organizer` — prova boa para PINTAR, fraca demais para decidir
      // credencial. A prova é o número BATER com o do Auth daquela conta.
      const telefoneProvado = !!(telPerfil && telAuth && telPerfil === telAuth);
      // ⛔ E-mail só de `UserRecord.email` VERIFICADO. `linkedEmails` cru viraria motivo
      // `email` com força de credencial sem checagem nenhuma.
      const email = (auth && auth.emailVerified && auth.email) ? auth.email : "";
      pessoas.push({
        uid: uid,
        nome: perfil.displayName || "",
        telefone: perfil.phone || "",
        telefoneProvado: telefoneProvado,
        email: email,
        letzplayHandle: perfil.letzplayHandle || "",
        // ⛔ A PISTA exibível é SÓ a credencial validada — nunca o número digitado pelo
        // organizador, que o comparador ainda usa como reforço de nome mas que ninguém
        // confirmou. E os controles "Divulgar" do perfil valem aqui como valem no resto do
        // app, inclusive para o organizador.
        telefoneCredencial: telefoneProvado ? (perfil.phone || "") : "",
        podeDivulgarTelefone: perfil.omitPhone !== true,
        podeDivulgarEmail: perfil.omitEmail !== true,
        perfil: perfil,
      });
    });

    // ── raridade de token: teto + pool ──────────────────────────────────────────────
    const tokensRaros = new Set();
    pessoas.forEach((p) => {
      const tk = _dupPerson.tokensNome(p.nome || "");
      if (tk.length === 1) tokensRaros.add(tk[0]);
    });
    if (tokensRaros.size > DUP_MAX_TOKENS_RAROS) {
      throw new HttpsError("resource-exhausted", "Elenco com nomes demais para a análise de duplicata");
    }
    const freqTokens = {};
    const listaTokens = Array.from(tokensRaros);
    const contagens = await _emLotesConcorrentes(listaTokens, DUP_POOL, async (tk) => {
      // user-vivo:isento — CONTAGEM de raridade, devolve número, nunca uid.
      const c = await db.collection("users").where("displayName_tokens", "array-contains", tk).count().get();
      return c.data().count;
    });
    listaTokens.forEach((tk, idx) => { freqTokens[tk] = contagens[idx]; });

    // ── dispensas: coletar CRU, deduplicar, conferir teto, SÓ ENTÃO resolver ────────
    // ⛔ O alvo da dispensa também envelhece: ele guarda o uid de QUANDO a negativa foi
    // dada. Se aquela conta fundiu depois, comparar o uid cru com o canônico não casa e a
    // dispensa DESAPARECE — o organizador veria como caso novo algo que a pessoa já negou.
    const alvosCrus = new Map();   // uid cru → maior data válida
    pessoas.forEach((p) => {
      const perfil = p.perfil || {};
      (Array.isArray(perfil.dupDismissed) ? perfil.dupDismissed : []).forEach((uid) => {
        if (uid && !alvosCrus.has(uid)) alvosCrus.set(uid, null);
      });
      (Array.isArray(perfil.dupDismissedInfo) ? perfil.dupDismissedInfo : []).forEach((r) => {
        if (!r || !r.uid) return;
        const t0 = Date.parse(r.at || "");
        const atual = alvosCrus.get(r.uid);
        if (!alvosCrus.has(r.uid) || (!isNaN(t0) && (atual === null || t0 > atual))) {
          alvosCrus.set(r.uid, isNaN(t0) ? (atual === undefined ? null : atual) : t0);
        }
      });
    });
    if (alvosCrus.size > DUP_MAX_DISMISSAL_TARGETS) {
      throw new HttpsError("resource-exhausted", "Dispensas demais para a análise de duplicata");
    }
    const listaAlvos = Array.from(alvosCrus.keys());
    const alvosVivos = await _emLotesConcorrentes(listaAlvos, DUP_POOL_VIVO, async (uid) => {
      return await _userVivo.uidVivo(db, uid, { strict: true });
    });
    const canonDoAlvo = new Map();
    listaAlvos.forEach((cru0, idx) => { if (alvosVivos[idx]) canonDoAlvo.set(cru0, alvosVivos[idx]); });
    // Reescreve as dispensas de cada perfil para o uid CANÔNICO, antes da comparação.
    pessoas.forEach((p) => {
      const perfil = p.perfil || {};
      const legado = (Array.isArray(perfil.dupDismissed) ? perfil.dupDismissed : [])
        .map((uid) => canonDoAlvo.get(uid) || uid);
      const info = (Array.isArray(perfil.dupDismissedInfo) ? perfil.dupDismissedInfo : [])
        .map((r) => (r && r.uid) ? Object.assign({}, r, { uid: canonDoAlvo.get(r.uid) || r.uid }) : r);
      p.perfil = Object.assign({}, perfil, { dupDismissed: legado, dupDismissedInfo: info });
    });

    // ── enumeração ──────────────────────────────────────────────────────────────────
    const todos = _dupRoster.enumerarPares({ pessoas: pessoas, freqTokens: freqTokens });

    // ── ordenação por chave HMAC (não reversível a uid) e paginação assinada ─────────
    const comChave = todos.map((par, idx) => Object.assign({}, par, {
      _chave: _hmac(segredo, tournamentId + "|" + idx + "|" + par.nomes.join("|") + "|" + par.motivo),
    }));
    comChave.sort((a, b) => a._chave < b._chave ? -1 : (a._chave > b._chave ? 1 : 0));

    // Fingerprint dos INSUMOS EFETIVOS — não só do elenco. Perfil, credencial do Auth,
    // dispensa e `freqTokens` mudam SEM a inscrição mudar, e um par novo poderia nascer
    // antes da chave do cursor e ser pulado na página seguinte.
    const insumos = JSON.stringify({
      elenco: canonicos.slice().sort(),
      perfis: canonicos.slice().sort().map((uid) => {
        const p = perfis.get(uid) || {};
        return [uid, p.displayName || "", p.phone || "", p.letzplayHandle || ""];
      }),
      auth: canonicos.slice().sort().map((uid) => {
        const a = auths.get(uid);
        return [uid, a ? (a.phoneNumber || "") : "", a ? ((a.emailVerified && a.email) || "") : ""];
      }),
      dispensas: Array.from(alvosCrus.entries()).sort(),
      canon: Array.from(canonDoAlvo.entries()).sort(),
      freq: Object.keys(freqTokens).sort().map((k) => [k, freqTokens[k]]),
    });
    const fingerprint = _hmac(segredo, insumos);

    let inicio = 0;
    if (data.cursor) {
      let c = null;
      try { c = JSON.parse(Buffer.from(String(data.cursor), "base64").toString("utf8")); } catch (e) { c = null; }
      const assinaturaOk = c && c.sig === _hmac(segredo, [c.t, c.k, c.f].join("|"));
      if (!assinaturaOk || c.t !== tournamentId || c.f !== fingerprint) {
        // ⚠️ `failed-precondition` é o código que a tela trata como REINICIAR — nunca como
        // erro genérico e nunca como lista vazia.
        throw new HttpsError("failed-precondition", "A análise mudou; recomece a listagem");
      }
      inicio = comChave.findIndex((p) => p._chave > c.k);
      if (inicio < 0) inicio = comChave.length;
    }

    const pagina = comChave.slice(inicio, inicio + pageSize);
    const ultima = pagina.length ? pagina[pagina.length - 1]._chave : null;
    const temMais = inicio + pagina.length < comChave.length;
    const nextCursor = (temMais && ultima)
      ? Buffer.from(JSON.stringify({
          t: tournamentId, k: ultima, f: fingerprint,
          sig: _hmac(segredo, [tournamentId, ultima, fingerprint].join("|")),
        })).toString("base64")
      : null;

    // ── (d) AUTORIZAÇÃO FINAL: revogação DURANTE a análise não passa ────────────────
    const conferir = await db.collection("tournaments").doc(tournamentId).get();
    if (!conferir.exists || !_isTournamentOrgCaller(conferir.data() || {}, callerUid)) {
      throw new HttpsError("permission-denied", "Só a organização do torneio pode ver esta análise");
    }

    return {
      pairs: pagina.map((p) => ({
        nomes: p.nomes, motivo: p.motivo, semelhanca: p.semelhanca, forca: p.forca,
        emailMascarado: p.emailMascarado, telefoneMascarado: p.telefoneMascarado,
        dispensado: p.dispensado, dismissedAt: p.dismissedAt,
      })),
      nextCursor: nextCursor,
      unmeasuredCount: unmeasuredCount,
    };
  }
);

// ─── getTournamentParticipantContact (etapa 7) ─────────────────────────────
// Contato contextual para o botão de falar com organizador/jogador. Diferente
// do elenco completo acima, esta porta devolve UM alvo e prova que o solicitante
// pertence ao torneio ou que o alvo é da organização do torneio público.
exports.getTournamentParticipantContact = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const targetUid = String(data.uid || "").trim();
    if (!tournamentId || !targetUid) {
      throw new HttpsError("invalid-argument", "tournamentId e uid são obrigatórios");
    }

    const db = admin.firestore();
    const tournament = await _lerTorneioComElenco(db, tournamentId);
    if (!tournament) throw new HttpsError("not-found", "Torneio não encontrado");
    const isOrganizer = _isTournamentOrgCaller(tournament, callerUid);
    if (!_tournamentContacts.podeVerContatoDoTorneio(tournament, callerUid, targetUid, isOrganizer)) {
      throw new HttpsError("permission-denied", "Contato indisponível neste torneio");
    }

    const snap = await db.collection("users").doc(targetUid).get();
    if (!snap.exists || (snap.data() || {}).mergedInto) {
      throw new HttpsError("not-found", "Contato não encontrado");
    }
    const perfilAlvo = snap.data() || {};
    const contact = _tournamentContacts.contatoDoPerfil(perfilAlvo);
    /* ⛔ LGPD: o e-mail sai daqui, e SÓ para o elenco (ver tournament-contact-core.js). Não é
     * campo do contato comum — `contatoDoPerfil` não o inclui de propósito. */
    if (_tournamentContacts.emailDaOrganizacaoVisivel(tournament, callerUid, targetUid)) {
      const email = _tournamentContacts.emailDoPerfil(perfilAlvo);
      if (email) {
        contact.organizerEmail = email;
        /* ⛔⛔ E TAMBÉM SOB O NOME QUE O APP INSTALADO LÊ (25/set/2026).
         * MEDIDO no pacote embarcado (2.3.92, 18 versões atrás): ele monta o contato do organizador
         * a partir de `profile.email`, e só cai para o campo do documento quando aquele vem vazio.
         * ⇒ Devolvendo aqui, apagar `organizerEmail` do documento público NÃO tira o canal de e-mail
         * de ninguém — nem de quem não atualizou o app. É o que destrava a Parte 2 da LGPD sem
         * depender de uma nativa nova.
         * ⭐ Correção de uma medição minha que respondia a pergunta errada: eu havia contado quantos
         * organizadores ficariam sem canal SUPONDO que a porta não entregava e-mail — e a porta é
         * nossa, entregar era uma linha.
         * ⛔ A RÉGUA NÃO AFROUXA: é o MESMO `emailDaOrganizacaoVisivel` acima, então só o elenco
         * recebe. O que muda é o nome do campo, não quem tem direito a ele. */
        contact.email = email;
      }
    }
    return { uid: targetUid, contact };
  }
);

// ─── getTournamentEnrollmentProfiles (etapa 7) ─────────────────────────────
// A análise de inscritos precisa de alguns atributos de perfil para calcular
// gênero, idade e habilidade. O navegador não recebe a ficha privada nem pode
// pesquisar `users`: a callable confere que quem pediu organiza o torneio e que
// CADA linha solicitada pertence ao elenco hidratado deste torneio.
exports.getTournamentEnrollmentProfiles = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const requested = Array.isArray(data.rows) ? data.rows.slice(0, 500) : [];
    if (!tournamentId) throw new HttpsError("invalid-argument", "tournamentId é obrigatório");
    if (!requested.length) return { rows: [] };

    const db = admin.firestore();
    const sandbox = data.sandbox === true;
    const tournamentRef = db.collection(sandbox ? "sandboxes" : "tournaments").doc(tournamentId);
    const tournamentSnap = await tournamentRef.get();
    if (sandbox) await _sandboxAutorizado(db, tournamentSnap, callerUid, (sourceRef) => sourceRef.get());
    const tournament = tournamentSnap.exists ? tournamentSnap.data() || {} : null;
    if (!tournament) throw new HttpsError("not-found", "Torneio não encontrado");
    if (!sandbox && !_isTournamentOrgCaller(tournament, callerUid)) {
      throw new HttpsError("permission-denied", "Só a organização pode analisar os inscritos");
    }

    // A Análise e Inscritos precisam autorizar perfis sobre o MESMO roster.
    // No Neon canônico `participants` é vazio e as inscrições vivem somente
    // em registrations; hidratar a coleção legada produz zero nomes/UIDs.
    let roster;
    if (tournament.canonicalRegistrationMigration && tournament.canonicalRegistrationMigration.fingerprint) {
      let migration;
      try { migration = _canonicalRegistrationBoundary.migrationOf(tournament); }
      catch (error) { throw new HttpsError("failed-precondition", error.message); }
      const registrationsSnap = await tournamentRef.collection("registrations")
        .limit(migration.expectedCount + 1).get();
      // O doc do Firestore não é obrigado a repetir seu ID. A fronteira
      // canônica precisa da identidade lógica em AMBOS os caminhos: ID físico
      // para produção; ID original para a cópia sandbox cujo fingerprint foi
      // assinado antes da clonagem. Nunca validar pelo ID técnico `sb_*`.
      const identity = Object.assign({}, tournament, {
        id: sandbox ? String(tournament.sandboxOf) : tournamentId,
      });
      try {
        roster = _canonicalRegistrationBoundary.verifiedRoster(identity,
          registrationsSnap.docs.map((doc) => doc.data() || {})).participants;
      } catch (error) { throw new HttpsError("failed-precondition", error.message); }
    } else {
      const legacy = await _splitParts.hidratar(null, tournamentRef, tournament, ["participants"]);
      roster = legacy.participants || [];
    }
    const entries = _enrollmentProfiles.entradasDoRelatorio(Object.assign({}, tournament, { participants: roster }));
    const cache = new Map();
    const resolve = async (candidate) => {
      const uid = String(candidate.uid || "").trim();
      if (!uid) return null;
      const key = "uid:" + uid;
      if (cache.has(key)) return cache.get(key);

      const found = await _userVivo.userVivo(db, uid);
      // Ambiguidade e lápide nunca viram uma pessoa no relatório.
      const answer = found && found.count === 1 && found.data && !found.data.mergedInto
        ? { uid: found.uid, profile: _enrollmentProfiles.perfilDaAnalise(found.data) }
        : null;
      cache.set(key, answer);
      return answer;
    };

    const rows = [];
    for (const raw of requested) {
      const candidate = {
        key: String(raw && raw.key != null ? raw.key : ""),
        uid: String(raw && raw.uid || "").trim(),
      };
      if (!candidate.key || !_enrollmentProfiles.pertenceAoRelatorio(entries, candidate)) continue;
      const resolved = await resolve(candidate);
      if (resolved) rows.push({ key: candidate.key, uid: resolved.uid, profile: resolved.profile });
    }
    return { rows };
  }
);

// A descoberta de pessoas não é um diretório global. A relação precisa existir
// antes de um perfil ser entregue: amizade aceita, torneio em comum, local
// preferido em comum ou amigo em comum. Nenhuma dessas relações é inscrição.
exports.listDiscoverableUsers = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Entre para descobrir pessoas");
    const db = admin.firestore();
    const ownSnap = await db.collection("users").doc(uid).get();
    if (!ownSnap.exists) return { users: [] };
    const own = ownSnap.data() || {};
    const eligible = new Set();
    const friendsSnap = await db.collection("friendAccess").doc(uid).collection("accepted").get();
    const friendUids = friendsSnap.docs.map((doc) => doc.id).filter((id) => id !== uid);
    friendUids.forEach((id) => eligible.add(id));
    const tournaments = await db.collection("tournaments").where("memberUids", "array-contains", uid).get();
    tournaments.forEach((doc) => {
      const t = doc.data() || {};
      if (_testMode.active(t)) return;
      if (t.organizerOnly === true && !_isTournamentOrgCaller(t, uid)) return;
      (Array.isArray(t.memberUids) ? t.memberUids : []).forEach((id) => {
        if (id && id !== uid) eligible.add(String(id));
      });
    });
    // A projeção de amizade é mantida pelo servidor e nunca por friends[] do cliente.
    for (let i = 0; i < friendUids.length; i += 20) {
      const groups = await Promise.all(friendUids.slice(i, i + 20).map((id) =>
        db.collection("friendAccess").doc(id).collection("accepted").get()));
      groups.forEach((snap) => snap.forEach((doc) => {
        if (doc.id !== uid) eligible.add(doc.id);
      }));
    }
    const locationKey = (value) => String(value || "").normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").split("—")[0].split(",")[0]
      .replace(/[^a-zA-Z0-9 ]/g, "").trim().toLowerCase();
    const locations = (profile) => (Array.isArray(profile.preferredLocations) ? profile.preferredLocations : [])
      .map((p) => locationKey(p && (p.label || p.name))).filter(Boolean);
    const ownLocations = new Set(locations(own));
    // Relações explícitas não podem sumir quando a base crescer além do scan
    // usado para a coincidência de local. Leia-as sempre por UID, em lotes.
    const profiles = new Map();
    const eligibleIds = Array.from(eligible);
    for (let i = 0; i < eligibleIds.length; i += 100) {
      const refs = eligibleIds.slice(i, i + 100).map((id) => db.collection("users").doc(id));
      if (refs.length) (await db.getAll(...refs)).forEach((doc) => { if (doc.exists) profiles.set(doc.id, doc); });
    }
    // Busca limitada apenas para descobrir a coincidência de local.
    if (ownLocations.size) {
      const nearby = await db.collection("users").limit(2000).get();
      nearby.forEach((doc) => {
        if (locations(doc.data() || {}).some((key) => ownLocations.has(key))) profiles.set(doc.id, doc);
      });
    }
    const users = [];
    profiles.forEach((doc) => {
      if (doc.id === uid) return;
      const p = doc.data() || {};
      if (p.mergedInto || p.acceptFriendRequests === false) return;
      const sharedLocation = ownLocations.size && locations(p).some((key) => ownLocations.has(key));
      if (!eligible.has(doc.id) && !sharedLocation) return;
      users.push({ _docId: doc.id, displayName: p.displayName || "",
        photoURL: p.photoURL || "", city: p.city || "", sharedLocation: !!sharedLocation,
        // Só a chave do local, sem endereço. A tela Pessoas usa esta mesma
        // projeção para a seção "joga nos meus locais".
        preferredLocations: locations(p).map((key) => ({ label: key })),
        preferredSports: p.preferredSports || [],
        updatedAt: p.updatedAt || "", createdAt: p.createdAt || "", lastSeenAt: p.lastSeenAt || "" });
    });
    return { users };
  }
);

// ─── getOwnEmailMergeCandidates (etapa 7) ──────────────────────────────────
// A conta recém-autenticada pode precisar encontrar uma conta anterior com o
// mesmo e-mail verificado para continuar a fusão. O token é a prova; o
// navegador não pesquisa `users` por e-mail e recebe só o bootstrap necessário.
exports.getOwnEmailMergeCandidates = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    const tokenEmail = request.auth && request.auth.token && request.auth.token.email;
    if (!callerUid || !tokenEmail || request.auth.token.email_verified !== true) {
      throw new HttpsError("unauthenticated", "É necessário entrar com e-mail verificado");
    }
    const email = String(tokenEmail).trim().toLowerCase();
    if (!email) throw new HttpsError("invalid-argument", "E-mail inválido");

    const db = admin.firestore();
    const snap = await db.collection("users").where("email_lower", "==", email).limit(5).get();
    const alive = await _userVivo.userVivo(db, snap.docs, { excludeUid: callerUid });
    const matches = (alive && Array.isArray(alive.docs) ? alive.docs : []).map((entry) => {
      const profile = entry.data || {};
      return { uid: entry.uid, profile: {
        displayName: profile.displayName || "",
        photoURL: profile.photoURL || "",
        phone: profile.phone || "",
        phoneCountry: profile.phoneCountry || "",
        acceptedTerms: profile.acceptedTerms === true,
        acceptedTermsAt: profile.acceptedTermsAt || null,
        acceptedTermsVersion: profile.acceptedTermsVersion || "",
      }};
    });
    return { matches };
  }
);

// ─── setParticipantContactPhone (v1.9.97) ─────────────────────────────────────
// CAMADA 3 da campanha de celular: o ORGANIZADOR registra o contato de um inscrito
// que o SMS não alcança.
//
// ⭐ POR QUE ISTO EXISTE, e por que NÃO é "afrouxar a verificação":
// Caso Leila Arida (20/ago/2026) — pediu o código, o Identity Toolkit devolveu 200
// (SMS entregue à operadora) e nada chegou no aparelho. Sem saída, ela ficava fora da
// campanha pra sempre. A alternativa óbvia (deixar salvar sem verificar) foi derrubada
// pelo dono com dois argumentos certos: _"e se a pessoa colocar o numero de outro?
// sequestra o numero do outro para contatos. e se errar a digitação, ninguem recebe
// nada e acha que esta tudo bem"_.
//
// O que muda aqui é a PROCEDÊNCIA. Não é um número anônimo auto-declarado: é um número
// que um organizador — que já falou com a pessoa — registrou, com o uid dele gravado no
// dado e com a pessoa NOTIFICADA de que aconteceu.
//
// AS TRAVAS (a ordem é a do que dói errar):
//   1. só organizador/co-organizador DESTE torneio (mesmo poder, cânone do projeto);
//   2. só pra quem está no elenco DESTE torneio — senão organizar um torneio viraria
//      licença pra escrever telefone no perfil de qualquer um da base;
//   3. NUNCA por cima de celular VERIFICADO — quem provou posse manda no próprio número;
//   4. nunca no PRÓPRIO perfil (burlaria a verificação pra si mesmo);
//   5. grava `phoneSource:'organizer'`, e todo caminho que usa telefone como IDENTIDADE
//      (recuperação de senha, dedup, fusão) ignora esse número — ver isIdentityPhone.
//
// Deploy: scripts/deploy-functions.sh (NUNCA firebase deploy na mão —
// [[project_autodraw_deploy_footgun]])
exports.setParticipantContactPhone = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");

    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const targetUid = String(data.uid || "").trim();
    if (!tournamentId || !targetUid) {
      throw new HttpsError("invalid-argument", "tournamentId e uid são obrigatórios");
    }

    const db = admin.firestore();
    // ⛔ ELENCO HIDRATADO, NUNCA O DOC CRU — ver _lerTorneioComElenco. Em torneio dividido
    // `participants` no documento é `[]`, e decidir "está inscrita?" contra isso recusava
    // quem estava inscrita.
    const t = await _lerTorneioComElenco(db, tournamentId);

    // O perfil do ALVO é lido antes da decisão: é ele que diz se já existe um número
    // verificado (que não pode ser sobrescrito).
    const alvoSnap = await db.collection("users").doc(targetUid).get();
    const alvo = alvoSnap.exists ? (alvoSnap.data() || {}) : null;
    if (!alvo) throw new HttpsError("not-found", "Perfil não encontrado");
    // Lápide não é pessoa: escrever telefone numa conta fundida é escrever no vazio.
    if (alvo.mergedInto) throw new HttpsError("failed-precondition", "Essa conta foi unida a outra.");

    const r = _contactPhone.computeSetContactPhone({
      tournament: t, callerUid, targetUid,
      phone: data.phone, country: data.country || "55",
      targetProfile: alvo, nowIso: new Date().toISOString(),
    });
    if (!r.ok) {
      const humano = _contactPhone.RECUSA_HUMANA[r.reason] || "Não foi possível registrar.";
      // 'sem-mudanca' não é erro do chamador — é o botão apertado duas vezes.
      if (r.reason === "sem-mudanca") return { ok: true, jaEra: true, phone: data.phone || "" };
      const code = (r.reason === "nao-e-organizador") ? "permission-denied"
        : (r.reason === "torneio-inexistente") ? "not-found" : "failed-precondition";
      throw new HttpsError(code, humano);
    }

    /* ⛔⛔ NÚMERO REPETIDO É NORMAL — NÃO SE RECUSA POR ISSO.
     *
     * Ordem do dono (13/set/2026): _"sempre pode acontecer de autenticar 1 telefone em duas
     * contas (mae e filho usando o mesmo telefone), marido e mulher"_.
     *
     * ⛔ EU TINHA POSTO AQUI UMA RECUSA quando o número já estivesse autenticado noutra conta,
     * achando que era sempre a mesma pessoa. O dado real desmentiu: Fabiana e Val são casal,
     * dividem o número e estão INSCRITOS NO MESMO TORNEIO. A recusa teria impedido o
     * organizador de registrar o contato de uma das duas — quebrando justamente o que esta
     * porta serve para fazer, que é o WhatsApp alcançar a pessoa para combinar o jogo.
     *
     * ⭐ O QUE FICA: este número é CONTATO, nunca identidade. Ele entra marcado como posto por
     * terceiro e caduca sozinho no dia em que a pessoa confirmar o próprio número por SMS.
     * Telefone repetido não une conta nenhuma, aqui nem em lugar algum.
     * [[project_celular_contato_vs_identidade]] */

    await db.collection("users").doc(targetUid).set(r.update, { merge: true });

    // A pessoa PRECISA saber. Sem este aviso, isto vira "mexeram no meu cadastro".
    // O opt-out do sininho é respeitado; o registro no perfil, não — ele é o fato.
    try {
      if (alvo.notifyPlatform !== false && t.organizerOnly !== true && !_testMode.active(t)) {
        const orgSnap = await db.collection("users").doc(callerUid).get();
        const orgNome = (orgSnap.exists && orgSnap.data() && orgSnap.data().displayName) || "O organizador";
        const aviso = _contactPhone.buildContactPhoneNotice({
          organizerName: orgNome, organizerUid: callerUid,
          tournamentName: t.name || "", phone: r.phone,
          nowIso: r.update.phoneSetAt,
        });
        // id determinístico por torneio+número: corrigir o mesmo número duas vezes não
        // enche a caixa da pessoa de avisos iguais.
        const notifId = ("contact_phone__" + tournamentId + "__" + String(r.phone).replace(/\D/g, ""))
          .replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 200);
        await db.collection("users").doc(targetUid).collection("notifications").doc(notifId).set(
          Object.assign({ tournamentId, tournamentName: t.name || "" }, aviso), { merge: true }
        );
      }
    } catch (e) {
      // Aviso é consequência, não condição: o registro já valeu. Mas fica no log —
      // silêncio aqui é o mesmo silêncio que criou o problema da Leila.
      console.error("[setParticipantContactPhone] aviso falhou:", e && e.message);
    }

    console.log("[setParticipantContactPhone]", tournamentId, callerUid, "→", targetUid,
      "(anterior:", r.anterior || "vazio", ")");
    return { ok: true, phone: r.phone, anterior: r.anterior };
  }
);

// ─── setParticipantLetzplay (2.0.50) ──────────────────────────────────────────
// Ordem do dono (24/ago/2026): _"no botao do contato que o organizador pode colocar o
// celular da pessoa, vamos permitir que ele coloque tambem o letzplay da pessoa. o
// letzplay é publico e todos podem consultar."_
//
// MESMA arquitetura de procedência do setParticipantContactPhone: só org/co-org DESTE
// torneio, só alvo do elenco, nunca por cima do @ que a PRÓPRIA pessoa indicou
// (`letzplaySource` ausente/'self'), nunca no próprio perfil, e a pessoa é NOTIFICADA.
// Grava `letzplaySource:'organizer'` + `letzplaySetBy` — a procedência fica no dado.
//
// Deploy: scripts/deploy-functions.sh (NUNCA firebase deploy na mão)
exports.setParticipantLetzplay = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const callerUid = request.auth && request.auth.uid;
    if (!callerUid) throw new HttpsError("unauthenticated", "Login obrigatório");

    const data = request.data || {};
    const tournamentId = String(data.tournamentId || "").trim();
    const targetUid = String(data.uid || "").trim();
    if (!tournamentId || !targetUid) {
      throw new HttpsError("invalid-argument", "tournamentId e uid são obrigatórios");
    }

    const db = admin.firestore();
    // ⛔ ELENCO HIDRATADO, NUNCA O DOC CRU — ver _lerTorneioComElenco. Em torneio dividido
    // `participants` no documento é `[]`, e decidir "está inscrita?" contra isso recusava
    // quem estava inscrita.
    const t = await _lerTorneioComElenco(db, tournamentId);

    const alvoSnap = await db.collection("users").doc(targetUid).get();
    const alvo = alvoSnap.exists ? (alvoSnap.data() || {}) : null;
    if (!alvo) throw new HttpsError("not-found", "Perfil não encontrado");
    if (alvo.mergedInto) throw new HttpsError("failed-precondition", "Essa conta foi unida a outra.");

    const r = _contactPhone.computeSetContactLetzplay({
      tournament: t, callerUid, targetUid,
      handle: data.handle,
      targetProfile: alvo, nowIso: new Date().toISOString(),
    });
    if (!r.ok) {
      const humano = _contactPhone.RECUSA_HUMANA[r.reason] || "Não foi possível registrar.";
      if (r.reason === "sem-mudanca") return { ok: true, jaEra: true, handle: data.handle || "" };
      const code = (r.reason === "nao-e-organizador") ? "permission-denied"
        : (r.reason === "torneio-inexistente") ? "not-found" : "failed-precondition";
      throw new HttpsError(code, humano);
    }

    await db.collection("users").doc(targetUid).set(r.update, { merge: true });

    // A pessoa PRECISA saber — mesma regra do celular: registro com procedência é
    // diferente de "mexeram no meu cadastro" exatamente porque ela fica sabendo.
    try {
      if (alvo.notifyPlatform !== false && t.organizerOnly !== true && !_testMode.active(t)) {
        const orgSnap = await db.collection("users").doc(callerUid).get();
        const orgNome = (orgSnap.exists && orgSnap.data() && orgSnap.data().displayName) || "O organizador";
        const aviso = _contactPhone.buildContactLetzplayNotice({
          organizerName: orgNome, tournamentName: t.name || "", handle: r.handle,
          nowIso: r.update.letzplaySetAt,
        });
        const notifId = ("contact_letzplay__" + tournamentId + "__" + r.handle)
          .replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 200);
        await db.collection("users").doc(targetUid).collection("notifications").doc(notifId).set(
          Object.assign({ tournamentId, tournamentName: t.name || "" }, aviso), { merge: true }
        );
      }
    } catch (e) {
      console.error("[setParticipantLetzplay] aviso falhou:", e && e.message);
    }

    console.log("[setParticipantLetzplay]", tournamentId, callerUid, "→", targetUid,
      "@" + r.handle, "(anterior:", r.anterior || "vazio", ")");
    return { ok: true, handle: r.handle, anterior: r.anterior };
  }
);

/* ═══ AMIZADE: a implementação vive em `amizade-service.js` ════════════════════
 * ⛔ 6ª auditoria (ponto 1): enquanto `_amizadeAplicar` morava AQUI, ela escrevia os quatro
 * caches sociais direto (via aliases `AU`/`AR`), e o gate `check-amizade-client-writes.js`
 * afirmava que só `amizade-lifecycle` e o backfill escreviam. O gate passava porque a
 * regex não via os aliases — fronteira mentirosa, gate verde contradizendo o código.
 * A escrita é legítima (mesma transação que muda relação + projeção + cache); o que estava
 * errado era o LUGAR. Agora o index.js fica só com os adapters das callables.
 */
const _amizadeAplicar = (acao, caller, alvo) => _amizadeSvc.aplicar(acao, caller, alvo);
const _amizadeNotificar = (db, para, de, tipo, texto) => _amizadeSvc.notificar(db, para, de, tipo, texto);

const _AMIZADE_OPTS = { region: "us-central1", memory: "256MiB", timeoutSeconds: 60, cors: APP_ORIGINS };

exports.sendFriendRequest = onCall(_AMIZADE_OPTS, async (request) => {
  const caller = request.auth && request.auth.uid;
  const r = await _amizadeAplicar("enviar", caller, String((request.data || {}).toUid || ""));
  // ⚠️ notifica o uid RESOLVIDO (`r.alvoUid`), não o que veio no corpo: se o cliente mandou
  // uma lápide, o aviso tem que chegar em quem está vivo.
  const db = admin.firestore();
  if (r.evento === "auto-aceito") {
    await _amizadeNotificar(db, r.alvoUid, caller, "friend_accepted", " aceitou seu convite e agora é seu amigo(a)!");
  } else {
    await _amizadeNotificar(db, r.alvoUid, caller, "friend_request", " quer ser seu amigo(a)!");
  }
  console.log("[amizade] enviar", caller, "→", r.alvoUid, "=", r.evento);
  return { ok: true, evento: r.evento };
});

exports.acceptFriendRequest = onCall(_AMIZADE_OPTS, async (request) => {
  const caller = request.auth && request.auth.uid;
  const r = await _amizadeAplicar("aceitar", caller, String((request.data || {}).friendUid || ""));
  await _amizadeNotificar(admin.firestore(), r.alvoUid, caller, "friend_accepted",
    " aceitou seu convite e agora é seu amigo(a)!");
  console.log("[amizade] aceitar", caller, "←", r.alvoUid);
  return { ok: true, evento: r.evento };
});

exports.rejectFriendRequest = onCall(_AMIZADE_OPTS, async (request) => {
  const caller = request.auth && request.auth.uid;
  const r = await _amizadeAplicar("recusar", caller, String((request.data || {}).friendUid || ""));
  return { ok: true, evento: r.evento };
});

exports.cancelFriendRequest = onCall(_AMIZADE_OPTS, async (request) => {
  const caller = request.auth && request.auth.uid;
  const r = await _amizadeAplicar("cancelar", caller, String((request.data || {}).toUid || ""));
  return { ok: true, evento: r.evento };
});

/* ⭐ A LISTA DE RECONFIRMAÇÃO (5ª auditoria, ponto 3).
 * O corte tira 271 amizades da tela — corretamente, porque `legacy_unverified` não é prova.
 * Mas produto maduro não apaga a rede social da pessoa e manda esperar uma leva futura: o
 * caminho de volta faz parte da própria migração.
 * ⛔ POR QUE UMA CALLABLE E NÃO UMA QUERY DO CLIENTE: enumerar `friendships` do lado do
 * cliente exigiria uma query por `uidA`/`uidB` — e Rules autorizam a query, não o resultado.
 * Aqui o `uidA/uidB` vem do `request.auth.uid` e NUNCA do corpo, então não há como
 * enumerar relação de terceiro. Devolve só o outro uid + o mínimo público pra desenhar a
 * linha (nome e foto), nunca o documento do outro.
 * ⚠️ Não é uma segunda autoridade: quem reconfirma é o `sendFriendRequest` de sempre. */
exports.listLegacyFriendships = onCall(_AMIZADE_OPTS, async (request) => {
  const caller = request.auth && request.auth.uid;
  if (!caller) throw new HttpsError("unauthenticated", "login necessário");
  const db = admin.firestore();

  const [a, b] = await Promise.all([
    db.collection("friendships").where("uidA", "==", caller).where("status", "==", "legacy_unverified").get(),
    db.collection("friendships").where("uidB", "==", caller).where("status", "==", "legacy_unverified").get(),
  ]);
  const outros = new Map();
  [a, b].forEach((s) => s.forEach((d) => {
    const x = d.data() || {};
    const outro = x.uidA === caller ? x.uidB : x.uidA;
    if (!outro || outro === caller) return;
    outros.set(outro, { origem: x.legacyOrigem || "", desde: x.createdAt || null });
  }));
  if (!outros.size) return { ok: true, relacoes: [] };

  // perfis em lote — só os campos que a linha precisa
  const uids = [...outros.keys()];
  const docs = await db.getAll(...uids.map((u) => db.collection("users").doc(u)));
  const relacoes = [];
  docs.forEach((d) => {
    if (!d.exists) return;                       // conta apagada: some da lista
    const x = d.data() || {};
    if (x.mergedInto) return;                    // lápide: o par certo é o do sobrevivente
    const meta = outros.get(d.id) || {};
    relacoes.push({
      uid: d.id,
      displayName: x.displayName || "",
      photoURL: x.photoURL || "",
      origem: meta.origem,
      desde: meta.desde,
    });
  });
  relacoes.sort((p, q) => String(p.displayName).localeCompare(String(q.displayName), "pt-BR"));
  console.log("[amizade] listLegacy", caller, "→", relacoes.length);
  return { ok: true, relacoes: relacoes };
});

exports.removeFriend = onCall(_AMIZADE_OPTS, async (request) => {
  const caller = request.auth && request.auth.uid;
  const r = await _amizadeAplicar("remover", caller, String((request.data || {}).friendUid || ""));
  return { ok: true, evento: r.evento };
});

/* ═══════════════════════════════════════════════════════════════════════════════════════════
 * PASSKEY — entrar sem senha, e sem a pergunta "qual conta eu usei"
 *
 * MEDIDO em 25/set/2026: 9 pares de conta duplicada em 273 contas vivas, e **4 deles são
 * Apple + Google** — gente que voltou, não achou a própria conta e criou outra. O caminho de hoje é
 * "três botões de entrada, chuta". A chave é DESCOBRÍVEL: a pessoa não digita nome nem e-mail, e a
 * pergunta desaparece porque a chave sabe qual é a conta.
 *
 * ⛔ FIREBASE AUTH NÃO TEM PASSKEY COMO PROVEDOR. Então a conferência acontece aqui e o resultado é
 * um TOKEN PRÓPRIO; o app entra com ele. Tudo o que já existe de conta, fusão e lápide continua
 * valendo — passkey é um caminho de ENTRADA, não uma identidade nova.
 *
 * ⛔ AS DUAS PORTAS DE ENTRADA SÃO SEM LOGIN, por natureza: a pessoa ainda não entrou. Uma porta sem
 * login que emite token é alvo de valor alto, então o desafio é de USO ÚNICO e some ao ser usado —
 * ver `passkey-core.js`, onde as três recusas estão travadas em teste.
 *
 * ⚠️ WEB. A WebView do app nativo roda em origem própria e passkey exige origem https com arquivo de
 * associação de domínio — a mesma parede que derrubou o seletor do Google aqui. Nativo é leva
 * própria, medida antes de prometida.
 * ═══════════════════════════════════════════════════════════════════════════════════════════ */

/* ⛔ A credencial mora no TOPO, chaveada pela própria credencial: é assim que a entrada acha o uid
 * com UMA leitura por id, sem índice e sem varrer coleção. Guardar sob `users/{uid}` obrigaria a
 * consultar por grupo de coleções justamente no caminho de quem ainda não está logado. */
const _PASSKEYS = "passkeys";
const _DESAFIOS = "passkeyChallenges";

/* ⛔⛔ O DESAFIO É CONSUMIDO DENTRO DE UMA TRANSAÇÃO — ler e depois queimar NÃO basta.
 *
 * ⭐ CORREÇÃO DE UM ERRO MEU, apontado na revisão de 25/set/2026. Eu lia o desafio, conferia se
 * estava livre e então gravava `usadoEm` — e escrevi no comentário que isso resolvia a corrida.
 * Não resolvia: duas chamadas simultâneas leem `usadoEm: null` AS DUAS, e as duas seguem. A janela
 * é pequena e é justamente a que um ataque explora, porque ele dispara em paralelo de propósito.
 *
 * ⛔ Só a transação fecha: ela relê dentro do escopo e falha se alguém gravou no meio. Quem perde a
 * corrida recebe recusa, não entrada.
 * ⚠️ Devolve o desafio para o chamador conferir a assinatura DEPOIS — a transação não pode esperar
 * criptografia: transação longa é transação que aborta. */
/* ⛔⛔ A QUEIMA DO DESAFIO — e a ORDEM das duas etapas é a parte que importa.
 *
 * O desafio não é mais guardado (ver o desenho em `passkey-core.js`): ele se carrega. Então o que
 * sobrou de estado é UMA coisa, e é a que sustenta tudo: um desafio só serve UMA vez.
 *
 * ⇒ São dois passos, nesta ordem, e trocá-los estraga cada um por um motivo diferente:
 *   ① `_passkeyDesafioAceitavel` — PURO, zero banco. Confere formato, tipo, conta e hora. Pedido
 *      torto morre aqui sem custar leitura nem gravação: é isto que tira o valor de um laço de abuso;
 *   ② `_passkeyQueimarDesafio` — só DEPOIS de a assinatura ter sido conferida. Gravar antes deixaria
 *      qualquer um queimar o desafio de outra pessoa com lixo, e ainda voltaria a cobrar escrita por
 *      tentativa inválida, que é o defeito que este desenho existe para não ter.
 * ⚠️ A queima é TRANSACIONAL e o id é a marca do próprio desafio: duas apresentações iguais em
 * paralelo disputam a criação do mesmo documento, e só uma cria. Ler-e-depois-gravar deixaria as duas
 * passarem — foi exatamente o defeito da versão anterior.
 * ⚠️ O prazo da queima é MAIOR que o do desafio de propósito: se ela morresse antes, uma assinatura
 * repetida depois do prazo não encontraria a queima. Quem barra nesse caso é a hora dentro do
 * desafio, mas as duas defesas não podem ter buraco entre elas.
 * ⛔⛔ E QUEM APAGA A QUEIMA VENCIDA É `cleanupExpiredProofTokens`, NÃO O FIRESTORE. Eu já escrevi
 * aqui que o documento "morre sozinho por `expiraEm`" — e isso só seria verdade com uma política de
 * TTL configurada no console, fora do repo, fora do teste, invisível para quem lê. Era limpeza
 * anotada que não existia. `expiraEm` é o CAMPO que a varredura versionada consulta. */
function _passkeyDesafioAceitavel(resposta, tipo, uidEsperado) {
  const desafio = _passkey.desafioDaResposta(resposta);
  if (!desafio) return { ok: false, motivo: "sem-desafio" };
  const v = _passkey.desafioServeParaUso(desafio, tipo, uidEsperado, Date.now());
  if (!v.ok) return { ok: false, motivo: v.motivo };
  return { ok: true, desafio: desafio };
}

async function _passkeyQueimarDesafio(db, desafio) {
  const ref = db.collection(_DESAFIOS).doc(_passkey.marcaDoDesafio(desafio));
  return await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) return { ok: false, motivo: "ja-usado" };
    tx.set(ref, { queimadoEm: new Date().toISOString(),
      expiraEm: new Date(Date.now() + 10 * _passkey.DESAFIO_VALE_MS) });
    return { ok: true };
  });
}

async function _passkeyLib() {
  /* require tardio: a biblioteca só carrega em quem usa passkey, e não pesa nas outras 200 portas. */
  return require("@simplewebauthn/server");
}

function _origemDoPedido(request) {
  const h = (request && request.rawRequest && request.rawRequest.headers) || {};
  return String(h.origin || h.Origin || "");
}

/* ── 1) a pessoa JÁ LOGADA pede para cadastrar o aparelho dela ────────────────────────── */
exports.iniciarCadastroDePasskey = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const db = admin.firestore();

    const [perfil, minhas] = await Promise.all([
      db.collection("users").doc(uid).get(),
      db.collection(_PASSKEYS).where("uid", "==", uid).get(),
    ]);
    if (!perfil.exists || (perfil.data() || {}).mergedInto) {
      throw new HttpsError("not-found", "conta não encontrada");
    }
    if (!_passkey.podeCadastrarMais(minhas.size)) {
      throw new HttpsError("resource-exhausted",
        "você já tem " + minhas.size + " aparelhos cadastrados; remova um antes de acrescentar");
    }

    const lib = await _passkeyLib();
    const opcoes = await lib.generateRegistrationOptions({
      rpName: "scoreplace",
      rpID: _passkey.DOMINIO,
      /* ⛔ O desafio é CUNHADO por nós, com tipo, conta e hora dentro — é o que dispensa guardá-lo. */
      challenge: _passkey.cunharDesafio("cadastro", uid, Date.now(),
        require("crypto").randomBytes(32).toString("base64url")),
      userID: Buffer.from(uid, "utf8"),
      userName: String((perfil.data() || {}).displayName || uid),
      /* ⛔ `residentKey: required` é o que faz a chave ser DESCOBRÍVEL — sem isso a pessoa teria de
       * dizer quem é antes de entrar, que é exatamente o problema que estamos resolvendo.
       * ⛔ `userVerification: required` obriga o aparelho a pedir rosto ou digital. Sem isso o
       * passkey viraria "tocar no botão e entrar". */
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      /* Não pedir atestado: ele identifica o MODELO do aparelho, que não precisamos e é mais dado
       * pessoal do que o necessário. */
      attestationType: "none",
      excludeCredentials: minhas.docs.map((d) => ({ id: d.id })),
    });

    /* ⛔ NADA É GRAVADO AQUI: o desafio já foi cunhado com tipo, conta e hora dentro. */
    return { opcoes: opcoes };
  }
);

/* ── 2) confere e guarda a chave PÚBLICA ──────────────────────────────────────────────── */
exports.concluirCadastroDePasskey = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const data = request.data || {};
    if (!data.resposta) throw new HttpsError("invalid-argument", "pedido incompleto");

    const origem = _origemDoPedido(request);
    if (!_passkey.origemAceita(origem)) {
      console.warn("[passkey] origem recusada no cadastro: " + origem);
      throw new HttpsError("permission-denied", "origem não autorizada");
    }

    const db = admin.firestore();
    /* ① confere o desafio SEM tocar no banco; ② queima DEPOIS da assinatura, mais abaixo. */
    const aceito = _passkeyDesafioAceitavel(data.resposta, "cadastro", uid);
    if (!aceito.ok) {
      throw new HttpsError("permission-denied", "desafio inválido (" + aceito.motivo + ")");
    }

    const lib = await _passkeyLib();
    let v;
    try {
      v = await lib.verifyRegistrationResponse({
        response: data.resposta,
        expectedChallenge: aceito.desafio,
        expectedOrigin: _passkey.ORIGENS,
        expectedRPID: _passkey.DOMINIO,
        requireUserVerification: true,
      });
    } catch (e) {
      console.warn("[passkey] cadastro recusado: " + (e && e.message));
      throw new HttpsError("permission-denied", "não consegui confirmar este aparelho");
    }
    if (!v || !v.verified || !v.registrationInfo) {
      throw new HttpsError("permission-denied", "não consegui confirmar este aparelho");
    }

    const c = v.registrationInfo.credential || {};
    const registro = _passkey.registroDaCredencial({
      credentialId: c.id,
      publicKey: Buffer.from(c.publicKey).toString("base64url"),
      counter: c.counter,
      transports: c.transports,
      deviceType: v.registrationInfo.credentialDeviceType,
      backedUp: v.registrationInfo.credentialBackedUp,
    }, new Date().toISOString());

    /* ⛔ AGORA a queima: a assinatura já foi conferida, então a gravação só acontece em tentativa real. */
    const queima = await _passkeyQueimarDesafio(db, aceito.desafio);
    if (!queima.ok) throw new HttpsError("permission-denied", "desafio inválido (" + queima.motivo + ")");

    /* ⛔⛔ O TETO É APLICADO AQUI, EM TRANSAÇÃO — a consulta do início não basta.
     * ⭐ Achado na revisão: eu contava as chaves ao ABRIR o cadastro e gravava ao CONCLUIR. Duas
     * conclusões iniciadas com nove chaves passam as duas pela contagem e as duas gravam: onze.
     * A contagem do início segue valendo como aviso cedo — melhor recusar antes do gesto do que
     * depois —, mas quem decide é este bloco. */
    const cabe = await db.runTransaction(async (tx) => {
      const jaTem = await tx.get(db.collection(_PASSKEYS).where("uid", "==", uid));
      const ref = db.collection(_PASSKEYS).doc(registro.credentialId);
      const meuJa = await tx.get(ref);
      /* ⛔⛔ CREDENCIAL QUE JÁ TEM OUTRO DONO NÃO SE SOBRESCREVE — achado na revisão de 25/set/2026.
       * O id do documento é o id da credencial, que vem DO PEDIDO. Eu gravava com `set` sem olhar o
       * dono: quem apresentasse um id já existente reassociava aquela credencial à SUA conta — e a
       * entrada por passkey acha o uid justamente por este documento. Ou seja: a chave da outra
       * pessoa passaria a abrir a minha conta, e a dela deixaria de abrir a própria.
       * ⚠️ Não é só teoria de colisão: é o caminho de ataque mais curto desta porta, porque o id vai
       * no corpo do pedido. A recusa tem de ser aqui, DENTRO da transação. */
      /* ⛔⛔ E SE O DONO DA CREDENCIAL NÃO EXISTE MAIS, ELA PODE SER RETOMADA — achado na 4ª rodada de
       * revisão. A recusa por "outro dono" está certa, mas ela criava um beco: se a limpeza da
       * exclusão de conta falhar (ela é tolerante a falha, de propósito, para não travar a saída da
       * pessoa), a credencial fica órfã e passa a BLOQUEAR o cadastro do MESMO aparelho numa conta
       * nova — a pessoa apagaria a conta, criaria outra e o aparelho dela seria recusado para sempre,
       * sem ninguém entender por quê.
       * ⚠️ Não abre brecha: para chegar aqui já foi preciso a assinatura do aparelho, e a conta antiga
       * está morta (lápide ou excluída) — não há sessão a roubar. */
      let donoVivo = false;
      if (meuJa.exists) {
        const donoUid = String((meuJa.data() || {}).uid || "");
        if (donoUid && donoUid !== String(uid)) {
          const dono = await tx.get(db.collection("users").doc(donoUid));
          const dd = dono.exists ? (dono.data() || {}) : null;
          donoVivo = !!dd && dd.deleted !== true && !dd.mergedInto;
        } else if (donoUid) { donoVivo = true; }
      }
      const veredito = _passkey.decidirCadastro({
        uid: uid,
        credencialExiste: meuJa.exists,
        donoAtual: meuJa.exists ? (meuJa.data() || {}).uid : null,
        donoVivo: donoVivo,
        quantasJaTem: jaTem.size,
      });
      if (veredito !== "ok") return veredito;
      tx.set(ref, Object.assign({ uid: uid }, registro));
      return true;
    });
    if (cabe === "outro-dono") {
      console.warn("[passkey] credencial já pertence a outra conta — recusado");
      throw new HttpsError("already-exists", "este aparelho já está cadastrado em outra conta");
    }
    if (cabe !== true) {
      throw new HttpsError("resource-exhausted",
        "você já tem " + _passkey.MAX_POR_CONTA + " aparelhos cadastrados; remova um antes de acrescentar");
    }
    console.log(`[passkey] cadastrado para ${uid} (sincroniza: ${registro.backedUp})`);
    return { ok: true, sincroniza: registro.backedUp };
  }
);

/* ── 3) ENTRADA: devolve desafio SEM perguntar quem é ─────────────────────────────────── */
exports.iniciarEntradaPorPasskey = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS,
    /* ⛔⛔⛔ APP CHECK EXIGIDO — é o que fecha a porta PÚBLICA de verdade.
     * Esta é a porta de quem ainda NÃO entrou, então ela não pode pedir login. Sem App Check, qualquer
     * um a chama de fora do navegador. CORS e o cabeçalho `Origin` não servem: os dois são escritos
     * por quem chama. O que vale é o token que o Firebase emite só para o app de verdade.
     * ⚠️ Ligado em 26/set/2026, depois de o app ser registrado no App Check com Fraud Defense. Antes
     * disso, exigir aqui recusaria todo mundo. */
    enforceAppCheck: true,
    /* ⚠️ `maxInstances` limita CONCORRÊNCIA, não requisições — eu já escrevi aqui que ele "protegia"
     * a porta pública e estava ERRADO. Ele serve para o que serve: põe teto no gasto de COMPUTAÇÃO de
     * um laço de abuso. O gasto de BANCO é zero por desenho (esta porta não grava). */
    maxInstances: 10 },
  async (request) => {
    /* ⛔ SEM LOGIN, por natureza: é a porta de quem ainda não entrou. E sem `allowCredentials` —
     * dizer quais credenciais existem revelaria se um e-mail tem conta aqui. A chave descobrível
     * dispensa isso: o aparelho da pessoa sabe qual chave é dele.
     *
     * ⛔⛔ E ESTA PORTA NÃO TOCA NO BANCO: zero leitura, zero gravação. É de propósito e é a correção
     * do defeito mais sério que esta leva já teve. Porta pública que grava um documento por chamada é
     * conta de luz aberta para qualquer laço: sem login e sem App Check, não havia teto honesto — o
     * teto por origem era falso (a origem é escrita por quem chama) e o teto global era contenção num
     * documento só. O desenho que resolve está explicado em `passkey-core.js`: o desafio CARREGA tipo,
     * conta e hora, e o único estado que sobra é a queima, que acontece na conclusão e só depois de a
     * assinatura ser conferida.
     * ⚠️ Quem acrescentar gravação aqui reabre o buraco. Se for inevitável, o mecanismo é App Check. */
    const lib = await _passkeyLib();
    const opcoes = await lib.generateAuthenticationOptions({
      rpID: _passkey.DOMINIO,
      userVerification: "required",
      challenge: _passkey.cunharDesafio("entrada", null, Date.now(),
        require("crypto").randomBytes(32).toString("base64url")),
    });
    return { opcoes: opcoes };
  }
);

/* ── 4) confere a assinatura, acha o uid pela credencial e emite o token ──────────────── */
exports.concluirEntradaPorPasskey = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS,
    /* ⛔⛔⛔ APP CHECK EXIGIDO — mesma razão da porta de cima, e aqui pesa mais: esta lê `passkeys` e
     * `users` antes de poder conferir a assinatura (para conferir, é preciso a chave pública, que está
     * na credencial). Com App Check, chamada de fora do app nem chega a ler. */
    enforceAppCheck: true,
    /* ⚠️ ESTA PORTA LÊ ANTES DE CONFERIR A ASSINATURA, e não tem como não ler: para conferir a
     * assinatura é preciso a chave PÚBLICA, que está na credencial. Então uma chamada com id inventado
     * custa 1 leitura e morre.
     * ⛔ O que se faz é ordenar e limitar, e digo até onde vai: ① o desafio é conferido ANTES, sem
     * tocar no banco, então pedido torto nem chega a ler; ② `maxInstances` põe teto na CONCORRÊNCIA,
     * logo no gasto de computação de um laço; ③ nenhuma gravação acontece sem assinatura válida.
     * ⛔⛔ O que NÃO se faz é chamar isso de autenticação: CORS e `Origin` são cabeçalhos de quem
     * chama. Fechar a porta pública é App Check, já exigido nesta porta e na emissão do desafio.
     * O teste `app-check-fecha-a-porta-publica` trava cliente, transporte e servidor juntos. */
    maxInstances: 10 },
  async (request) => {
    const data = request.data || {};
    const resposta = data.resposta;
    if (!resposta || !resposta.id) {
      throw new HttpsError("invalid-argument", "pedido incompleto");
    }
    const origem = _origemDoPedido(request);
    if (!_passkey.origemAceita(origem)) {
      console.warn("[passkey] origem recusada na entrada: " + origem);
      throw new HttpsError("permission-denied", "origem não autorizada");
    }

    /* ① desafio conferido SEM banco — pedido torto morre aqui, sem custar leitura. */
    const aceito = _passkeyDesafioAceitavel(resposta, "entrada", null);
    if (!aceito.ok) {
      throw new HttpsError("permission-denied", "desafio inválido (" + aceito.motivo + ")");
    }

    const db = admin.firestore();
    const cSnap = await db.collection(_PASSKEYS).doc(String(resposta.id)).get();

    if (!cSnap.exists) throw new HttpsError("permission-denied", "aparelho não reconhecido");
    const cred = cSnap.data() || {};

    /* ⛔ A CONTA TEM DE ESTAR VIVA. Lápide de conta fundida ou excluída não entra por passkey —
     * senão a chave de uma conta absorvida daria acesso a um uid que não é mais de ninguém.
     * ⭐ E se a conta foi FUNDIDA, a entrada segue para quem a absorveu: é o mesmo desvio que o
     * login por provedor já faz, e é o que evita a pessoa criar uma terceira conta. */
    const perfil = await db.collection("users").doc(String(cred.uid || "")).get();
    const pd = perfil.exists ? (perfil.data() || {}) : null;
    if (!pd || pd.deleted === true) throw new HttpsError("not-found", "esta conta não existe mais");
    const uidFinal = String(pd.mergedInto || cred.uid);

    const lib = await _passkeyLib();
    let v;
    try {
      v = await lib.verifyAuthenticationResponse({
        response: resposta,
        expectedChallenge: aceito.desafio,
        expectedOrigin: _passkey.ORIGENS,
        expectedRPID: _passkey.DOMINIO,
        requireUserVerification: true,
        credential: {
          id: cSnap.id,
          publicKey: Buffer.from(String(cred.publicKey || ""), "base64url"),
          counter: Number(cred.counter || 0),
          transports: Array.isArray(cred.transports) ? cred.transports : undefined,
        },
      });
    } catch (e) {
      console.warn("[passkey] entrada recusada: " + (e && e.message));
      throw new HttpsError("permission-denied", "não consegui confirmar quem é");
    }
    if (!v || !v.verified) throw new HttpsError("permission-denied", "não consegui confirmar quem é");

    /* ⛔⛔ ② SÓ AGORA A QUEIMA, e é ela que barra REAPRESENTAR uma assinatura capturada. Vem depois da
     * conferência de propósito: antes, qualquer um queimaria o desafio de outra pessoa com lixo, e a
     * tentativa inválida voltaria a custar gravação. */
    const queima = await _passkeyQueimarDesafio(db, aceito.desafio);
    if (!queima.ok) {
      console.warn("[passkey] desafio reapresentado — recusado");
      throw new HttpsError("permission-denied", "desafio inválido (" + queima.motivo + ")");
    }

    /* ⛔ O CONTADOR É A DEFESA CONTRA REUSO DE ASSINATURA, e a exceção está anotada no núcleo:
     * zero dos dois lados é legítimo (Apple não implementa contador). */
    /* ⛔ O CONTADOR TAMBÉM AVANÇA EM TRANSAÇÃO, pela MESMA razão do desafio: ler, comparar e gravar
     * em três passos deixa duas assinaturas iguais passarem juntas. Aqui a releitura é dentro do
     * escopo, então quem perde a corrida apanha. */
    const novo = Number((v.authenticationInfo || {}).newCounter || 0);
    const avancou = await db.runTransaction(async (tx) => {
      const atual = await tx.get(cSnap.ref);
      const g = Number(((atual.exists ? atual.data() : {}) || {}).counter || 0);
      if (!_passkey.contadorAvancou(g, novo)) return false;
      tx.update(cSnap.ref, { counter: novo, ultimoUsoEm: new Date().toISOString() });
      return true;
    });
    if (!avancou) {
      console.warn(`[passkey] contador não avançou (${cred.counter} → ${novo}) em ${cSnap.id}`);
      throw new HttpsError("permission-denied", "assinatura repetida");
    }

    const token = await admin.auth().createCustomToken(uidFinal);
    console.log(`[passkey] entrada de ${uidFinal}` + (pd.mergedInto ? " (desviado da conta fundida)" : ""));
    return { token: token, uid: uidFinal };
  }
);

/* ⛔⛔ LISTAR E REVOGAR A CHAVE — SEM ISSO A ENTRADA SEM SENHA É UMA PORTA SEM TRANCA.
 *
 * ⭐ ACHADO NA REVISÃO DE 25/set/2026, e é o defeito mais grave desta leva: eu entreguei o cadastro
 * de chaves e a mensagem "remova um antes de acrescentar", **sem existir porta para remover**. E como
 * a coleção é fechada ao cliente nas Rules — de propósito —, não havia caminho nenhum.
 * ⇒ Aparelho perdido, vendido ou emprestado continuaria entrando na conta PARA SEMPRE, e a pessoa não
 * teria o que fazer. Recurso de autenticação sem revogação não é recurso, é risco.
 *
 * ⛔ A LISTA NÃO DEVOLVE A CHAVE PÚBLICA nem o contador: quem olha precisa reconhecer o aparelho e
 * decidir, não auditar criptografia. Devolve o que a pessoa reconhece — quando cadastrou, quando usou
 * pela última vez, se sincroniza — e um identificador opaco para mandar remover.
 */
exports.listarMinhasPasskeys = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const db = admin.firestore();
    const snap = await db.collection(_PASSKEYS).where("uid", "==", uid).get();
    const lista = snap.docs.map((d) => {
      const c = d.data() || {};
      return {
        id: d.id,
        criadoEm: c.criadoEm || null,
        ultimoUsoEm: c.ultimoUsoEm || null,
        sincroniza: c.backedUp === true,
      };
    });
    /* Mais recente em uso primeiro: é o que a pessoa reconhece como "este aqui sou eu agora". */
    lista.sort((a, b) => String(b.ultimoUsoEm || b.criadoEm || "").localeCompare(String(a.ultimoUsoEm || a.criadoEm || "")));
    return { passkeys: lista, teto: _passkey.MAX_POR_CONTA };
  }
);

exports.revogarPasskey = onCall(
  { region: "us-central1", memory: "256MiB", timeoutSeconds: 30, cors: APP_ORIGINS },
  async (request) => {
    const uid = request.auth && request.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Login obrigatório");
    const id = String((request.data && request.data.id) || "").trim();
    if (!id) throw new HttpsError("invalid-argument", "diga qual aparelho");

    const db = admin.firestore();
    const ref = db.collection(_PASSKEYS).doc(id);
    /* ⛔ EM TRANSAÇÃO, e conferindo o DONO dentro dela: sem isso, duas revogações simultâneas ou uma
     * chamada com identificador de chave alheia poderiam apagar a credencial de outra pessoa.
     * A credencial mora no topo (para a entrada achá-la com uma leitura), então o dono NÃO está no
     * caminho do documento — conferir é obrigatório, não zelo. */
    const fora = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { ok: false, motivo: "nao-existe" };
      if (String((snap.data() || {}).uid || "") !== uid) return { ok: false, motivo: "de-outra-conta" };
      tx.delete(ref);
      return { ok: true };
    });
    if (!fora.ok) {
      /* ⚠️ A MESMA resposta para "não existe" e "é de outra conta": distinguir contaria a quem
       * tentou que aquela credencial existe e é de alguém. */
      throw new HttpsError("not-found", "aparelho não encontrado na sua conta");
    }
    console.log(`[passkey] revogada uma chave de ${uid}`);
    return { ok: true };
  }
);

// Regulamento é um anexo administrativo do torneio, independente do motor de sorteio.
exports.uploadTournamentRegulation = onCall({ timeoutSeconds:120, memory:'512MiB', concurrency:4 }, request =>
  require('./tournament-regulation').makeService({ db:admin.firestore(), storage:admin.storage(), HttpsError }).upload(request));

// O arquivo original só é entregue depois de revalidar a permissão do torneio.
exports.getTournamentRegulationFile = onCall({ timeoutSeconds:120, memory:'512MiB', concurrency:4 }, request =>
  require('./tournament-regulation').makeService({ db:admin.firestore(), storage:admin.storage(), HttpsError }).getFile(request));

exports.getTournamentRosterHistory = onCall({ timeoutSeconds:30, memory:'256MiB', concurrency:8 }, request =>
  _tournamentRosterHistory.makeService({ db:admin.firestore(), HttpsError }).list(request));

// Relatório final privado. O gatilho não altera o documento raiz que o aciona.
const _finalReport = require('./tournament-final-report-core');
const {selectHighlights:_selectReportHighlights} = require('./tournament-report-highlights-core');
exports.buildTournamentFinalReport = onDocumentWritten(
  {document:'tournaments/{tid}', region:'us-central1', retry:true, timeoutSeconds:120},
  async event => {
    const after = event.data && event.data.after;
    const initial = after && after.exists ? after.data() : null;
    if (!initial || initial.status !== 'finished' || _testMode.active(initial) || initial.isSandbox) return;
    const before = event.data?.before;
    const previous = before?.exists ? before.data() : null;
    const db = admin.firestore();
    const tid = event.params.tid, ref = db.collection('tournaments').doc(tid);
    await db.runTransaction(async tx => {
      const root = await tx.get(ref);
      const t = root.exists ? root.data() : null;
      if (!t || t.status !== 'finished' || _testMode.active(t) || t.isSandbox) return;
      const reportRef = ref.collection('finalReports').doc('current');
      const prior = await tx.get(reportRef);
      // A consulta recalcula o legado sob demanda. O gatilho só regrava a versão atual.
      if (_finalReport.reportWriteAction(previous, initial, t, prior.exists, prior.data()?.report?.version) === 'skip') return;
      const hydrated = await _splitParts.hidratar(tx, ref, {...t});
      const result = _finalReport.buildFinalReport(_finalReport.adaptTournament(hydrated, _tSplitFn.chaveDoInscrito));
      if (result.errors.length) {
        console.error('Relatório final inválido', {tournamentId:tid, errors:result.errors});
        return;
      }
      const highlights = _selectReportHighlights(result).items;
      const payload = {report:result.report, highlights};
      const fingerprint = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
      if (prior.exists && prior.data().fingerprint === fingerprint) return;
      // A consulta fica disponível antes de qualquer aviso de entrega.
      tx.set(reportRef, {...payload, fingerprint, updatedAt:_FV.serverTimestamp()});
    });
  }
);
exports.getTournamentFinalReport = onCall({region:'us-central1',memory:'512MiB',timeoutSeconds:120}, async request => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const tid = String(request.data?.tournamentId || '').trim();
  if (!tid || tid.includes('/')) throw new HttpsError('invalid-argument', 'Torneio inválido.');
  const db = admin.firestore();
  const ref = db.collection('tournaments').doc(tid);
  const result = await db.runTransaction(async tx => {
    const root = await tx.get(ref), t = root.exists ? root.data() : null;
    if (!t || _testMode.active(t) || t.isSandbox ||
        !(_isTournamentOrgCaller(t, uid) || uid === _testMode.DEVELOPER_UID))
      throw new HttpsError('permission-denied', 'Relatório indisponível.');
    if (t.status !== 'finished') throw new HttpsError('failed-precondition', 'Torneio ainda não encerrado.');
    const snap = await tx.get(ref.collection('finalReports').doc('current'));
    // Consulta histórica sob demanda sem persistir novo relatório ou disparar entrega.
    const resolved = await _finalReport.resolveStoredReport(snap.data(), async () => {
      const hydrated = await _splitParts.hidratar(tx, ref, {...t});
      return _finalReport.buildFinalReport(_finalReport.adaptTournament(hydrated, _tSplitFn.chaveDoInscrito));
    });
    return resolved ? {status:'ready', name:t.name, ...resolved} : {status:'pending'};
  });
  if (request.data?.pdf === true && result.status === 'ready') {
    const pdf = await require('./tournament-report-pdf').renderReport(result);
    return {status: 'ready', pdf: pdf.toString('base64')};
  }
  return result;
});

const _reportDelivery = require('./tournament-report-delivery');
const _reportPdf = require('./tournament-report-pdf');
exports.deliverTournamentFinalReport = onDocumentWritten(
  {document:'tournaments/{tid}/finalReports/current',region:'us-central1',retry:true,timeoutSeconds:120,memory:'512MiB'},
  async event => {
    const before=event.data?.before, after=event.data?.after;
    if (before?.exists || !after?.exists) return;
    const initial=after.data();
    await _reportDelivery.deliver({db:admin.firestore(),auth:admin.auth(),tid:event.params.tid,initial,
      developer:_testMode.DEVELOPER_UID,isSynthetic:_isSyntheticAuthEmail,isTestMode:_testMode.active,
      render:_reportPdf.renderReport,serverTimestamp:()=>_FV.serverTimestamp()});
  }
);
// Core Web Vitals opcionais. O servidor valida identidade e App Check, não o
// consentimento local. Nenhum valor bruto ou UID é gravado nos histogramas.
const _fieldVitals=require('./field-vitals-core');
exports.recordFieldVitals=onCall({
  region:'us-central1', enforceAppCheck:true, secrets:['FIELD_VITALS_HMAC_KEY'],
  memory:'256MiB', timeoutSeconds:30, maxInstances:10
},async request=>{
  if(process.env.SP_FIELD_VITALS_ENABLED!=='true') throw new HttpsError('failed-precondition','Coleta desativada');
  const uid=request.auth && request.auth.uid;
  if(!uid)throw new HttpsError('unauthenticated','Login obrigatório');
  let batch;
  try{batch=_fieldVitals.validate(request.data)}catch(e){throw new HttpsError('invalid-argument','Lote inválido')}
  const key = process.env.FIELD_VITALS_HMAC_KEY;
  if (!key) throw new HttpsError('failed-precondition', 'Coleta indisponível');
  try{
    await _fieldVitals.recordBatch(admin.firestore(),admin.firestore.FieldValue,
      admin.firestore.Timestamp,key,uid,batch,Date.now());
  }catch(error){
    if(error instanceof _fieldVitals.RateLimitError)throw new HttpsError('resource-exhausted','Limite diário atingido');
    throw error;
  }
  return {ok:true};
});
exports.cleanupFieldVitals=onSchedule({schedule:'every 60 minutes',region:'us-central1',memory:'256MiB',timeoutSeconds:120},async()=>{
  const db=admin.firestore(), now=admin.firestore.Timestamp.now();
  for(const collection of ['fieldVitalsLimits','fieldVitalsHistograms']){
    for(let i=0;i<10;i++){
      const snapshot=await db.collection(collection).where('expiresAt','<=',now).limit(300).get();
      if(snapshot.empty)break;
      const batch=db.batch();snapshot.docs.forEach(doc=>batch.delete(doc.ref));await batch.commit();
    }
  }
});
