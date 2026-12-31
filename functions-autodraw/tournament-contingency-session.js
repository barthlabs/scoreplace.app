'use strict';

const { createHash, timingSafeEqual } = require('node:crypto');
const protocol = require('./vendor/tournament-contingency-protocol');
const receipts = require('./operation-receipt-core');

const FLAG = '_meta/tournamentContingency';
const HANDOFF_MS = 15 * 60 * 1000;
const START_MS = 72 * 60 * 60 * 1000;
const HASH = /^[a-f0-9]{64}$/;
const ROOT_ID = /^[A-Za-z0-9_-]{1,180}$/;

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function lifecycleState(data, now) {
  if (!data?.estado || data.estado === 'active') return 'active';
  if (data.estado === 'merged' || data.estado === 'deleted') return data.estado;
  const expires = Date.parse(data.expiresAt || '') || 0;
  return expires && now > expires ? 'active' : data.estado;
}

function lockRef(db, tournamentId) {
  return db.collection('offlineTournamentLocks').doc(tournamentId);
}

function archiveRef(db, sessionId) { return db.collection('offlineTournamentArchives').doc(sessionId); }

function ownerRef(db, ownerUid) {
  return db.collection('offlineOrganizerLocks').doc(ownerUid);
}

function fail(HttpsError, code, reason, message) {
  throw new HttpsError(code, message, { reason });
}

function idOrThrow(id, HttpsError) {
  if (typeof id !== 'string' || !ROOT_ID.test(id) || id.startsWith('sb_')) {
    fail(HttpsError,'invalid-argument','invalid-tournament','Torneio inválido para o Modo Quadra.');
  }
  return id;
}

function normalizeUuid(value, HttpsError) {
  if (typeof value !== 'string' || !receipts.UUID_V4_RE.test(value)) {
    fail(HttpsError,'invalid-argument','invalid-session','Identificador da sessão inválido.');
  }
  return value.toLowerCase();
}

function secretDigest(secret, HttpsError) {
  if (typeof secret !== 'string' || !HASH.test(secret)) {
    fail(HttpsError,'invalid-argument','invalid-proof','Credencial do aparelho inválida.');
  }
  return digest(secret);
}

function sameDigest(left, right) {
  return typeof left === 'string' && HASH.test(left) && timingSafeEqual(Buffer.from(left,'hex'), Buffer.from(right,'hex'));
}

async function requireEnabled(tx, db, HttpsError, draining = false) {
  const flag = (await tx.get(db.doc(FLAG))).data();
  const isProduction = process.env.GCLOUD_PROJECT === 'scoreplace-app';
  const openForNew = flag?.enabled === true &&
    (!isProduction || (flag.schema === 1 && HASH.test(flag.writerProof || '')));
  const existingOnly = draining && flag?.drainExisting === true && (!isProduction || flag.schema === 1);
  if (!openForNew && !existingOnly) {
    fail(HttpsError,'failed-precondition','contingency-disabled','Modo Quadra indisponível.');
  }
}

function requireOwner(t, uid, HttpsError) {
  if (!t || t.creatorUid !== uid || (t.organizerUid && t.organizerUid !== uid)) {
    fail(HttpsError,'permission-denied','organizer-required','Só o titular do torneio pode operar em contingência.');
  }
}

async function readBinding(tx, db, tournamentId, uid, HttpsError) {
  const ref = lockRef(db,tournamentId);
  const [lock, owner] = await Promise.all([tx.get(ref),tx.get(ownerRef(db,uid))]);
  const existing = lock.data(), reserved = owner.data();
  if (existing && (!reserved || reserved.sessionId !== existing.sessionId ||
      reserved.tournamentId !== tournamentId || existing.ownerUid !== uid || existing.schema !== 1)) {
    fail(HttpsError,'failed-precondition','invalid-binding','A reserva do aparelho precisa de conferência.');
  }
  if (reserved && !existing) {
    fail(HttpsError,'failed-precondition','organizer-reserved','Este organizador já tem um torneio reservado para o Modo Quadra.');
  }
  return { ref, existing };
}

function makePrepare({ db, HttpsError, readTournament, proveBase, now = Date.now }) {
  return async function prepare(request) {
    const uid = request.auth?.uid;
    if (!uid) fail(HttpsError,'unauthenticated','organizer-required','Entre na sua conta.');
    const input = request.data || {};
    const tournamentId = idOrThrow(input.tournamentId,HttpsError);
    const sessionId = normalizeUuid(input.sessionId,HttpsError);
    const deviceId = normalizeUuid(input.deviceId,HttpsError);
    const proofHash = secretDigest(input.sessionProof,HttpsError);
    if (typeof input.baseVersion !== 'string' || !HASH.test(input.baseVersion)) {
      fail(HttpsError,'invalid-argument','invalid-base','A cópia local ainda precisa ser confirmada.');
    }
    const tournamentRef = db.collection('tournaments').doc(tournamentId);
    return db.runTransaction(async tx => {
      await requireEnabled(tx,db,HttpsError);
      const root = await tx.get(tournamentRef);
      const rootData = root.data();
      requireOwner(rootData,uid,HttpsError);
      if (rootData.status === 'finished' || rootData.pendingDraw || rootData.testModeEnabled === true ||
          rootData.isSandbox === true) {
        fail(HttpsError,'failed-precondition','tournament-unavailable','O torneio não está disponível para o Modo Quadra.');
      }
      const lifecycle = await tx.get(db.collection('userLifecycle').doc(uid));
      if (lifecycleState(lifecycle.data(),now()) !== 'active') {
        fail(HttpsError,'failed-precondition','organizer-unavailable','A conta da organização está indisponível.');
      }
      const { ref, existing } = await readBinding(tx,db,tournamentId,uid,HttpsError);
      const identical = existing && existing.sessionId === sessionId && existing.deviceId === deviceId &&
        sameDigest(existing.proofHash,proofHash) && existing.handoffUntil === null;
      const handoff = existing && existing.sessionId === sessionId && existing.proofHash === null &&
        now() < existing.handoffUntil;
      if (existing && !identical && !handoff) {
        fail(HttpsError,'failed-precondition','device-reserved','Este torneio já está reservado para outro aparelho.');
      }
      if (identical && existing.baseVersion === input.baseVersion && now() < (existing.startPermitUntil || 0)) {
        return { ok:true, sessionId, deviceId, cursor:existing.cursor, baseVersion:existing.baseVersion, startPermitUntil:existing.startPermitUntil };
      }
      const t = await readTournament(tx,tournamentRef,tournamentId);
      const baseVersion = await proveBase(tx,tournamentRef,root,t);
      if (baseVersion !== input.baseVersion) {
        fail(HttpsError,'aborted','base-changed','O torneio mudou. Atualize a cópia local.');
      }
      const cursor = existing?.cursor ?? 0;
      const startPermitUntil = now() + START_MS;
      if (existing) {
        tx.update(ref,{ deviceId, proofHash, handoffUntil:null, baseVersion, startPermitUntil });
      } else {
        tx.create(ref,{ schema:1, sessionId, deviceId, proofHash, tournamentId, ownerUid:uid,
          operatorUid:uid, cursor, handoffUntil:null, baseVersion, startPermitUntil, armedAt:new Date(now()) });
        tx.create(ownerRef(db,uid),{ schema:1, tournamentId, sessionId });
      }
      return { ok:true, sessionId, deviceId, cursor, baseVersion, startPermitUntil };
    });
  };
}

function makeRecovery({ db, HttpsError, administratorUid, now = Date.now }) {
  return async function recover(request) {
    if (request.auth?.uid !== administratorUid) {
      fail(HttpsError,'permission-denied','administrator-required','A recuperação precisa da administração da plataforma.');
    }
    const input = request.data || {};
    const tournamentId = idOrThrow(input.tournamentId,HttpsError);
    const sessionId = normalizeUuid(input.sessionId,HttpsError);
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (reason.length < 8 || reason.length > 500) {
      fail(HttpsError,'invalid-argument','invalid-reason','Informe o motivo da troca de aparelho.');
    }
    const root = db.collection('tournaments').doc(tournamentId);
    const audit = db.collection('offlineTournamentRecoveryAudit').doc();
    return db.runTransaction(async tx => {
      const ownerUid = (await tx.get(root)).data()?.creatorUid;
      if (!ownerUid) fail(HttpsError,'not-found','tournament-missing','Torneio não encontrado.');
      const { ref, existing } = await readBinding(tx,db,tournamentId,ownerUid,HttpsError);
      if (!existing || existing.sessionId !== sessionId) {
        fail(HttpsError,'failed-precondition','invalid-session','A reserva atual mudou.');
      }
      const at = now(), until = at + HANDOFF_MS;
      tx.update(ref,{ deviceId:null, proofHash:null, handoffUntil:until });
      tx.create(audit,{ schema:1, tournamentId, ownerUid, sessionId, previousDeviceId:existing.deviceId,
        cursor:existing.cursor, action:'handoff', actorUid:administratorUid, reason, at:new Date(at) });
      return { ok:true, handoffUntil:until };
    });
  };
}

async function authorizeReplay(tx, db, tournamentId, t, uid, envelope, proofHash, HttpsError) {
  if (process.env.SP_OPERATION_REGION) {
    fail(HttpsError,'failed-precondition','device-reserved','Sincronize pelo aparelho responsável pelo Modo Quadra.');
  }
  await requireEnabled(tx,db,HttpsError,true);
  requireOwner(t,uid,HttpsError);
  const { ref, existing } = await readBinding(tx,db,tournamentId,uid,HttpsError);
  if (!existing || existing.sessionId !== envelope.sessionId || existing.deviceId !== envelope.deviceId ||
      existing.handoffUntil !== null || !sameDigest(existing.proofHash,proofHash)) {
    fail(HttpsError,'permission-denied','invalid-session','Este aparelho não é o responsável pelo Modo Quadra.');
  }
  return { ref, cursor:existing.cursor, binding:existing };
}

function classifyReplay(cursor, envelope, prior, prepared, HttpsError) {
  if (prior && !prior.contingency) {
    fail(HttpsError,'failed-precondition','receipt-mismatch','O recibo pertence a outra intenção.');
  }
  const decision = protocol.classifySequence(cursor,envelope,prior?.contingency);
  if (decision.kind === 'replay' && !receipts.matches(prior,prepared)) {
    fail(HttpsError,'failed-precondition','receipt-mismatch','O recibo pertence a outra intenção.');
  }
  if (decision.kind === 'reject') {
    fail(HttpsError,decision.reason === 'gap' ? 'aborted' : 'failed-precondition',decision.reason,
      'A sequência do Modo Quadra precisa ser conferida.');
  }
  return decision.kind;
}

function parseCommand(input, type, HttpsError) {
  if (!input.contingencyEnvelope) return null;
  if (input.sandbox === true) {
    fail(HttpsError,'invalid-argument','invalid-tournament','Não há Modo Quadra no sandbox.');
  }
  const proofHash = secretDigest(input.sessionProof,HttpsError);
  let envelope;
  try { envelope = protocol.parseEnvelope(input.contingencyEnvelope); }
  catch (error) {
    fail(HttpsError,'invalid-argument',error.code,'Operação local inválida.');
  }
  if (envelope.type !== type) {
    fail(HttpsError,'invalid-argument','operation-unsupported','A operação não corresponde a este comando.');
  }
  return { envelope, proofHash };
}

async function authorizeOnlineMutation(tx,db,ref,t,uid,permit,HttpsError) {
  if (ref.parent.id !== 'tournaments') return;
  const lock = await tx.get(lockRef(db,ref.id));
  if (!lock.exists && !permit) return;
  if (!permit || process.env.SP_OPERATION_REGION) {
    fail(HttpsError,'failed-precondition','device-reserved','Use o aparelho responsável pelo Modo Quadra.');
  }
  const envelope = {
    sessionId:normalizeUuid(permit.sessionId,HttpsError),
    deviceId:normalizeUuid(permit.deviceId,HttpsError)
  };
  const binding = await authorizeReplay(tx,db,ref.id,t,uid,envelope,secretDigest(permit.sessionProof,HttpsError),HttpsError);
  if (!Number.isSafeInteger(permit.cursor) || permit.cursor !== binding.cursor) {
    fail(HttpsError,'aborted','gap','Confirme a sincronização antes de editar o torneio.');
  }
}

async function beginMutation(tx, db, ref, t, uid, offline, HttpsError, onlinePermit) {
  if (!offline) {
    await authorizeOnlineMutation(tx,db,ref,t,uid,onlinePermit,HttpsError);
    return null;
  }
  const { envelope } = offline;

  const prepared = receipts.prepare({ operationId:envelope.operationId, actorUid:uid,
    parentPath:ref.path, kind:'offline-' + envelope.type, target:envelope.matchId,
    action:envelope.type, payload:envelope });
  const receiptRef = ref.collection('operationReceipts').doc(prepared.id);
  const previous = (await tx.get(receiptRef)).data();
  if (envelope.type === 'finish' && previous?.contingency) {
    const archived = (await tx.get(archiveRef(db,envelope.sessionId))).data();
    if (archived?.tournamentId === ref.id && archived.ownerUid === uid &&
        archived.operationId === envelope.operationId && archived.deviceId === envelope.deviceId &&
        archived.cursor === envelope.seq && sameDigest(archived.proofHash,offline.proofHash)) {
      requireOwner(t,uid,HttpsError);
      classifyReplay(archived.cursor,envelope,previous,prepared,HttpsError);
      return { replay:receipts.replay(previous) };
    }
  }
  const session = await authorizeReplay(tx,db,ref.id,t,uid,envelope,offline.proofHash,HttpsError);
  if (classifyReplay(session.cursor,envelope,previous,prepared,HttpsError) === 'replay') {
    return { replay:receipts.replay(previous) };
  }
  if (envelope.type === 'start' && envelope.seq > session.cursor && !(Date.now() < session.binding.startPermitUntil)) {
    fail(HttpsError,'failed-precondition','start-window-expired','Atualize a autorização do aparelho para iniciar a chave.');
  }
  return { commit(reply, finish = false) {
    const doc = receipts.document(prepared,reply);
    const { sessionId,deviceId,seq,operationId } = envelope;
    doc.contingency = { sessionId,deviceId,seq,operationId };
    delete doc.expireAt;
    tx.create(receiptRef,doc);
    if (finish) {
      const { proofHash } = session.binding;
      tx.create(archiveRef(db,sessionId),{ schema:1, tournamentId:ref.id, ownerUid:uid, deviceId,
        operationId, cursor:seq, proofHash, reason:'finished', at:new Date() });
      tx.delete(session.ref);
      tx.delete(ownerRef(db,uid));
    } else {
      tx.update(session.ref,{cursor:seq});
    }
    return reply;
  } };
}

function presenceState(absent,present,confirmed) {
  return confirmed ? 'confirmed' : absent ? 'absent' : present ? 'present' : 'empty';
}

function assertPresence(current,key,envelope,HttpsError) {
  const expected = envelope.precondition;
  if (expected.targetKey !== key || expected.status !== current) {
    fail(HttpsError,'aborted','roster-conflict','A presença deste atleta mudou no servidor.');
  }
}

function assertCourt(match,lineup,released,envelope,HttpsError) {
  const before = envelope.precondition;
  const current = protocol.projectPrecondition(match,lineup);
  if (!current || JSON.stringify(current)!==JSON.stringify(before.game) ||
      (match.court || null)!==before.court || !!match.courtCalledAt!==before.called ||
      !!released!==before.released) {
    fail(HttpsError,'aborted','court-conflict','O jogo ou a quadra mudou antes da sincronização.');
  }
}

module.exports = { authorizeReplay, classifyReplay, digest, lifecycleState, requireEnabled, lockRef,
  makePrepare, makeRecovery, idOrThrow, secretDigest, protocol, parseCommand, beginMutation, authorizeOnlineMutation, presenceState, assertPresence, assertCourt };
