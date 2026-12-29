'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');

const source = fs.readFileSync(path.join(__dirname, '..', 'js/views/create-tournament.js'), 'utf8');
const tree = acorn.parse(source, { ecmaVersion:'latest' });
function assignment(name) {
  let found;
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' &&
        node.left.object.name === 'window' && node.left.property.name === name) {
      found = source.slice(node.start, node.end);
    }
    Object.values(node).forEach(value => {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    });
  }
  visit(tree);
  assert.ok(found, `atribuição real de ${name}`);
  return found;
}

const id = 'tour_exemplo';
const persisted = { id, name:'Nome persistido', maxParticipants:120,
  categoryDefinitions:Array.from({ length:7 }, (_, i) => ({ id:`c${i}`, label:`Categoria ${i}` })) };
const formId = { value:'' };
let form = null;
let setups = 0;
let loads = 0;
let hydrated = null;
let loadingShown = 0;
let loadingHidden = 0;
const container = { innerHTML:'', isConnected:true };
const modal = { querySelector:() => null, remove() {} };
const document = {
  body:{},
  getElementById(name) {
    if (name === 'form-create-tournament') return form;
    if (name === 'modal-create-tournament') return modal;
    return null;
  }
};
const window = {
  location:{ hash:'#novo-torneio/' + id },
  AppStore:{ currentUser:{ uid:'organizador' } },
  _showLoading(message) { assert.match(message,/Carregando configuração/); loadingShown++; },
  _hideLoading() { loadingHidden++; },
  _spLoaderBodyHtml(message) { return '<div class="loader-canonico">'+message+'</div>'; },
  _isUserOrgOrCoHost:() => true,
  _ensureTournamentLoaded(tid, callback, forceFresh) {
    assert.equal(tid, id);
    assert.equal(forceFresh, true, 'a rota exige leitura fresca');
    loads++;
    callback(persisted);
  },
  setupCreateTournamentModal() {
    setups++;
    form = { querySelector:() => formId, closest:() => modal, remove() {} };
  },
  openEditTournamentModal(tid, skipNav, tournament) {
    assert.equal(tid, id);
    assert.equal(skipNav, true);
    hydrated = tournament;
    formId.value = tid;
    return true;
  }
};
const ctx = { window, document, setTimeout() {} };
vm.createContext(ctx);
const closedEditorGuard = tree.body.find(node => node.type === 'FunctionDeclaration' &&
  node.id.name === '_isTournamentClosedForEditor');
assert.ok(closedEditorGuard, 'a guarda real de encerramento faz parte do script de edição');
vm.runInContext(source.slice(closedEditorGuard.start, closedEditorGuard.end), ctx);
window._garanteModal = name => {
  assert.equal(name, 'modal-create-tournament');
  window.setupCreateTournamentModal();
  vm.runInContext(assignment('_openEditTournamentFresh') + ';', ctx);
};
window.initRouter = () => window.renderCreateTournamentPage(container, id);
vm.runInContext(assignment('renderCreateTournamentPage') + ';', ctx);

assert.equal(window._openEditTournamentFresh, undefined, 'link direto começa sem modal');
window.renderCreateTournamentPage(container, id);
assert.equal(setups, 2, 'instala a rota e reconstrói o formulário antes da hidratação');
assert.equal(loads, 1, 'uma única leitura fresca');
assert.strictEqual(hydrated, persisted, 'a ficha recebe o documento confirmado, não defaults');
assert.equal(formId.value, id);
assert.equal(hydrated.maxParticipants, 120);
assert.equal(hydrated.categoryDefinitions.length, 7);
assert.equal(window._activeEditRouteId, id);
assert.equal(loadingShown,1,'a leitura fresca abre o carregamento canônico');
assert(loadingHidden>=1,'o carregamento termina após hidratar o editor');
assert.doesNotMatch(container.innerHTML, /Não foi possível carregar/);
console.log('✓ link direto instala o modal e hidrata a ficha com a configuração persistida');
