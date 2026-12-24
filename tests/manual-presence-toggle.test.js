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

const slotStart = source.indexOf('const _matchMembers =');
const slotEnd = source.indexOf('const _matchIdentity =', slotStart);
const members = vm.runInNewContext(source.slice(slotStart,slotEnd) + '\n_matchMembers', {window:{},t:{}});
const slots = members({p1:'Alex / Alex',team1Obj:{participants:[{manualId:'a',name:'Alex'},{manualId:'b',name:'Alex'}]}},'p1');
assert.equal(slots[0].manualParticipantId,'a');
assert.equal(slots[1].manualParticipantId,'b');

const positional = members({p1:'Alex / Alex',team1Obj:{p1ManualId:'a',p2ManualId:'b'}},'p1');
assert.equal(positional[0].manualParticipantId,'a');
assert.equal(positional[1].manualParticipantId,'b');
