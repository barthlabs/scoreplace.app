'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

const store = readFileSync('js/store.js', 'utf8');
const start = store.indexOf('// Carrega perfis (por uid; fallback por displayName)');
const open = store.indexOf('window._loadParticipantProfilesByName = function', start);
const end = store.indexOf('\n};', open);
assert(start >= 0 && open > start && end > open, 'leitor de perfis por nome');

const reads = [];
const batches = [];
const responses = new Map();
function result(key) {
  reads.push(key);
  const next = responses.get(key)?.shift();
  return typeof next === 'function' ? next() : Promise.resolve(next || empty(false));
}
function empty(fromCache) {
  return {empty:true, metadata:{fromCache}, profile:null};
}
function present(gender) {
  return {empty:false, metadata:{fromCache:false}, profile:{gender}};
}
function scriptFor(key, ...queue) {
  responses.set(key, queue);
}
function batchKey(names) { return JSON.stringify(names); }
function queryDocs(names, fromCache) {
  return {metadata:{fromCache}, forEach:cb=>names.forEach(name=>cb({
    data:()=>({displayName:name}), profile:{gender:'lote'}
  }))};
}
function times(key) {
  return reads.filter(entry => entry === key).length;
}

const db = {
  collection(name) {
    assert.equal(name, 'usersPublic');
    return {
      doc(id) {
        return {get:() => result('uid:' + id)};
      },
      where(field, op, name) {
        assert.equal(field, 'displayName');
        if (op === 'in') {
          const values = Array.from(name);
          return {get() {
            batches.push(values);
            return result(batchKey(values));
          }};
        }
        assert.equal(op, '==');
        return {limit:() => ({get:() => result(name)})};
      }
    };
  }
};
const auth = {currentUser:{uid:'primeira'}};
const window = {
  AppStore:{currentUser:{uid:'primeira'}},
  firebase:{apps:[true], auth:() => auth},
  FirestoreDB:{db},
  _userVivo:async (snap, options) => {
    assert.equal(options?.publico, true, 'documento e redirecionamento usam exclusivamente o espelho público');
    return snap?.profile ? {data:snap.profile} : null;
  }
};
let clock = 1000;
runInNewContext(store.slice(start, end + 4), {window, Date:{now:() => clock}});
const load = (...entries) => window._loadParticipantProfilesByName(entries);

(async () => {
  let release;
  scriptFor('Nina', () => new Promise(resolve => { release = resolve; }));
  const first = load('Nina', 'Nina');
  const concurrent = load('Nina');
  assert.equal(times('Nina'), 1, 'compartilha a consulta em voo dentro e entre renders');
  release(empty(false));
  await Promise.all([first, concurrent]);
  await load('Nina');
  assert.equal(times('Nina'), 1, 'ausência remota confirmada é reutilizada');
  await load({name:'Nina', uid:'uid-nina'});
  assert.equal(times('uid:uid-nina'), 1, 'um UID conhecido ignora a negativa pelo nome');

  await load('ANA');
  scriptFor('Ana', present('feminino'));
  await load('Ana');
  assert.equal(times('Ana'), 1, 'grafia diferente continua consultável');
  assert.equal(window._partProfileByName.ana.gender, 'feminino');

  clock = 61000;
  scriptFor('Nina', present('feminino'));
  await load('Nina');
  assert.equal(times('Nina'), 2, 'perfil criado depois da negativa é carregado após o TTL');
  assert.equal(window._partProfileByName.nina.gender, 'feminino');

  scriptFor('Offline', empty(true), present('feminino'));
  await load('Offline');
  await load('Offline');
  assert.equal(times('Offline'), 2, 'ausência em cache não é tratada como confirmação remota');
  scriptFor('Sem metadata', {empty:true}, present('feminino'));
  await load('Sem metadata');
  await load('Sem metadata');
  assert.equal(times('Sem metadata'), 2, 'snapshot sem metadata não confirma ausência');
  scriptFor('Instável', () => Promise.reject(Error('unavailable')), present('feminino'));
  await load('Instável');
  await load('Instável');
  assert.equal(times('Instável'), 2, 'erro libera a próxima tentativa');
  scriptFor('Sem perfil ativo', {empty:false, metadata:{fromCache:false}}, present('feminino'));
  await load('Sem perfil ativo');
  await load('Sem perfil ativo');
  assert.equal(times('Sem perfil ativo'), 2, 'redirecionamento sem perfil ativo não confirma ausência');

  await load('Ausente');
  let resolveOld;
  scriptFor('Atrasado', () => new Promise(resolve => { resolveOld = resolve; }), present('feminino'));
  const old = load('Atrasado');
  auth.currentUser = {uid:'segunda'};
  window.AppStore.currentUser = {uid:'segunda'};
  resolveOld(present('masculino'));
  await old;
  assert.equal(window._partProfileByName.atrasado, undefined, 'resposta antiga não entra na conta recém-aberta');
  await load('Ausente');
  await load('Atrasado');
  assert.equal(times('Ausente'), 2, 'ausência antiga não passa para outra sessão');
  assert.equal(times('Atrasado'), 2, 'nova sessão faz a própria consulta');
  assert.equal(window._partProfileByName.atrasado.gender, 'feminino');

  const group = ['André d’Ávila', 'Nome ausente', 'Homônimo', ...Array.from({length:7},(_,i)=>'Atleta '+i)];
  let finishBatch;
  scriptFor(batchKey(group), () => new Promise(resolve => { finishBatch = resolve; }));
  scriptFor('Homônimo', present('selecionado pela consulta individual'));
  const inFlight = load(group[0], group[0], ...group.slice(1), 'Último atleta');
  const coalesced = load(group[0], group[1]);
  assert.deepEqual(batches, [group], 'agrupa até dez nomes exatos, sem repetir o nome em voo');
  assert.equal(times('Último atleta'), 1, 'lote unitário usa igualdade');
  finishBatch(queryDocs([group[0], 'Homônimo', 'Homônimo'], false));
  await Promise.all([inFlight, coalesced]);
  assert.equal(times('Homônimo'), 1, 'homônimos usam limite individual');
  assert.equal(window._partProfileByName['homônimo'].gender, 'selecionado pela consulta individual');
  assert.equal(window._partProfileByName[group[0].toLowerCase()].gender, 'lote');
  await load(group[1]);
  assert.equal(times(group[1]), 0, 'ausência confirmada num resultado parcial é reaproveitada');

  const cached = ['Presente no cache', 'Ausente no cache'];
  scriptFor(batchKey(cached), queryDocs([cached[0]], true));
  await load(...cached);
  await load(cached[1]);
  assert.equal(times(cached[1]), 1, 'campo omitido num lote de cache continua consultável');

  const unstable = ['Lote indisponível A', 'Lote indisponível B'];
  scriptFor(batchKey(unstable), () => Promise.reject(Error('unavailable')), queryDocs([], false));
  await load(...unstable);
  await load(...unstable);
  assert.equal(times(batchKey(unstable)), 2, 'falha do lote libera todos os nomes para nova tentativa');
  await load(unstable[0]);
  assert.equal(times(unstable[0]), 0, 'o segundo lote confirmou a ausência');
  console.log('✓ Perfis por nome compartilham lotes e expiram ausências confirmadas por sessão');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
