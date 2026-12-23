'use strict';
const assert=require('node:assert/strict');
const {planFill,countConfirmed}=require('../functions-autodraw/placeholder-fill-core');

const person=(id,categoryId)=>({manualParticipantId:id,categoryId,
  ...(categoryId ? {category:categoryId} : {})});
const reservation=(id,categoryId,name)=>({manualParticipantId:id,isPlaceholder:true,
  name:name || id,displayName:name || id,...(categoryId ? {categoryId} : {})});

let t={maxParticipants:16,participants:Array.from({length:10},(_,i)=>person('p'+i)),
  placeholderReservations:[],waitlist:Array.from({length:5},(_,i)=>person('w'+i))};
assert.equal(planFill(t).remaining,0);
assert.equal(planFill(t).allocations.length,6,'espera não ocupa vaga');
t.placeholderReservations=[reservation('r1',null,'Jogador 05')];
assert.equal(planFill(t).allocations.length,5,'reserva geral ocupa vaga');
t.participants.push(reservation('r1',null,'Jogador 05'));
assert.equal(planFill(t).allocations.length,5,'reserva projetada duas vezes conta uma');
t.placeholderReservations.push(reservation('r2',null,'Jogador 05'));
assert.equal(planFill(t).allocations.length,4,'mesmo nome e IDs distintos ocupam duas vagas');

t={maxParticipants:12,maxParticipantsByCategory:{Alpha:4,Beta:6},
  categoryDefinitions:[{id:'a',label:'Alpha'},{id:'b',label:'Beta'}],
  participants:[person('a1','a'),person('a2','a'),
    {categoryId:'b',participants:[person('b1','b'),person('b2','b')]}],
  placeholderReservations:[reservation('a3','a')]};
assert.deepEqual(planFill(t).allocations,['a','b','b','b','b']);
t.placeholderReservations.push(reservation('a4','a'),...Array.from({length:4},(_,i)=>reservation('b'+(i+3),'b')));
assert.deepEqual(planFill(t).allocations,[],'segundo clique é idempotente');
assert.equal(countConfirmed(t).total,10);
t.waitlist=[person('espera','b')];
assert.deepEqual(planFill(t).allocations,[],'espera na categoria não muda o corte');
t.placeholderReservations.push(reservation('sem-categoria'));
assert.throws(()=>planFill(t),/Existem vagas reservadas sem categoria/);
t.placeholderReservations.pop();
t.maxParticipantsByCategory={Alpha:4,Fantasma:6};
assert.throws(()=>planFill(t),/categoria que não existe/);
const super8={creationTemplate:{id:'super8_individual',version:1},maxParticipants:8,
  maxParticipantsPerCategory:8,categoryDefinitions:[{id:'super8-current',label:'Super 8'}],
  participants:[{uid:'organizer-uid',displayName:'Organizador',categoryId:'stale-category',category:'Super 8'}],
  placeholderReservations:[]};
assert.equal(planFill(super8).allocations.length,7,
  'Super 8 de categoria única remapeia categoria antiga pelo rótulo atual e completa as sete vagas restantes');
const legacySuper8={...super8,creationTemplate:undefined,fmt2:{disputa:'dupla',parceria:'super_eight'},participants:[{uid:'organizer-uid',displayName:'Organizador',categoryId:'stale-category'}]};
assert.equal(planFill(legacySuper8).allocations.length,7,
  'Super 8 legado sem creationTemplate reconhece o contrato fmt2 e completa as sete vagas');
super8.participants[0].category='';
assert.equal(planFill(super8).allocations.length,7,
  'Super 8 de categoria única resolve inscrição com ID legado e sem rótulo para a única categoria vigente');
const staleOther={...super8,creationTemplate:{id:'ranking',version:1}};
assert.throws(()=>planFill(staleOther),/categoria inexistente/,
  'fora dos templates de categoria única, ID desconhecido continua bloqueado');
const big={maxParticipants:500,participants:[],placeholderReservations:[]};
assert.equal(planFill(big).allocations.length,200);
assert.equal(planFill(big).remaining,300);
assert.throws(()=>planFill({participants:[],placeholderReservations:[]}),/Defina a quantidade/);
console.log('✓ preenchimento de vagas: identidades, categorias, espera, idempotência e lotes');
