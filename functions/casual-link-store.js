'use strict';

const { randomUUID } = require('node:crypto');
const { pairId } = require('./amizade-authority-core');
const { authorize, normalize } = require('./notification-authority-core');
const { buildCasualRecord } = require('./casual-match-history-core');
const { proposeLink, decideLink } = require('./casual-link-core');

function assertLink(condition, code, message) {
  if (!condition) throw Object.assign(new Error(message), { code });
}

function isId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_.-]{1,200}$/.test(value) && value !== '.' && value !== '..';
}

function actualProfile(snapshot) {
  const user = snapshot.exists && snapshot.data();
  return user && user.deleted !== true && !user.deletedAt && !user.mergedInto ? user : null;
}

async function relationship(tx, db, from, to, type) {
  if (!isId(from) || !isId(to) || from === to) return null;
  const users = db.collection('users');
  const [sender, target, friend] = await tx.getAll(users.doc(from), users.doc(to),
    db.collection('friendships').doc(pairId(from, to)));
  const author = actualProfile(sender);
  const recipient = actualProfile(target);
  if (!author || !recipient) return null;
  const decision = authorize({ type }, {
    callerUid: from, targetUid: to, areFriends: friend.exists && friend.get('status') === 'accepted'
  });
  if (!decision.allowed) return null;
  return { author, recipient, scope: decision.scope, targetRef: target.ref };
}

function writeNotice(tx, facts, fromUid, noticeId, payload, now) {
  tx.create(facts.targetRef.collection('notifications').doc(noticeId), {
    ...normalize(payload), fromUid, fromName: String(facts.author.displayName || '').slice(0, 240),
    createdAt: now, read: false, deliveryScope: facts.scope
  });
}

function propose(db, uid, { matchId, targetUid, slot, expectedGuest }) {
  assertLink(isId(matchId) && isId(targetUid), 'invalid-argument', 'Partida ou destinatário inválido.');
  const matchRef = db.collection('casualMatches').doc(matchId);
  const id = randomUUID();
  const now = new Date().toISOString();
  return db.runTransaction(async tx => {
    const match = (await tx.get(matchRef)).data();
    const planned = proposeLink(match, { uid, targetUid, slot, expectedGuest, id, now });
    if (planned.outcome !== 'proposed') return { outcome: planned.outcome, requestId: planned.id || null };
    const type = 'casual_link_request';
    const facts = await relationship(tx, db, uid, targetUid, type);
    assertLink(facts, 'permission-denied', 'A sugestão pertence a uma amizade ativa.');
    assertLink(facts.recipient.notifyPlatform !== false, 'failed-precondition',
      'O destinatário desativou notificações na plataforma.');
    const sport = String(match.sport || 'Partida casual').slice(0, 100);
    const guest = planned.request.guestName.slice(0, 200);
    writeNotice(tx, facts, uid, 'casual-link-' + id, {
      type, title: 'Confirme sua participação', message: 'Você jogou essa partida casual?',
      casualMatchDocId: matchId, casualRoomCode: match.roomCode || '', casualSport: sport,
      casualGuestName: guest, casualSlotIndex: planned.request.slotIndex, requestId: id
    }, now);
    tx.create(matchRef.collection('linkRequests').doc(id), planned.request);
    tx.update(matchRef, planned.patch);
    return { outcome: planned.outcome, requestId: id };
  });
}

function resolve(db, uid, { matchId, requestId, notificationId, action }) {
  assertLink(isId(matchId) && (isId(requestId) || !requestId && isId(notificationId)) &&
    (action === 'accept' || action === 'reject'), 'invalid-argument', 'Partida ou solicitação inválida.');
  const matchRef = db.collection('casualMatches').doc(matchId);
  const userRef = db.collection('users').doc(uid);
  const now = new Date().toISOString();
  return db.runTransaction(async tx => {
    const legacy = !requestId;
    let notice = null;
    if (legacy) {
      const snap = await tx.get(userRef.collection('notifications').doc(notificationId));
      notice = snap.data();
      assertLink(notice && notice.type === 'casual_link_request' && notice.casualMatchDocId === matchId &&
        !notice.requestId && isId(notice.fromUid) && typeof notice.casualGuestName === 'string' &&
        notice.casualGuestName.trim() && Number.isFinite(Date.parse(notice.createdAt)), 'failed-precondition', 'A notificação não identifica uma sugestão pendente.');
    }
    const decisionId = requestId || 'legacy.' + uid + '.' + notificationId;
    const receiptRef = matchRef.collection('linkReceipts').doc(decisionId);
    const [matchSnapshot, receiptSnapshot, userSnapshot] = await tx.getAll(matchRef, receiptRef, userRef);
    const profile = actualProfile(userSnapshot);
    assertLink(profile, 'permission-denied', 'Entre com uma conta ativa.');
    const match = matchSnapshot.data();
    const receipt = receiptSnapshot.data();
    let trustedRequest = null;
    if (!legacy && !receipt) {
      trustedRequest = (await tx.get(matchRef.collection('linkRequests').doc(requestId))).data();
      assertLink(trustedRequest && trustedRequest.suggestedUid === uid, 'permission-denied',
        'A sugestão não pertence a esta conta.');
    }
    const planned = decideLink(match, {
      uid, requestId, action, profile, now, receipt, trustedRequest,
      legacySlotIndex: notice?.casualSlotIndex, legacyGuest: notice?.casualGuestName,
      legacyFromUid: notice?.fromUid, legacyCreatedAt: notice?.createdAt
    });
    if (planned.replayed) return { outcome: planned.outcome, replayed: true };
    const matchPatch = planned.patch;
    const accepted = planned.outcome === 'accepted';
    const rejected = planned.outcome === 'rejected';
    const type = accepted ? 'casual_link_accepted' : 'casual_link_rejected';
    const reply = accepted || rejected ? await relationship(tx, db, uid, planned.request.suggestedBy, type) : null;
    if (accepted) {
      assertLink(reply, 'permission-denied', 'A amizade não está mais ativa. Solicite um novo vínculo.');
      const projection = buildCasualRecord(matchId, { ...match, ...matchPatch });
      assertLink(projection && projection.recipients.includes(uid), 'failed-precondition',
        'A escalação do histórico precisa ser conferida.');
      tx.set(userRef.collection('matchHistory').doc(projection.matchId), projection.record);
    }
    if (reply && reply.recipient.notifyPlatform !== false) {
      writeNotice(tx, reply, uid, 'casual-link-reply-' + decisionId, {
        type, title: 'Vínculo de partida casual',
        message: accepted ? 'A participação na partida casual foi confirmada.' : 'A sugestão de participação foi recusada.',
        casualMatchDocId: matchId, casualRoomCode: match.roomCode || ''
      }, now);
    }
    tx.update(matchRef, matchPatch);
    if (trustedRequest) tx.delete(matchRef.collection('linkRequests').doc(requestId));
    tx.create(receiptRef, { uid, action, outcome: planned.outcome, decidedAt: now });
    return { outcome: planned.outcome, replayed: false };
  });
}

module.exports = { propose, resolve };
