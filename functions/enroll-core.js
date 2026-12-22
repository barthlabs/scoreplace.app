'use strict';
/*
 * enroll-core.js — LÓGICA PURA de inscrição/desinscrição (Cloud Functions).
 *
 * Espelha FIELMENTE as transações do cliente em js/firebase-db.js
 * (enrollParticipant / deenrollParticipant). Serve às CFs `enrollParticipant`
 * e `deenrollParticipant`, que gravam pelo Admin SDK.
 *
 * POR QUE existe: o SDK Firestore do browser (10.8.1) tem um bug FATAL de
 * persistência IndexedDB ("INTERNAL ASSERTION FAILED: Unexpected state") que
 * mata a AsyncQueue no iOS Safari — quando isso ocorre, TODA runTransaction do
 * cliente estoura, e a inscrição/desinscrição falha (rollback + "Erro"). Movendo
 * a escrita pro servidor, ela deixa de passar pela fila quebrada E pelas rules
 * (o Admin SDK as ignora). Bônus: bug de inscrição vira `firebase deploy` de
 * minutos, não um ciclo de release nativo de dias. Ver [[project_firestore_assertion_bug]].
 *
 * REGRA: PURO — nada de firebase/admin/document aqui. Só decide o que gravar a
 * partir do doc atual; a CF aplica dentro de uma transação Admin (atômica).
 *
 * Os helpers participantUids / computeMemberUids / cleanUndefined são portes
 * fiéis dos cânones em js/views/identity-core.js e js/views/persist-core.js —
 * mesma convenção do functions/match-roster.js (inline, não require, pra não
 * arrastar o vendor pipeline do autoDraw pra cá).
 */

// Espelha window._participantUids (js/views/identity-core.js).
function participantUids(p) {
  if (typeof p !== 'object' || !p) return [];
  var seen = {}, uids = [];
  function add(u) { if (u && !seen[u]) { seen[u] = true; uids.push(u); } }
  add(p.uid); add(p.p1Uid); add(p.p2Uid);
  if (Array.isArray(p.participants)) p.participants.forEach(function (s) { if (s) add(s.uid); });
  return uids;
}

// Espelha window._computeMemberUids (js/views/persist-core.js).
function computeMemberUids(data) {
  if (!data) return [];
  // SANDBOX: SÓ os uids do dev. Impede o Firestore de ENTREGAR o doc do SB no listener
  // (`memberUids array-contains`) de um participante real espelhado. Espelha persist-core.
  if (data.isSandbox === true) {
    var own = {};
    [data.sandboxOwnerUid, data.creatorUid].forEach(function (u) {
      if (u && typeof u === 'string' && u.length >= 4) own[u] = true;
    });
    return Object.keys(own);
  }
  var set = {};
  var push = function (u) { if (u && typeof u === 'string' && u.length >= 4) set[u] = true; };
  push(data.creatorUid);
  if (Array.isArray(data.coHosts)) data.coHosts.forEach(function (ch) { if (ch && ch.status === 'active') push(ch.uid); });
  // v1.6.86: A LISTA DE ESPERA TAMBÉM É MEMBRO — espelha js/views/persist-core.js.
  // Quem está na espera está INSCRITO (só não foi sorteado): sem entrar em memberUids,
  // o listener (`memberUids array-contains`) não entrega o torneio pra própria pessoa.
  [
    Array.isArray(data.participants) ? data.participants : [],
    Array.isArray(data.standbyParticipants) ? data.standbyParticipants : [],
    Array.isArray(data.waitlist) ? data.waitlist : []
  ].forEach(function (parts) {
    parts.forEach(function (p) {
      if (!p || typeof p === 'string') return;
      push(p.uid); push(p.p1Uid); push(p.p2Uid);
      if (Array.isArray(p.participants)) p.participants.forEach(function (sub) { if (sub) push(sub.uid); });
    });
  });
  return Object.keys(set);
}

// Espelha window._phaseDrawDone (js/views/waitlist-core.js): fase SORTEADA → a inscrição
// vai pra LISTA DE ESPERA, nunca pro roster da rodada que já existe.
function phaseDrawDone(data) {
  if (!data) return false;
  var hasDraw = typeof data.hasDraw === 'boolean' ? data.hasDraw :
    ((Array.isArray(data.matches) && data.matches.length > 0) ||
    (Array.isArray(data.rounds) && data.rounds.length > 0) ||
    (Array.isArray(data.groups) && data.groups.length > 0));
  if (!hasDraw) return false;
  // A bracket may exist before the organizer starts the tournament. That is
  // still the pre-start roster, so a new entry must go to participants, not to
  // the late-registration queue. Keep the explicit start marker authoritative.
  if (data.tournamentStarted === false) return false;
  var status = String(data.status || '').trim().toLowerCase();
  if (status === 'started' || status === 'in_progress' || status === 'live') return true;
  if (data.tournamentStarted === true || data.tournamentStartedAt || data.phaseStartedAt) return true;
  var startRaw = data.startDate || '';
  var startMs = new Date(String(startRaw)).getTime();
  if (startRaw && Number.isFinite(startMs) && startMs > Date.now()) return false;
  // Legacy documents without a start marker retain the historical draw rule.
  return true;
}

// Espelha window._cleanUndefined (js/views/persist-core.js).
function cleanUndefined(obj) {
  if (obj === null || obj === undefined) return null;
  if (Array.isArray(obj)) return obj.map(cleanUndefined);
  if (typeof obj === 'object' && obj.constructor === Object) {
    var cleaned = {};
    Object.keys(obj).forEach(function (key) {
      if (obj[key] === undefined) return;
      if (typeof key === 'string' && key.length >= 4 && key.indexOf('__') === 0 && key.lastIndexOf('__') === key.length - 2) return;
      cleaned[key] = cleanUndefined(obj[key]);
    });
    return cleaned;
  }
  return obj;
}

function asParticipantsArray(data) {
  return Array.isArray(data.participants) ? data.participants
    : (data.participants ? Object.values(data.participants) : []);
}

// Espelha o gate de "inscrições abertas" de enrollParticipant.
// v1.8.40: REGRA CANÔNICA, espelhada no cliente por window._enrollmentOpenState
// (js/views/waitlist-core.js) — paridade travada por teste. Mudou aqui → mudou lá.
// `status !== 'finished'` entrou no ligaOpen: Liga ENCERRADA não aceita inscrição
// (antes o ligaOpen ignorava finished e o servidor aceitaria gente em torneio morto).
//
// REGRESSÃO A EVITAR — janela programada não pode depender de cron ou de uma aba
// aberta. A própria porta de inscrição compara o relógio do servidor com
// registrationOpenAt/registrationLimit; assim ela abre e fecha na hora mesmo que
// nenhum organizador esteja olhando a ficha. `status === 'closed'` continua sendo
// a decisão MANUAL e sempre vence um horário programado.
function enrollmentOpen(data, nowMs) {
  // A origem externa nunca abre autoinscrição, mesmo para clientes nativos antigos.
  // Preço positivo exige confirmação de pagamento por uma porta específica; esta
  // callable não recebe nem valida pagamentos.
  var registration = data && data.registrationSettings;
  if (registration != null && (typeof registration !== 'object' || Array.isArray(registration)
    || registration.source !== 'scoreplace' && registration.source !== 'external')) {
    return { open: false, deadlinePassed: false, notOpenYet: false, opensAt: null };
  }
  if (registration && registration.source === 'external') {
    return { open: false, deadlinePassed: false, notOpenYet: false, opensAt: null };
  }
  if (registration && registration.source === 'scoreplace') {
    var pricing = registration.pricing || {};
    var paid = pricing.mode === 'single'
      ? Number(pricing.cents) > 0
      : pricing.mode === 'category' && Object.keys(pricing.centsByCategory || {}).some(function (key) { return Number(pricing.centsByCategory[key]) > 0; });
    if (paid || registration.passServiceFeeToParticipant === true) {
      var methods = registration.paymentMethods || {};
      var direct = !!(String(methods.organizerPixKey || '').trim() || String(methods.organizerPaymentUrl || '').trim());
      var accepted = !!(data.billingContract && data.billingContract.schema === 1
        && data.canonicalRegistrationMigration && data.canonicalRegistrationMigration.fingerprint
        && data.billingTermsAcceptance && data.billingTermsAcceptance.hash);
      if (!direct || !accepted || phaseDrawDone(data)) {
        return { open: false, deadlinePassed: false, notOpenYet: false, opensAt: null };
      }
    }
  }
  // Inscrição pós-sorteio pertence à fase atual. O rótulo legado "Liga" no
  // topo não pode reabrir uma eliminatória de um torneio multifase. Sem fases
  // canônicas, mantém-se a compatibilidade de leitura de Liga/Ranking.
  var phases = Array.isArray(data.phases) ? data.phases : [];
  var phaseIndex = Number(data.currentPhaseIndex || 0);
  var phase = phases.length && phaseIndex >= 0 && phaseIndex < phases.length && phases[phaseIndex] && typeof phases[phaseIndex] === 'object'
    ? phases[phaseIndex] : null;
  var legacyFormat = String(data.format || '').toLowerCase();
  var isLegacyLiga = legacyFormat === 'liga' || legacyFormat === 'ranking';
  var phaseLateEnrollment = phase && String(phase.lateEnrollment || '').trim();
  // Campo explícito vence. Sem ele, mantemos apenas a classificatória legada
  // que ainda usa Liga no topo; uma eliminatória sem política não reabre por
  // omissão.
  var allowsLateEnrollment = phase
    ? (phaseLateEnrollment ? phaseLateEnrollment !== 'closed' : (phase.kind === 'classification' && isLegacyLiga))
    : isLegacyLiga;
  // A pre-start bracket is only a layout; it must not close the roster.
  var sorteioRealizado = phaseDrawDone(data);
  var now = typeof nowMs === 'number' ? nowMs : Date.now();
  var opensAt = new Date(data.registrationOpenAt || '').getTime();
  var notOpenYet = !!(data.registrationOpenAt && Number.isFinite(opensAt) && opensAt > now);
  var deadline = new Date(data.registrationLimit || '').getTime();
  var deadlinePassed = !!(data.registrationLimit && Number.isFinite(deadline) && deadline < now);
  // Liga mantém a exceção de aceitar inscrições depois do sorteio, mas NÃO ignora
  // uma janela que o organizador configurou nem um fechamento manual.
  var ligaOpen = allowsLateEnrollment && data.ligaOpenEnrollment !== false && data.status !== 'closed' && data.status !== 'finished' && !notOpenYet && !deadlinePassed;
  var open = (data.status !== 'closed' && data.status !== 'finished' && !sorteioRealizado && !notOpenYet && !deadlinePassed) || !!ligaOpen;
  return { open: open, deadlinePassed: deadlinePassed, notOpenYet: notOpenYet, opensAt: Number.isFinite(opensAt) ? opensAt : null };
}

// Inscrição só deduplica por identificador estável. Uma conta é sempre o UID; uma
// participante sem conta incluído pelo organizador usa manualParticipantId. Nome, e-mail e telefone
// são atributos de apresentação e jamais podem ocupar a vaga de outra pessoa.
function isAlreadyEnrolled(participants, participantObj) {
  var pUid = participantObj.uid || '';
  var pManualId = participantObj.manualParticipantId || '';
  if (!pUid && !pManualId) return false;

  function memberMatches(m) {
    return !!(m && typeof m === 'object' &&
      ((pUid && m.uid === pUid) || (pManualId && m.manualParticipantId === pManualId)));
  }
  return participants.some(function (p) {
    if (memberMatches(p)) return true;
    if (Array.isArray(p.participants) && p.participants.some(memberMatches)) return true;
  if (pUid && ((p.p1Uid && p.p1Uid === pUid) || (p.p2Uid && p.p2Uid === pUid))) return true;
  if (pManualId && ((p.p1ManualId && p.p1ManualId === pManualId) || (p.p2ManualId && p.p2ManualId === pManualId))) return true;
    return false;
  });
}

// Conta autenticada é identificada pelo UID. Nome, foto, contato e atributos de
// perfil não são uma projeção do perfil dentro do torneio. A entrada manual é a
// exceção: sem UID, o nome é a própria referência daquela vaga.
function sanitizeAccountParticipant(participantObj) {
  if (!participantObj || typeof participantObj !== 'object') return participantObj;
  var out = Object.assign({}, participantObj);
  var strip = function (target, fields) { fields.forEach(function (field) { delete target[field]; }); };
  if (out.uid) strip(out, ['name', 'displayName', 'email', 'phone', 'photoURL', 'photoUrl', 'gender', 'birthDate', 'age', 'skillBySport', 'defaultCategory', 'addedByName']);
  [1, 2].forEach(function (slot) {
    if (out['p' + slot + 'Uid']) strip(out, ['p' + slot + 'Name', 'p' + slot + 'Email', 'p' + slot + 'Phone', 'p' + slot + 'Photo', 'p' + slot + 'PhotoURL', 'p' + slot + 'Gender', 'p' + slot + 'BirthDate', 'p' + slot + 'SkillBySport']);
  });
  if (Array.isArray(out.participants)) out.participants = out.participants.map(sanitizeAccountParticipant);
  return out;
}

// O navegador só expressa a intenção mínima. Este contrato impede que qualquer
// chamador acrescente estado de torneio, PII ou auditoria ao payload; a Function
// deriva autoria e instante depois de autenticar o chamador.
function normalizeParticipantIntent(participantObj, callerUid, addedAt) {
  if (!participantObj || typeof participantObj !== 'object' || Array.isArray(participantObj)) throw new Error('participantObj inválido');
  var allowed = {
    uid: true, manualParticipantId: true, name: true, displayName: true,
    ligaActive: true, p1Uid: true, p1Name: true, p2Uid: true, p2Name: true,
    categories: true, categoryIds: true, category: true, categorySource: true
  };
  if (Object.keys(participantObj).some(function (key) { return !allowed[key]; })) throw new Error('campo de participante não permitido');
  var text = function (key, max) {
    var value = participantObj[key];
    if (value == null) return '';
    if (typeof value !== 'string') throw new Error(key + ' inválido');
    value = value.trim();
    if (!value || value.length > max) throw new Error(key + ' inválido');
    return value;
  };
  var uid = text('uid', 128), manualId = text('manualParticipantId', 200);
  if (uid && manualId) throw new Error('a inscrição não pode misturar uid e manualParticipantId');
  /* Participante importado/digitado é suportado em TODO torneio. O nome é apenas
   * apresentação — `manualParticipantId` é a identidade estável até (e mesmo após)
   * uma eventual autenticação. A autorização de quem pode criar essa vaga é conferida
   * pela callable; este núcleo só exige que a vaga tenha ID e nome. */
  // IDENTIDADE MANUAL ESTÁVEL: importados e digitados não têm UID, mas nunca podem
  // depender do nome visível — homônimos são pessoas diferentes no mesmo torneio.
  if (!uid && !manualId) throw new Error('a inscrição precisa de uid ou manualParticipantId');
  if (!uid && !(text('name', 240) || text('displayName', 240))) throw new Error('participante manual precisa de nome');
  if (participantObj.ligaActive != null && typeof participantObj.ligaActive !== 'boolean') throw new Error('ligaActive inválido');
  var out = {};
  ['name', 'displayName', 'p1Name', 'p2Name', 'category', 'categorySource'].forEach(function (key) {
    var value = text(key, key === 'categorySource' ? 80 : 240);
    if (value) out[key] = value;
  });
  ['p1Uid', 'p2Uid'].forEach(function (key) {
    var value = text(key, 128);
    if (value) out[key] = value;
  });
  if (participantObj.categories != null) {
    if (!Array.isArray(participantObj.categories) || participantObj.categories.length > 30) throw new Error('categories inválido');
    out.categories = participantObj.categories.map(function (value) {
      if (typeof value !== 'string' || !(value = value.trim()) || value.length > 120) throw new Error('categories inválido');
      return value;
    });
  }
  if (participantObj.categoryIds != null) {
    if (!Array.isArray(participantObj.categoryIds) || participantObj.categoryIds.length > 30) throw new Error('categoryIds inválido');
    out.categoryIds = participantObj.categoryIds.map(function (value) {
      if (typeof value !== 'string' || !(value = value.trim()) || !/^[a-z][a-z0-9_-]{0,63}$/.test(value)) throw new Error('categoryIds inválido');
      return value;
    });
  }
  out.ligaActive = participantObj.ligaActive !== false;
  out.addedAt = String(addedAt || '');
  if (!out.addedAt) throw new Error('addedAt inválido');
  if (uid) {
    out.uid = uid;
    out.selfEnrolled = uid === callerUid;
    if (!out.selfEnrolled) out.addedByUid = callerUid;
  } else {
    out.manualParticipantId = manualId;
    out.selfEnrolled = false;
    out.addedByUid = callerUid;
  }
  return sanitizeAccountParticipant(out);
}

function normalizeExtraUpdates(extraUpdates) {
  if (extraUpdates == null) return null;
  if (!extraUpdates || typeof extraUpdates !== 'object' || Array.isArray(extraUpdates)) throw new Error('extraUpdates inválido');
  var keys = Object.keys(extraUpdates);
  if (keys.some(function (key) { return key !== 'teamOrigins'; })) throw new Error('campo extra de inscrição não permitido');
  var origins = extraUpdates.teamOrigins;
  if (!origins || typeof origins !== 'object' || Array.isArray(origins) || Object.keys(origins).length > 500) throw new Error('teamOrigins inválido');
  var clean = {};
  Object.keys(origins).forEach(function (key) {
    var name = String(key).trim(), value = String(origins[key]).trim();
    if (!name || name.length > 240 || !value || value.length > 40) throw new Error('teamOrigins inválido');
    clean[name] = value;
  });
  return { teamOrigins: clean };
}

// Decide a inscrição a partir do doc atual. Retorna { outcome, participants, updateData, ... }.
// A CF aplica updateData dentro da transação. NÃO stripa nomes (o servidor não tem
// perfil vivo pra reidratar — preservar o nome é o comportamento conservador que o
// próprio cliente adota quando _stripStoredNamesForUidEntries está indisponível).
function computeEnroll(data, participantObj, extraUpdates, nowMs, options) {
  options = options || {};
  // Só a callable pode fornecer este sinal e ela só o faz após confirmar a
  // organização autenticada. O core continua puro para os demais fluxos.
  var organizerManual = options.organizerManual === true && data.status !== 'finished';
  participantObj = sanitizeAccountParticipant(participantObj);
  // Os templates oficiais de Super 8 nascem com uma categoria única. Se o
  // participante não escolheu uma categoria, use a definição atual do torneio;
  // não deduza nem reclassifique inscrições de torneios sem o marcador.
  var templateId = data.creationTemplate && data.creationTemplate.version === 1 && data.creationTemplate.id;
  var hasSelectedCategory = !!(
    String(participantObj.categoryId || '').trim() ||
    (Array.isArray(participantObj.categoryIds) && participantObj.categoryIds.length > 0) ||
    String(participantObj.category || '').trim() ||
    (Array.isArray(participantObj.categories) && participantObj.categories.length > 0)
  );
  if (['super8_individual','super8_doubles','super8_individual_elimination','super8_doubles_elimination'].indexOf(templateId) >= 0 && !hasSelectedCategory) {
    var templateCategories = Array.isArray(data.categoryDefinitions) ? data.categoryDefinitions.filter(function(def) { return def && def.id && def.label; }) : [];
    if (templateCategories.length === 1) {
      participantObj.categoryIds = [String(templateCategories[0].id)];
      participantObj.category = String(templateCategories[0].label);
      participantObj.categories = [String(templateCategories[0].label)];
    }
  }
  var participants = asParticipantsArray(data);
  var openState = enrollmentOpen(data, nowMs);
  if (!openState.open && !organizerManual) {
    var upd = {};
    if (openState.deadlinePassed && data.status !== 'closed') upd.status = 'closed';
    return { outcome: openState.notOpenYet ? 'notOpenYet' : 'closed', participants: participants, updateData: (upd.status ? upd : null) };
  }
  if (isAlreadyEnrolled(participants, participantObj)) {
    return { outcome: 'already', participants: participants, updateData: null };
  }
  var knownStandby = Array.isArray(data.standbyParticipants) ? data.standbyParticipants : [];
  var knownWaitlist = Array.isArray(data.waitlist) ? data.waitlist : [];
  var personSlots = function(p) {
    if (!p || typeof p !== 'object') return 1;
    if (Array.isArray(p.participants) && p.participants.length) return p.participants.length;
    return (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name) ? 2 : 1;
  };
  var waitlistCapacity = parseInt(data.waitlistCapacity, 10) || 0;
  var queueOnWaitlist = function() {
    if (waitlistCapacity <= 0) return null;
    if (isAlreadyEnrolled(knownStandby, participantObj) || isAlreadyEnrolled(knownWaitlist, participantObj)) {
      return { outcome:'alreadyWaitlisted', participants:participants, updateData:null };
    }
    var used = knownStandby.concat(knownWaitlist).reduce(function(sum, p) { return sum + personSlots(p); }, 0);
    if (used + personSlots(participantObj) > waitlistCapacity) return null;
    var entry = cleanUndefined(participantObj);
    var nextStandby = knownStandby.concat([entry]);
    var nextData = Object.assign({}, data, { standbyParticipants:nextStandby });
    var touched = allocateEnrollSeqs(nextData);
    var update = { standbyParticipants:nextStandby, memberUids:computeMemberUids(nextData) };
    touched.forEach(function(key) { if (key !== 'standbyParticipants' && nextData[key] !== undefined) update[key] = nextData[key]; });
    if (extraUpdates) Object.keys(extraUpdates).forEach(function(key) { update[key] = cleanUndefined(extraUpdates[key]); });
    return { outcome:'waitlisted', participants:participants, standbyParticipants:nextStandby,
      updateData:update, entry:entry, waitlist:nextData.waitlist, monarchWaitlist:nextData.monarchWaitlist };
  };
  /* Não deduplicar pessoas pelo nome. Planilhas reais podem ter homônimos, e a
   * identidade canônica já foi validada acima (UID ou manualParticipantId). */
  // v1.6.86 — FASE SORTEADA → LISTA DE ESPERA. Vem ANTES do teto de vagas de propósito:
  // a espera é justamente onde fica quem não tem vaga na rodada, então recusar por
  // "lotado" quem já está indo pra fila não faz sentido. Em Liga com temporada aberta
  // (ligaOpenEnrollment) este era o ramo que NÃO existia: `enrollmentOpen` devolvia
  // open=true e a pessoa era empurrada pra participants depois do sorteio — inscrita,
  // fora dos grupos, fora da espera (Confra ago/2026). Ver waitlist-core._phaseDrawDone.
  if (phaseDrawDone(data) && !organizerManual) {
    if (waitlistCapacity > 0) {
      return queueOnWaitlist() || { outcome:'capacityFull', participants:participants, updateData:null };
    }
    var standby = knownStandby;
    var waitlist = knownWaitlist;
    if (isAlreadyEnrolled(standby, participantObj) || isAlreadyEnrolled(waitlist, participantObj)) {
      return { outcome: 'alreadyWaitlisted', participants: participants, updateData: null };
    }
    var novaEntrada = cleanUndefined(participantObj);
    var newStandby = standby.concat([novaEntrada]);
    var wlData = Object.assign({}, data, { standbyParticipants: newStandby });
    /* materializa os legados E numera o recém-chegado, na ordem da fila (ver o bloco no
     * topo do arquivo). `tocados` diz quais storages precisam ir no pacote de gravação —
     * pode incluir `participants`, `waitlist` e `monarchWaitlist`, não só a espera. */
    var tocados = allocateEnrollSeqs(wlData);
    var wlUpdate = { standbyParticipants: newStandby, memberUids: computeMemberUids(wlData) };
    tocados.forEach(function (k) { if (k !== 'standbyParticipants' && wlData[k] !== undefined) wlUpdate[k] = wlData[k]; });
    if (extraUpdates) {
      Object.keys(extraUpdates).forEach(function (k) { wlUpdate[k] = cleanUndefined(extraUpdates[k]); });
    }
    return {
      outcome: 'waitlisted', participants: participants,
      standbyParticipants: newStandby, updateData: wlUpdate,
      /* a ENTRADA JÁ NUMERADA — é ela que vai para o espelho do roster, não o objeto de
       * intenção: o espelho nasceria sem número e divergente do elenco no mesmo instante */
      entry: novaEntrada,
      waitlist: wlData.waitlist, monarchWaitlist: wlData.monarchWaitlist
    };
  }
  var capMax = parseInt(data.maxParticipants, 10);
  var isDrawMode = data.enrollmentLimitMode === 'draw';
  // A capacidade mostrada na ficha também limita a inscrição por categoria.
  // Registros legados sem categoria explícita continuam sujeitos ao total geral.
  if (!organizerManual && !isDrawMode && (data.maxParticipantsPerCategory || Object.keys(data.maxParticipantsByCategory || {}).length) && Array.isArray(data.combinedCategories)) {
    var categoryNames = function(p) {
      var values = Array.isArray(p.categories) ? p.categories : [];
      if (p.category) values = values.concat([p.category]);
      return values.filter(function(name, i) { return data.combinedCategories.indexOf(name) >= 0 && values.indexOf(name) === i; });
    };
    var limits = data.maxParticipantsByCategory || {};
    var newCategories = categoryNames(participantObj);
    for (var ci = 0; ci < newCategories.length; ci++) {
      var cat = newCategories[ci];
      var limit = Object.prototype.hasOwnProperty.call(limits, cat) ? Number(limits[cat]) : Number(data.maxParticipantsPerCategory);
      if (!Number.isSafeInteger(limit) || limit <= 0) continue;
      var occupied = participants.reduce(function(sum, p) { return sum + (categoryNames(p).indexOf(cat) >= 0 ? personSlots(p) : 0); }, 0);
      if (occupied + personSlots(participantObj) > limit) return queueOnWaitlist() || { outcome: 'capacityFull', participants: participants, updateData: null };
    }
  }
  var occupiedSlots = participants.reduce(function(sum, p) { return sum + personSlots(p); }, 0);
  if (!organizerManual && !isDrawMode && !isNaN(capMax) && capMax > 0 && occupiedSlots + personSlots(participantObj) > capMax) {
    return queueOnWaitlist() || { outcome: 'capacityFull', participants: participants, updateData: null };
  }
  participants = participants.concat([cleanUndefined(participantObj)]);
  var enrollData = Object.assign({}, data, { participants: participants });
  var updateData = { participants: participants, memberUids: computeMemberUids(enrollData) };
  if (extraUpdates) {
    Object.keys(extraUpdates).forEach(function (k) { updateData[k] = cleanUndefined(extraUpdates[k]); });
  }
  var maxP = parseInt(data.maxParticipants, 10);
  var autoClose = false, reachedDraw = false;
  var enrolledSlots = occupiedSlots + personSlots(participantObj);
  if (!organizerManual && !isDrawMode && waitlistCapacity <= 0 && !isNaN(maxP) && maxP > 0 && enrolledSlots >= maxP) {
    updateData.status = 'closed'; autoClose = true;
  }
  if (!organizerManual && isDrawMode && !isNaN(maxP) && maxP > 0 && enrolledSlots >= maxP && !data.waitlistNoticeSent) {
    updateData.waitlistNoticeSent = true; reachedDraw = true;
  }
  return { outcome: 'enrolled', participants: participants, updateData: updateData, autoClose: autoClose, reachedDraw: reachedDraw };
}

// Constrói o PARCEIRO (lado `n`) de uma dupla como inscrito SOLO. Espelha
// window._pairPartnerSolo (js/views/tournaments.js) e o solo() de computeSplitPair
// (pair-core.js) — o solo herda somente o que era POR MEMBRO no torneio (nº de inscrição
// e categoria). Documento legado sem uid nem identificador continua como STRING do nome; vaga
// manual atual volta como objeto para não perder manualParticipantId. Sem identidade/nome → null.
/* ⛔⛔ O NÚMERO DE INSCRIÇÃO NASCE AQUI, DENTRO DA TRANSAÇÃO (24/set/2026).
 * Relato do dono: quem entra na lista de espera aparecia com 1, 2, 3, 4 num torneio com
 * 154 inscritos. MEDIDO: a palavra `Seq` aparecia UMA vez neste arquivo, e era só para
 * herdar o número ao desfazer dupla — ou seja, o servidor NUNCA numerou ninguém. Quem
 * carimbava era o navegador, e só sobre o elenco.
 * ⛔ A regra é a do DOMÍNIO vendorizado, nunca uma segunda cópia aqui: é o mesmo código
 * que o navegador roda, e duas implementações numerariam diferente.
 * ⛔ ORDEM: primeiro materializa o que falta nos LEGADOS, depois o recém-chegado ganha o
 * dele. Ao contrário, quem acabou de chegar pegaria número menor que quem espera há
 * semanas. [[project_numero_de_inscricao_conta_a_espera]] */
var _waitlistDomain = null;
try { _waitlistDomain = require('./vendor/waitlist.js'); } catch (e) { _waitlistDomain = null; }
var _identityDomain = null;
try { _identityDomain = require('./vendor/participant-identity.js'); } catch (e) { _identityDomain = null; }
function _seqHelpers() {
  return {
    participantUids: function (value) {
      if (_identityDomain && typeof _identityDomain.participantUids === 'function') return _identityDomain.participantUids(value);
      return (value && value.uid) ? [String(value.uid)] : [];
    },
    displayName: function (value) {
      if (typeof value === 'string') return value.trim();
      return String((value && (value.displayName || value.name)) || '').trim();
    }
  };
}
/** Numera quem ainda não tem número, na ordem da fila. Devolve os storages tocados. */
function allocateEnrollSeqs(tournamentLike) {
  if (!_waitlistDomain || typeof _waitlistDomain.allocateEnrollSeqs !== 'function') return [];
  try { return _waitlistDomain.allocateEnrollSeqs(tournamentLike, _seqHelpers()) || []; } catch (e) { return []; }
}

function pairPartnerSolo(entry, n) {
  var g = function (suf) { return entry['p' + n + suf]; };
  var uid = g('Uid') || '';
  var manualId = g('ManualId') || '';
  var nome = String(g('Name') || '').trim();
  // REGRESSÃO: ao desinscrever o colega de uma dupla, este caminho convertia até a vaga
  // manual moderna em string. A string perde manualParticipantId e depois não pode ser
  // localizada por espelho, número de inscrição ou outra dupla. Só o documento legado que
  // realmente não possui ID continua string para não reescrever sua semântica.
  if (!uid && !manualId) return nome || null;
  var o = { ligaActive: true };
  if (uid) o.uid = uid;
  if (!uid && manualId) {
    o.manualParticipantId = manualId;
    if (nome) { o.displayName = nome; o.name = nome; }
  }
  if (g('Seq') != null) o.enrollSeq = g('Seq');
  // Conta autenticada permanece somente pelo UID. Perfil (inclusive nome) é
  // resolvido na leitura; somente a vaga manual conserva seu rótulo digitado.
  if (entry.category) o.category = entry.category;
  if (Array.isArray(entry.categories)) o.categories = entry.categories.slice();
  if (entry.categorySource) o.categorySource = entry.categorySource;
  return o;
}

// Decide a desinscrição (self) a partir do doc atual. Quem sai é o uid.
// v1.5.x — DUPLA NÃO SOME O PARCEIRO: se o uid está numa DUPLA, a dupla é DESFEITA
// e o PARCEIRO fica como inscrito SOLO ("sem dupla"), continuando no torneio — mesmo
// comportamento que o organizador já tem ao remover 1 da dupla (removeParticipantFunction
// → _pairPartnerSolo). Antes a entrada inteira era filtrada e o parceiro sumia.
// Também: o uid do que saiu tem que sair de TODO slot (uid/p1Uid/p2Uid) — senão
// _userMatchesParticipant ainda o vê inscrito e "Inscrever-se" vira no-op. Iterar
// (não filtrar por 1º match) também limpa DUPLICATAS: o uid é removido de todas as
// entradas em que aparece. Time >2 (participants[]) segue removendo a entrada inteira.

// A pessoa JÁ ESTÁ COLOCADA no sorteio? (grupo do Rei/Rainha, grupo comum ou jogo)
//
// Não basta "o sorteio saiu": quem se inscreveu DEPOIS e está na lista de espera ainda pode
// sair limpo, porque não ocupa vaga nenhuma. O que não pode sair é quem já tem lugar na
// estrutura — tirá-lo de `participants` deixa a vaga ocupada por um fantasma.
function isPlacedInDraw(data, uid) {
  if (!data || !uid) return false;
  var achou = false;
  var olhaLista = function (arr) {
    if (achou || !Array.isArray(arr)) return;
    if (arr.indexOf(uid) !== -1) achou = true;
  };
  (Array.isArray(data.rounds) ? data.rounds : []).forEach(function (r) {
    if (!r) return;
    (Array.isArray(r.monarchGroups) ? r.monarchGroups : []).forEach(function (g) {
      if (g) olhaLista(g.playersUids);
    });
    (Array.isArray(r.matches) ? r.matches : []).forEach(function (m) {
      if (!m) return; olhaLista(m.team1Uids); olhaLista(m.team2Uids);
    });
  });
  (Array.isArray(data.groups) ? data.groups : []).forEach(function (g) {
    if (g) { olhaLista(g.playersUids); olhaLista(g.playerUids); }
  });
  (Array.isArray(data.matches) ? data.matches : []).forEach(function (m) {
    if (!m) return; olhaLista(m.team1Uids); olhaLista(m.team2Uids);
  });
  return achou;
}

function computeDeenroll(data, userUid) {
  var participants = asParticipantsArray(data);

  // ⛔ DEPOIS DE COLOCADA NO SORTEIO, SAIR NÃO É REMOVER — É DESATIVAR.
  //
  // Ordem do dono (22/ago/2026), depois de a Juliana Reis sumir de `participants` deixando
  // a vaga dela ocupada no R1 Grupo M: _"o melhor seria a pessoa não poder se desinscrever
  // silenciosamente. e deixar coisas quebradas."_
  //
  // O estrago medido: 34 grupos × 4 = 136 vagas, mas só 135 inscritos — um lugar que não é
  // de ninguém, contagem ÍMPAR, e a fase 2 (que forma dupla dentro do grupo) sem como
  // fechar aquele grupo. Os jogos dela já tinham placar; o histórico continuava lá.
  //
  // A peça certa já existe no app e é a MESMA do W.O.: `ligaActive: false` — a pessoa para
  // de jogar, a estrutura mantém a vaga e o histórico. É exatamente o que o dono já queria
  // pra ela (W.O. no início da fase 2, depois de a dupla passar no sorteio).
  //
  // A regra é ESTRUTURAL, não sobre quem clicou: vale pra pessoa e pro organizador. Quem
  // precisa mesmo tirar alguém da estrutura usa W.O./substituição, que sabe recompor o
  // grupo. [[project_wo_always_deactivates]] · [[project_roster_guard_single_rule]]
  if (isPlacedInDraw(data, userUid)) {
    var mexeu = false;
    var comInativo = participants.map(function (p) {
      if (!p || typeof p !== 'object') return p;
      if (participantUids(p).indexOf(userUid) === -1) return p;
      if (p.ligaActive === false) return p;                 // já estava fora: nada a fazer
      mexeu = true;
      return Object.assign({}, p, { ligaActive: false, selfDeactivatedAt: new Date().toISOString() });
    });
    if (!mexeu) return { outcome: 'notFound', participants: participants, updateData: null };
    return {
      outcome: 'deactivated',
      placed: true,
      participants: comInativo,
      updateData: { participants: comInativo }             // memberUids NÃO muda: ela segue no torneio
    };
  }

  var changed = false;
  var newParticipants = [];
  participants.forEach(function (p) {
    if (!p || typeof p !== 'object') { newParticipants.push(p); return; } // string guest
    var isPair = !!((p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name));
    if (isPair && (p.p1Uid === userUid || p.p2Uid === userUid)) {
      var keep = pairPartnerSolo(p, p.p1Uid === userUid ? 2 : 1);
      changed = true;
      if (keep) newParticipants.push(keep); // parceiro sobrevive (solo ou string fictícia)
      return;
    }
    if (participantUids(p).indexOf(userUid) !== -1) { changed = true; return; } // solo/time → remove
    newParticipants.push(p);
  });
  if (!changed) {
    return { outcome: 'notFound', participants: participants, updateData: null };
  }
  var deenrollData = Object.assign({}, data, { participants: newParticipants });
  return {
    outcome: 'deenrolled',
    participants: newParticipants,
    updateData: { participants: newParticipants, memberUids: computeMemberUids(deenrollData) }
  };
}

// Retira a própria inscrição da lista de espera sem usar nome ou e-mail como
// identidade. A Function aplica o update dentro da mesma transação que leu o
// torneio; o navegador só envia a intenção.
function computeLeaveStandby(data, userUid) {
  var standby = Array.isArray(data.standbyParticipants) ? data.standbyParticipants : [];
  var waitlist = Array.isArray(data.waitlist) ? data.waitlist : [];
  var matchesUid = function (p) { return participantUids(p).indexOf(userUid) !== -1; };
  var newStandby = standby.filter(function (p) { return !matchesUid(p); });
  var newWaitlist = waitlist.filter(function (p) { return !matchesUid(p); });
  if (newStandby.length === standby.length && newWaitlist.length === waitlist.length) {
    return { outcome: 'notFound', standbyParticipants: standby, waitlist: waitlist, updateData: null };
  }
  var updated = Object.assign({}, data, {
    standbyParticipants: newStandby,
    waitlist: newWaitlist
  });
  return {
    outcome: 'removed',
    standbyParticipants: newStandby,
    waitlist: newWaitlist,
    updateData: {
      standbyParticipants: newStandby,
      waitlist: newWaitlist,
      memberUids: computeMemberUids(updated)
    }
  };
}

module.exports = {
  participantUids, computeMemberUids, cleanUndefined, phaseDrawDone, isPlacedInDraw,
  enrollmentOpen, isAlreadyEnrolled, sanitizeAccountParticipant, normalizeParticipantIntent, normalizeExtraUpdates, computeEnroll, computeDeenroll, computeLeaveStandby
};
