'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('js/views/participants.js','utf8');
const start = source.indexOf('window._toggleCheckIn = function');
const end = source.indexOf('// Autopresença', start);
assert(start > 0 && end > start);
const tournament = { absent:{'manual:a':123}, standbyParticipants:[{manualParticipantId:'b',displayName:'Kelly'}],
  participants:[{manualParticipantId:'a',displayName:'Kelly'}] };
let calls = [];
const window = { _findTournamentById:()=>tournament, _canManagePresence:()=>true,
  _idMapHas:(_t,map,who)=>!!map[who.manualParticipantId ? 'manual:'+who.manualParticipantId : who],
  _identitySlotsForEntry:p=>[p], _applyCheckInToggle:(...args)=>calls.push(args) };
vm.runInNewContext(source.slice(start,end),{window});
window._toggleCheckIn('t','Kelly','','a');
assert.deepEqual(calls,[['t','Kelly','','a']]);
console.log('✓ presença manual preserva ID com suplente homônimo');
