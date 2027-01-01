'use strict';

const assert = require('node:assert/strict');
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function nextDocument(current, action, cutId, ready, at) {
  if (cutId) assert(UUID.test(cutId),'UUID de corte inválido');
  const sameCut = current.cutId === cutId;
  const pending = current.cutStatus === 'pending';
  if (!cutId) {
    assert(!pending,'Já existe um corte end-court pendente');
    return action === 'ready' ? {...ready,updatedAt:at} : {ready:false,invalidatedAt:at};
  }
  if (action === 'invalidate') {
    assert(!pending || sameCut,'Já existe outro corte end-court pendente');
    if (pending && sameCut) return null;
    assert(!sameCut,'Use outro UUID para um novo corte');
    return {ready:false,cutId,cutStatus:'pending',invalidatedAt:at};
  }
  assert(sameCut,'O UUID do corte não confere');
  if (action === 'cancel-cut') {
    if (current.cutStatus === 'cancelled') return null;
    assert(pending,'Somente um corte pendente pode ser cancelado');
    return {ready:false,cutId,cutStatus:'cancelled',invalidatedAt:at};
  }
  if (action === 'close-cut') {
    if (pending) return null;
    assert(current.cutStatus === 'ready','Somente um corte aberto pode voltar a pendente');
    return {ready:false,cutId,cutStatus:'pending',invalidatedAt:at};
  }
  assert(action === 'ready' && pending,'O corte não está pendente');
  return {...ready,cutId,cutStatus:'ready',updatedAt:at};
}

module.exports = {nextDocument};
