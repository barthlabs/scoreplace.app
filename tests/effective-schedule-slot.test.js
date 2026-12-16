'use strict';
const assert = require('node:assert/strict');
const schedule = require('../js/domain/effective-schedule-slot.js');

const tournament = {
  organizerDistributionOverride: { blocks: [
    { key: JSON.stringify([0, 'groups', 'Fem B+ A', 2]), order: 0, startAt: '2026-12-19T10:00:00.000Z', baseStartAt: '2026-12-19T09:00:00.000Z', court: 'Quadra 3' },
    { key: JSON.stringify([0, 'groups', 'Fem B+ A', 1]), order: 1, startAt: '2026-12-19T09:00:00.000Z', baseStartAt: '2026-12-19T10:00:00.000Z', court: 'Quadra 1' }
  ] }
};
const first = { id:'j1', phaseIndex:0, category:'Fem B+ A', groupNumber:1, scheduledAt:'2026-12-19T10:05:00.000Z', scheduledCourt:'Quadra 1', scheduledGameNumber:2 };
const second = { id:'j2', phaseIndex:0, category:'Fem B+ A', groupNumber:2, scheduledAt:'2026-12-19T09:05:00.000Z', scheduledCourt:'Quadra 2', scheduledGameNumber:5 };

assert.equal(schedule.resolveOperationalSlot(tournament, first).scheduledAt, '2026-12-19T09:05:00.000Z');
assert.equal(schedule.resolveOperationalSlot(tournament, first).court, 'Quadra 1');
assert.equal(schedule.resolveOperationalSlot(tournament, second).scheduledAt, '2026-12-19T10:05:00.000Z');
assert.equal(schedule.resolveOperationalSlot(tournament, second).court, 'Quadra 3');
assert.equal(schedule.compareCallOrder(tournament, second, first) < 0, true, 'a ordem editada prevalece sobre o número original do jogo');
assert.equal(schedule.resolveOperationalSlot(tournament, first).scheduledGameNumber, 2, 'o número oficial não muda');
assert.equal(schedule.resolveOperationalSlot(tournament, Object.assign({}, first, { courtCalledAt:'2026-12-19T09:00:00.000Z' })).scheduledAt, first.scheduledAt, 'jogo chamado mantém sua reserva original');
console.log('✓ distribuição operacional mantém numeração e preserva jogos chamados');
