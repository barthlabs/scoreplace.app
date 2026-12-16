(function (root) {
  'use strict';
  function groupNumber(match) {
    if (match && match.groupIdx != null && Number.isSafeInteger(Number(match.groupIdx))) return Number(match.groupIdx) + 1;
    if (match && match.groupNumber != null && Number.isSafeInteger(Number(match.groupNumber))) return Number(match.groupNumber);
    if (match && match.monarchGroup != null && Number.isSafeInteger(Number(match.monarchGroup))) return Number(match.monarchGroup);
    return 0;
  }
  function reservationKey(match) {
    if (!match) return '';
    if (match.organizerReservationKey) return String(match.organizerReservationKey);
    var phaseIndex = Number(match.phaseIndex || 0);
    var category = String(match.category || match.team1Obj && match.team1Obj.category || '');
    var group = groupNumber(match);
    var kind = phaseIndex === 0 ? 'groups' : 'elimination';
    if (group) return JSON.stringify([phaseIndex, kind, category, group]);
    return JSON.stringify([phaseIndex, kind, category, Number(match.round || 1)]);
  }
  function override(t) {
    var value = t && t.organizerDistributionOverride;
    return value && Array.isArray(value.blocks) ? value : { blocks: [] };
  }
  function blockFor(t, match, suppliedKey) {
    var key = String(suppliedKey || reservationKey(match));
    return override(t).blocks.find(function (block) { return block && String(block.key) === key; }) || null;
  }
  function immutable(match) {
    if (!match) return true;
    if (match.courtCalledAt || match.startedAt || match.completedAt || match.resultAt || match.winner != null || match.wo === true) return true;
    return match.scheduleLocked === true || match.scheduleSource === 'manual' || match.scheduleSource === 'consensus' ||
      match.scheduledKind === 'manual' || match.scheduledKind === 'consensus';
  }
  function baseSlot(match, slot) {
    slot = slot || {};
    return {
      scheduledAt: slot.scheduledAt || slot.iso || match && match.scheduledAt || null,
      court: slot.court || match && (match.scheduledCourt || match.court) || null,
      scheduledGameNumber: Number(slot.scheduledGameNumber || match && match.scheduledGameNumber) || null
    };
  }
  function resolveBaseSlot(t, match, slot) {
    return baseSlot(match, slot);
  }
  function resolveOperationalSlot(t, match, slot, suppliedKey) {
    var base = baseSlot(match, slot);
    if (immutable(match)) return base;
    var data = override(t), byId = data.matches && data.matches[String(match && match.id)];
    if (byId) return {
      scheduledAt: byId.scheduledAt || base.scheduledAt,
      court: byId.court || base.court,
      scheduledGameNumber: base.scheduledGameNumber,
      callOrder: Number(byId.order)
    };
    var block = blockFor(t, match, suppliedKey);
    if (!block) return base;
    var start = block.startAt ? Date.parse(block.startAt) : NaN;
    var baseStart = block.baseStartAt ? Date.parse(block.baseStartAt) : NaN;
    var at = Date.parse(base.scheduledAt || '');
    if (Number.isFinite(start) && Number.isFinite(baseStart) && Number.isFinite(at)) at += start - baseStart;
    return {
      scheduledAt: Number.isFinite(at) ? new Date(at).toISOString() : base.scheduledAt,
      court: block.court || base.court,
      scheduledGameNumber: base.scheduledGameNumber,
      callOrder: Number(block.order)
    };
  }
  function compareCallOrder(t, a, b) {
    var left = resolveOperationalSlot(t, a), right = resolveOperationalSlot(t, b);
    var order = Number(left.callOrder) - Number(right.callOrder);
    if (Number.isFinite(order) && order) return order;
    var atA = Date.parse(left.scheduledAt || ''), atB = Date.parse(right.scheduledAt || '');
    if (Number.isFinite(atA) && Number.isFinite(atB) && atA !== atB) return atA - atB;
    return (Number(left.scheduledGameNumber) || Infinity) - (Number(right.scheduledGameNumber) || Infinity);
  }
  root.ScoreplaceEffectiveScheduleSlot = {
    reservationKey: reservationKey,
    blockFor: blockFor,
    resolveBaseSlot: resolveBaseSlot,
    resolveOperationalSlot: resolveOperationalSlot,
    compareCallOrder: compareCallOrder,
    immutable: immutable
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ScoreplaceEffectiveScheduleSlot;
})(typeof window !== 'undefined' ? window : globalThis);
