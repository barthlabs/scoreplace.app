'use strict';
const assert=require('node:assert/strict');
const {planFill,countConfirmed}=require('../functions-autodraw/placeholder-fill-core');

const person=(id,categoryId)=>({manualParticipantId:id,categoryId,
  ...(categoryId ? {category:({a:'Alpha',b:'Beta'}[categoryId] || categoryId)} : {})});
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
assert.throws(()=>planFill({...super8,participants:[{uid:'u',categoryId:'stale-category',category:'Desconhecida'}]}),
  /categoria inexistente/,'rótulo explícito desconhecido impede remapeamento silencioso do ID órfão');
assert.throws(()=>planFill({...super8,participants:[{uid:'u',categoryId:'super8-current',category:'Desconhecida'}]}),
  /categoria inexistente/,'rótulo desconhecido bloqueia mesmo quando o ID armazenado é válido');
assert.deepEqual(planFill({maxParticipants:8,categoryDefinitions:[{id:'a',label:'Alpha'},{id:'b',label:'Beta'}],
  maxParticipantsPerCategory:4,participants:[{uid:'u',categoryId:'b',category:'Alpha'}],placeholderReservations:[]}).allocations,
  ['a','a','a','a','b','b','b'],
  'fora do Super 8, ID válido prevalece mesmo quando o rótulo antigo aponta a outra categoria');
const legacySuper8={...super8,creationTemplate:undefined,fmt2:{disputa:'dupla',parceria:'super_eight'},participants:[{uid:'organizer-uid',displayName:'Organizador',categoryId:'stale-category'}]};
assert.equal(planFill(legacySuper8).allocations.length,7,
  'Super 8 legado sem creationTemplate reconhece o contrato fmt2 e completa as sete vagas');
const canonicalSuper8={superEight:true,maxParticipants:8,participants:[{uid:'organizer-uid',displayName:'Organizador',categoryId:'stale-category'}],placeholderReservations:[]};
assert.equal(planFill(canonicalSuper8).allocations.length,7,
  'Super 8 estrutural sem definições de categoria conta pelo limite total e ignora ID órfão');
assert.equal(planFill({...canonicalSuper8,superEight:undefined,phases:[{superEight:true}]}).allocations.length,7,
  'Super 8 marcado na fase usa o limite total apesar de categoria removida');
const structuralSingleSuper8={superEight:true,superEightDrawMode:'single',maxParticipants:8,
  maxParticipantsPerCategory:8,categoryDefinitions:[{id:'current',label:'Geral'}],
  participants:[{uid:'registered-user',categoryId:'old-id'}],placeholderReservations:[]};
assert.equal(planFill(structuralSingleSuper8).allocations.length,7,
  'marca estrutural single com categoria única remapeia ID órfão sem exigir storageCanonico');
assert.deepEqual(planFill({...structuralSingleSuper8,categoryDefinitions:[{id:'a',label:'Alpha'},{id:'b',label:'Beta'}],
  maxParticipants:8,maxParticipantsPerCategory:4,maxParticipantsByCategory:{},participants:[
    {uid:'a-user',categoryId:'a',category:'Alpha'},{uid:'b-user',categoryId:'b',category:'Beta'}
  ]}).allocations,['a','a','a','b','b','b'],
  'marca estrutural single não transforma duas categorias customizadas numa categoria só');
assert.throws(()=>planFill({...structuralSingleSuper8,categoryDefinitions:[{id:'current',label:''}]}),
  /Defina as categorias/,'definição malformada não basta para reconhecer fallback de categoria única');
const globalCapacityWithOrphan={maxParticipants:8,maxParticipantsPerCategory:null,maxParticipantsByCategory:{},
  categoryDefinitions:[],participants:[{uid:'registered-user',categoryId:'removed-category'}],placeholderReservations:[]};
assert.deepEqual(planFill(globalCapacityWithOrphan).allocations,[null,null,null,null,null,null,null],
  'capacidade total: a pessoa com ID órfão conta uma vez e só o ID fica fora do mapa de categorias');
assert.equal(countConfirmed(globalCapacityWithOrphan).total,1,
  'categoria órfã não descarta a pessoa do total confirmado');
assert.equal(countConfirmed(globalCapacityWithOrphan).invalidCategories,1,
  'o censo identifica a categoria órfã separadamente da identidade da pessoa');
const superEightWithTwoCategories={superEight:true,maxParticipants:8,maxParticipantsPerCategory:4,
  maxParticipantsByCategory:{Alpha:4,Beta:4},categoryDefinitions:[{id:'a',label:'Alpha'},{id:'b',label:'Beta'}],
  participants:[{uid:'registered-user',categoryId:'removed-category'}],placeholderReservations:[]};
assert.throws(()=>planFill(superEightWithTwoCategories),/categoria inexistente/,
  'Super 8 estrutural com várias categorias não ignora categoria órfã no modo por categoria');
const nonSuper8WithOrphan={maxParticipants:8,maxParticipantsPerCategory:null,maxParticipantsByCategory:{},
  categoryDefinitions:[{id:'a',label:'Alpha'},{id:'b',label:'Beta'}],
  participants:[{uid:'registered-user',categoryId:'removed-category'}],placeholderReservations:[]};
assert.throws(()=>planFill(nonSuper8WithOrphan),/categoria inexistente/,
  'qualquer categoria definida torna um ID órfão inválido, mesmo quando o limite é global');
const orphanWithMatchingLabel={maxParticipants:8,categoryDefinitions:[{id:'nova',label:'Geral'}],
  participants:[{uid:'registered-user',categoryId:'antiga',category:'Geral'}],placeholderReservations:[]};
assert.throws(()=>planFill(orphanWithMatchingLabel),/categoria inexistente/,
  'rótulo coincidente não autoriza remapear ID órfão em formato geral');
assert.equal(countConfirmed(orphanWithMatchingLabel).invalidCategories,1);
const renamedCategoryWithStableId={maxParticipants:8,maxParticipantsPerCategory:4,maxParticipantsByCategory:{},
  categoryDefinitions:[{id:'a',label:'Alpha'},{id:'b',label:'Beta'}],
  participants:[{uid:'renamed-user',categoryId:'a',category:'Nome antigo'}],placeholderReservations:[]};
assert.deepEqual(planFill(renamedCategoryWithStableId).allocations,['a','a','a','b','b','b','b'],
  'fora do Super 8, ID válido continua autoritativo após renomear o rótulo salvo');
assert.equal(countConfirmed(renamedCategoryWithStableId).invalidCategories,0,
  'rótulo antigo não invalida categoria cujo ID continua válido em formato geral');
assert.throws(()=>planFill({...super8,categoryDefinitions:[{id:'a',label:'Alpha'},{id:'b',label:'Beta'}],
  maxParticipantsByCategory:{Alpha:4,Beta:4}}),/template Super 8 exige uma categoria única/,
  'template Super 8 reconhecido não passa pelo remapeamento de categoria única quando existem várias categorias');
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

assert.deepEqual(planFill({fmt2:{parceria:'super_eight'},maxParticipants:8,maxParticipantsPerCategory:8,
  categoryDefinitions:[],participants:[{uid:'registered-user'}],placeholderReservations:[]}).allocations,
  [null,null,null,null,null,null,null], 'Super 8 legado sem definições usa capacidade total');
