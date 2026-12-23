'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { planFill, countConfirmed } = require('../functions-autodraw/placeholder-fill-core');
const drawWindow = require('../functions-autodraw/draw-core')._window;
const source = fs.readFileSync('functions-autodraw/index.js', 'utf8');
const start = source.indexOf('exports.addTournamentPlaceholders = onCall(');
const end = source.indexOf('// ─── Remoção administrativa:', start);
assert(start > 0 && end > start);
const id = 'tour_1234567890123_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const clone = value => structuredClone(value);
let live, writes, reads, nonceCalls, retry;
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const context = {
  exports: {}, onCall: fn => fn, HttpsError,
  _placeholderFill: require('../functions-autodraw/placeholder-fill-core'),
  drawWindow, randomUUID: () => (++nonceCalls).toString(16).padStart(32, '0'),
  Date, Array, Object, String, Number, Map, Set,
  db: {
    collection: () => ({ doc: () => ({}) }),
    runTransaction: async callback => {
      if (retry) {
        const before = clone(live), writeCount = writes;
        await callback({ set() { /* discarded retry */ } });
        live = before; writes = writeCount;
      }
      return callback({ set() { writes++; } });
    }
  },
  _leTorneio: async () => { reads++; return clone(live); },
  _isTournamentAdmin: (_t, uid) => uid === 'organizer',
  _assertCategoryConfigBeforeDraw: async () => {},
  _antesDoMotor: t => clone(t),
  _gravaTorneio: (_tx, _ref, t) => { writes++; live = clone(t); return { clean:clone(t) }; },
  _rawPlaceholderReservations: t => (t.placeholderReservations || []).filter(entry => entry && entry.isPlaceholder === true),
  _appendPlaceholderReservations: (participants, t) => {
    const seen = new Set((participants || []).map(entry => entry.manualParticipantId));
    return (participants || []).concat((t.placeholderReservations || []).filter(entry => {
      if (!entry.manualParticipantId || seen.has(entry.manualParticipantId)) return false;
      seen.add(entry.manualParticipantId); return true;
    }));
  },
  _projectedPeopleCount: entries => entries.length
};
vm.runInNewContext(source.slice(start, end), context);
const call = data => context.exports.addTournamentPlaceholders({ auth:{uid:'organizer'}, data:{tournamentId:id,...data} });
const reset = value => { live = clone(value); writes = reads = nonceCalls = 0; retry = false; };
const base = { id, canonicalRegistrationMigration:{fingerprint:'valid'}, participants:[], placeholderReservations:[],
  categoryDefinitions:[{id:'a',label:'Azul'},{id:'b',label:'Branca'}],
  maxParticipants:8, maxParticipantsByCategory:{Azul:4,Branca:4} };

(async () => {
  const multiCategorySuper8={...base,creationTemplate:{id:'super8_individual',version:1}};
  reset(multiCategorySuper8);
  await assert.rejects(call({quantity:1}),/template Super 8 exige uma categoria única/);
  assert.equal(writes,0,'adicionar uma vaga avulsa também recusa o template com duas categorias sem gravar');
  reset(multiCategorySuper8);
  await assert.rejects(call({fillToCapacity:true}),/template Super 8 exige uma categoria única/);
  assert.equal(writes,0,'preencher todas as vagas do template com duas categorias não grava');

  reset({...base,participants:[{uid:'orphan-user',categoryId:'removed-category'}]});
  await assert.rejects(call({quantity:1}),/categoria inexistente/);
  assert.equal(writes,0,'inclusão avulsa também falha antes de escrever quando há ID órfão com categorias definidas');

  reset(base);
  live.participants = [{manualParticipantId:'a1',categoryId:'a',category:'Azul'}];
  live.placeholderReservations = [{isPlaceholder:true,name:'Reserva antiga sem ID'}];
  await assert.rejects(call({fillToCapacity:true}), /identidade estável/);
  assert.equal(writes,0,'reserva incompleta impede preenchimento automático sem perda de dados');
  const manual = await call({quantity:1});
  assert.equal(manual.added,1);
  assert.equal(live.placeholderReservations.length,2,'modo manual preserva reserva incompleta');

  reset(base);
  live.participants = [{manualParticipantId:'a1',categoryId:'a',category:'Azul'}];
  retry = true;
  const first = await call({fillToCapacity:true});
  assert.equal(reads,2,'retry relê o torneio');
  assert.equal(nonceCalls,200,'retry reutiliza os mesmos nonces');
  assert.equal(first.added,7);
  assert.equal(first.remaining,0);
  assert.equal(first.tournament.competitorsCount,8);
  assert.equal(live.competitorsCount,8,'resumo persistido corresponde à resposta');
  assert.deepEqual(live.placeholderReservations.map(p => p.categoryId), ['a','a','a','b','b','b','b']);
  assert(live.placeholderReservations.every(p => p.category && p.categories[0] === p.category));
  assert.equal(new Set(live.placeholderReservations.map(p => p.manualParticipantId)).size,7);
  retry = false;
  const oldWrites = writes;
  const again = await call({fillToCapacity:true});
  assert.equal(again.added,0);
  assert.equal(writes,oldWrites,'segundo clique não grava');

  reset({...base, creationTemplate:undefined, fmt2:{parceria:'rotation_groups'},
    categoryDefinitions:[], maxParticipants:8, maxParticipantsPerCategory:null,
    maxParticipantsByCategory:{}, participants:[{uid:'organizer-uid',displayName:'Organizador',
      categoryId:'removed-category'}]});
  const globalWithOrphan = await call({fillToCapacity:true});
  assert.equal(globalWithOrphan.added,7,'capacidade global conta a pessoa mesmo com categoryId órfão');
  assert.equal(globalWithOrphan.tournament.competitorsCount,8,
    'resumo do recibo inclui a pessoa existente e as sete novas reservas');
  assert.equal(live.participants.length,8,'elenco canônico projeta as sete reservas ao lado da inscrição existente');
  assert.equal(live.participants[0].categoryId,'removed-category','não migra a categoria histórica por efeito colateral');
  assert(live.placeholderReservations.every(entry => !entry.categoryId &&
    entry.genericPlaceholderReservation === true),
    'reservas da capacidade global não recebem categoria órfã');

  reset({...base, participants:[{uid:'renamed-user',categoryId:'a',category:'Nome antigo'}]});
  const renamedCategoryWithStableId = await call({fillToCapacity:true});
  assert.equal(renamedCategoryWithStableId.added,7,
    'ID válido segue autoritativo quando o rótulo de categoria salvo está antigo');
  assert.equal(renamedCategoryWithStableId.tournament.competitorsCount,8);
  assert(live.placeholderReservations.every(entry => ['a','b'].includes(entry.categoryId)),
    'rótulos antigos não fazem reservas perder a categoria em formato multicategoria');

  // Defesa no boundary: mesmo que o núcleo compartilhado devolva uma categoria
  // antiga em uma vaga nova, sem definições a callable deve persistir vaga genérica.
  const originalAddPlaceholdersCoreNoDefinitions = drawWindow._addPlaceholdersCore;
  drawWindow._addPlaceholdersCore = (...args) => {
    const out = originalAddPlaceholdersCoreNoDefinitions(...args);
    out.placeholders[0].categoryId = 'removed-category';
    return out;
  };
  try {
    reset({...base, creationTemplate:undefined, fmt2:{parceria:'rotation_groups'},
      categoryDefinitions:[], maxParticipants:8, maxParticipantsPerCategory:null,
      maxParticipantsByCategory:{}, participants:[{uid:'organizer-uid',categoryId:'removed-category'}]});
    const orphanedGeneratedSlot = await call({fillToCapacity:true});
    assert.equal(orphanedGeneratedSlot.added,7);
    assert(live.placeholderReservations.every(entry => !entry.categoryId &&
      entry.genericPlaceholderReservation === true),
      'sem definições, remove ID órfão de vaga nova e mantém reserva genérica');
  } finally { drawWindow._addPlaceholdersCore = originalAddPlaceholdersCoreNoDefinitions; }

  reset({...base, creationTemplate:{id:'super8_individual',version:1},
    categoryDefinitions:[{id:'super8-current',label:'Super 8'}], maxParticipants:8,
    maxParticipantsPerCategory:8, maxParticipantsByCategory:{}, participants:[{uid:'organizer-uid',displayName:'Organizador',
      categoryId:'stale-category',category:'Super 8'}]});
  const super8Fill = await call({fillToCapacity:true});
  assert.equal(super8Fill.added,7,'Super 8 com uma inscrição completa sete vagas restantes');
  assert(live.placeholderReservations.every(entry => entry.categoryId === 'super8-current'),
    'vagas recebem a única categoria vigente, não o ID legado');

  reset({...base, creationTemplate:undefined, fmt2:undefined, superEight:true,
    superEightDrawMode:'single', categoryDefinitions:[{id:'structural-super8',label:'Geral'}],
    maxParticipants:8, maxParticipantsPerCategory:null, maxParticipantsByCategory:{},
    participants:[{uid:'organizer-uid',displayName:'Organizador',categoryId:'old-category'}]});
  const structuralSingleCategoryFill = await call({fillToCapacity:true});
  assert.equal(structuralSingleCategoryFill.added,7,
    'estado estrutural single sem template, fmt2 ou storageCanonico preenche as sete vagas');
  assert(live.placeholderReservations.every(entry => entry.categoryId === 'structural-super8' &&
    entry.category === 'Geral'), 'callable grava categoria vigente ao remapear ID estrutural órfão');

  reset({...base, categoryDefinitions:[{id:'a',label:'Azul'}], maxParticipants:8,
    maxParticipantsPerCategory:null, maxParticipantsByCategory:{},
    participants:[{uid:'organizer-uid',displayName:'Organizador',categoryId:'a',category:'Azul'}]});
  const originalAddPlaceholdersCore = drawWindow._addPlaceholdersCore;
  drawWindow._addPlaceholdersCore = (...args) => {
    const result = originalAddPlaceholdersCore(...args);
    if (result && result.placeholders && result.placeholders[0]) result.placeholders[0].categoryId = 'a';
    return result;
  };
  try {
    const totalCapacityWithCategorizedNewSlot = await call({fillToCapacity:true});
    assert.equal(totalCapacityWithCategorizedNewSlot.added,7);
    assert.equal(live.placeholderReservations[0].category,'Azul',
      'vaga já categorizada sem alocação explícita recebe o rótulo vigente');
    assert.deepEqual(live.placeholderReservations[0].categories,['Azul']);
  } finally { drawWindow._addPlaceholdersCore = originalAddPlaceholdersCore; }

  reset({...base, creationTemplate:{id:'super8_individual',version:1},
    categoryDefinitions:[{id:'super8-current',label:'Super 8'}], maxParticipants:8,
    maxParticipantsPerCategory:8, maxParticipantsByCategory:{}, participants:[{uid:'organizer-uid',
      displayName:'Organizador',categoryId:'super8-current',category:'Categoria antiga'}]});
  await assert.rejects(call({fillToCapacity:true}),/categoria inexistente/);
  assert.equal(writes,0,'rótulo em conflito com ID válido bloqueia a callable sem gravar');
  assert.equal(live.placeholderReservations.length,0,'recusa não cria reserva de placeholder');

  reset({...base, creationTemplate:{id:'super8_individual',version:1},
    categoryDefinitions:[{id:'super8-current',label:'Geral'}], maxParticipants:8,
    maxParticipantsPerCategory:undefined, maxParticipantsByCategory:{},
    participants:[{uid:'organizer-uid',displayName:'Organizador',categoryId:'stale-category'}]});
  await call({fillToCapacity:true});
  assert(live.placeholderReservations.every(entry => entry.categoryId === 'super8-current' &&
    entry.genericPlaceholderReservation === false),
    'com limite total e uma categoria, reserva não combina categoryId com marcador genérico');

  reset({...base, creationTemplate:undefined, fmt2:{disputa:'dupla',parceria:'super_eight'},
    categoryDefinitions:[{id:'super8-current',label:'Geral'}], maxParticipants:8,
    maxParticipantsPerCategory:8, maxParticipantsByCategory:{}, participants:[{uid:'organizer-uid',displayName:'Organizador',
      categoryId:'stale-category'}]});
  const legacySuper8Fill = await call({fillToCapacity:true});
  assert.equal(legacySuper8Fill.added,7,'Super 8 legado sem creationTemplate completa as sete vagas pelo fmt2 salvo');
  assert(live.placeholderReservations.every(entry => entry.categoryId === 'super8-current'),
    'vagas legadas usam a única categoria vigente');
  reset({...base, creationTemplate:{id:'super8_individual',version:1}, fmt2:undefined,
    categoryDefinitions:[{id:'super8-current',label:'Geral'}], maxParticipants:8,
    maxParticipantsPerCategory:8, maxParticipantsByCategory:{}, participants:[]});
  const oneSuper8Vacancy = await call({quantity:1});
  assert.equal(oneSuper8Vacancy.added,1);
  assert.equal(live.placeholderReservations[0].categoryId,'super8-current',
    'vaga avulsa mantém a categoria única do template Super 8');
  assert.equal(live.placeholderReservations[0].genericPlaceholderReservation,false);

  reset({...base, creationTemplate:undefined, fmt2:undefined, superEight:true,
    categoryDefinitions:[{id:'alpha',label:'Alpha'},{id:'beta',label:'Beta'}], maxParticipants:8,
    maxParticipantsPerCategory:4, maxParticipantsByCategory:{}, participants:[
      {uid:'alpha-user',displayName:'Atleta Alpha',categoryId:'alpha',category:'Alpha'},
      {uid:'beta-user',displayName:'Atleta Beta',categoryId:'beta',category:'Beta'}
    ]});
  const flaggedMultiCategory = await call({fillToCapacity:true});
  assert.equal(flaggedMultiCategory.added,6,
    'marcador superEight isolado não transforma torneio de duas categorias em categoria única');
  assert.deepEqual(live.placeholderReservations.map(entry => entry.categoryId),
    ['alpha','alpha','alpha','beta','beta','beta'],
    'vagas seguem os limites reais das duas categorias');

  reset({...base, creationTemplate:undefined, fmt2:undefined, superEight:true,
    categoryDefinitions:[], maxParticipants:8, maxParticipantsPerCategory:undefined,
    maxParticipantsByCategory:{}, participants:[{uid:'organizer-uid',displayName:'Organizador',categoryId:'stale-category'}]});
  const structuralSuper8Fill = await call({fillToCapacity:true});
  assert.equal(structuralSuper8Fill.added,7,'Super 8 marcado estruturalmente, sem categoria válida, completa pelo limite de oito');
  assert(live.placeholderReservations.every(entry => !entry.categoryId),
    'sem definição de categoria, as vagas não recebem ID órfão');
  assert(live.placeholderReservations.every(entry => entry.genericPlaceholderReservation === true),
    'reservas sem categoria conservam o marcador genérico canônico');
  reset({...base, creationTemplate:undefined, fmt2:undefined, phases:[{superEight:true}],
    categoryDefinitions:[], maxParticipants:8, maxParticipantsPerCategory:undefined,
    maxParticipantsByCategory:{}, participants:[{uid:'organizer-uid',displayName:'Organizador',categoryId:'stale-category'}]});
  const phaseSuper8Fill = await call({fillToCapacity:true});
  assert.equal(phaseSuper8Fill.added,7,'Super 8 marcado na fase também completa pelo limite total');
  reset({...base, creationTemplate:undefined, fmt2:undefined, superEight:true,
    categoryDefinitions:[], maxParticipants:8, maxParticipantsPerCategory:undefined,
    maxParticipantsByCategory:{}, participants:[{uid:'organizer-uid',displayName:'Organizador',categoryId:'stale-category'}]});
  const manualSuper8Fill = await call({quantity:1});
  assert.equal(manualSuper8Fill.added,1,'modo quantity aceita uma vaga no mesmo Super 8 sem categoria');
  assert.equal(live.placeholderReservations.at(-1).genericPlaceholderReservation,true,
    'modo quantity também grava a reserva sem categoria como genérica');

  reset({...base, creationTemplate:{id:'super8_individual',version:1},
    categoryDefinitions:[{id:'a',label:'A'},{id:'b',label:'B'}], maxParticipants:8,
    maxParticipantsPerCategory:4, maxParticipantsByCategory:{}, participants:[{uid:'organizer-uid',displayName:'Organizador'}]});
  const multiCategoryWritesBefore = writes;
  await assert.rejects(call({quantity:1}), /categoria única/);
  assert.equal(writes,multiCategoryWritesBefore,'vaga avulsa não grava em Super 8 com duas categorias');
  await assert.rejects(call({fillToCapacity:true}), /categoria única/);
  assert.equal(writes,multiCategoryWritesBefore,'preenchimento total não grava em Super 8 com duas categorias');

  reset({...base, creationTemplate:{id:'super8_individual',version:1},
    categoryDefinitions:[{id:'a',label:'A'},{id:'broken',label:''}], maxParticipants:8,
    maxParticipantsPerCategory:4, maxParticipantsByCategory:{}, participants:[{uid:'organizer-uid',displayName:'Organizador'}]});
  const malformedCategoryWritesBefore = writes;
  await assert.rejects(call({quantity:1}), /categoria única/);
  await assert.rejects(call({fillToCapacity:true}), /categoria única/);
  assert.equal(writes,malformedCategoryWritesBefore,'definição inválida não contorna a guarda de categoria única');

  reset({...base, groups:[{id:'legacy'}]});
  await assert.rejects(call({fillToCapacity:true}), /antes do primeiro sorteio/);
  assert.equal(writes,0);
  reset({...base, canonicalRegistrationMigration:null});
  await assert.rejects(call({fillToCapacity:true}), /elenco canônico/);
  assert.equal(writes,0);
  console.log('✓ callable: transação, retry, categorias, idempotência e bloqueios');
})().catch(error => { console.error(error); process.exitCode=1; });
