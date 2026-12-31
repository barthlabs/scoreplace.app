(function (root) {
  'use strict';

  const SCHEMA_VERSION = 1;
  const SUPPORTED_TYPES = Object.freeze(['score', 'match-wo', 'roster-slot', 'start', 'finish', 'presence', 'court', 'phase-advance']);
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const SLOT_ID = /^(uid|manual):[A-Za-z0-9_-]{1,128}$/;
  const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
  const ENVELOPE_KEYS = ['schemaVersion', 'sessionId', 'deviceId', 'seq', 'operationId',
    'type', 'matchId', 'precondition', 'payload'];
  const MATCH_KEYS = ['phaseIndex', 'lineup', 'sets', 'scoreP1', 'scoreP2', 'winner',
    'draw', 'wo', 'woAbsentSide', 'woAbsent', 'pending'];
  const SET_KEYS = ['gamesP1', 'gamesP2', 'superTiebreak', 'tiebreakP1', 'tiebreakP2'];
  const ROSTER_KEYS = ['categoryId','uid','manualParticipantId','expectedName'];
  const PENDING_KEYS = ['proposedBy', 'sets', 'scoreP1', 'scoreP2', 'winner'];

  function invalid(code) {
    const error = new Error(code);
    error.code = code;
    throw error;
  }

  function object(value) {
    if (!value || typeof value !== 'object') return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  function cloneJson(value) {
    let nodes = 0;
    function visit(item, depth) {
      if (++nodes > 256 || depth > 8) invalid('envelope-limit');
      if (item === null || typeof item === 'boolean' || typeof item === 'string') return item;
      if (typeof item === 'number' && Number.isFinite(item) && !Object.is(item, -0)) return item;
      if (Array.isArray(item)) {
        if (Object.getPrototypeOf(item) !== Array.prototype) invalid('envelope-json');
        if (item.length > 256) invalid('envelope-limit');
        const keys = Reflect.ownKeys(item);
        if (keys.length !== item.length + 1) invalid('envelope-json');
        return Object.freeze(Array.from({ length: item.length }, (_, index) =>
          visit(readData(item, String(index)), depth + 1)));
      }
      if (!object(item)) invalid('envelope-json');
      const keys = Reflect.ownKeys(item);
      if (keys.some(key => typeof key !== 'string' || FORBIDDEN_KEYS.has(key))) invalid('envelope-json');
      const result = {};
      keys.sort().forEach(key => { result[key] = visit(readData(item, key), depth + 1); });
      return Object.freeze(result);
    }
    return visit(value, 0);
  }

  function readData(object, key) {
    const entry = Object.getOwnPropertyDescriptor(object, key);
    if (!entry || !entry.enumerable || !Object.hasOwn(entry, 'value')) invalid('envelope-json');
    return entry.value;
  }

  function exactKeys(value, keys) {
    return object(value) && Object.keys(value).length === keys.length &&
      keys.every(key => Object.hasOwn(value, key));
  }

  function validLineup(lineup) {
    if (!Array.isArray(lineup) || lineup.length !== 2) return false;
    if (lineup.some(side => !Array.isArray(side) || side.length < 1 || side.length > 2)) return false;
    const slots = lineup.flat();
    return new Set(slots).size === slots.length &&
      slots.every(id => typeof id === 'string' && SLOT_ID.test(id));
  }

  const numeric = value => value === null || typeof value === 'number';
  const label = value => value === null || (typeof value === 'string' && value.length <= 180);

  function validSets(sets) {
    return sets === null || (Array.isArray(sets) && sets.every(set =>
      exactKeys(set, SET_KEYS) && typeof set.superTiebreak === 'boolean' &&
      [set.gamesP1, set.gamesP2, set.tiebreakP1, set.tiebreakP2].every(numeric)));
  }

  function validPrecondition(value) {
    if (!exactKeys(value, MATCH_KEYS) || !Number.isSafeInteger(value.phaseIndex) || value.phaseIndex < 0 ||
        !validLineup(value.lineup) || !validSets(value.sets) || typeof value.draw !== 'boolean' ||
        ![value.scoreP1, value.scoreP2].every(numeric) ||
        ![value.winner, value.woAbsentSide, value.woAbsent].every(label) ||
        !(label(value.wo) || typeof value.wo === 'boolean')) return false;
    const pending = value.pending;
    return pending === null || (exactKeys(pending, PENDING_KEYS) &&
      [pending.proposedBy, pending.winner].every(label) &&
      [pending.scoreP1, pending.scoreP2].every(numeric) && validSets(pending.sets));
  }

  function parseEnvelope(input) {
    const data = cloneJson(input);
    if (!exactKeys(data, ENVELOPE_KEYS)) invalid('envelope-shape');
    if (data.schemaVersion !== SCHEMA_VERSION) invalid('schema-unsupported');
    if (!SUPPORTED_TYPES.includes(data.type)) invalid('operation-unsupported');
    const ids = [data.operationId, data.sessionId, data.deviceId];
    if (ids.some(id => typeof id !== 'string' || !UUID_V4.test(id)) ||
        !Number.isSafeInteger(data.seq) || data.seq < 1 || typeof data.matchId !== 'string' ||
        !/^[^/\u0000-\u001f\u007f]{1,180}$/.test(data.matchId) || !object(data.payload)) {
      invalid('envelope-shape');
    }
    const before = data.precondition;
    const roster = data.type === 'roster-slot';
    const validRoster = roster && exactKeys(before,ROSTER_KEYS) && typeof before.categoryId === 'string' &&
      before.categoryId.length > 0 && before.categoryId.length <= 180 &&
      typeof before.expectedName === 'string' && before.expectedName.length > 0 && before.expectedName.length <= 180 &&
      ((before.manualParticipantId === null && typeof before.uid === 'string' && SLOT_ID.test('uid:' + before.uid)) ||
       (before.uid === null && typeof before.manualParticipantId === 'string' && SLOT_ID.test('manual:' + before.manualParticipantId)));
    const lifecycle = data.type === 'start' || data.type === 'finish';
    const phase = data.type === 'phase-advance';
    const status = before?.status;
    const phaseValid = typeof status === 'string' && status.length > 0 && status.length <= 24 &&
      Number.isSafeInteger(before?.phaseIndex) && before.phaseIndex >= 0;
    let eligible;
    if (roster) eligible = validRoster;
    else if (lifecycle) eligible = phaseValid && exactKeys(before,['status','phaseIndex']);
    else if (phase) eligible = phaseValid && exactKeys(before,['status','phaseIndex','unresolved']) &&
      Array.isArray(before.unresolved) && before.unresolved.every(item=>typeof item==='string' && item.length<=180);
    else if (data.type === 'presence') eligible = exactKeys(before,['targetKey','status']) &&
      typeof before.targetKey === 'string' && before.targetKey.length<=180 &&
      ['absent','present','confirmed','empty'].includes(status);
    else if (data.type === 'court') eligible = exactKeys(before,['game','court','called','released']) &&
      validPrecondition(before.game) && label(before.court) && typeof before.called==='boolean' && typeof before.released==='boolean';
    else eligible = validPrecondition(before);
    if (!eligible) invalid('precondition-ineligible');
    if (new TextEncoder().encode(JSON.stringify(data)).length > 32768) invalid('envelope-limit');
    return Object.freeze({ ...data, operationId: data.operationId.toLowerCase(),
      sessionId: data.sessionId.toLowerCase(), deviceId: data.deviceId.toLowerCase() });
  }

  function classifySequence(cursor, envelope, receipt) {
    const reject = reason => ({ kind: 'reject', reason });
    if (!Number.isSafeInteger(cursor) || cursor < 0) return reject('cursor-invalid');
    if (envelope.seq <= cursor) {
      if (!receipt) return reject('receipt-missing');
      const fields = ['sessionId', 'deviceId', 'seq', 'operationId'];
      return fields.every(field => receipt[field] === envelope[field])
        ? { kind: 'replay' } : reject('receipt-mismatch');
    }
    if (envelope.seq - cursor > 1) return reject('gap');
    return receipt ? reject('receipt-ahead') : { kind: 'next' };
  }

  function canonicalNumber(value) {
    if (value == null) return null;
    if (typeof value !== 'number' || !Number.isFinite(value)) invalid('precondition-ineligible');
    return Object.is(value, -0) ? 0 : value;
  }

  function tiebreakPoint(tiebreak, canonical, legacy) {
    const first = canonicalNumber(tiebreak?.[canonical]);
    const second = canonicalNumber(tiebreak?.[legacy]);
    if (first !== null && second !== null && first !== second) invalid('precondition-ineligible');
    return first ?? second;
  }

  function projectSets(sets) {
    if (sets == null) return null;
    if (!Array.isArray(sets)) invalid('precondition-ineligible');
    return sets.map(set => {
      if (!object(set)) invalid('precondition-ineligible');
      return {
        gamesP1: canonicalNumber(set.gamesP1), gamesP2: canonicalNumber(set.gamesP2),
        superTiebreak: set.superTiebreak === true,
        tiebreakP1: tiebreakPoint(set.tiebreak, 'pointsP1', 'p1'),
        tiebreakP2: tiebreakPoint(set.tiebreak, 'pointsP2', 'p2')
      };
    });
  }

  function projectPrecondition(match, resolvedLineup) {
    if (!match || match.isBye || !Array.isArray(resolvedLineup)) return null;
    const lineup = resolvedLineup.map(side => Array.isArray(side) ? side.map(member => member?.identity) : null);
    if (!validLineup(lineup)) return null;
    try {
      const score = value => ({
        sets: projectSets(value.sets), scoreP1: canonicalNumber(value.scoreP1),
        scoreP2: canonicalNumber(value.scoreP2), winner: value.winner ?? null
      });
      const projection = {
        phaseIndex: match.phaseIndex ?? 0,
        lineup, ...score(match),
        draw: match.draw === true, wo: match.wo ?? null,
        woAbsentSide: match.woAbsentSide ?? null, woAbsent: match.woAbsent ?? null,
        pending: match.pendingResult ? { proposedBy: match.pendingResult.proposedBy ?? null,
          ...score(match.pendingResult) } : null
      };
      return validPrecondition(projection) ? cloneJson(projection) : null;
    } catch (error) {
      if (error.code === 'precondition-ineligible' || error.code === 'envelope-json' ||
          error.code === 'envelope-limit') return null;
      throw error;
    }
  }

  const api = Object.freeze({ SCHEMA_VERSION, SUPPORTED_TYPES, parseEnvelope, classifySequence, projectPrecondition });
  if (typeof module === 'object') module.exports = api;
  else root.ScoreplaceTournamentContingencyProtocol = api;
})(typeof globalThis === 'object' ? globalThis : this);
