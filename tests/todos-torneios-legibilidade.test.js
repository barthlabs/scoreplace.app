'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const rows = [
  { id:'a', name:'Campeonato <Regional> com Nome Muito Comprido', sport:'Tênis', venueName:'Arena', status:'active', isPublic:true, competitorsCount:16, competitorsCountVersion:2 },
  { id:'b', name:'TorneioSemEspacosMuitoComprido', status:'finished', isPublic:true },
  { id:'c', name:'Sem detalhes', isPublic:true }
];
const box = { innerHTML:'' }, list = { innerHTML:'' }, count = { innerHTML:'' };
let opened;
const window = {
  location:{hash:'#todos-torneios'},
  _safeHtml:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'),
  _t:k=>({'status.finished':'Encerrado','status.open':'Inscrições abertas','status.closed':'Inscrições encerradas','status.active':'Em andamento'}[k]||k),
  _enrollmentOpenState:t=>({open:t.status!=='finished'}),
  _navTorneioComAviso:id=>{opened=id;},
  AppStore:{currentUser:null},
  FirestoreDB:{db:{collection(){return {where(){return {limit(){return {get:async()=>({
    size:rows.length,forEach:f=>rows.forEach(r=>f({id:r.id,data:()=>({...r})}))
  })};}};}};}}}
};
const document = {getElementById:id=>({'todos-torn-lista':list,'todos-torn-conta':count}[id]||null)};
vm.runInNewContext(fs.readFileSync(require.resolve('../js/views/todos-torneios.js'),'utf8'), {
  window, document, localStorage:{setItem(){}}, Date
});
window.renderAllTournamentsPage(box);
setImmediate(()=>{
  try {
    const html=box.innerHTML;
    assert.equal((html.match(/class="sp-tournament-list-row"/g)||[]).length,3);
    assert.match(html,/Campeonato &lt;Regional>/);
    assert.doesNotMatch(html,/<Regional>/);
    assert.match(html,/TorneioSemEspacosMuitoComprido/);
    assert.match(html,/sp-tournament-list-meta/);
    assert.match(html,/Inscrições abertas/);
    assert.match(html,/Encerrado/);
    assert.ok(html.indexOf('Campeonato')<html.indexOf('TorneioSemEspacos'));
    window._todosTornAbrir('a');
    assert.equal(opened,'a');
    window._filterBarState={todosTorneios:{search:'sem detalhes'}};
    window._todosTornAplicarFiltro();
    assert.match(list.innerHTML,/Sem detalhes/);
    assert.doesNotMatch(list.innerHTML,/Campeonato/);
    assert.match(count.innerHTML,/1<\/b> torneio/);
    console.log('✓ lista de torneios: nomes completos, escape, estados, filtro e navegação');
  } catch(e) { console.error(e); process.exitCode=1; }
});
