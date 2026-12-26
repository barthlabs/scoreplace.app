'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const router=fs.readFileSync(path.join(root,'js/router.js'),'utf8');
const start=router.indexOf('switch (view) {');
assert.ok(start>=0);
const end=router.indexOf('default:',start);
assert.ok(end>start);
const dispatch=router.slice(start,end);
const routes=[...dispatch.matchAll(/\bcase\s+(['"])(.*?)\1\s*:/g)].map(m=>m[2]);
assert.equal(routes.length,(dispatch.match(/\bcase\s+/g)||[]).length,'Formato de case não reconhecido');
const rows=JSON.parse(fs.readFileSync(path.join(root,'docs/scoreplace-2027-rotas.json'),'utf8'));
assert.equal(new Set(rows.map(r=>r.route)).size,rows.length,'Rotas duplicadas');
assert.deepEqual(rows.map(r=>r.route).sort(),[...new Set(routes)].sort(),'Matriz deve acompanhar o router');
for(const row of rows){
 assert.ok(row.area && row.orientacaoProposta && row.validacao);
 if(row.evidenciaGeral) assert.ok(fs.existsSync(path.join(root,row.evidenciaGeral)),row.evidenciaGeral);
}
console.log('✓ matriz ScorePlace 2027: '+rows.length+' rotas e referências verificadas');
