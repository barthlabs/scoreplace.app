'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync('js/views/todas-pessoas.js', 'utf8');
(async () => {
  const list = { innerHTML: '' }, count = { innerHTML: '' };
  const people = [
    { uid: 'a', displayName: 'Ana', gender: 'f', skillBySport: { tennis: 'B' }, preferredLocations: [{ name: 'Clube' }] },
    { uid: 'b', displayName: 'Bia', gender: 'f', skillBySport: { tennis: 'A' } },
    { uid: 'c', displayName: 'Caio', gender: 'm' }
  ];
  const window = {
    AppStore: { currentUser: { uid: 'me', preferredLocations: [{ name: 'Clube' }] } },
    FirestoreDB: { listInvitableUsers: async () => people },
    _canonGender: g => g || 'none', _filterBarState: { todasPessoas: {} },
    _gridPessoas: '', _explorePersonCard: u => '<article>' + u.displayName + '</article>',
    location: { hash: '#todas-pessoas' }
  };
  const document = { getElementById: id => id === 'todas-pessoas-lista' ? list : count };
  vm.runInNewContext(code, { window, document, localStorage: { setItem() {} } });
  const container = {};
  window.renderAllPeoplePage(container);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(container.innerHTML, /<details class="sp-disclosure"/);
  assert.doesNotMatch(container.innerHTML, / open ontoggle/);
  assert.match(container.innerHTML, /Em outros locais \(2\)/);
  const state = window._filterBarState.todasPessoas;
  state.sort = 'name-asc';
  window._todasPessoasAplicarFiltro();
  assert.doesNotMatch(list.innerHTML, / open ontoggle/);
  state.search = 'Bia';
  window._todasPessoasAplicarFiltro();
  assert.match(list.innerHTML, /Bia/);
  assert.doesNotMatch(list.innerHTML, /<details/); // sem grupo prioritário
  state.search = '';
  state.gender = 'f';
  window._todasPessoasAplicarFiltro();
  assert.match(list.innerHTML, / open ontoggle/);
  assert.doesNotMatch(list.innerHTML, /Caio/);
  window._todasPessoasEscolherExpansao({ open: true });
  window._todasPessoasAplicarFiltro();
  assert.doesNotMatch(list.innerHTML, / open ontoggle/);
  window._todasPessoasEscolherExpansao({ open: false });
  state.gender = 'all'; state.skill = 'none';
  window._todasPessoasAplicarFiltro();
  assert.match(list.innerHTML, /Caio/);
  assert.doesNotMatch(list.innerHTML, /Ana|Bia/);
  state.skill = 'B';
  window._todasPessoasAplicarFiltro();
  assert.match(list.innerHTML, /Ana/);
  assert.doesNotMatch(list.innerHTML, /Caio|Bia/);
  window.AppStore.currentUser.preferredLocations = [];
  state.skill = 'all';
  window._todasPessoasAplicarFiltro();
  assert.doesNotMatch(list.innerHTML, /<details/);
  assert.match(list.innerHTML, /Ana/);
  console.log('✓ pessoas: grupos, busca, filtros, ordenação e expansão');
})().catch(error => { console.error(error); process.exitCode = 1; });
