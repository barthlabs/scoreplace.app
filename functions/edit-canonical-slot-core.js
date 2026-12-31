'use strict';

const crypto = require('crypto');
const { registrationId, UNCATEGORIZED_CATEGORY_ID } = require('./registration-core');
const { enroll, indexRegistrations } = require('./registration-mutations-core');
const { normalizeName } = require('./manual-name-unique-core');
const slots = require('./vendor/participant-slot-core');

const text = (value) => typeof value === 'string' ? value.trim() : '';
const active = (item) => item && item.status === 'confirmed';

function planFixedPair(tournamentId, registrations, identity, categoryId, expectedName, newName, manualId, targetUid) {
  const name = text(newName).replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 120 || /[<>\x00-\x1f]/.test(name)) throw new Error('nome inválido');
  const target = text(targetUid);
  const all = Array.from(indexRegistrations(tournamentId, registrations).values());
  const source = all.filter((item) => active(item) && item.categoryId === categoryId &&
    (identity.uid ? item.participantUid === identity.uid : item.manualParticipantId === identity.manualParticipantId));
  if (source.length !== 1 || !source[0].fixedPairId) throw new Error('vaga confirmada em dupla não encontrada');
  const current = source[0];
  if (current.participantKind !== (identity.uid ? 'account' : 'manual')) throw new Error('identidade divergente');
  if (current.participantKind === 'manual' && normalizeName(current.manualDisplayName) !== normalizeName(expectedName)) {
    throw new Error('nome da vaga mudou; atualize a análise');
  }
  const pair = all.filter((item) => active(item) && item.fixedPairId === current.fixedPairId);
  if (pair.length !== 2 || pair.some((item) => item.categoryId !== categoryId)) throw new Error('dupla canônica inconsistente');
  const partner = pair.find((item) => item.registrationId !== current.registrationId);
  if (!partner) throw new Error('parceiro não encontrado');
  const partnerName = partner.participantKind === 'manual' ? partner.manualDisplayName : '';
  if (partnerName && normalizeName(partnerName) === normalizeName(name)) throw new Error('os integrantes da dupla precisam ser diferentes');
  // Nome de conta vem do perfil público verificado pelo servidor; identidade é UID.
  // Homônimos conta/manual são válidos, mas nomes manuais seguem únicos.
  if (!target && all.some((item) => active(item) && item.registrationId !== current.registrationId &&
    item.participantKind === 'manual' && normalizeName(item.manualDisplayName) === normalizeName(name))) {
    throw new Error('já existe inscrito com este nome');
  }
  if (target) {
    if (target === current.participantUid || target === partner.participantUid) throw new Error('conta já ocupa esta dupla');
    const key = 'uid:' + target;
    const id = registrationId(key, categoryId);
    const existing = all.find((item) => item.registrationId === id);
    if (existing && (existing.participantKind !== 'account' || existing.participantUid !== target)) throw new Error('identidade de destino divergente');
    if (existing && existing.status !== 'withdrawn') throw new Error('conta já inscrita nesta categoria');
    if (existing && !['', 'left', 'organizer_replaced'].includes(text(existing.withdrawnReason))) throw new Error('inscrição histórica não pode ser reativada');
    // A vaga competitiva conserva o ID para classificações por equipe/dupla.
    // Classificações individuais congeladas ainda são recusadas pela callable.
    // A identidade de quem jogou cada partida vive no instantâneo do jogo.
    const newPairId = current.fixedPairId;
    const updates = [Object.assign({}, current, { status: 'withdrawn', fixedPairId: null, withdrawnReason: 'organizer_replaced' }),
      Object.assign({}, partner, { fixedPairId: newPairId })];
    const creates = [];
    if (existing) updates.push(Object.assign({}, existing, { status: 'confirmed', validationState: 'approved', fixedPairId: newPairId, withdrawnReason: null }));
    else creates.push({ registrationId: id, tournamentId, categoryId, originCategoryId: categoryId,
      participantKey: key, participantKind: 'account', participantUid: target, manualParticipantId: null,
      status: 'confirmed', validationState: 'approved', fixedPairId: newPairId });
    return { source: current, partner, newName: name, newIdentity: { uid: target }, newPairId,
      changes: { updates, creates } };
  }
  if (current.participantKind === 'manual') {
    if (normalizeName(current.manualDisplayName) === normalizeName(name)) throw new Error('nome sem alteração');
    const generatedManualId = text(manualId) || 'org-' + crypto.randomUUID();
    if (all.some((item) => item.manualParticipantId === generatedManualId)) throw new Error('identidade manual já existe');
    const key = 'manual:' + generatedManualId;
    const newId = registrationId(key, categoryId);
    const replacement = Object.assign({}, current, {
      registrationId: newId, participantKey: key, manualParticipantId: generatedManualId,
      manualDisplayName: name, fixedPairId: current.fixedPairId,
      replacedManualParticipantId: current.manualParticipantId,
    });
    delete replacement.withdrawnReason;
    return { source: current, partner, newName: name, newIdentity: { manualParticipantId: generatedManualId },
      newPairId: current.fixedPairId,
      changes: { updates: [Object.assign({}, current, { status: 'withdrawn', fixedPairId: null,
        withdrawnReason: 'organizer_replaced' })], creates: [replacement] } };
  }
  const generated = text(manualId) || 'org-' + crypto.randomUUID();
  if (all.some((item) => item.manualParticipantId === generated)) throw new Error('identidade manual já existe');
  const key = 'manual:' + generated;
  const newId = registrationId(key, categoryId);
  const newPairId = current.fixedPairId;
  const replacement = Object.assign({}, current, { registrationId: newId, participantKey: key,
    participantKind: 'manual', participantUid: null, manualParticipantId: generated, manualDisplayName: name,
    fixedPairId: newPairId, replacedParticipantUid: current.participantUid });
  delete replacement.withdrawnReason;
  return { source: current, partner, newName: name, newIdentity: { manualParticipantId: generated }, newPairId,
    changes: { updates: [Object.assign({}, current, { status: 'withdrawn', fixedPairId: null, withdrawnReason: 'organizer_replaced' }),
      Object.assign({}, partner, { fixedPairId: newPairId })], creates: [replacement] } };
}

function planSolo(tournamentId,all,current,identity,categoryId,expectedName,newName,manualId,targetUid) {
  const name=text(newName).replace(/\s+/g,' '), target=text(targetUid);
  if(name.length<2 || name.length>120 || /[<>\x00-\x1f]/.test(name)) throw new Error('nome inválido');
  if(current.participantKind==='manual' && normalizeName(current.manualDisplayName)!==normalizeName(expectedName)) throw new Error('nome da vaga mudou; atualize a chave');
  if(target && target===current.participantUid) throw new Error('a conta já ocupa esta vaga');
  if(!target && all.some(item=>active(item) && item.registrationId!==current.registrationId && item.participantKind==='manual' && normalizeName(item.manualDisplayName)===normalizeName(name))) throw new Error('já existe inscrito com este nome');
  const nextManual=target?'':text(manualId) || 'org-'+crypto.randomUUID();
  const participantKey=target?'uid:'+target:'manual:'+nextManual;
  const id=registrationId(participantKey,categoryId),existing=all.find(item=>item.registrationId===id);
  if(existing && (existing.status!=='withdrawn' || !['','left','organizer_replaced'].includes(text(existing.withdrawnReason)))) throw new Error('a identidade de destino já está inscrita ou não pode ser reativada');
  if(!target && all.some(item=>item.manualParticipantId===nextManual)) throw new Error('identidade manual já existe');
  const next=Object.assign({},current,existing || {},{registrationId:id,tournamentId,categoryId,originCategoryId:categoryId,
    participantKey,participantKind:target?'account':'manual',participantUid:target || null,manualParticipantId:nextManual || null,
    status:'confirmed',validationState:'approved',fixedPairId:null});
  delete next.withdrawnReason;
  if(target){
    delete next.manualDisplayName;
    delete next.manualNameKey;
  }else next.manualDisplayName=name;
  return {solo:true,source:current,partner:null,newPairId:null,newName:name,
    newIdentity:target?{uid:target}:{manualParticipantId:nextManual},changes:{
      updates:[Object.assign({},current,{status:'withdrawn',fixedPairId:null,withdrawnReason:'organizer_replaced'})].concat(existing?[next]:[]),creates:existing?[]:[next]}};
}
function plan(tournamentId,registrations,identity,categoryId,expectedName,newName,manualId,targetUid,pointsPolicy) {
  const all=Array.from(indexRegistrations(tournamentId,registrations).values());
  const source=all.filter(item=>active(item) && item.categoryId===categoryId && (identity.uid?item.participantUid===identity.uid:item.manualParticipantId===identity.manualParticipantId));
  if(source.length!==1) throw new Error('inscrição ativa ausente ou ambígua');
  const solo=!source[0].fixedPairId;
  if((solo || pointsPolicy!=null) && !['inherit','reset'].includes(pointsPolicy)) throw new Error('escolha se a nova pessoa mantém a pontuação ou começa do zero');
  const edit=solo?planSolo(tournamentId,all,source[0],identity,categoryId,expectedName,newName,manualId,targetUid):
    planFixedPair(tournamentId,registrations,identity,categoryId,expectedName,newName,manualId,targetUid);
  edit.pointsPolicy=pointsPolicy || 'inherit';edit.oldName=text(expectedName);
  if(!solo && pointsPolicy==='reset') {
    const targetReg=edit.changes.creates[0] || edit.changes.updates.find(item=>item.status==='confirmed' && item.registrationId!==edit.partner.registrationId);
    if(!targetReg) throw new Error('inscrição de destino ausente');
    const newPair=require('./registration-mutations-core').canonicalPairId(tournamentId,categoryId,[targetReg.registrationId,edit.partner.registrationId]);
    edit.newPairId=newPair;targetReg.fixedPairId=newPair;
    const partnerUpdate=edit.changes.updates.find(item=>item.registrationId===edit.partner.registrationId);
    if(partnerUpdate) partnerUpdate.fixedPairId=newPair;else edit.changes.updates.push(Object.assign({},edit.partner,{fixedPairId:newPair}));
  }
  return edit;
}

function fillReservation(tournamentId, registrations, reservations, manualId, categoryId, expectedName, newName, targetUid) {
  const candidates = reservations.filter(item => text(item?.manualParticipantId) === manualId);
  if (candidates.length !== 1 || candidates[0].isPlaceholder !== true) {
    throw new Error('Reserva da vaga ausente ou ambígua. Atualize o elenco.');
  }
  const reservation = candidates[0];
  const reservedName = text(reservation.displayName || reservation.name);
  if (!reservedName || reservedName !== expectedName ||
      (text(reservation.categoryId) || UNCATEGORIZED_CATEGORY_ID) !== categoryId) {
    throw new Error('A vaga mudou. Atualize o elenco antes de confirmar.');
  }
  const name = text(newName).replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 120 || /[<>\x00-\x1f]/.test(name)) throw new Error('nome inválido');
  if (registrations.some(item => item.manualParticipantId === manualId ||
      (targetUid && item.participantUid === targetUid && item.status !== 'withdrawn'))) {
    throw new Error('Já existe uma inscrição para esta vaga ou para a conta selecionada.');
  }
  const reservationsAfter = reservations.filter(item => item !== reservation);
  if (!targetUid) {
    const nameKey = normalizeName(name);
    if (reservationsAfter.some(item => normalizeName(item?.displayName || item?.name) === nameKey) ||
        registrations.some(item => item.status !== 'withdrawn' && item.participantKind === 'manual' &&
          normalizeName(item.manualDisplayName) === nameKey)) {
      throw new Error('Já existe um atleta manual com este nome.');
    }
  }
  const identity = targetUid ? { uid: targetUid } : { manualParticipantId: manualId };
  const changes = enroll(tournamentId, registrations, identity, [categoryId], { manualDisplayName: name });
  if (changes.creates.length !== 1 || changes.updates.length) throw new Error('A inscrição de destino já existe.');
  return { changes, reservationsAfter, newName: name };
}

// O rótulo legado da letra pode não carregar ID. Só a posição comprovada no
// próprio jogo/grupo autoriza ligar essa letra à nova pessoa.
function patchSlotTree(value, change) {
  const patched = slots.patchTree(value, change);
  const sourceKey = slots.key(change.from), target = change.to;
  function linkLetters(before, after) {
    if (!after || !before || before === after || typeof before !== 'object') return;
    const fields = ['groupLetterAssignments', 'superEightLetters'];
    if (fields.some(field => Array.isArray(before[field]))) {
      const identities = [];
      for (const [names,uids,ids] of [['players','playersUids','playersSlotIds'],
        ['team1','team1Uids','team1SlotIds'], ['team2','team2Uids','team2SlotIds']]) {
        if (!Array.isArray(before[names])) continue;
        before[names].forEach((name,index) => {
          if (name === change.oldName) identities.push(before[uids]?.[index] ? 'uid:' + before[uids][index] :
            before[ids]?.[index] || '');
        });
      }
      if (identities.length === 1 && identities[0] === sourceKey) {
        for (const field of fields) {
          const entries = before[field];
          if (!Array.isArray(entries)) continue;
          const candidates = entries.filter(entry => entry?.name === change.oldName);
          if (candidates.length !== 1 || slots.key(candidates[0])) continue;
          after[field] = after[field].map((entry,index) => entries[index] === candidates[0] ?
            { ...entry, name:change.newName, uid:target.uid || null, manualParticipantId:target.manualParticipantId || null } : entry);
        }
      }
    }
    for (const field of Object.keys(before)) {
      if (!fields.includes(field)) linkLetters(before[field], after[field]);
    }
  }
  linkLetters(value, patched);
  return patched;
}

function patchReservationReferences(value, change, gameIds) {
  const patched = patchSlotTree(value, change);
  function inspect(before, after) {
    if (!before || typeof before !== 'object') return;
    const game = before.id != null && ('p1' in before || 'team1' in before) && ('p2' in before || 'team2' in before);
    if (game && hasIdentity(before, change.from)) {
      if (slots.finished(before) || slots.scored(before) || before.startedAt || before.courtCalledAt) {
        throw new Error('Há jogo com atividade nesta vaga. A troca não foi salva.');
      }
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        gameIds.add(String(before.id));
        after.playerUids = Array.from(new Set([...(after.team1Uids || []), ...(after.team2Uids || []),
          after.p1Uid, after.p2Uid].filter(Boolean)));
      }
      return;
    }
    for (const key of Object.keys(before)) inspect(before[key], after?.[key]);
  }
  inspect(value, patched);
  if (patched?.jogo?.playerUids && JSON.stringify(value.jogo) !== JSON.stringify(patched.jogo)) {
    patched.playerUids = patched.jogo.playerUids;
  }
  return patched;
}

function legacyItem(document) {
  return document && document.item && typeof document.item === 'object' ? document.item : document;
}

function findLegacyMirror(documents, edit) {
  const sourceField = edit.source.participantKind === 'account' ? 'Uid' : 'ManualId';
  const sourceValue = edit.source.participantKind === 'account' ? edit.source.participantUid : edit.source.manualParticipantId;
  const partnerField = edit.partner.participantKind === 'account' ? 'Uid' : 'ManualId';
  const partnerValue = edit.partner.participantKind === 'account' ? edit.partner.participantUid : edit.partner.manualParticipantId;
  const matches = (documents || []).filter((document) => {
    const entry = legacyItem(document.data);
    if (!entry || entry.fixedPair !== true) return false;
    return ['p1', 'p2'].some((slot) => {
      const other = slot === 'p1' ? 'p2' : 'p1';
      return entry[slot + sourceField] === sourceValue && entry[other + partnerField] === partnerValue;
    });
  });
  if (matches.length !== 1) throw new Error('espelho da dupla ausente ou ambíguo');
  return matches[0];
}

function sourceSlot(entry, edit) {
  const field = edit.source.participantKind === 'account' ? 'Uid' : 'ManualId';
  const value = edit.source.participantKind === 'account' ? edit.source.participantUid : edit.source.manualParticipantId;
  const matches = ['p1', 'p2'].filter((slot) => entry[slot + field] === value);
  if (matches.length !== 1) throw new Error('vaga de origem ausente ou ambígua');
  const slot = matches[0], other = slot === 'p1' ? 'p2' : 'p1';
  const partnerField = edit.partner.participantKind === 'account' ? 'Uid' : 'ManualId';
  const partnerValue = edit.partner.participantKind === 'account' ? edit.partner.participantUid : edit.partner.manualParticipantId;
  if (entry[other + partnerField] !== partnerValue) throw new Error('parceiro divergente');
  return slot;
}

function patchPair(entry, edit, options) {
  if (!entry || typeof entry !== 'object') return false;
  const oldField = edit.source.participantKind === 'account' ? 'Uid' : 'ManualId';
  const oldValue = edit.source.participantKind === 'account' ? edit.source.participantUid : edit.source.manualParticipantId;
  const slots = ['p1', 'p2'].filter((slot) => entry[slot + oldField] === oldValue);
  if (!slots.length) return false;
  const legacyMirror = !!(options && options.legacyMirror);
  if (slots.length !== 1 || (legacyMirror && entry.fixedPair !== true)) {
    throw new Error('referência de dupla ambígua');
  }
  if (entry.fixedPairId && entry.fixedPairId !== edit.source.fixedPairId) {
    if (legacyMirror) throw new Error('referência de dupla ambígua');
    return false;
  }
  const slot = slots[0];
  const other = slot === 'p1' ? 'p2' : 'p1';
  const partnerField = edit.partner.participantKind === 'account' ? 'Uid' : 'ManualId';
  const partnerValue = edit.partner.participantKind === 'account' ? edit.partner.participantUid : edit.partner.manualParticipantId;
  if (entry[other + partnerField] !== partnerValue) {
    // No rascunho, outra categoria pode repetir o mesmo UID sem ser a dupla
    // procurada. O chamador exige exatamente um participante e >=1 jogo alterado.
    if (!entry.fixedPairId) return false;
    throw new Error('parceiro divergente');
  }
  if (edit.source.participantKind !== 'manual' || edit.newIdentity.uid ||
      edit.newIdentity.manualParticipantId !== edit.source.manualParticipantId) {
    delete entry[slot + 'Uid'];
    delete entry[slot + 'ManualId'];
    if (edit.newIdentity.uid) entry[slot + 'Uid'] = edit.newIdentity.uid;
    else entry[slot + 'ManualId'] = edit.newIdentity.manualParticipantId;
    if (entry.fixedPairId) entry.fixedPairId = edit.newPairId;
  }
  const oldName = entry[slot + 'Name'];
  entry[slot + 'Name'] = edit.newName;
  if (typeof entry[slot] === 'string' && normalizeName(entry[slot]) === normalizeName(oldName)) entry[slot] = edit.newName;
  if (typeof entry.name === 'string') entry.name = [entry.p1Name, entry.p2Name].filter(Boolean).join(' / ');
  if (typeof entry.displayName === 'string') entry.displayName = [entry.p1Name, entry.p2Name].filter(Boolean).join(' / ');
  return true;
}

function mirrorWritePatch(document, edit, deleteFieldValue, oldSlot) {
  const mirror = legacyItem(document);
  const prefix = mirror === document ? '' : 'item.';
  const matches = (slot) => edit.newIdentity.uid
    ? mirror[slot + 'Uid'] === edit.newIdentity.uid
    : mirror[slot + 'ManualId'] === edit.newIdentity.manualParticipantId;
  const slot = oldSlot || (matches('p1') !== matches('p2') ? (matches('p1') ? 'p1' : 'p2') : '');
  if (!slot) throw new Error('vaga substituta ausente do espelho');
  const patch = { [prefix + slot + 'Name']: edit.newName };
  if (edit.source.participantKind !== 'manual' || edit.newIdentity.uid ||
      edit.newIdentity.manualParticipantId !== edit.source.manualParticipantId) {
    patch[prefix + slot + 'Uid'] = edit.newIdentity.uid || deleteFieldValue;
    patch[prefix + slot + 'ManualId'] = edit.newIdentity.manualParticipantId || deleteFieldValue;
    if (mirror.fixedPairId) patch[prefix + 'fixedPairId'] = edit.newPairId;
  }
  if (typeof mirror[slot] === 'string') patch[prefix + slot] = mirror[slot];
  if (typeof mirror.name === 'string') patch[prefix + 'name'] = mirror.name;
  if (typeof mirror.displayName === 'string') patch[prefix + 'displayName'] = mirror.displayName;
  return patch;
}

function hasIdentity(value, identity) {
  if (typeof value === 'string') return value === identity.uid || value === identity.manualParticipantId ||
    (!!identity.uid && value==='uid:'+identity.uid) || (!!identity.manualParticipantId && value==='manual:'+identity.manualParticipantId);
  if (!value || typeof value !== 'object') return false;
  return Object.keys(value).some((key) => {
    const part = value[key];
    if (identity.uid && /(?:^uid$|Uid$|participantUid$)/.test(key) && part === identity.uid) return true;
    if (identity.manualParticipantId && /(?:^manualParticipantId$|ManualId$)/.test(key) && part === identity.manualParticipantId) return true;
    return hasIdentity(part, identity);
  });
}

function patchDraft(draft, edit) {
  if (!draft || !Array.isArray(draft.participants) || !Array.isArray(draft.matches)) throw new Error('rascunho incompleto');
  // Preserve Firestore Timestamp/GeoPoint and other non-JSON metadata in the
  // private draft. Only the structures actually edited receive shallow copies.
  const next = Object.assign({}, draft, {
    participants: draft.participants.map((item) => Object.assign({}, item)),
    matches: draft.matches.map((match) => Object.assign({}, match, {
      team1Obj: match.team1Obj && Object.assign({}, match.team1Obj),
      team2Obj: match.team2Obj && Object.assign({}, match.team2Obj),
    })),
    competitionPairAssignments: Array.isArray(draft.competitionPairAssignments)
      ? draft.competitionPairAssignments.map((item) => Object.assign({}, item)) : draft.competitionPairAssignments,
  });
  let participantCount = 0, matchCount = 0;
  next.participants.forEach((item) => { if (patchPair(item, edit)) participantCount++; });
  next.matches.forEach((match) => {
    ['team1Obj', 'team2Obj'].forEach((field, index) => {
      const side = match[field];
      if (!patchPair(side, edit)) return;
      matchCount++;
      const n = index + 1;
      match['team' + n + 'Uids'] = [side.p1Uid, side.p2Uid].filter(Boolean);
      match['p' + n + 'Uid'] = match['team' + n + 'Uids'].length === 1 ? match['team' + n + 'Uids'][0] : null;
      if (typeof match['team' + n] === 'string') match['team' + n] = [side.p1Name, side.p2Name].filter(Boolean).join(' / ');
    });
  });
  if (edit.newPairId !== edit.source.fixedPairId) {
    (next.competitionPairAssignments || []).forEach((item) => {
      if (item && item.fixedPairId === edit.source.fixedPairId) item.fixedPairId = edit.newPairId;
    });
  }
  if (participantCount !== 1 || matchCount < 1) throw new Error('referências incompletas no rascunho');
  return next;
}

module.exports = { plan, fillReservation, patchReservationReferences, patchSlotTree, legacyItem, findLegacyMirror, sourceSlot, patchPair, mirrorWritePatch, patchDraft, hasIdentity };
