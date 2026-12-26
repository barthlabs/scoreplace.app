'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname,'../js/views/tournaments-enrollment-report.js'),'utf8');
const start = src.indexOf('  function _inscritoItemHtml(r) {');
const end = src.indexOf('  // v2.4.34: EDIÇÃO EM LOTE.',start);
assert.ok(start >= 0 && end > start);
const context = {
 window: {_spCor: x=>x, _getTournamentCategories:()=>context.categories},
 _esc: x=>String(x), _personGender:()=> 'Fem', _pendingEdits:{},
 _liveState:{isOrg:false,t:{}}, categories:[]
};
vm.createContext(context);
vm.runInContext(src.slice(start,end),context);
const row={order:1,name:'Atleta',gender:'feminino',assigned:[],effectiveSkills:[]};
for(const isOrg of [false,true]) for(const categories of [[],['A','B']]) {
 context._liveState.isOrg=isOrg;
 context.categories=categories;
 const html=context._inscritoItemHtml(row);
 assert.doesNotMatch(html,/<select[^>]*(?:visibility:hidden|aria-hidden="true")[^>]*>/);
 assert.equal(html.includes('Editar gênero do inscrito'),isOrg);
 assert.equal(html.includes('Editar categoria do inscrito'),isOrg && categories.length>1);
}
console.log('✓ inscritos: categorias opcionais sem controle invisível');
